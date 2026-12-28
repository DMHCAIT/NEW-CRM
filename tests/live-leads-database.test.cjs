const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { PGlite } = require("@electric-sql/pglite");
const ts = require("typescript");
const filterExports = {};
new Function("exports",ts.transpileModule(readFileSync(join(__dirname,"..","src","lib","lead-filters.ts"),"utf8"),{ compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 } }).outputText)(filterExports);

let db;
const owner = "11000000-0000-4000-8000-000000000001";
const outsider = "11000000-0000-4000-8000-000000000002";
const admin = "11000000-0000-4000-8000-000000000003";
const sessions = {
  [owner]: "21000000-0000-4000-8000-000000000001",
  [outsider]: "21000000-0000-4000-8000-000000000002",
  [admin]: "21000000-0000-4000-8000-000000000003",
};
const source = "31000000-0000-4000-8000-000000000001";
const target = "31000000-0000-4000-8000-000000000002";
const hidden = "31000000-0000-4000-8000-000000000003";

before(async () => {
  db = new PGlite({ extensions: { pg_trgm: require("@electric-sql/pglite/contrib/pg_trgm").pg_trgm } });
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key,email text);
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
    $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid; $$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on all functions in schema auth to anon,authenticated,service_role;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
  `);
  const directory = join(__dirname, "..", "supabase", "migrations");
  for (const file of readdirSync(directory).filter((name) => name.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(directory, file), "utf8").replace(/^create extension if not exists pgcrypto;\s*/im, ""));
  }
  for (const [id, role] of [[owner, "team_lead"], [outsider, "counselor"], [admin, "admin"]]) {
    await db.query("insert into auth.users(id,email) values($1,$2)", [id, `${role}@example.test`]);
    await db.query("insert into public.profiles(id,full_name,email,role) values($1,$2,$3,$4)", [id, role, `${role}@example.test`, role]);
    await db.query("insert into public.login_sessions(session_id,user_id,email) values($1,$2,$3)", [sessions[id], id, `${role}@example.test`]);
  }
  await db.query("insert into public.leads(id,name,phone,normalized_phone,created_by,assignee_id) values($1,'Source','1111111111','1111111111',$4,$4),($2,'Target','2222222222','2222222222',$4,$4),($3,'Hidden','9999999999','9999999999',$5,$5)", [source, target, hidden, owner, outsider]);
  await db.query("update public.leads set email='duplicate@example.test', normalized_email='duplicate@example.test' where id in ($1,$2)", [source,target]);
  await db.query("insert into public.user_permission_overrides(user_id,permission_key,allowed) values($1,'leads.import',true)", [owner]);
});
after(async () => { if (db) await db.close(); });
async function asUser(id, callback, verified = true) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: id, session_id: verified ? sessions[id] : "21000000-0000-4000-8000-000000000099" })]);
    return callback(tx);
  });
}

test("pipeline analytics enforce hierarchy and calculate complete closure-date totals without double counting", async () => {
  const people = [
    ["40000000-0000-4000-8000-000000000001", "super_admin", null],
    ["40000000-0000-4000-8000-000000000002", "manager", null],
    ["40000000-0000-4000-8000-000000000003", "team_lead", 2],
    ["40000000-0000-4000-8000-000000000004", "counselor", 3],
    ["40000000-0000-4000-8000-000000000005", "counselor", 3],
    ["40000000-0000-4000-8000-000000000006", "team_lead", 2],
    ["40000000-0000-4000-8000-000000000007", "counselor", 6],
    ["40000000-0000-4000-8000-000000000008", "manager", null],
    ["40000000-0000-4000-8000-000000000009", "team_lead", 8],
    ["40000000-0000-4000-8000-000000000010", "counselor", 9],
    ["40000000-0000-4000-8000-000000000011", "counselor", 2],
    ["40000000-0000-4000-8000-000000000012", "accounts", null],
    ["40000000-0000-4000-8000-000000000013", "team_lead", 2],
    ["40000000-0000-4000-8000-000000000014", "admin", null],
  ];
  await db.exec("begin");
  try {
    for (const [id, role, parent] of people) {
      await db.query("insert into auth.users(id,email) values($1,$2)", [id, `${id}@example.test`]);
      await db.query("insert into public.profiles(id,full_name,email,role,reporting_to) values($1,$2,$3,$4,$5)",
        [id, `User ${id.slice(-2)}`, `${id}@example.test`, role, parent ? people[parent - 1][0] : null]);
      await db.query("insert into public.login_sessions(session_id,user_id,email) values($1,$2,$3)", [id, id, `${id}@example.test`]);
    }
    await db.query("update public.profiles set reporting_to=$1 where id=$2", [people[13][0], people[1][0]]);
    await db.query("insert into public.user_permission_overrides(user_id,permission_key,allowed) values ($1,'users.view',true),($2,'users.view',true),($3,'pipeline.view',true),($3,'leads.view',true)", [people[3][0], people[2][0], people[11][0]]);
    const stages = (await db.query("select id,name from public.lead_stages where name in ('Hot','Prospect','Cold')")).rows;
    const stage = name => stages.find(row => row.name === name).id;
    const entries = [
      [4, "Hot", 50000, "2026-12-05", false], [4, "Prospect", 75000, "2026-12-10", false],
      [5, "Hot", 100000, "2026-12-15", false], [5, "Cold", 40000, "2026-12-12", false],
      [7, "Prospect", 300000, "2026-12-20", false], [10, "Hot", 90000, "2026-12-21", false],
      [3, "Hot", 22000, "2026-12-05", false], [2, "Prospect", 11000, "2026-12-05", false],
      [null, "Hot", 9000, "2026-12-05", false], [11, "Hot", 5000, "2026-12-08", false],
      [4, "Hot", 999999, "2027-01-01", false], [4, "Hot", 999999, "2026-12-05", true],
      [4, "Hot", "NaN", "2026-12-05", false],
    ];
    for (const [index, [who, name, amount, date, archived]] of entries.entries()) {
      await db.query(`insert into public.leads(name,phone,created_by,assignee_id,stage_id,closure_fee,expected_closure_date,is_archived)
        values($1,$2,$3,$4,$5,$6,$7,$8)`,
      [`Fixture ${index}`, `888888${String(index).padStart(4, "0")}`, people[0][0], who ? people[who - 1][0] : null, stage(name), amount, date, archived]);
    }
    const call = async (person, args = [], verified = true, dates = ["2026-12-01", "2026-12-31"]) => {
      const id = people[person - 1][0];
      await db.exec("savepoint pipeline_call");
      try {
        await db.exec("set local role authenticated");
        await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: id, session_id: verified ? id : sessions[owner] })]);
        const row = (await db.query("select public.crm_pipeline_analytics($1,$2,$3,$4,$5,$6,$7) as result",
          [...dates, ...args, ...[null, null, null, "", 0].slice(args.length)])).rows[0].result;
        await db.exec("reset role");
        await db.exec("release savepoint pipeline_call");
        return row;
      } catch (error) {
        await db.exec("rollback to savepoint pipeline_call");
        await db.exec("release savepoint pipeline_call");
        throw error;
      }
    };
    const counselor = await call(4);
    assert.equal(counselor.summary.total, 2);
    assert.equal(counselor.summary.fee, 125000);
    assert.equal(counselor.summary.hotFee, 50000);
    assert.equal(counselor.summary.prospectFee, 75000);
    assert.equal((await call(4, [people[7][0]])).summary.total, 0, "counselors cannot widen scope through a filter or users.view");
    const team = await call(3);
    assert.equal(team.summary.total, 4);
    assert.equal(team.summary.fee, 247000);
    assert.equal(team.summary.otherFee, 0);
    assert.equal(team.breakdown.find(row => row.id === people[3][0]).fee, 125000);
    const manager = await call(2);
    assert.equal(manager.summary.total, 7);
    assert.equal(manager.summary.fee, 563000);
    assert.equal(manager.summary.noTeamFee, 16000);
    assert.equal(manager.breakdown.find(row => row.kind === "team" && row.id === people[2][0]).fee, 247000);
    assert.equal(manager.breakdown.find(row => row.kind === "counselor" && row.id === people[2][0]).fee, 22000);
    assert.equal((await call(2, [null, null, people[2][0]])).summary.fee, 22000, "owner drilldown includes direct team-lead assignments only");
    assert.equal(manager.breakdown.find(row => row.kind === "team" && row.id === people[5][0]).fee, 300000);
    assert.equal(manager.breakdown.find(row => row.kind === "team" && row.id === people[12][0]).total, 0);
    const selectedTeam = await call(2, [null, people[2][0]]);
    assert.equal(selectedTeam.summary.fee, 247000);
    assert.equal((await call(2, [null, people[8][0]])).summary.total, 0, "other managers' teams are inaccessible");
    const organization = await call(1);
    assert.equal(organization.summary.total, 9);
    assert.equal(organization.summary.fee, 662000);
    assert.equal(organization.summary.otherFee, 9000);
    assert.equal((await call(1, [null, null, people[3][0]])).summary.fee, 125000);
    assert.equal((await call(1, [null, null, null, "Fixture 2"])).summary.fee, 100000);
    assert.equal((await call(1, [null, null, null, "", 50])).leads.length, 0);
    assert.equal((await call(1, [], true, ["2026-12-01", "2026-12-15"])).summary.fee, 272000);
    await db.exec("set local role authenticated");
    await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: people[0][0], session_id: people[0][0] })]);
    const tableFilter = { id: "", name: "", criteria: [{ id: "pipeline-stages", field: "stage", operator: "in", value: "Hot\nProspect" }], matchMode: "all", query: "", quickView: "All accessible leads" };
    const tablePage = (await db.query("select public.crm_lead_page($1::jsonb,'UTC',25) as result", [JSON.stringify(tableFilter)])).rows[0].result;
    await db.exec("reset role");
    assert.equal(tablePage.ids.length, 11, "the table includes Hot and Prospect leads even without an eligible analytics date or fee");
    const allCurrentLeads = await call(1, [], true, [null, null]);
    assert.equal(allCurrentLeads.summary.total, tablePage.ids.length, "analytics include every accessible Hot and Prospect lead regardless of date or invalid fee");
    assert.equal(allCurrentLeads.summary.invalidFeeCount, 1);
    assert.equal(allCurrentLeads.leads.find(lead => lead.name === "Fixture 12").fee, null);
    assert.equal(allCurrentLeads.summary.fee, organization.summary.fee + 999999, "invalid fees are excluded from fee totals");
    const tableStages = (await db.query("select distinct s.name from public.leads l join public.lead_stages s on s.id=l.stage_id where l.id = any($1::uuid[])", [tablePage.ids])).rows;
    assert.deepEqual(tableStages.map(row => row.name).sort(), ["Hot", "Prospect"]);
    await db.exec("set local role authenticated");
    const selectedOwners = `${people[3][0]},${people[4][0]},__unassigned`;
    const queryTable = async (count, cursor = null, owners = selectedOwners) => (await db.query(
      "select public.crm_lead_page($1::jsonb,'UTC',2,$2::timestamptz,$3::uuid,$4,$5,'','name',0,$6::jsonb) result",
      [JSON.stringify(tableFilter), cursor?.createdAt ?? null, cursor?.id ?? null, count, owners, JSON.stringify(cursor ?? {})],
    )).rows[0].result;
    assert.equal((await queryTable(true)).total, 6);
    const pagedIds = [];
    let cursor = null, page;
    do {
      page = await queryTable(false, cursor);
      pagedIds.push(...page.ids);
      cursor = page.nextCursor;
    } while (page.hasMore);
    assert.equal(pagedIds.length, 6);
    assert.equal(new Set(pagedIds).size, 6, "multi-owner cursors do not duplicate records");
    await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: people[4][0], session_id: people[4][0] })]);
    assert.equal((await queryTable(true)).total, 1, "selected owners cannot widen the caller's scope");
    await db.exec("reset role");
    assert.equal((await call(14)).summary.fee, 662000);
    await db.query("insert into public.user_permission_overrides(user_id,permission_key,allowed) values($1,'users.view',false)", [people[13][0]]);
    assert.equal((await call(14)).summary.fee, 563000, "an admin without users.view remains in their reporting scope");
    await assert.rejects(call(4, [], false), /Pipeline and lead access required/);
    await assert.rejects(call(12), /Invalid pipeline request/);
    await assert.rejects(call(1, [], true, ["2026-12-31", "2026-12-01"]), /Invalid pipeline request/);
    await assert.rejects(call(1, [], true, [null, "2026-12-31"]), /Invalid pipeline request/);
    await assert.rejects(call(1, [], true, ["2026-12-01", null]), /Invalid pipeline request/);
    await db.query(`insert into public.leads(name,phone,created_by,assignee_id,stage_id,closure_fee,expected_closure_date)
      select 'Page fixture ' || i, '777777' || lpad(i::text,4,'0'), $1, $2, $3, 1, '2026-12-15'::date
      from generate_series(1,55) i`, [people[0][0], people[3][0], stage("Hot")]);
    await db.exec("set local role authenticated");
    await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: people[0][0], session_id: people[0][0] })]);
    const filteredTable = { ...tableFilter, query: "Page fixture" };
    const pagedTable = async (count, after = null) => (await db.query(
      "select public.crm_lead_page($1::jsonb,'UTC',25,$2::timestamptz,$3::uuid,$4,$5,$6,'newest',0,$7::jsonb) result",
      [JSON.stringify(filteredTable), after?.createdAt ?? null, after?.id ?? null, count, selectedOwners, stage("Hot"), JSON.stringify(after ?? {})],
    )).rows[0].result;
    assert.equal((await pagedTable(true)).total, 55, "total counts all matching pages, not only the first 25");
    const firstTablePage = await pagedTable(false);
    const secondTablePage = await pagedTable(false, firstTablePage.nextCursor);
    const thirdTablePage = await pagedTable(false, secondTablePage.nextCursor);
    assert.deepEqual([firstTablePage.ids.length, secondTablePage.ids.length, thirdTablePage.ids.length], [25, 25, 5]);
    assert.equal(new Set([...firstTablePage.ids, ...secondTablePage.ids, ...thirdTablePage.ids]).size, 55);
    await db.exec("reset role");
    const first = await call(1);
    const second = await call(1, [null, null, null, "", 50]);
    assert.equal(first.summary.total, 64);
    assert.equal(first.summary.fee, 662055);
    assert.equal(first.leads.length, 50);
    assert.equal(first.hasMore, true);
    assert.equal(second.leads.length, 14);
    assert.equal(second.hasMore, false);
    assert.equal(new Set([...first.leads, ...second.leads].map(lead => lead.id)).size, 64);
    for (const [index, date] of ["2026-12-01", "2026-11-25", null, null, null, null].entries()) {
      await db.query(`insert into public.leads(name,phone,created_by,assignee_id,stage_id,closure_fee,expected_closure_date)
        values($1,$2,$3,$4,$5,0,$6)`, [`All dates fixture ${index}`, `666666${String(index).padStart(4, "0")}`, people[0][0], people[3][0], stage("Hot"), date]);
    }
    const allDateArgs = [null, people[2][0], null, "All dates fixture"];
    const allDates = await call(1, allDateArgs, true, [null, null]);
    assert.equal(allDates.summary.total, 6);
    assert.equal(allDates.summary.hotCount, 6);
    assert.equal(allDates.leads.filter(lead => lead.date === null).length, 4);
    assert.equal((await call(1, allDateArgs)).summary.total, 1);
    const counselorArgs = [null, null, null, "All dates fixture"];
    assert.equal((await call(4, counselorArgs, true, [null, null])).summary.total, 6);
    assert.equal((await call(10, counselorArgs, true, [null, null])).summary.total, 0);

    await db.query("update public.profiles set full_name=$1 where id = any($2::uuid[])", ["Same Manager", [people[1][0], people[7][0]]]);
    await db.query("update public.profiles set full_name=$1 where id = any($2::uuid[])", ["Same Team", [people[2][0], people[8][0]]]);
    await db.query("update public.profiles set full_name=case when id=$1 then ' Same Counselor ' else 'same counselor' end where id = any($2::uuid[])", [people[3][0], [people[3][0], people[9][0]]]);
    const beforeDeletion = await call(1);
    await db.query("update public.profiles set status='inactive', deleted_at=now() where id=$1", [people[4][0]]);
    const grouped = await call(1);
    assert.equal(grouped.summary.total, beforeDeletion.summary.total, "deleted users' leads remain in overall totals");
    assert.equal(grouped.summary.fee, beforeDeletion.summary.fee);
    assert.equal(grouped.summary.otherCount, beforeDeletion.summary.otherCount + 1);
    assert.ok(!grouped.options.some(option => option.id === people[4][0]));
    assert.ok(!grouped.breakdown.some(row => row.id === people[4][0]));
    assert.ok((await call(1, [null, null, null, "Fixture 2"])).leads.some(lead => lead.owner === "Deleted user"));
    for (const [kind, id] of [["manager", people[1][0]], ["team", people[2][0]], ["counselor", people[3][0]]]) {
      assert.equal(grouped.breakdown.filter(row => row.kind === kind && row.id === id).length, 1);
    }
    const counselorGroup = grouped.breakdown.find(row => row.kind === "counselor" && row.id === people[3][0]);
    assert.equal(counselorGroup.name, "Same Counselor");
    assert.equal(counselorGroup.total, 59);
    assert.equal((await call(1, [null, null, people[3][0]])).summary.total, 59);
    assert.equal((await call(1, [people[1][0]])).summary.total, 64);
    assert.equal((await call(1, [null, people[2][0]])).summary.total, 61);
    assert.equal((await call(1, [null, people[2][0], people[3][0]])).summary.total, 59);
    assert.equal((await call(1, [null, people[8][0]])).summary.total, 0, "non-representative IDs do not widen filters");
    const restricted = await call(2);
    assert.equal(restricted.breakdown.find(row => row.kind === "counselor" && row.id === people[3][0]).total, 58);
    for (let i = 0; i < 6; i++) {
      await db.query(`insert into public.leads(name,phone,created_by,assignee_id,stage_id,closure_fee)
        values($1,$2,$3,$4,$5,0)`,
      [`Owner reconciliation ${i}`, `555555${String(i).padStart(4, "0")}`, people[0][0], people[i === 5 ? 3 : 2][0], stage("Hot")]);
    }
    const reconciled = await call(1, [null, people[2][0], null, "Owner reconciliation"], true, [null, null]);
    assert.equal(reconciled.summary.total, 6);
    assert.equal(reconciled.breakdown.find(row => row.kind === "manager" && row.id === people[1][0]).total, 6);
    assert.equal(reconciled.breakdown.find(row => row.kind === "team" && row.id === people[2][0]).total, 6);
    const directOwners = reconciled.breakdown.filter(row => row.kind === "counselor");
    assert.equal(directOwners.find(row => row.id === people[2][0]).total, 5);
    assert.equal(directOwners.find(row => row.id === people[3][0]).total, 1);
    assert.equal(directOwners.reduce((sum, row) => sum + row.total, 0), 6);
    const ownerDrilldown = await call(1, [null, people[2][0], people[2][0], "Owner reconciliation"], true, [null, null]);
    assert.equal(ownerDrilldown.summary.total, 5);
    assert.equal(ownerDrilldown.breakdown.filter(row => row.kind === "counselor").reduce((sum, row) => sum + row.total, 0), 5);
  } finally { await db.exec("rollback"); }
});

test("new-lead lookup returns out-of-bucket owner names without exposing lead details", async () => {
  await db.transaction(async tx => {
    await tx.exec("savepoint duplicate_owner_fixture");
    const email = "outside-lookup@example.test";
    await tx.query(`insert into public.leads(name,phone,email,created_by,assignee_id)
      values('Private fixture','7070707099',$1,$2,$2)`, [email, outsider]);
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: owner, session_id: sessions[owner] })]);
    for (const [phone, address, field] of [["7070707099", "", "phone"], ["", email, "email"]]) {
      const { rows } = await tx.query("select * from public.find_live_lead_duplicates($1,$2,'')", [phone, address]);
      assert.equal(rows.length, 1);
      assert.deepEqual(rows[0], { match_field: field, lead_id: null, lead_name: null, assignee: "counselor", in_bucket: false });
    }
    await tx.exec("reset role");
    await tx.exec("rollback to savepoint duplicate_owner_fixture");
  });
});

test("team leads can enable only matching out-of-bucket DMHCA Sales leads without running stage assignment", async () => {
  await db.transaction(async tx => {
    await tx.exec("savepoint enable_fixture");
    const sales = "11000000-0000-4000-8000-000000000090";
    await tx.query("insert into auth.users(id,email) values($1,'sales@example.test')", [sales]);
    await tx.query("insert into public.profiles(id,full_name,email,role) values($1,'DMHCA Sales','sales@example.test','counselor')", [sales]);
    await tx.query("update public.crm_settings set value = value || '{\"duplicateFields\":\"phone_email\"}'::jsonb where setting_key='lead_configuration'");
    const stages = (await tx.query("select id,name from public.lead_stages where name in ('Fresh','Cold','Junk')")).rows;
    const stage = name => stages.find(row => row.name === name).id;
    await tx.query("update public.lead_assignment_automations set enabled=true,strategy='round_robin',owner_ids=array[$1::uuid,$2::uuid],next_owner_index=0 where rule_key in ('cold','junk')", [sales, outsider]);
    const lead = (await tx.query(`insert into public.leads(name,phone,email,stage_id,assignee_id,created_by)
      values('Enable fixture','7070707070','enable-fixture@example.test',$1,$2,$2) returning id`, [stage("Fresh"), sales])).rows[0].id;
    const call = async (actor, sql, args, verified = true) => {
      await tx.exec("savepoint enable_call");
      try {
        await tx.exec("set local role authenticated");
        await tx.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: actor, session_id: verified ? sessions[actor] : "21000000-0000-4000-8000-000000000099" })]);
        const result = await tx.query(sql, args);
        await tx.exec("reset role");
        await tx.exec("release savepoint enable_call");
        return result;
      } catch (error) {
        await tx.exec("rollback to savepoint enable_call");
        await tx.exec("release savepoint enable_call");
        throw error;
      }
    };
    const lookup = "select * from public.find_live_lead_duplicates('', $1, '')";
    const enable = "select public.enable_sales_lead($1,$2,'',$3) as id";
    const email = "enable-fixture@example.test";
    const match = (await call(owner, lookup, [email])).rows[0];
    assert.equal(match.lead_id, lead);
    assert.equal(match.lead_name, null);
    assert.equal(match.in_bucket, false);
    assert.equal((await call(outsider, lookup, [email])).rows[0].lead_id, null);
    await assert.rejects(call(outsider, enable, [lead, stage("Cold"), email]), /team lead/);
    await assert.rejects(call(owner, enable, [lead, stage("Cold"), email], false), /team lead/);
    await assert.rejects(call(owner, enable, [lead, stage("Cold"), "other@example.test"]), /no longer matches/);
    await assert.rejects(call(owner, enable, [hidden, stage("Cold"), email]), /no longer available/);
    await assert.rejects(call(owner, enable, [lead, "00000000-0000-4000-8000-000000000000", email]), /active CRM stage/);
    await tx.query("select set_config('request.jwt.claims','{}',true)");
    await tx.query("update public.leads set is_archived=true where id=$1", [lead]);
    assert.equal((await call(owner, lookup, [email])).rows[0].lead_id, null);
    await assert.rejects(call(owner, enable, [lead, stage("Cold"), email]), /no longer available/);
    await tx.query("select set_config('request.jwt.claims','{}',true)");
    await tx.query("update public.leads set is_archived=false where id=$1", [lead]);
    assert.equal((await call(owner, enable, [lead, stage("Cold"), email])).rows[0].id, lead);
    const saved = (await tx.query("select assignee_id,stage_id,modified_by from public.leads where id=$1", [lead])).rows[0];
    assert.deepEqual(saved, { assignee_id: owner, stage_id: stage("Cold"), modified_by: owner });
    assert.equal((await tx.query("select count(*)::int as count from public.lead_enable_operations")).rows[0].count, 0);
    assert.equal((await tx.query("select count(*)::int as count from public.pending_lead_stage_assignments where lead_id=$1", [lead])).rows[0].count, 0);
    assert.equal((await tx.query("select next_owner_index from public.lead_assignment_automations where rule_key='cold'")).rows[0].next_owner_index, 0);
    await assert.rejects(call(owner, enable, [lead, stage("Cold"), email]), /no longer available/);
    await call(owner, "update public.leads set stage_id=$1 where id=$2", [stage("Junk"), lead]);
    assert.equal((await tx.query("select assignee_id from public.leads where id=$1", [lead])).rows[0].assignee_id, sales);
    await tx.query("select set_config('request.jwt.claims','{}',true)");
    const sameStage = (await tx.query(`insert into public.leads(name,phone,email,stage_id,assignee_id,created_by)
      values('Same stage fixture','7070707071','same-stage@example.test',$1,$2,$2) returning id`, [stage("Cold"), sales])).rows[0].id;
    assert.equal((await tx.query("select next_owner_index from public.lead_assignment_automations where rule_key='cold'")).rows[0].next_owner_index, 1);
    await call(owner, enable, [sameStage, stage("Cold"), "same-stage@example.test"]);
    assert.equal((await tx.query("select assignee_id from public.leads where id=$1", [sameStage])).rows[0].assignee_id, owner);
    assert.equal((await tx.query("select next_owner_index from public.lead_assignment_automations where rule_key='cold'")).rows[0].next_owner_index, 1);
    await tx.exec("rollback to savepoint enable_fixture");
  });
});

test("latest-note column migration preserves saved layout order, defaults and other views without duplicate columns", async () => {
  const sql = readFileSync(join(__dirname, "..", "supabase", "migrations", "202611160005_latest_note_column.sql"), "utf8")
    .replace(/^begin;\s*/i, "").replace(/\s*commit;\s*$/i, "");
  await db.exec("begin");
  try {
    for (const [userId, view, columns] of [
      [owner, "leads", ["phone", "name"]],
      [outsider, "leads", []],
      [admin, "leads", ["name", "latestNote"]],
      [owner, "pipeline", ["stage"]],
    ]) await db.query(`insert into public.user_columns(user_id,view_name,columns_json) values($1,$2,$3::jsonb)
      on conflict (user_id,view_name) do update set columns_json=excluded.columns_json`, [userId, view, JSON.stringify(columns)]);
    await db.exec(sql);
    await db.exec(sql);
    const rows = (await db.query("select user_id,view_name,columns_json from public.user_columns")).rows;
    const columns = (userId, view = "leads") => rows.find(row => row.user_id === userId && row.view_name === view).columns_json;
    assert.deepEqual(columns(owner), ["phone", "name", "latestNote"]);
    assert.deepEqual(columns(outsider), []);
    assert.deepEqual(columns(admin), ["name", "latestNote"]);
    assert.deepEqual(columns(owner, "pipeline"), ["stage"]);
  } finally { await db.exec("rollback"); }
});

test("database writes combine country codes and preserve explicit international phone numbers", async () => {
  for (const [phone, code, expected] of [
    ["9123456789", "India (+91)", "+919123456789"],
    ["98765 43210", "India (+91)", "+919876543210"],
    ["919876543210", "India (+91)", "+919876543210"],
    ["+63 4567893834", "India (+91)", "+634567893834"],
    ["+44 (20) 1234-5678", null, "+442012345678"],
    ["5551234567", "United States (+1)", "+15551234567"],
    ["2345678924", "+91", "+912345678924"],
    ["912345678925", "+91", "+912345678925"],
    ["2345678926", "91", "+912345678926"],
    ["912345678927", "91", "+912345678927"],
    ["9876543210", null, "+9876543210"],
    ["880987650001", null, "+880987650001"],
  ]) {
    await db.transaction(async tx => {
      await tx.exec("savepoint phone_case");
      const { rows: [row] } = await tx.query(
        `insert into public.leads(name, phone, country_code, normalized_phone, created_by)
         values('Combined phone test', $1, $2, 'stale', $3) returning id, phone, normalized_phone`,
        [phone, code, owner]);
      assert.equal(row.phone, expected);
      assert.equal(row.normalized_phone, expected.replace(/\D/g, ""));
      await tx.query("update public.leads set phone=$1 where id=$2", [expected, row.id]);
      const { rows: [updated] } = await tx.query("select phone,normalized_phone from public.leads where id=$1", [row.id]);
      assert.equal(updated.phone, expected);
      assert.equal(updated.normalized_phone, expected.replace(/\D/g, ""));
      await tx.exec("rollback to savepoint phone_case");
    });
  }
});

test("phone migration backfills legacy leads without changing edit or follow-up metadata and repairs saved columns", async () => {
  await db.transaction(async tx => {
    await tx.exec("savepoint phone_migration");
    await tx.exec("drop trigger a_combine_lead_phone on public.leads");
    const { rows: [legacy] } = await tx.query(
      `insert into public.leads(name,phone,country_code,normalized_phone,created_by,next_followup_at)
       values('Legacy phone','9123456789','India (+91)','9123456789',$1,'2020-01-01')
       returning *`, [owner]);
    const { rows: [report] } = await tx.query(
      `insert into public.saved_reports(user_id,name,filter_json,columns_json)
       values($1,'Legacy columns','{}','["name","countryCode","phone","email"]') returning id`, [owner]);
    const migration = readFileSync(join(__dirname, "..", "supabase", "migrations", "202610300002_combined_lead_phone.sql"), "utf8")
      .replace(/^\s*begin;\s*/i, "").replace(/\s*commit;\s*$/i, "")
      .replaceAll("create function public.", "create or replace function public.");
    await tx.exec(migration);
    const { rows: [updated] } = await tx.query("select * from public.leads where id=$1", [legacy.id]);
    assert.equal(updated.phone, "+919123456789");
    assert.equal(updated.normalized_phone, "919123456789");
    for (const key of ["phone", "normalized_phone"]) { delete legacy[key]; delete updated[key]; }
    assert.deepEqual(updated, legacy);
    const { rows: [saved] } = await tx.query("select columns_json from public.saved_reports where id=$1", [report.id]);
    assert.deepEqual(saved.columns_json, ["name", "phone", "email"]);
    await tx.exec("rollback to savepoint phone_migration");
  });
});

const queryFilter = criteria => ({ id: "", name: "", criteria, matchMode: "all", query: "", quickView: "All accessible leads" });
async function leadPage(actor, filter = queryFilter([]), options = {}) {
  return asUser(actor, async tx => (await tx.query(`select public.crm_lead_page(
    $1::jsonb,$2,$3,$4::timestamptz,$5::uuid,$6,$7,$8,$9,$10,$11::jsonb) result`, [
    JSON.stringify(filter), options.timezone ?? "UTC", options.size ?? 50, options.cursor?.createdAt ?? null, options.cursor?.id ?? null,
    options.countOnly ?? false, options.owner ?? "", options.stage ?? "", options.sort ?? "newest", options.offset ?? 0,JSON.stringify(options.cursor ?? {}),
  ])).rows[0].result, options.verified ?? true);
}

test("read-only modifier filters resolve outside editors without exposing other buckets", async () => {
  await db.transaction(async tx => {
    await tx.exec("savepoint modifier_fixture");
    const manager = "11000000-0000-4000-8000-000000000091";
    const editor = "11000000-0000-4000-8000-000000000092";
    const hiddenEditor = "11000000-0000-4000-8000-000000000093";
    const child = "11000000-0000-4000-8000-000000000094";
    const inactiveEditor = "11000000-0000-4000-8000-000000000095";
    const deletedEditor = "11000000-0000-4000-8000-000000000096";
    const managerSession = "21000000-0000-4000-8000-000000000091";
    for (const [id, name, role] of [[manager, "Manager", "manager"], [editor, "Outside Editor", "counselor"], [hiddenEditor, "Hidden Editor", "counselor"], [child, "Team subordinate", "counselor"], [inactiveEditor, "Inactive Editor", "counselor"], [deletedEditor, "Deleted Editor", "counselor"]]) {
      await tx.query("insert into auth.users(id,email) values($1,$2)", [id, `${id}@example.test`]);
      await tx.query("insert into public.profiles(id,full_name,email,role) values($1,$2,$3,$4)", [id, name, `${id}@example.test`, role]);
    }
    await tx.query("update public.profiles set status='inactive' where id=$1", [inactiveEditor]);
    await tx.query("update public.profiles set deleted_at=now() where id=$1", [deletedEditor]);
    await tx.query("update public.profiles set reporting_to=$1 where id=$2", [owner, child]);
    await tx.query("insert into public.login_sessions(session_id,user_id,email) values($1,$2,$3)", [managerSession, manager, `${manager}@example.test`]);
    const ids = [];
    for (const [assignee, modifier, archived] of [
      [outsider, editor, false], [owner, editor, false], [child, editor, false],
      [manager, editor, false], [admin, hiddenEditor, false], [outsider, hiddenEditor, true],
      [outsider, inactiveEditor, false], [outsider, deletedEditor, false],
    ]) {
      const { rows } = await tx.query(`insert into public.leads(name,phone,created_by,assignee_id,modified_by,is_archived)
        values('Modifier fixture','+917111111111',$1,$1,$2,$3) returning id`, [assignee, modifier, archived]);
      ids.push(rows[0].id);
    }

    const privilegedReads = [];
    const adminClient = { from(table) {
      assert.equal(table, "profiles");
      let selectedIds, after = "", limit = 1000;
      const chain = { select: () => chain, in(_column, values) { selectedIds = values; return chain; },
        order: () => chain, limit(value) { limit = value; return chain; }, gt(_key, value) { after = value; return chain; },
        async returns() {
          if (selectedIds) privilegedReads.push(...selectedIds);
          await tx.exec("reset role");
          try { return { data: selectedIds
            ? (await tx.query("select id,full_name,status,deleted_at::text from public.profiles where id=any($1::uuid[])", [selectedIds])).rows
            : (await tx.query("select id,full_name from public.profiles where ($1 = '' or id > nullif($1,'')::uuid) order by id limit $2", [after, limit])).rows,
          error: null }; }
          finally { await tx.exec("set local role authenticated"); }
        } };
      return chain;
    } };
    let currentActor;
    const client = {
      auth: { getUser: async () => ({ data: { user: { id: currentActor } }, error: null }) },
      async rpc(name, args) {
        assert.equal(name, "crm_lead_page");
        const { rows } = await tx.query(`select public.crm_lead_page($1::jsonb,$2,$3,$4::timestamptz,$5::uuid,$6,$7,$8,$9,$10,$11::jsonb) result`, [
          JSON.stringify(args.filter_json), args.timezone_name, args.page_size, args.after_created, args.after_id,
          args.count_only, args.owner_filter, args.stage_filter, args.sort_key, args.page_offset, JSON.stringify(args.sort_cursor),
        ]);
        return { data: rows[0].result, error: null };
      },
      from(table) {
        assert.equal(table, "leads");
        let selectedIds, selectedModifiers, assignee, after = "", limit = 1000, requireModifier = false, countOnly = false;
        const chain = {
          select(_columns, options) { countOnly = Boolean(options?.head); return chain; },
          eq(key, value) { if (key === "assignee_id") assignee = value; return chain; }, order: () => chain,
          in(key, values) { if (key === "modified_by") selectedModifiers = values; else selectedIds = values; return chain; },
          is(key, value) { if (key === "modified_by" && value === null) selectedModifiers = null; return chain; },
          not() { requireModifier = true; return chain; },
          gt(_key, value) { after = value; return chain; },
          limit(value, options) { if (!options?.referencedTable) limit = value; return chain; },
          async returns() {
            const params = [];
            let where = "not is_archived";
            if (selectedIds) { params.push(selectedIds); where += ` and id=any($${params.length}::uuid[])`; }
            if (assignee) { params.push(assignee); where += ` and assignee_id=$${params.length}::uuid`; }
            if (after) { params.push(after); where += ` and id > $${params.length}::uuid`; }
            if (requireModifier) where += " and modified_by is not null";
            params.push(limit);
            const { rows } = await tx.query(`select id,modified_by,created_at::text,name,next_followup_at::text
              from public.leads where ${where} order by id limit $${params.length}`, params);
            return { data: rows.map(row => ({ ...row, modifier: null })), error: null };
          },
          async then(resolve, reject) {
            try {
              assert.ok(countOnly);
              const params = [];
              let where = "not is_archived";
              if (assignee) { params.push(assignee); where += ` and assignee_id=$${params.length}::uuid`; }
              if (selectedModifiers === null) where += " and modified_by is null";
              else { params.push(selectedModifiers); where += ` and modified_by=any($${params.length}::uuid[])`; }
              const { rows } = await tx.query(`select count(*)::int as count from public.leads where ${where}`, params);
              resolve({ count: rows[0].count, error: null });
            } catch (error) { reject(error); }
          },
        };
        return chain;
      },
    };
    const load = (file, dependencies) => {
      const exports = {};
      const output = ts.transpileModule(readFileSync(join(__dirname, "..", file), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
      }).outputText;
      new Function("exports", "require", output)(exports, name => dependencies[name]);
      return exports;
    };
    const dbError = error => { if (error) throw error; };
    class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
    const modifiers = load("src\\lib\\server\\lead-modifiers.ts", {
      "@/lib/live-leads": { dbError }, "@/lib/lead-filters": filterExports,
      "@/lib/supabase/server": { getSupabaseAdminClient: () => adminClient },
    });
    const query = load("src\\lib\\server\\lead-query.ts", {
      "@/lib/live-leads": { dbError }, "@/lib/server/auth": { HttpError },
      "@/lib/server/lead-modifiers": modifiers, "@/lib/lead-filters": filterExports,
      "@/lib/crm-data": { LEAD_SELECT: "id", mapLead: row => ({ ...row, modifiedBy: "" }) },
    });
    const filter = queryFilter([{ id: "editor", field: "modifiedBy", operator: "is", value: "Outside Editor" }]);
    for (const [actor, session, expected] of [[outsider, sessions[outsider], [ids[0]]], [owner, sessions[owner], [ids[1], ids[2]]], [manager, managerSession, [ids[3]]]]) {
      currentActor = actor;
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: actor, session_id: session })]);
      privilegedReads.length = 0;
      const names = await modifiers.fetchLeadModifiers(client);
      assert.ok(names.some(row => row.modifier_id === editor && row.active));
      if (actor === outsider) {
        assert.ok(names.some(row => row.modifier_id === inactiveEditor && !row.active));
        assert.ok(names.some(row => row.modifier_id === deletedEditor && !row.active));
      }
      assert.ok(!privilegedReads.includes(hiddenEditor));
      const params = query.queryParameters(new URLSearchParams());
      const page = await query.fetchLeadPage(client, { ...params, filter }, 50);
      const visible = (await tx.query("select id,assignee_id from public.leads where id=any($1::uuid[]) and not is_archived", [expected])).rows;
      assert.equal(visible.length, expected.length, `${actor}: ${JSON.stringify(visible)}`);
      assert.deepEqual(page.leads.map(row => row.id).sort(), [...expected].sort(), `${actor}: ${JSON.stringify(visible)}`);
      assert.ok(page.leads.every(row => row.modifiedBy === "Outside Editor"));
      assert.equal((await query.fetchLeadPage(client, { ...params, filter, countOnly: true })).total, expected.length);
      assert.equal((await query.fetchLeadPage(client, {
        ...params, filter: { ...filter, quickView: "My Leads" }, countOnly: true,
      })).total, 1);
      const hiddenFilter = queryFilter([{ id: "editor", field: "modifiedBy", operator: "is", value: "Hidden Editor" }]);
      assert.equal((await query.fetchLeadPage(client, { ...params, filter: hiddenFilter, countOnly: true })).total, 0);
      if (actor === outsider) {
        const inactiveFilter = queryFilter([{ id: "editor", field: "modifiedBy", operator: "is", value: "Inactive Editor" }]);
        const inactivePage = await query.fetchLeadPage(client, { ...params, filter: inactiveFilter }, 50);
        assert.deepEqual(inactivePage.leads.map(row => row.id), [ids[6]]);
        assert.equal(inactivePage.leads[0].modifiedBy, "Inactive Editor");
      }
      await tx.exec("reset role");
    }
    await tx.exec("rollback to savepoint modifier_fixture");
  });
});

test("database lead filters match existing text, choice, date and untouched semantics", async () => {
  const stage = (await db.query("select id,name from public.lead_stages order by sort_order limit 1")).rows[0];
  const raw = [];
  for (let index = 0; index < 8; index++) {
    const record = `41000000-0000-4000-8000-${String(index + 1).padStart(12,"0")}`;
    const values = {
      id: record, name: index % 2 ? " Beta O'Brien_% " : "Alpha",
      phone: index % 2 ? "+91 (987) 654-3210" : "123 456 7890",
      country: index % 2 ? " India " : "", course: index % 2 ? "Medicine" : "Nursing",
      source: index % 2 ? "Website" : "manual", stage: stage.name, stageId: stage.id,
      assignee: "team_lead", assigneeId: owner, modifiedBy: "",
      email: index % 2 ? "ALPHA@example.test" : "", countryCode: "", category: "", qualification: "",
      createdAt: `2026-10-${String(index+1).padStart(2,"0")}T23:30:00.000Z`,
      modifiedAt: `2026-10-${String(index+1).padStart(2,"0")}T23:30:00.000Z`,
      followUpAt: index % 2 ? "2026-10-15T23:30:00.000Z" : undefined,
      lastVisitAt: index % 2 ? "2026-10-12T23:30:00.000Z" : undefined,
      hasBeenEdited: index % 3 === 0, editedAt: index === 6 ? null : index === 3 ? [] : index % 3 === 0 ? ["2026-10-10T23:30:00.000Z"] : [],
    };
    raw.push(values);
    await db.query(`insert into public.leads(id,name,phone,normalized_phone,created_by,assignee_id,country,course,source,stage_id,
      email,created_at,modified_at,next_followup_at,last_visit_at,has_been_edited,edited_at)
      values($1,$2,$3,$3,$4,$4,$5,$6,$7,$8,$9,$10,$10,$11,$12,$13,$14)`,
    [record,values.name,values.phone,owner,values.country,values.course,values.source,stage.id,
      values.email,values.createdAt,values.followUpAt ?? null,values.lastVisitAt ?? null,values.hasBeenEdited,values.editedAt]);
  }
  const fixtures = [
    ...["is","is_not","contains","not_contains","begins_with","ends_with","is_empty","is_not_empty"].map(operator => ({ field: "name",operator,value: operator === "ends_with" ? "a" : "alpha" })),
    { field: "name",operator: "contains",value: "O'Brien_%" },
    { field: "name",operator: "contains",value: "'; select pg_sleep(10); --" },
    ...["is","is_not","in","not_in","is_empty","is_not_empty"].map(operator => ({ field: "country",operator,value: "India\nCanada" })),
    { field: "phone",operator: "contains",value: "987-654" },
    ...["is","is_not","before","after","on_or_before","on_or_after","between","not_between","is_empty","is_not_empty"].map(operator => ({ field: "createdAt",operator,value: "2026-10-04",secondValue: "2026-10-06" })),
    ...["is","is_not","is_empty","is_not_empty"].map(operator => ({ field: "lastVisitAt",operator,value: "2026-10-12" })),
    ...["is_true","is_false","before","after","is","between","custom_date"].map(operator => ({ field: "untouched",operator,value: "2026-10-10",secondValue: operator === "between" ? "2026-10-12" : undefined })),
  ];
  for (const fixture of fixtures) {
    const criterion = { id: "test",...fixture };
    const filter = queryFilter([criterion]);
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const actual = (await leadPage(owner,filter,{ timezone })).ids.filter(id => raw.some(row => row.id === id)).sort();
    const expected = filterExports.filterLeads(raw,filter,new Date(),{ currentUserId: owner }).map(row => row.id).sort();
    assert.deepEqual(actual,expected,`${fixture.field} ${fixture.operator}`);
  }
});

test("indexed search preserves literal, phrase, reference and timestamp matches under caller visibility", async () => {
  const stage = (await db.query("select id,name from public.lead_stages order by sort_order limit 1")).rows[0];
  await db.query(`insert into public.leads(name,phone,created_by,assignee_id,modified_by,stage_id,source,
    created_at,modified_at,next_followup_at,last_visit_at,expected_closure_date,billing_address,custom_fields)
    values($1,'+91 7891234567',$2,$2,$3,$4,'PhraseBoundary',
      '2026-03-04 12:34:56.1234+00','2026-03-04 12:34:56.1234+00',
      '2027-04-05 00:00:00+00','2026-05-06 07:08:09.199999+00','2027-12-01',
      'Literal_% back\\slash','{"test":"SearchCustomValue"}')`,
  ["Search O'Brien_% back\\slash", owner, outsider, stage.id]);
  const searches = [
    "Search O'Brien_%", "O'Brien_%", "back\\slash", "Literal_%", "SearchCustomValue",
    `PhraseBoundary ${stage.name} team_lead`, "team_lead", "counselor",
    "2026", "03-04", "12:34:56.1234+00", "56.1234+00", "199999", "00+00",
    "2027-12-01", "Search O'Brien_% back\\slash +917891234567",
    "789-123-4567", "'; select pg_sleep(10); --", "NoSuchSearchValue",
  ];
  for (const actor of [owner, outsider, admin]) {
    for (const search of searches) {
      await asUser(actor, async tx => {
        const predicate = (await tx.query("select public.crm_lead_predicate($1,'UTC') as predicate",
          [JSON.stringify({ ...queryFilter([]), query: search })])).rows[0].predicate;
        const expected = (await tx.query(`select l.id from public.leads l
          left join public.lead_stages s on s.id=l.stage_id left join public.profiles a on a.id=l.assignee_id
          left join public.profiles m on m.id=l.modified_by where ${predicate} order by l.id`)).rows.map(row => row.id);
        const actual = (await tx.query("select public.crm_lead_page($1) as result",
          [JSON.stringify({ ...queryFilter([]), query: search })])).rows[0].result.ids.sort();
        assert.deepEqual(actual, expected, `${actor}: ${search}`);
        const result = (await tx.query("select public.crm_lead_page($1,'UTC',50,null,null,true) as result",
          [JSON.stringify({ ...queryFilter([]), query: search })])).rows[0].result;
        assert.equal(result.total, expected.length, `count: ${search}`);
      });
    }
  }
  await asUser(owner, async tx => {
    await tx.exec("set local timezone='Asia/Kolkata'; set local datestyle='SQL, DMY'");
    const search = "04/03/2026";
    const predicate = (await tx.query("select public.crm_lead_predicate($1,'UTC') as predicate",
      [JSON.stringify({ ...queryFilter([]), query: search })])).rows[0].predicate;
    const expected = (await tx.query(`select l.id from public.leads l
      left join public.lead_stages s on s.id=l.stage_id left join public.profiles a on a.id=l.assignee_id
      left join public.profiles m on m.id=l.modified_by where ${predicate} order by l.id`)).rows.map(row => row.id);
    assert.ok(expected.length > 0);
    assert.deepEqual((await tx.query("select public.crm_lead_page($1) as result",
      [JSON.stringify({ ...queryFilter([]), query: search })])).rows[0].result.ids.sort(), expected);
  });
});

test("indexed search rejects unverified, denied and anonymous callers and excludes archived or hidden leads", async () => {
  assert.deepEqual((await leadPage(owner, { ...queryFilter([]), query: "Hidden" })).ids, []);
  await assert.rejects(() => leadPage(owner, { ...queryFilter([]), query: "Source" }, { verified: false }), /Lead access required/);
  await db.transaction(async tx => {
    await tx.query("insert into public.user_permission_overrides(user_id,permission_key,allowed) values($1,'leads.view',false)", [owner]);
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: owner, session_id: sessions[owner] })]);
    await assert.rejects(() => tx.query("select public.crm_lead_page('{}')"), /Lead access required/);
  });
  await db.transaction(async tx => {
    await tx.exec("set local role anon");
    await assert.rejects(() => tx.query("select public.crm_lead_page('{}')"), /permission denied/);
  });
  await asUser(owner, tx => assert.rejects(() => tx.query("select public.crm_lead_search_candidate('Source')"), /permission denied/));
  await db.query("insert into public.leads(name,phone,created_by,assignee_id,is_archived) values('ArchivedSearchMarker','7891234568',$1,$1,true)", [owner]);
  assert.deepEqual((await leadPage(admin, { ...queryFilter([]), query: "ArchivedSearchMarker" })).ids, []);
});

test("expected closure date persists through import and edits, filters as a date in every timezone", async () => {
  const imported = await asUser(owner, tx => tx.query("select public.import_live_leads($1::jsonb) as count", [JSON.stringify([{
    name: "Expected closure fixture", phone: "7181920123", normalized_phone: "7181920123",
    country_code: "India (+91)", email: "closure-fixture@example.test", normalized_email: "closure-fixture@example.test",
    assignee_id: owner, closure_fee: 1250, expected_closure_date: "2026-12-01", billing_address: "Saved address",
  }])]));
  assert.equal(imported.rows[0].count.imported, 1);
  const { rows: [row] } = await db.query("select id,expected_closure_date::text as date,closure_fee,billing_address from public.leads where name='Expected closure fixture'");
  assert.equal(row.date, "2026-12-01");
  assert.equal(Number(row.closure_fee), 1250);
  assert.equal(row.billing_address, "Saved address");
  for (const timezone of ["UTC", "Asia/Kolkata", "America/Los_Angeles"]) {
    for (const operator of ["is", "on_or_before", "on_or_after", "between", "custom_date"]) {
      const filter = queryFilter([{ id: "closure", field: "expectedClosureDate", operator, value: "2026-12-01", secondValue: "2026-12-01" }]);
      assert.ok((await leadPage(owner, filter, { timezone })).ids.includes(row.id), `${timezone} ${operator}`);
    }
    assert.ok(!(await leadPage(owner, queryFilter([{ id: "closure", field: "expectedClosureDate", operator: "before", value: "2026-12-01" }]), { timezone })).ids.includes(row.id));
  }
  await asUser(owner, tx => tx.query("update public.leads set expected_closure_date=null where id=$1", [row.id]));
  assert.ok((await leadPage(owner, queryFilter([{ id: "closure", field: "expectedClosureDate", operator: "is_empty", value: "" }]))).ids.includes(row.id));
});

test("lead import persists notes to the lead Notes timeline in the same transaction", async () => {
  await db.query("insert into public.user_permission_overrides(user_id,permission_key,allowed) values($1,'leads.edit',false)", [owner]);
  let imported;
  try {
    imported = await asUser(owner, tx => tx.query("select public.import_live_leads($1::jsonb) as count", [JSON.stringify([{
        name: "Imported note fixture", phone: "7181920124", normalized_phone: "7181920124",
        country_code: "India (+91)", email: "imported-note@example.test", normalized_email: "imported-note@example.test",
        assignee_id: owner, note: "x".repeat(10000),
      }])]));
  } finally {
    await db.query("delete from public.user_permission_overrides where user_id=$1 and permission_key='leads.edit'", [owner]);
  }
  assert.equal(imported.rows[0].count.imported, 1);
  const { rows: [note] } = await db.query(`
    select n.content, n.user_id
    from public.notes n join public.leads l on l.id=n.lead_id
    where l.name='Imported note fixture'
  `);
  assert.equal(note.content.length, 10000);
  assert.equal(note.user_id, owner);
  const oversizedNote = await asUser(owner, tx => tx.query("select public.import_live_leads($1::jsonb) as result", [JSON.stringify([{
    name: "Oversized imported note", phone: "7181920125", email: "oversized-note@example.test",
    assignee_id: owner, note: "x".repeat(10001),
  }])]));
  assert.deepEqual({ ...oversizedNote.rows[0].result }, { imported: 1, skipped: 0 });
  assert.equal((await db.query("select count(*)::integer as count from public.notes n join public.leads l on l.id=n.lead_id where l.email='oversized-note@example.test'")).rows[0].count, 0);
});

test("lead import skips invalid rows without rejecting valid rows in the batch", async () => {
  const result = await asUser(owner, tx => tx.query("select public.import_live_leads($1::jsonb) as result", [JSON.stringify([
    { name: "Valid in mixed import", phone: "7181920131", email: "valid-mixed@example.test", assignee_id: owner },
    { name: "Invalid assignee", phone: "7181920132", email: "invalid-assignee@example.test", assignee_id: "not-a-uuid" },
    { name: "Missing email", phone: "7181920133", email: "", assignee_id: owner },
  ])]));
  assert.deepEqual({ ...result.rows[0].result }, { imported: 1, skipped: 2 });
  assert.equal((await db.query("select count(*)::integer as count from public.leads where email='valid-mixed@example.test'")).rows[0].count, 1);
});

test("mixed import persists valid notes around an invalid note without losing the note column", async () => {
  const rows = [
    { name: "Note before invalid cell", phone: "7191920901", email: "note-cell-before@example.test", note: "Keep before" },
    { name: "Invalid note cell", phone: "7191920902", email: "note-cell-invalid@example.test", note: "x".repeat(10001) },
    { name: "Note after invalid cell", phone: "7191920903", email: "note-cell-after@example.test", note: "Keep after" },
    { name: "Missing contact with valid note", phone: "", email: "note-cell-no-phone@example.test", note: "Do not import" },
    { name: "Invalid email with valid note", phone: "7191920905", email: "invalid-email", note: "Do not import" },
  ].map(row => ({ ...row, assignee_id: owner, course: "Keep this course" }));
  const result = await asUser(owner, tx => tx.query("select public.import_live_leads($1::jsonb) as result", [JSON.stringify(rows)]));
  assert.deepEqual({ ...result.rows[0].result }, { imported: 3, skipped: 2 });
  const saved = (await db.query(`
    select l.email,l.course,n.content from public.leads l
    left join public.notes n on n.lead_id=l.id
    where l.email like 'note-cell-%@example.test' order by l.email
  `)).rows;
  assert.deepEqual(saved, [
    { email: "note-cell-after@example.test", course: "Keep this course", content: "Keep after" },
    { email: "note-cell-before@example.test", course: "Keep this course", content: "Keep before" },
    { email: "note-cell-invalid@example.test", course: "Keep this course", content: null },
  ]);
});

test("lead import accepts an international phone without a country code", async () => {
  const result = await asUser(owner, tx => tx.query("select public.import_live_leads($1::jsonb) as result", [JSON.stringify([{
    name: "Import without country code", phone: "+442012345678",
    email: "without-country-code@example.test", assignee_id: owner,
  }])]));
  assert.deepEqual({ ...result.rows[0].result }, { imported: 1, skipped: 0 });
  const { rows: [lead] } = await db.query("select phone,country_code,normalized_phone from public.leads where email='without-country-code@example.test'");
  assert.equal(lead.phone, "+442012345678");
  assert.equal(lead.country_code, null);
  assert.equal(lead.normalized_phone, "442012345678");
});

test("lead import accepts bare country codes and stores canonical international phone numbers", async () => {
  const rows = [
    { name: "Import with plus country code", phone: "2345678924", country_code: "+91", email: "plus-country-code@example.test", assignee_id: owner },
    { name: "Import with numeric country code", phone: "2345678925", country_code: "91", email: "numeric-country-code@example.test", assignee_id: owner },
    { name: "Import with full number and numeric country code", phone: "912345678926", country_code: "91", email: "full-number-country-code@example.test", assignee_id: owner },
    { name: "Import with full number only", phone: "912345678927", email: "without-country-code-full-number@example.test", assignee_id: owner },
  ];
  const result = await asUser(owner, tx => tx.query("select public.import_live_leads($1::jsonb) as result", [JSON.stringify(rows)]));
  assert.deepEqual({ ...result.rows[0].result }, { imported: 4, skipped: 0 });
  const { rows: leads } = await db.query("select phone,country_code,normalized_phone from public.leads where email = any($1) order by email", [[
    "plus-country-code@example.test", "numeric-country-code@example.test", "full-number-country-code@example.test", "without-country-code-full-number@example.test",
  ]]);
  assert.deepEqual(leads.map(lead => [lead.phone, lead.country_code, lead.normalized_phone]), [
    ["+912345678926", "91", "912345678926"],
    ["+912345678925", "91", "912345678925"],
    ["+912345678924", "+91", "912345678924"],
    ["+912345678927", null, "912345678927"],
  ]);
});

test("database import precheck and bulk insert accept batches above the former 1,000-row cap", async () => {
  const rows = Array.from({ length: 1001 }, (_, index) => ({
    name: `Bulk import ${index}`,
    phone: String(7000000000 + index),
    email: `bulk-import-${index}@example.test`,
    assignee_id: owner,
  }));
  const rollback = new Error("rollback bulk import test");
  await assert.rejects(asUser(owner, async tx => {
    const checked = await tx.query(
      "select public.find_live_lead_import_duplicates($1::jsonb) as duplicates", [JSON.stringify(rows)],
    );
    assert.deepEqual(Array.from(checked.rows[0].duplicates), []);
    const result = await tx.query(
      "select public.import_live_leads($1::jsonb) as result", [JSON.stringify(rows)],
    );
    assert.deepEqual({ ...result.rows[0].result }, { imported: 1001, skipped: 0 });
    throw rollback;
  }), error => error === rollback);
});

test("lead import skips existing and in-file duplicates by email or canonical phone", async () => {
  const rows = [
    { name: "Phone format original", phone: "+912345678982", country_code: "India (+91)", normalized_phone: "912345678982", email: "phone-original@example.test", normalized_email: "phone-original@example.test", assignee_id: owner },
    { name: "Phone format no plus", phone: "912345678982", country_code: "India (+91)", normalized_phone: "912345678982", email: "phone-no-plus@example.test", normalized_email: "phone-no-plus@example.test", assignee_id: owner },
    { name: "Phone format local", phone: "2345678982", country_code: "India (+91)", normalized_phone: "2345678982", email: "phone-local@example.test", normalized_email: "phone-local@example.test", assignee_id: owner },
    { name: "Email duplicate", phone: "9876543210", country_code: "India (+91)", normalized_phone: "919876543210", email: "phone-original@example.test", normalized_email: "phone-original@example.test", assignee_id: owner },
  ];
  const result = await asUser(owner, tx => tx.query("select public.import_live_leads($1::jsonb) as result", [JSON.stringify(rows)]));
  assert.deepEqual({ ...result.rows[0].result }, { imported: 1, skipped: 3 });
  const { rows: [lead] } = await db.query("select phone,normalized_phone,email,normalized_email from public.leads where name='Phone format original'");
  assert.equal(lead.phone, "+912345678982");
  assert.equal(lead.normalized_phone, "912345678982");
  assert.equal(lead.email, "phone-original@example.test");
  assert.equal(lead.normalized_email, "phone-original@example.test");
  for (const phone of ["+912345678982", "912345678982", "2345678982"]) {
    const policy = await asUser(owner, tx => tx.query("select public.check_live_lead_duplicates($1::jsonb) as policy", [JSON.stringify([{
      phone, country_code: "India (+91)", email: `unique-${phone.replace(/\D/g, "")}@example.test`,
    }])]));
    assert.equal(policy.rows[0].policy, "block", phone);
  }
  const precheck = await asUser(owner, tx => tx.query("select public.find_live_lead_import_duplicates($1::jsonb) as duplicates", [JSON.stringify([
    { phone: "2345678982", country_code: "India (+91)", email: "local-format@example.test" },
    { phone: "9876543210", country_code: "India (+91)", email: "phone-original@example.test" },
    { phone: "8887776665", country_code: "India (+91)", email: "new@example.test" },
    { phone: "+918887776665", country_code: "India (+91)", email: "repeated-phone@example.test" },
    { phone: "8887776666", country_code: "India (+91)", email: "NEW@example.test" },
  ])]));
  assert.deepEqual(Array.from(precheck.rows[0].duplicates), [0, 1, 3, 4]);
});

test("import duplicate checks can index legacy local-number matches", async () => {
  await db.transaction(async tx => {
    await tx.exec("set local enable_seqscan=off");
    const plan = await tx.query(`explain select id from public.leads l where
      l.normalized_phone = '9876543210' or l.normalized_email = 'unmatched@example.test'
      or (public.lead_country_calling_prefix(l.country_code) <> ''
        and '9876543210' = substring(l.normalized_phone from length(public.lead_country_calling_prefix(l.country_code)) + 1))`);
    assert.match(plan.rows.map(row => row["QUERY PLAN"]).join("\n"), /leads_import_local_phone_idx/);
    const batchPlan = await tx.query(`explain with candidates as materialized (
      select n::text as phone, n::text || '@example.test' as email, ''::text as country_code
      from generate_series(7000000000,7000000100) n
    )
    select c.phone from candidates c where not exists (
      select 1 from public.leads l
      where l.normalized_phone = c.phone or l.normalized_email = c.email
        or (coalesce(l.country_code,'') = '' and public.lead_country_calling_prefix(c.country_code) <> ''
          and l.normalized_phone = substring(c.phone from length(public.lead_country_calling_prefix(c.country_code)) + 1))
        or (coalesce(c.country_code,'') = '' and public.lead_country_calling_prefix(l.country_code) <> ''
          and c.phone = substring(l.normalized_phone from length(public.lead_country_calling_prefix(l.country_code)) + 1))
    )`);
    assert.match(batchPlan.rows.map(row => row["QUERY PLAN"]).join("\n"), /leads_import_local_phone_idx/);
  });
});

test("lead import accepts any non-empty email containing @ and rejects values without it", async () => {
  const rows = [
    { name: "Yahoo underscore address", phone: "8181920101", email: "schy_74@yahoo.com", assignee_id: owner },
    { name: "Unusual address", phone: "8181920102", email: "unusual @ format", assignee_id: owner },
  ];
  const result = await asUser(owner, tx => tx.query("select public.import_live_leads($1::jsonb) as result", [JSON.stringify(rows)]));
  assert.deepEqual({ ...result.rows[0].result }, { imported: 2, skipped: 0 });
  const saved = (await db.query("select email,normalized_email from public.leads where name in ('Yahoo underscore address','Unusual address') order by name")).rows;
  assert.deepEqual(saved, [
    { email: "unusual @ format", normalized_email: "unusual @ format" },
    { email: "schy_74@yahoo.com", normalized_email: "schy_74@yahoo.com" },
  ]);
  const invalidEmail = await asUser(owner, tx => tx.query("select public.import_live_leads($1::jsonb) as result", [JSON.stringify([
    { name: "Email without marker", phone: "8181920103", email: "no-email-marker", assignee_id: owner },
  ])]));
  assert.deepEqual({ ...invalidEmail.rows[0].result }, { imported: 0, skipped: 1 });
});

test("lead inserts and edits retain new picklist values independently of configuration saves", async () => {
  const { rows: [row] } = await db.query(`insert into public.leads(name,phone,normalized_phone,created_by,assignee_id,course,source,category,qualification)
    values('New choice fixture','7181920124','7181920124',$1,$1,'New Facebook course','Additional Facebook form','New category','New qualification') returning id`, [owner]);
  await asUser(owner, tx => tx.query("update public.leads set course='Later imported course' where id=$1", [row.id]));
  await db.query("insert into public.crm_settings(setting_key,value) values('lead_configuration','{}') on conflict(setting_key) do update set value=excluded.value");
  const observed = (await db.query("select value from public.crm_settings where setting_key='lead_observed_picklists'")).rows[0].value;
  assert.ok(observed.course.includes("New Facebook course"));
  assert.ok(observed.course.includes("Later imported course"));
  assert.ok(observed.source.includes("Additional Facebook form"));
  assert.ok(observed.category.includes("New category"));
  assert.ok(observed.qualification.includes("New qualification"));
  await asUser(owner, tx => tx.query("update public.leads set course=' later imported course ' where id=$1", [row.id]));
  const updated = (await db.query("select value from public.crm_settings where setting_key='lead_observed_picklists'")).rows[0].value;
  assert.equal(updated.course.filter(value => value.trim().toLowerCase() === "later imported course").length, 1);
});

test("speciality survives import and updates with indexed filters, search and scoped counts", async () => {
  const imported = await asUser(owner, tx => tx.query("select public.import_live_leads($1::jsonb) as count", [JSON.stringify([{
    name: "Speciality fixture", phone: "7181920181", normalized_phone: "7181920181", speciality: " Cardiology ",
    country_code: "India (+91)", email: "speciality-fixture@example.test", normalized_email: "speciality-fixture@example.test", assignee_id: owner,
  }])]));
  assert.equal(imported.rows[0].count.imported, 1);
  const row = (await db.query("select id,speciality from public.leads where name='Speciality fixture'")).rows[0];
  assert.equal(row.speciality, "Cardiology");
  for (const [operator, value] of [["is", " cardiology "], ["in", "Radiology\nCARDIOLOGY"], ["is_not", "Radiology"], ["not_in", "Radiology\nOncology"], ["contains", "cardio"], ["is_not_empty", ""]]) {
    const filter = queryFilter([{ id: "s", field: "speciality", operator, value }]);
    const page = await leadPage(owner, filter);
    assert.ok(page.ids.includes(row.id), operator);
    const count = await leadPage(owner, filter, { countOnly: true });
    assert.equal(count.total, page.ids.length, operator);
  }
  assert.ok(!(await leadPage(outsider, queryFilter([{ id: "s", field: "speciality", operator: "is", value: "Cardiology" }]))).ids.includes(row.id));
  await asUser(owner, tx => tx.query("update public.leads set speciality='Speciality Search_% marker' where id=$1", [row.id]));
  const observed = (await db.query("select value from public.crm_settings where setting_key='lead_observed_picklists'")).rows[0].value;
  assert.ok(observed.speciality.includes("Cardiology"));
  assert.ok(observed.speciality.includes("Speciality Search_% marker"));
  for (const query of ["Speciality Search_%", "Search_%", "marker", "Speciality Search_% marker"]) {
    assert.deepEqual((await leadPage(owner, { ...queryFilter([]), query })).ids, [row.id], query);
    assert.equal((await leadPage(owner, { ...queryFilter([]), query }, { countOnly: true })).total, 1);
    assert.deepEqual((await leadPage(outsider, { ...queryFilter([]), query })).ids, []);
  }
  await assert.rejects(asUser(owner, tx => tx.query("update public.leads set speciality=$1 where id=$2", ["x".repeat(201), row.id])), /check constraint/);
  await asUser(owner, tx => tx.query("update public.leads set speciality=null where id=$1", [row.id]));
  assert.ok((await leadPage(owner, queryFilter([{ id: "s", field: "speciality", operator: "is_empty", value: "" }]))).ids.includes(row.id));
  const indexes = (await db.query("select indexname,indexdef from pg_indexes where tablename='leads'")).rows;
  assert.ok(indexes.some(index => index.indexname === "leads_speciality_active_idx" && index.indexdef.includes("WHERE (NOT is_archived)")));
  assert.ok(indexes.some(index => index.indexname === "leads_speciality_search_idx" && index.indexdef.includes("gin")));
});

test("migration backfills previously unknown lead and source choices without editing lead history", async () => {
  await db.transaction(async tx => {
    await tx.exec("savepoint observed_backfill; drop trigger record_lead_picklists on public.leads; drop trigger record_source_picklists on public.lead_sources");
    const { rows: [original] } = await tx.query(`insert into public.leads(name,phone,normalized_phone,created_by,course,source)
      values('Legacy choice fixture','7181920126','7181920126',$1,'Previously unknown course','Previously unknown source') returning *`, [owner]);
    await tx.query("insert into public.lead_sources(name,api_key_hash) values('Previously configured source','test-hash')");
    const migration = readFileSync(join(__dirname, "..", "supabase", "migrations", "202611100004_expected_closure_and_picklists.sql"), "utf8");
    const backfill = migration.slice(migration.indexOf("with choices as ("), migration.indexOf("create or replace function public.import_live_leads"));
    await tx.exec(backfill);
    const observed = (await tx.query("select value from public.crm_settings where setting_key='lead_observed_picklists'")).rows[0].value;
    assert.ok(observed.course.includes("Previously unknown course"));
    assert.ok(observed.source.includes("Previously unknown source"));
    assert.ok(observed.source.includes("Previously configured source"));
    assert.deepEqual((await tx.query("select * from public.leads where id=$1", [original.id])).rows[0], original);
    await tx.exec("rollback to savepoint observed_backfill");
  });
});

test("Most Recent Visits uses exactly the four requested sources in database pages and counts", async () => {
  const included = ["Website", "DMHCA-Chatbot", "DMHCA-Contact form", "Website-IBMP"];
  const excluded = ["Website form", "Landing page", "Facebook", "Instagram", "Chatbot", "Website-Other"];
  for (const [index, sourceName] of [...included, ...excluded].entries()) {
    await db.query(`insert into public.leads(name,phone,normalized_phone,created_by,assignee_id,source,last_visit_at)
      values('Recent visits fixture',$1,$1,$2,$2,$3,'2026-11-10T09:00:00Z')`, [`71819202${String(index).padStart(2, "0")}`, owner, sourceName]);
  }
  const filter = queryFilter([
    { id: "name", field: "name", operator: "is", value: "Recent visits fixture" },
    { id: "visit", field: "lastVisitAt", operator: "is_not_empty", value: "" },
  ]);
  const page = await leadPage(owner, filter);
  assert.equal(page.ids.length, 4);
  assert.equal((await leadPage(owner, filter, { countOnly: true })).total, 4);
  const names = (await db.query("select source from public.leads where id=any($1::uuid[])", [page.ids])).rows.map(row => row.source).sort();
  assert.deepEqual(names, [...included].sort());
});

test("cursor pages have stable tie-breaking, bounded size and no duplicates after a new lead arrives", async () => {
  const ids = [];
  for (let index = 0; index < 61; index++) {
    const record = `42000000-0000-4000-8000-${String(index + 1).padStart(12,"0")}`;
    ids.push(record);
    await db.query(`insert into public.leads(id,name,phone,normalized_phone,created_by,assignee_id,created_at)
      values($1,'Cursor fixture','4567890123','4567890123',$2,$2,'2026-10-20T12:00:00Z')`,[record,owner]);
  }
  const filter = queryFilter([{ id: "name",field: "name",operator: "is",value: "Cursor fixture" }]);
  const first = await leadPage(owner,filter);
  assert.equal(first.ids.length,50);
  assert.equal(first.hasMore,true);
  await db.query(`insert into public.leads(name,phone,normalized_phone,created_by,assignee_id,created_at)
    values('Cursor fixture','4567890123','4567890123',$1,$1,'2026-10-21T12:00:00Z')`,[owner]);
  const second = await leadPage(owner,filter,{ cursor: first.nextCursor });
  assert.equal(second.ids.length,11);
  assert.equal(second.hasMore,false);
  assert.deepEqual([...first.ids,...second.ids].sort(),ids.sort());
  assert.equal((await leadPage(owner,filter,{ countOnly: true })).total,62);
  for (const sort of ["name","followUp"]) {
    const one = await leadPage(owner,filter,{ sort });
    const two = await leadPage(owner,filter,{ sort,cursor: one.nextCursor });
    assert.equal(one.ids.length,50);
    assert.equal(two.ids.length,12);
    assert.equal(new Set([...one.ids,...two.ids]).size,62,sort);
  }
  assert.equal((await leadPage(outsider,filter,{ countOnly: true })).total,0);
  await assert.rejects(leadPage(owner,filter,{ verified: false }),/Lead access required/);
  await assert.rejects(leadPage(owner,queryFilter([{ id: "",field: "name;drop table leads",operator: "is",value: "" } ])),/Invalid filter field/);
});

test("name and follow-up cursors traverse ties and null dates without skipping or repeating leads", async () => {
  for (let index = 0; index < 25; index++) {
    const record = `43000000-0000-4000-8000-${String(index+1).padStart(12,"0")}`;
    await db.query(`insert into public.leads(id,name,phone,normalized_phone,created_by,assignee_id,source,next_followup_at)
      values($1,$2,'4567890123','4567890123',$3,$3,'Cursor sort fixture',$4)`,[
      record,`Name ${index % 4}`,owner,index % 3 === 0 ? null : `2099-12-0${index % 2+1}T12:00:00Z`,
    ]);
  }
  const filter = queryFilter([{ id: "",field: "source",operator: "is",value: "Cursor sort fixture" }]);
  for (const sort of ["name","followUp"]) {
    const expected = (await db.query(`select id from public.leads where source='Cursor sort fixture' order by
      ${sort === "name" ? "name,id" : "next_followup_at nulls last,name,id"}`)).rows.map(row => row.id);
    const ids = [];
    let cursor = null;
    do {
      const page = await leadPage(owner,filter,{ sort,cursor,size: 7 });
      ids.push(...page.ids);
      cursor = page.nextCursor;
      assert.ok(ids.length <= 25,"cursor must make forward progress");
    } while (cursor);
    assert.deepEqual(ids,expected,sort);
  }
});

test("dashboard summaries equal SQL totals and never include leads outside the reporting scope", async () => {
  await assert.rejects(asUser(owner,tx => tx.query("select public.crm_dashboard_summary()"),false),/Dashboard access required/);
  for (const actor of [owner,outsider,admin]) {
    const summary = await asUser(actor,async tx => (await tx.query("select public.crm_dashboard_summary() result")).rows[0].result);
    const expected = await asUser(actor,async tx => (await tx.query(`select count(*)::int total from public.leads
      where not is_archived and (public.is_crm_admin() or assignee_id = any(public.crm_dashboard_scope_ids()))`)).rows[0].total);
    assert.equal(summary.total,expected);
    assert.equal(summary.stages.reduce((sum,stage) => sum+stage.total,0),expected);
    assert.ok(summary.country.length <= 30);
    assert.ok(summary.course.length <= 30);
    assert.ok(summary.combinations.length <= 30);
    assert.ok(summary.countryLeaders.length <= 8);
  }
});

test("large lead volumes keep cursor results bounded and use the composite index", async () => {
  const volume = Number(process.env.CRM_SCALE_LEADS || 100000);
  assert.ok(Number.isSafeInteger(volume) && volume >= 100000 && volume <= 1000000);
  // Synthetic rows only, inside this disposable PGlite database; avoid per-row audit fixture overhead.
  const searchIndexes = (await db.query("select indexdef from pg_indexes where schemaname='public' and indexname in ('leads_active_search_idx','leads_active_phone_search_idx')")).rows;
  await db.exec("drop index public.leads_active_search_idx; drop index public.leads_active_phone_search_idx");
  await db.exec("set session_replication_role = replica");
  try {
    await db.query(`insert into public.leads(id,name,phone,normalized_phone,created_by,assignee_id,created_at)
      select md5('scale-'||g)::uuid,'Scale fixture','5678901234','5678901234',$1,$1,
        '2026-01-01T00:00:00Z'::timestamptz + g * interval '1 second' from generate_series(1,$2) g`,[owner,volume]);
  } finally { await db.exec("set session_replication_role = origin"); }
  for (const index of searchIndexes) await db.exec(index.indexdef);
  await db.exec("analyze public.leads");
  const start = performance.now();
  const page = await leadPage(owner);
  const elapsed = performance.now()-start;
  assert.equal(page.ids.length,50);
  assert.equal(page.hasMore,true);
  const next = await leadPage(owner,queryFilter([]),{ cursor: page.nextCursor });
  assert.equal(next.ids.length,50);
  assert.equal(new Set([...page.ids,...next.ids]).size,100);
  assert.ok(JSON.stringify(page).length < 5000,"page payload must remain below 5 KB for IDs and cursor");
  console.log(`Scale check: ${volume} synthetic leads; 50 returned; ${elapsed.toFixed(1)} ms local PGlite RPC; ID payload ${JSON.stringify(page).length} bytes.`);
  const plan = await asUser(owner,tx => tx.query(`explain (format json) select l.id,l.created_at from public.leads l
    left join public.lead_stages s on s.id=l.stage_id left join public.profiles a on a.id=l.assignee_id
    left join public.profiles m on m.id=l.modified_by where not l.is_archived
    and (l.created_at,l.id) < ('2026-01-02T00:00:00Z','ffffffff-ffff-ffff-ffff-ffffffffffff')
    order by l.created_at desc,l.id desc limit 51`));
  assert.match(JSON.stringify(plan.rows),/leads_(?:active_owner_)?created_id_idx/);
});

test("call scheduling locks until a real lead or call change and records actor, values and time", async () => {
  const record = "31000000-0000-4000-8000-000000000099";
  await db.query("insert into public.leads(id,name,phone,normalized_phone,created_by,assignee_id) values($1,'Workflow lead','5555555555','5555555555',$2,$2)", [record,owner]);
  const schedule = () => asUser(owner, tx => tx.query("insert into public.scheduled_calls(lead_id,user_id,scheduled_at) values($1,$2,'2099-12-01T10:00:00Z') returning id", [record,owner]));
  const first = (await schedule()).rows[0].id;
  await assert.rejects(schedule(), /before scheduling another/);
  await asUser(owner, tx => tx.query("update public.leads set name=name where id=$1", [record]));
  await assert.rejects(schedule(), /before scheduling another/);
  await assert.rejects(asUser(owner, tx => tx.query("update public.leads set call_schedule_revision=100 where id=$1", [record])), /managed by the CRM/);
  await assert.rejects(asUser(owner, tx => tx.query("update public.scheduled_calls set schedule_revision=-1 where id=$1", [first])), /managed by the CRM/);
  await asUser(owner, tx => tx.query("update public.leads set course='New course', modified_by=$2 where id=$1", [record,owner]));
  const second = (await schedule()).rows[0].id;
  await assert.rejects(schedule(), /before scheduling another/);
  await asUser(owner, tx => tx.query("select public.update_lead_scheduled_call($1,$2,'scheduled','2099-12-02T10:00:00Z')", [record,second]));
  const third = (await schedule()).rows[0].id;
  await asUser(owner, tx => tx.query("select public.update_lead_scheduled_call($1,$2,'completed',null)", [record,third]));
  const fourth = (await schedule()).rows[0].id;
  await asUser(owner, tx => tx.query("select public.update_lead_scheduled_call($1,$2,'cancelled',null)", [record,fourth]));
  await schedule();
  await assert.rejects(schedule(), /before scheduling another/);
  await assert.rejects(asUser(owner, tx => tx.query("select public.update_lead_scheduled_call($1,$2,'completed',null)", [record,third])), /already closed/);
  await assert.rejects(asUser(outsider, tx => tx.query("select public.update_lead_scheduled_call($1,$2,'cancelled',null)", [record,first])), /accessible scope/);
  const log = (await db.query("select user_id,created_at,description,meta from public.activities where lead_id=$1 order by created_at", [record])).rows;
  const change = log.find(row => row.meta.changes?.course);
  assert.equal(change.user_id,owner);
  assert.equal(change.meta.actor_name,"team_lead");
  assert.deepEqual(change.meta.changes.course,{ before: null, after: "New course" });
  assert.ok(change.created_at);
  assert.ok(log.some(row => row.description === "Call rescheduled"));
  assert.ok(log.some(row => row.description === "Call marked completed"));
  assert.ok(log.some(row => row.description === "Call cancelled"));
});

test("lead edits preserve overdue follow-ups unless explicitly changed or cleared", async () => {
  const record = "31000000-0000-4000-8000-000000000098";
  const past = "2020-01-01T10:00:00.000Z";
  await db.query("insert into public.leads(id,name,phone,normalized_phone,created_by,assignee_id,next_followup_at) values($1,'Overdue lead','5656565656','5656565656',$2,$2,$3)", [record,owner,past]);
  await db.query("insert into public.scheduled_calls(lead_id,user_id,scheduled_at) values($1,$2,'2020-01-01T10:00:00Z')", [record,owner]);
  const followup = async () => (await db.query("select next_followup_at from public.leads where id=$1", [record])).rows[0].next_followup_at;
  await asUser(owner,tx => tx.query("update public.leads set name=name,modified_by=$2 where id=$1",[record,owner]));
  assert.ok(await followup(),"No-op save preserves overdue follow-up");
  await asUser(owner,tx => tx.query("insert into public.notes(lead_id,user_id,content) values($1,$2,'Note only')",[record,owner]));
  assert.ok(await followup(),"Notes do not count as lead field edits");
  await asUser(owner,tx => tx.query("update public.leads set course='Updated course' where id=$1",[record]));
  assert.equal(new Date(await followup()).toISOString(),past);
  const activity = (await db.query("select user_id,meta from public.activities where lead_id=$1 and meta->'changes' ? 'course' order by created_at desc limit 1",[record])).rows[0];
  assert.equal(activity.user_id,owner);
  assert.equal(activity.meta.changes.next_followup_at,undefined);
  assert.deepEqual(activity.meta.changes.course,{before:null,after:"Updated course"});
  assert.equal((await db.query("select status from public.scheduled_calls where lead_id=$1",[record])).rows[0].status,"scheduled");
  assert.equal((await db.query("select id from public.leads where id=$1 and next_followup_at::date <= (now() at time zone 'UTC')::date",[record])).rows.length,1);
  const filter = { criteria:[{id:"overdue",field:"followUpAt",operator:"overdue",value:""}],matchMode:"all",query:"",quickView:"All accessible leads" };
  assert.equal(filterExports.filterLeads([{id:record,followUpAt:past}],filter).length,1);
  const stage = (await db.query("select id from public.lead_stages where name='Fresh'")).rows[0].id;
  const deferred = await asUser(owner,tx => tx.query("select lead from public.save_lead_with_deferred_assignment($1,$2::jsonb,$3)", [
    record, JSON.stringify({ stage_id: stage }), "21000000-0000-4000-8000-000000000098",
  ]));
  assert.equal(new Date(deferred.rows[0].lead.next_followup_at).toISOString(),past);
  assert.equal(new Date(await followup()).toISOString(),past,"Deferred stage saves preserve the date too");
  await asUser(owner,tx => tx.query("update public.leads set next_followup_at='2099-12-01T10:00:00Z' where id=$1",[record]));
  await asUser(owner,tx => tx.query("update public.leads set qualification='Graduate' where id=$1",[record]));
  assert.equal(new Date(await followup()).toISOString(),"2099-12-01T10:00:00.000Z");
  await asUser(owner,tx => tx.query("update public.leads set course='Changed again',next_followup_at='2020-02-01T10:00:00Z' where id=$1",[record]));
  assert.equal(new Date(await followup()).toISOString(),"2020-02-01T10:00:00.000Z","An explicitly chosen follow-up date must be preserved");
  await asUser(owner,tx => tx.query("update public.leads set next_followup_at=null where id=$1",[record]));
  assert.equal(await followup(),null,"An explicit clear must still remove the follow-up");
});

test("overdue repair clears only proven handled follow-ups and preserves legacy and deliberate dates", async () => {
  const records = ["31000000-0000-4000-8000-000000000091","31000000-0000-4000-8000-000000000092","31000000-0000-4000-8000-000000000093"];
  for (const [index,id] of records.entries()) {
    await db.query("insert into public.leads(id,name,phone,normalized_phone,assignee_id,created_by,next_followup_at) values($1,'Repair test',$2,$2,$3,$3,'2020-01-01T10:00:00Z')",[id,`616161616${index}`,owner]);
    const changes = index === 0 ? {course:{before:"Old",after:"New"}} : index === 1 ? {next_followup_at:{before:null,after:"2020-01-01T10:00:00Z"}} : undefined;
    await db.query("insert into public.activities(lead_id,user_id,type,description,meta) values($1,$2,'updated','Lead updated',$3)",[id,owner,JSON.stringify({changes})]);
  }
  const sql = readFileSync(join(__dirname,"..","supabase","migrations","202610230004_handle_overdue_followup_on_edit.sql"),"utf8");
  await db.exec(sql.slice(sql.indexOf("update public.leads l set"),sql.lastIndexOf("commit;")));
  const rows = (await db.query("select id,next_followup_at from public.leads where id=any($1::uuid[]) order by id",[records])).rows;
  assert.equal(rows[0].next_followup_at,null);
  assert.ok(rows[1].next_followup_at);
  assert.ok(rows[2].next_followup_at);
});

test("global duplicate checks block invisible matches and imports skip matching rows atomically", async () => {
  const rows = [{ normalized_phone: "9999999999", normalized_email: null }];
  await asUser(owner, async (tx) => {
    assert.equal((await tx.query("select id from public.leads where id = $1", [hidden])).rows.length, 0);
    assert.equal((await tx.query("select public.check_live_lead_duplicates($1) as decision", [JSON.stringify(rows)])).rows[0].decision, "block");
  });
  await assert.rejects(asUser(owner, (tx) => tx.query("insert into public.leads(name,phone,normalized_phone,created_by,assignee_id) values('Duplicate','9999999999','fake',$1,$1)", [owner])), /Duplicate lead blocked/);
  const imported = await asUser(owner, tx => tx.query("select public.import_live_leads($1) as result", [JSON.stringify([
    { name: "Atomic first", phone: "8888888888", normalized_phone: "8888888888", country_code: "India (+91)", email: "atomic-first@example.test", normalized_email: "atomic-first@example.test", assignee_id: owner },
    { name: "Hidden duplicate", phone: "9999999999", normalized_phone: "9999999999", country_code: "India (+91)", email: "hidden-duplicate@example.test", normalized_email: "hidden-duplicate@example.test", assignee_id: owner },
  ])]));
  assert.deepEqual({ ...imported.rows[0].result }, { imported: 1, skipped: 1 });
  assert.equal((await db.query("select id from public.leads where name='Atomic first'")).rows.length, 1);
  await assert.rejects(asUser(owner, (tx) => tx.query("select public.check_live_lead_duplicates($1)", [JSON.stringify(rows)]), false), /creation permission/);
});

test("global warn policy blocks lower roles, warns admins and allow reveals no duplicate signal", async () => {
  const input = JSON.stringify([{ normalized_phone: "9999999999" }]);
  await db.query("insert into public.crm_settings(setting_key,value) values('lead_configuration',$1) on conflict(setting_key) do update set value=excluded.value", [JSON.stringify({ duplicateFields: "phone", creationPolicy: "warn", fields: [] })]);
  assert.equal((await asUser(owner, (tx) => tx.query("select public.check_live_lead_duplicates($1) as decision", [input]))).rows[0].decision, "block");
  assert.equal((await asUser(admin, (tx) => tx.query("select public.check_live_lead_duplicates($1) as decision", [input]))).rows[0].decision, "warn");
  await db.query("update public.crm_settings set value=jsonb_set(value,'{creationPolicy}','\"allow\"') where setting_key='lead_configuration'");
  assert.equal((await asUser(owner, (tx) => tx.query("select public.check_live_lead_duplicates($1) as decision", [input]))).rows[0].decision, "clear");
});

test("merge denies unverified tokens, missing permissions, hidden leads, self merge and direct metadata tampering", async () => {
  await assert.rejects(asUser(owner, (tx) => tx.query("select public.merge_live_leads($1,$2)", [source, target]), false), /merge permission/);
  await db.query("insert into public.user_permission_overrides(user_id,permission_key,allowed) values($1,'leads.merge',false)", [outsider]);
  await assert.rejects(asUser(outsider, (tx) => tx.query("select public.merge_live_leads($1,$2)", [source, target])), /merge permission/);
  await db.query("delete from public.user_permission_overrides where user_id=$1 and permission_key='leads.merge'", [outsider]);
  await assert.rejects(asUser(owner, (tx) => tx.query("select public.merge_live_leads($1,$2)", [source, hidden])), /accessible scope/);
  await assert.rejects(asUser(owner, (tx) => tx.query("select public.merge_live_leads($1,$1)", [source])), /different leads/);
  await assert.rejects(asUser(owner, (tx) => tx.query("update public.leads set merged_into_id=$1,is_archived=true where id=$2", [target, source])), /authorized lead merge/);
  assert.equal((await db.query("select is_archived from public.leads where id=$1", [source])).rows[0].is_archived, false);
});

test("duplicate discovery exposes only assignees across buckets and rejects unrelated or out-of-bucket merges", async () => {
  const child = "11000000-0000-4000-8000-000000000004";
  const manager = "11000000-0000-4000-8000-000000000005";
  const superAdmin = "11000000-0000-4000-8000-000000000006";
  for (const [id, role, parent] of [[child,"counselor",owner],[manager,"manager",null],[superAdmin,"super_admin",null]]) {
    sessions[id] = `21000000-0000-4000-8000-00000000000${id.slice(-1)}`;
    await db.query("insert into auth.users(id,email) values($1,$2)", [id,`${id}@test.invalid`]);
    await db.query("insert into public.profiles(id,full_name,email,role,reporting_to) values($1,$2,$3,$4,$5)", [id,role,`${id}@test.invalid`,role,parent]);
    await db.query("insert into public.login_sessions(session_id,user_id,email) values($1,$2,$3)", [sessions[id],id,`${id}@test.invalid`]);
  }
  await db.query("update public.profiles set reporting_to=$1 where id=$2", [manager,owner]);
  const owned = [];
  for (const [index, assignee] of [child,child,outsider,outsider].entries()) {
    const id = `31000000-0000-4000-8000-00000000001${index}`;
    owned.push(id);
    await db.query("insert into public.leads(id,name,phone,normalized_phone,email,normalized_email,created_by,assignee_id) values($1,'PRIVATE LEAD','7777777777','7777777777','private@example.test','private@example.test',$2,$2)", [id,assignee]);
  }
  await db.query("update public.leads set email=null, normalized_email=null where id=$1", [owned[1]]);
  for (const actor of [child, owner, manager, admin, superAdmin]) {
    const expected = actor === admin || actor === superAdmin ? owned : owned.slice(0, 2);
    const filter = { ...queryFilter([]), query: "PRIVATE LEAD" };
    assert.deepEqual((await leadPage(actor, filter)).ids.sort(), [...expected].sort(), `search scope: ${actor}`);
    assert.equal((await leadPage(actor, filter, { countOnly: true })).total, expected.length, `search count: ${actor}`);
  }
  await asUser(child, async tx => {
    const rows = (await tx.query("select * from public.lead_duplicate_owners($1)", [owned[0]])).rows;
    assert.equal(rows.length,3);
    assert.ok(rows.every(row => Object.keys(row).sort().join(",") === "assignee,merge_target_id"));
    assert.equal(rows.filter(row => row.merge_target_id !== null).length,1);
    assert.ok(rows.some(row => row.assignee === "counselor" && row.merge_target_id === null));
    assert.equal((await tx.query("select id from public.leads where id=$1", [owned[2]])).rows.length,0);
  });
  await assert.rejects(asUser(child, tx => tx.query("select * from public.lead_duplicate_owners($1)", [owned[2]])), /accessible scope/);
  await assert.rejects(asUser(child, tx => tx.query("select * from public.lead_duplicate_owners($1)", [owned[0]]),false), /view permission/);
  await assert.rejects(asUser(owner, tx => tx.query("select public.merge_live_leads($1,$2)", [source,owned[0]])), /matching phone number or email/);
  await assert.rejects(asUser(owner, tx => tx.query("select public.merge_live_leads($1,$2)", [owned[0],owned[2]])), /merge bucket/);
  await db.query("insert into public.user_permission_overrides(user_id,permission_key,allowed) values($1,'users.view',true)", [owner]);
  await assert.rejects(asUser(owner, tx => tx.query("select public.merge_live_leads($1,$2)", [owned[0],owned[2]])), /merge bucket/);
  await db.query("delete from public.user_permission_overrides where user_id=$1 and permission_key='users.view'", [owner]);
  for (const [userId, from, to] of [[child,owned[0],owned[1]],[owner,owned[0],owned[1]],[manager,owned[0],owned[1]],[admin,owned[0],owned[2]],[superAdmin,owned[0],owned[2]]]) {
    const rollback = new Error("rollback successful merge");
    await assert.rejects(asUser(userId, async tx => {
      const result = (await tx.query("select public.merge_live_leads($1,$2) as result", [from,to])).rows[0].result;
      assert.equal(result.id,to);
      throw rollback;
    }), error => error === rollback);
  }
  await db.query("update public.leads set is_archived=true where id=$1", [owned[3]]);
  assert.equal((await asUser(child, tx => tx.query("select * from public.lead_duplicate_owners($1)", [owned[0]]))).rows.length,2);
});

test("duplicate-owner lookup preserves phone and email matches without per-row phone normalization", async () => {
  await db.exec("begin");
  try {
    const records = [];
    for (const [phone, countryCode, email, archived] of [
      ["8118820001", "India (+91)", "indexed-owner@example.test", false],
      ["+918118820001", null, null, false],
      ["8118820001", null, null, false],
      ["8118820001", "+44", null, false],
      ["+614118820009", null, "indexed-owner@example.test", false],
      ["8118820001", "India (+91)", null, true],
    ]) {
      const { rows: [row] } = await db.query(`insert into public.leads(name,phone,country_code,email,normalized_email,created_by,assignee_id,is_archived)
        values('Indexed duplicate fixture',$1,$2,$3,$3,$4,$4,$5) returning id`, [phone, countryCode, email, admin, archived]);
      records.push(row.id);
    }
    const expected = [];
    for (const id of records.slice(0, 3)) {
      expected.push((await db.query(`select l.id from public.leads l join public.leads current_lead on current_lead.id=$1
        where l.id<>current_lead.id and not l.is_archived and l.merged_into_id is null
          and (public.lead_phones_match(current_lead.phone,current_lead.country_code,l.phone,l.country_code)
            or (nullif(current_lead.normalized_email,'') is not null and l.normalized_email=current_lead.normalized_email))
        order by l.id`, [id])).rows.map(row => row.id));
    }
    assert.deepEqual(expected[0], records.slice(1, 3).concat(records[4]).sort());
    assert.ok(expected[2].includes(records[3]), "legacy local numbers still match either country's explicit prefix");
    await db.exec(`create or replace function public.lead_phones_match(phone_a text,country_code_a text,phone_b text,country_code_b text)
      returns boolean language plpgsql immutable as $$ begin
        raise exception 'Full-table phone normalization must not run during duplicate-owner lookup';
      end $$`);
    await db.exec("set local role authenticated");
    await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: admin, session_id: sessions[admin] })]);
    for (const [index, id] of records.slice(0, 3).entries()) {
      const rows = (await db.query("select * from public.lead_duplicate_owners($1)", [id])).rows;
      assert.deepEqual(rows.map(row => row.merge_target_id).sort(), expected[index]);
    }
  } finally { await db.exec("rollback"); }
});

test("tracked imports save sheet counts and provenance atomically and replay batches without duplicating leads", async () => {
  const { rows: [existing] } = await db.query(
    "insert into public.leads(name,phone,email,created_by,assignee_id) values('Existing sheet duplicate','7601234500','sheet-existing@example.test',$1,$1) returning id", [owner]);
  const sheet = (await asUser(owner, tx => tx.query(
    "select public.start_live_lead_import('admissions-november.xlsx',4,1) as sheet"))).rows[0].sheet;
  assert.equal(sheet.filename, "admissions-november.xlsx");
  assert.equal(sheet.duplicate_rows, 1);
  const rows = [
    { name: "Tracked one", phone: "880987650001", email: "sheet-one@example.test", assignee_id: owner, note: "Imported sheet note" },
    { name: "Skipped existing", phone: "7601234500", email: "sheet-existing@example.test", assignee_id: owner },
    { name: "Tracked two", phone: "7601234502", email: "sheet-two@example.test", assignee_id: owner },
  ];
  const send = payload => asUser(owner, tx => tx.query(
    "select public.import_live_lead_sheet_batch($1,0,$2::jsonb) as result", [sheet.id, JSON.stringify(payload)]));
  assert.deepEqual((await send(rows)).rows[0].result, { imported: 2, skipped: 1 });
  assert.deepEqual((await send(rows)).rows[0].result, { imported: 2, skipped: 1 });
  await assert.rejects(send(rows.slice(0, 1)), /different rows/);
  const saved = (await asUser(owner, tx => tx.query("select * from public.lead_import_sheets where id=$1", [sheet.id]))).rows[0];
  assert.equal(saved.total_rows, 4);
  assert.equal(saved.imported_rows, 2);
  assert.equal(saved.duplicate_rows, 2);
  assert.equal(saved.status, "completed");
  const leads = (await db.query("select id,phone,import_sheet_id from public.leads where import_sheet_id=$1 order by phone", [sheet.id])).rows;
  assert.equal(leads.length, 2);
  assert.equal(leads.find(lead => lead.phone === "+880987650001").import_sheet_id, sheet.id);
  assert.equal((await db.query("select import_sheet_id from public.leads where id=$1", [existing.id])).rows[0].import_sheet_id, null);
  assert.equal((await db.query("select content from public.notes where lead_id=any($1::uuid[])", [leads.map(lead => lead.id)])).rows[0].content, "Imported sheet note");
  assert.equal((await asUser(outsider, tx => tx.query("select id from public.lead_import_sheets where id=$1", [sheet.id]))).rows.length, 0);
  assert.equal((await asUser(owner, tx => tx.query("select id from public.lead_import_sheets where id=$1", [sheet.id]), false)).rows.length, 0);
  await assert.rejects(asUser(outsider, tx => tx.query("select public.import_live_lead_sheet_batch($1,0,$2)", [sheet.id, JSON.stringify(rows)])), /permission|not found/);
  await assert.rejects(asUser(owner, tx => tx.query("update public.lead_import_sheets set imported_rows=100 where id=$1", [sheet.id])), /permission denied/);
  await assert.rejects(asUser(owner, tx => tx.query("update public.leads set import_sheet_id=null where id=$1", [leads[0].id])), /provenance is immutable/);
  await assert.rejects(asUser(owner, tx => tx.query("select public.delete_live_lead_import($1)", [sheet.id])), /Administrator/);
  const deleted = (await asUser(admin, tx => tx.query("select public.delete_live_lead_import($1) as count", [sheet.id]))).rows[0].count;
  assert.equal(deleted, 2);
  assert.equal((await db.query("select count(*)::int as count from public.leads where import_sheet_id=$1 and not is_archived", [sheet.id])).rows[0].count, 0);
  assert.equal((await db.query("select is_archived from public.leads where id=$1", [existing.id])).rows[0].is_archived, false);
  assert.equal((await db.query("select status from public.lead_import_sheets where id=$1", [sheet.id])).rows[0].status, "deleted");
  await assert.rejects(send(rows), /not found/);
});

test("individually deleted leads can be reimported without changing their history", async () => {
  const originalRows = [
    { name: "Tracked deleted", phone: "7834567001", country_code: "India (+91)", email: "individually-deleted-tracked@example.test", assignee_id: owner, note: "Original note" },
    { name: "Untracked deleted", phone: "7834567002", email: "individually-deleted-untracked@example.test", assignee_id: owner },
    { name: "Still active", phone: "7834567003", email: "individually-active@example.test", assignee_id: owner },
  ];
  const sheet = (await asUser(owner, tx => tx.query(
    "select public.start_live_lead_import('individual-deletion.csv',1,0) as sheet"))).rows[0].sheet;
  await asUser(owner, tx => tx.query("select public.import_live_lead_sheet_batch($1,0,$2::jsonb)", [sheet.id, JSON.stringify([originalRows[0]])]));
  for (const row of originalRows.slice(1)) await db.query(
    "insert into public.leads(name,phone,normalized_phone,email,normalized_email,created_by,assignee_id) values($1,$2,$2,$3,$3,$4,$4)",
    [row.name, row.phone, row.email, owner]);
  const ids = (await db.query("select id,email from public.leads where email = any($1)", [originalRows.map(row => row.email)])).rows;
  const deletedIds = ids.filter(row => row.email !== originalRows[2].email).map(row => row.id);
  for (const id of deletedIds) await asUser(admin, tx => tx.query(
    "update public.leads set is_archived=true,modified_by=$1 where id=$2 and not is_archived", [admin, id]));

  const rows = [
    { ...originalRows[0], country_code: "", email: "individual-local-match@example.test", note: "New note" },
    { ...originalRows[1], phone: "7834567012" },
    { ...originalRows[2], phone: "7834567013" },
    { ...originalRows[1], phone: "7834567014" },
  ];
  const duplicates = async () => (await asUser(owner, tx => tx.query(
    "select public.find_live_lead_import_duplicates($1::jsonb) as result", [JSON.stringify(rows)]))).rows[0].result;
  assert.deepEqual(await duplicates(), [2, 3]);
  const retrySheet = (await asUser(owner, tx => tx.query(
    "select public.start_live_lead_import('individual-reimport.csv',4,0) as sheet"))).rows[0].sheet;
  const result = await asUser(owner, tx => tx.query(
    "select public.import_live_lead_sheet_batch($1,0,$2::jsonb) as result", [retrySheet.id, JSON.stringify(rows)]));
  assert.deepEqual(result.rows[0].result, { imported: 2, skipped: 2 });
  assert.deepEqual(await duplicates(), [0, 1, 2, 3]);
  const originals = (await db.query("select is_archived from public.leads where id=any($1::uuid[])", [deletedIds])).rows;
  assert.equal(originals.length, 2);
  assert.ok(originals.every(row => row.is_archived));
  assert.equal((await db.query("select content from public.notes where lead_id=$1", [ids.find(row => row.email === originalRows[0].email).id])).rows[0].content, "Original note");
});

for (const deletionMode of ["single", "batched"]) test(`reimporting a ${deletionMode}-deleted sheet ignores its archived leads but retains other duplicate checks`, async () => {
  const suffix = deletionMode === "single" ? "1" : "2";
  const originalRows = [0, 1].map(index => ({
    name: `Reimport ${deletionMode} ${index}`, phone: `7823456${suffix}0${index}`,
    country_code: "India (+91)", email: `reimport-${deletionMode}-${index}@example.test`,
    assignee_id: owner, note: `Original ${index}`,
  }));
  const sheet = (await asUser(owner, tx => tx.query(
    "select public.start_live_lead_import($1,2,0) as sheet", [`reimport-${deletionMode}.csv`]))).rows[0].sheet;
  const send = (sheetId, rows) => asUser(owner, tx => tx.query(
    "select public.import_live_lead_sheet_batch($1,0,$2::jsonb) as result", [sheetId, JSON.stringify(rows)]));
  const duplicates = async rows => (await asUser(owner, tx => tx.query(
    "select public.find_live_lead_import_duplicates($1::jsonb) as result", [JSON.stringify(rows)]))).rows[0].result;
  assert.deepEqual((await send(sheet.id, originalRows)).rows[0].result, { imported: 2, skipped: 0 });
  assert.deepEqual(await duplicates(originalRows), [0, 1]);
  if (deletionMode === "single") {
    await asUser(admin, tx => tx.query("select public.delete_live_lead_import($1)", [sheet.id]));
  } else {
    const removeBatch = () => asUser(admin, tx => tx.query(
      "select public.delete_live_lead_import_batch($1,1) as result", [sheet.id]));
    assert.deepEqual((await removeBatch()).rows[0].result, { deleted: 1, done: false });
    assert.deepEqual(await duplicates(originalRows), [0, 1], "incomplete deletion must still block duplicates");
    assert.deepEqual((await removeBatch()).rows[0].result, { deleted: 2, done: true });
  }
  assert.deepEqual(await duplicates(originalRows), []);
  assert.deepEqual(await duplicates([{
    ...originalRows[0], country_code: "", email: `local-reimport-${deletionMode}@example.test`,
  }]), [], "legacy local-phone matches must ignore the deleted sheet too");

  const otherRows = [false, true].map((archived, index) => ({
    name: `Unrelated ${deletionMode} ${index}`, phone: `7823456${suffix}1${index}`,
    email: `other-reimport-${deletionMode}-${index}@example.test`, assignee_id: owner, archived,
  }));
  for (const row of otherRows) await db.query(
    "insert into public.leads(name,phone,email,created_by,assignee_id,is_archived) values($1,$2,$3,$4,$4,$5)",
    [row.name, row.phone, row.email, owner, row.archived]);
  const retryRows = [
    ...originalRows.map(row => ({ ...row, note: "Reuploaded note" })),
    originalRows[0],
    ...otherRows.map(({ archived, ...row }) => row),
  ];
  assert.deepEqual(await duplicates(retryRows), [2, 3], "in-file and active matches must still be skipped");
  const retrySheet = (await asUser(owner, tx => tx.query(
    "select public.start_live_lead_import($1,5,0) as sheet", [`reimport-${deletionMode}.csv`]))).rows[0].sheet;
  assert.deepEqual((await send(retrySheet.id, retryRows)).rows[0].result, { imported: 3, skipped: 2 });
  assert.deepEqual((await send(retrySheet.id, retryRows)).rows[0].result, { imported: 3, skipped: 2 });
  assert.deepEqual(await duplicates(originalRows), [0, 1], "the new import must block subsequent duplicates");
  const saved = (await db.query(
    "select imported_rows,duplicate_rows,status from public.lead_import_sheets where id=$1", [retrySheet.id])).rows[0];
  assert.deepEqual(saved, { imported_rows: 3, duplicate_rows: 2, status: "completed" });
  const originals = (await db.query(
    "select l.is_archived,n.content from public.leads l join public.notes n on n.lead_id=l.id where l.import_sheet_id=$1 order by n.content", [sheet.id])).rows;
  assert.deepEqual(originals, [
    { is_archived: true, content: "Original 0" }, { is_archived: true, content: "Original 1" },
  ]);
  assert.equal((await db.query(
    "select count(*)::integer as count from public.leads l join public.notes n on n.lead_id=l.id where l.import_sheet_id=$1 and not l.is_archived and n.content='Reuploaded note'",
    [retrySheet.id])).rows[0].count, 2);
});

test("tracked imports retain accurate counts when invalid rows are skipped", async () => {
  const sheet = (await asUser(owner, tx => tx.query("select public.start_live_lead_import('partial.csv',2,0) as sheet"))).rows[0].sheet;
  const row = { name: "Partial import", phone: "7601234511", email: "sheet-partial@example.test", assignee_id: owner, note: "Partial note" };
  await asUser(owner, tx => tx.query("select public.import_live_lead_sheet_batch($1,0,$2)", [sheet.id, JSON.stringify([row])]));
  const skipped = (await asUser(owner, tx => tx.query("select public.import_live_lead_sheet_batch($1,1,$2) as result", [sheet.id, JSON.stringify([{ ...row, phone: "7601234512", email: "not-an-email" }])]))).rows[0].result;
  assert.deepEqual({ ...skipped }, { imported: 0, skipped: 1 });
  const saved = (await db.query("select imported_rows,duplicate_rows,status from public.lead_import_sheets where id=$1", [sheet.id])).rows[0];
  assert.deepEqual(saved, { imported_rows: 1, duplicate_rows: 1, status: "completed" });
  assert.equal((await db.query("select count(*)::int as count from public.lead_import_batches where sheet_id=$1", [sheet.id])).rows[0].count, 2);
  await assert.rejects(asUser(owner, tx => tx.query(
    "insert into public.leads(name,phone,created_by,assignee_id,import_sheet_id) values('Forged import','7601234599',$1,$1,$2)", [owner, sheet.id])), /authorized sheet import/);
  await assert.rejects(asUser(owner, tx => tx.query(
    "select public.import_live_lead_sheet_batch($1,1,$2)", [sheet.id, JSON.stringify([row, row])])), /reuse an import batch index/);
  assert.equal((await asUser(admin, tx => tx.query("select public.delete_live_lead_import($1) as count", [sheet.id]))).rows[0].count, 1);
});

test("all-duplicate imports are recorded as completed without claiming existing leads", async () => {
  const sheet = (await asUser(owner, tx => tx.query("select public.start_live_lead_import('duplicates.csv',3,3) as sheet"))).rows[0].sheet;
  assert.equal(sheet.status, "completed");
  assert.equal(sheet.imported_rows, 0);
  assert.equal(sheet.duplicate_rows, 3);
  assert.equal((await asUser(admin, tx => tx.query("select public.delete_live_lead_import($1) as count", [sheet.id]))).rows[0].count, 0);
  for (const [total, duplicates] of [[0, 0], [200001, 0], [2, 3], [2, -1]]) {
    await assert.rejects(asUser(owner, tx => tx.query("select public.start_live_lead_import('invalid.csv',$1,$2)", [total, duplicates])), /Invalid import sheet/);
  }
});

test("sheet deletion commits bounded batches, resumes safely and preserves audit history", async () => {
  const sheet = (await asUser(owner, tx => tx.query("select public.start_live_lead_import('batched-delete.csv',3,0) as sheet"))).rows[0].sheet;
  const rows = Array.from({ length: 3 }, (_, index) => ({
    name: `Batched delete ${index}`, phone: `76543210${index}0`, email: `batched-delete-${index}@example.test`, assignee_id: owner,
  }));
  await asUser(owner, tx => tx.query("select public.import_live_lead_sheet_batch($1,0,$2::jsonb)", [sheet.id, JSON.stringify(rows)]));
  const batch = (actor, size) => asUser(actor, tx => tx.query("select public.delete_live_lead_import_batch($1,$2) as result", [sheet.id, size]));
  await assert.rejects(batch(owner, 1), /Administrator/);
  await assert.rejects(batch(admin, 0), /Invalid deletion batch size/);
  await assert.rejects(batch(admin, 2001), /Invalid deletion batch size/);
  assert.deepEqual((await batch(admin, 1)).rows[0].result, { deleted: 1, done: false });
  assert.equal((await db.query("select status from public.lead_import_sheets where id=$1", [sheet.id])).rows[0].status, "deleting");
  await assert.rejects(asUser(admin, tx => tx.query("select public.delete_live_lead_import($1)", [sheet.id])), /in progress/);
  assert.deepEqual((await batch(admin, 1)).rows[0].result, { deleted: 2, done: false });
  assert.deepEqual((await batch(admin, 1)).rows[0].result, { deleted: 3, done: true });
  assert.deepEqual((await batch(admin, 1)).rows[0].result, { deleted: 3, done: true });
  assert.equal((await db.query("select count(*)::int as count from public.leads where import_sheet_id=$1 and is_archived", [sheet.id])).rows[0].count, 3);
  assert.ok((await db.query("select count(*)::int as count from public.audit_logs where entity_type='leads' and entity_id in (select id::text from public.leads where import_sheet_id=$1)", [sheet.id])).rows[0].count >= 6);
});

test("batched deletion enforces lead scope and blocks new imports on a partially deleted sheet", async () => {
  const sheet = (await asUser(admin, tx => tx.query("select public.start_live_lead_import('scope-delete.csv',3,0) as sheet"))).rows[0].sheet;
  const rows = [0, 1].map(index => ({ name: `Scope ${index}`, phone: `76543211${index}0`, email: `scope-delete-${index}@example.test`, assignee_id: admin }));
  await asUser(admin, tx => tx.query("select public.import_live_lead_sheet_batch($1,0,$2::jsonb)", [sheet.id, JSON.stringify(rows)]));
  const leads = (await db.query("select id from public.leads where import_sheet_id=$1 order by id", [sheet.id])).rows;
  await db.query("update public.leads set assignee_id=$1 where id=$2", [outsider, leads[1].id]);
  await db.query("insert into public.user_permission_overrides(user_id,permission_key,allowed) values($1,'users.view',false)", [admin]);
  const batch = () => asUser(admin, tx => tx.query("select public.delete_live_lead_import_batch($1,1) as result", [sheet.id]));
  await assert.rejects(batch(), /outside your accessible scope/);
  assert.equal((await db.query("select count(*)::int as count from public.leads where import_sheet_id=$1 and is_archived", [sheet.id])).rows[0].count, 0);
  await db.query("delete from public.user_permission_overrides where user_id=$1 and permission_key='users.view'", [admin]);
  assert.deepEqual((await batch()).rows[0].result, { deleted: 1, done: false });
  await assert.rejects(asUser(admin, tx => tx.query("select public.import_live_lead_sheet_batch($1,1,$2::jsonb)", [sheet.id, JSON.stringify([{ name: "Late", phone: "7654321190", email: "late-scope@example.test", assignee_id: admin }])])), /remaining sheet rows/);
  assert.deepEqual((await batch()).rows[0].result, { deleted: 2, done: true });
});

test("plus-prefix migration preserves all other lead state and is enforced for service-role writes", async () => {
  const rollback = new Error("rollback prefix fixture");
  await assert.rejects(db.transaction(async tx => {
    await tx.exec("alter table public.leads disable trigger a_combine_lead_phone");
    const original = (await tx.query(
      "insert into public.leads(name,phone,normalized_phone,created_by,assignee_id,next_followup_at) values('Legacy unprefixed phone','880987650003','880987650003',$1,$1,'2020-01-01') returning *", [owner])).rows[0];
    await tx.exec("alter table public.leads enable trigger a_combine_lead_phone");
    const migration = readFileSync(join(__dirname, "..", "supabase", "migrations", "202611110006_lead_import_history.sql"), "utf8");
    const backfill = migration.slice(migration.indexOf("alter table public.leads disable trigger audit_leads;"), migration.lastIndexOf("commit;"));
    await tx.exec(backfill);
    const updated = (await tx.query("select * from public.leads where id=$1", [original.id])).rows[0];
    assert.equal(updated.phone, "+880987650003");
    delete original.phone; delete updated.phone;
    assert.deepEqual(updated, original);
    await tx.exec("set local role service_role");
    const created = (await tx.query(
      "insert into public.leads(name,phone,created_by,assignee_id) values('External phone','880987650004',$1,$1) returning phone,normalized_phone", [owner])).rows[0];
    assert.deepEqual(created, { phone: "+880987650004", normalized_phone: "880987650004" });
    throw rollback;
  }), error => error === rollback);
});

test("note editing enforces scope and permissions while preserving images and detecting conflicts", async () => {
  const image = { filename: "admission.png", type: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6OXsAAAAASUVORK5CYII=" };
  const noteId = (await asUser(owner, tx => tx.query("select public.add_live_lead_note($1,'Original',$2::jsonb) as id", [source, JSON.stringify([image])]))).rows[0].id;
  const originalNote = (await db.query("select user_id,created_at,edited_at from public.notes where id=$1", [noteId])).rows[0];
  assert.equal(originalNote.edited_at, null);
  const edit = (actor, leadId, note, content, original, verified = true) => asUser(actor, tx => tx.query(
    "select public.edit_live_lead_note($1,$2,$3,$4) as result", [leadId, note, content, original]), verified);
  assert.equal((await edit(admin, source, noteId, "Edited by another editor", "Original")).rows[0].result, "updated");
  const firstEdit = (await db.query("select * from public.notes where id=$1", [noteId])).rows[0];
  assert.equal(firstEdit.edited_by, admin);
  assert.equal(firstEdit.edited_by_name, "admin");
  assert.ok(firstEdit.edited_at);
  assert.deepEqual(firstEdit.created_at, originalNote.created_at);
  assert.equal(firstEdit.user_id, originalNote.user_id);
  assert.equal((await edit(owner, source, noteId, "Stale edit", "Original")).rows[0].result, "conflict");
  assert.equal((await edit(owner, target, noteId, "Wrong lead", "Edited by another editor")).rows[0].result, "not_found");
  assert.deepEqual((await db.query("select * from public.notes where id=$1", [noteId])).rows[0], firstEdit, "failed edits preserve content and attribution");
  assert.equal((await edit(owner, source, noteId, "", "Edited by another editor")).rows[0].result, "updated");
  const latestEdit = (await db.query("select * from public.notes where id=$1", [noteId])).rows[0];
  assert.equal(latestEdit.edited_by, owner);
  assert.equal(latestEdit.edited_by_name, "team_lead");
  assert.ok(latestEdit.edited_at >= firstEdit.edited_at);
  await edit(owner, source, noteId, "", "");
  assert.deepEqual((await db.query("select edited_at from public.notes where id=$1", [noteId])).rows[0].edited_at, latestEdit.edited_at, "saving unchanged text does not replace edit metadata");
  assert.equal((await db.query("select count(*)::int as count from public.note_images where note_id=$1", [noteId])).rows[0].count, 1);
  await assert.rejects(edit(outsider, source, noteId, "Forbidden", ""), /scope/);
  await assert.rejects(edit(owner, source, noteId, "Forbidden", "", false), /permission/);
  await assert.rejects(edit(owner, source, noteId, "x".repeat(10001), ""), /Invalid note/);
  await db.query("insert into public.user_permission_overrides(user_id,permission_key,allowed) values($1,'leads.edit',false)", [owner]);
  try { await assert.rejects(edit(owner, source, noteId, "Forbidden", ""), /permission/); }
  finally { await db.query("delete from public.user_permission_overrides where user_id=$1 and permission_key='leads.edit'", [owner]); }
  const plainId = (await db.query("insert into public.notes(lead_id,user_id,content) values($1,$2,'Text') returning id", [source, owner])).rows[0].id;
  assert.equal((await edit(owner, source, plainId, "\n  ", "Text")).rows[0].result, "empty");
  assert.equal((await db.query("select content from public.notes where id=$1", [plainId])).rows[0].content, "Text");
  await db.query("delete from public.notes where id in ($1,$2)", [noteId, plainId]);
});

test("note images persist atomically, accept image-only notes and follow lead access on read", async () => {
  const image = { filename: "admission.png", type: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6OXsAAAAASUVORK5CYII=" };
  const noteId = (await asUser(owner, tx => tx.query("select public.add_live_lead_note($1,'',$2::jsonb) as id", [source, JSON.stringify([image])]))).rows[0].id;
  const note = (await db.query("select content,user_id from public.notes where id=$1", [noteId])).rows[0];
  assert.equal(note.content, "");
  assert.equal(note.user_id, owner);
  const images = (await asUser(owner, tx => tx.query("select id,filename,mime_type,octet_length(image_data) as bytes from public.note_images where note_id=$1", [noteId]))).rows;
  assert.equal(images.length, 1);
  assert.equal(images[0].filename, "admission.png");
  assert.equal(images[0].mime_type, "image/png");
  assert.equal(images[0].bytes, Buffer.from(image.data, "base64").length);
  assert.equal((await asUser(outsider, tx => tx.query("select id from public.note_images where note_id=$1", [noteId]))).rows.length, 0);
  assert.equal((await asUser(owner, tx => tx.query("select id from public.note_images where note_id=$1", [noteId]), false)).rows.length, 0);
  await assert.rejects(asUser(outsider, tx => tx.query("select public.add_live_lead_note($1,'forged',$2)", [source, JSON.stringify([image])])), /scope/);
  await assert.rejects(asUser(owner, tx => tx.query("insert into public.note_images(note_id,filename,mime_type,image_data) values($1,'forged','image/png',decode($2,'base64'))", [noteId, image.data])), /permission denied/);
  const before = (await db.query("select count(*)::int as count from public.notes where lead_id=$1", [source])).rows[0].count;
  for (const badImages of [[image, { ...image, type: "image/jpeg" }], [image, image, image, image], [], [{ ...image, data: Buffer.from("<svg>unsafe</svg>").toString("base64") }]]) {
    await assert.rejects(asUser(owner, tx => tx.query("select public.add_live_lead_note($1,'Invalid image fixture',$2)", [source, JSON.stringify(badImages)])), /image|contents/i);
  }
  assert.equal((await db.query("select count(*)::int as count from public.notes where lead_id=$1", [source])).rows[0].count, before);
  await db.query("insert into public.user_permission_overrides(user_id,permission_key,allowed) values($1,'leads.edit',false)", [owner]);
  try {
    await assert.rejects(asUser(owner, tx => tx.query("select public.add_live_lead_note($1,'denied',$2)", [source, JSON.stringify([image])])), /permission/);
  } finally { await db.query("delete from public.user_permission_overrides where user_id=$1 and permission_key='leads.edit'", [owner]); }
  const rollback = new Error("rollback archived image check");
  await assert.rejects(db.transaction(async tx => {
    await tx.query("update public.leads set is_archived=true where id=$1", [source]);
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: owner, session_id: sessions[owner] })]);
    assert.equal((await tx.query("select id from public.note_images where note_id=$1", [noteId])).rows.length, 0);
    throw rollback;
  }), error => error === rollback);
  await db.query("delete from public.notes where id=$1", [noteId]);
  assert.equal((await db.query("select id from public.note_images where note_id=$1", [noteId])).rows.length, 0);
});

test("note images accept exactly 5 MB and reject larger images atomically at the database boundary", async () => {
  const bytes = Buffer.alloc(5000000);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(bytes);
  const image = { filename: "large.png", type: "image/png", data: bytes.toString("base64") };
  const noteId = (await asUser(owner, tx => tx.query("select public.add_live_lead_note($1,'5 MB boundary',$2) as id", [source, JSON.stringify([image])]))).rows[0].id;
  assert.equal((await db.query("select octet_length(image_data) as bytes from public.note_images where note_id=$1", [noteId])).rows[0].bytes, 5000000);
  const tooLarge = { ...image, data: Buffer.concat([bytes, Buffer.from([0])]).toString("base64") };
  await assert.rejects(asUser(owner, tx => tx.query("select public.add_live_lead_note($1,'Oversized image fixture',$2)", [source, JSON.stringify([tooLarge])])), /5 MB|Invalid image/);
  assert.equal((await db.query("select id from public.notes where content='Oversized image fixture'")).rows.length, 0);
  await assert.rejects(db.query("update public.note_images set image_data=image_data || decode('00','hex') where note_id=$1", [noteId]), /note_images_image_data_check/);
  await db.query("delete from public.notes where id=$1", [noteId]);
});

test("transactional merge moves every lead_id FK and preserves parent-linked records and lead snapshots", async () => {
  await db.query("insert into public.notes(lead_id,user_id,content) values($1,$2,'Original note')", [source, owner]);
  await db.query("insert into public.emails(lead_id,user_id,subject,body,to_email) values($1,$2,'Subject','Body','student@example.test')", [source, owner]);
  const call = (await db.query("insert into public.calls(lead_id,user_id,direction) values($1,$2,'outbound') returning id", [source, owner])).rows[0].id;
  await db.query("insert into public.scheduled_calls(lead_id,user_id,scheduled_at) values($1,$2,now())", [source, owner]);
  await db.query("update public.scheduled_calls set schedule_revision=40 where lead_id=$1", [source]);
  const meeting = (await db.query("insert into public.meetings(lead_id,host_id,title,start_at,duration_min) values($1,$2,'Original meeting',now(),30) returning id", [source, owner])).rows[0].id;
  const invoice = (await db.query("insert into public.invoices(lead_id,created_by,invoice_no,subtotal,total) values($1,$2,'MERGE-TEST',100,100) returning id", [source, owner])).rows[0].id;
  await db.query("insert into public.chat_sessions(lead_id,channel) values($1,'website')", [source]);
  await db.query("insert into public.gmail_messages(user_id,gmail_message_id,lead_id,subject) values($1,'merge-test-message',$2,'Original inbox message')", [owner,source]);
  await db.query("insert into public.assignment_log(lead_id,assigned_to,reason) values($1,$2,'Initial assignment')", [source, owner]);
  await db.query("insert into public.meeting_attendees(meeting_id,lead_email) values($1,'student@example.test')", [meeting]);
  await db.query("insert into public.invoice_items(invoice_id,description,quantity,unit_price,amount) values($1,'Course',1,100,100)", [invoice]);
  await db.query("insert into public.ivr_events(call_id,provider_event,payload) values($1,'completed','{}')", [call]);
  await db.exec(`alter table public.notes add constraint test_merge_rollback check (lead_id <> '${target}'::uuid)`);
  await assert.rejects(asUser(owner, (tx) => tx.query("select public.merge_live_leads($1,$2)", [source,target])), /test_merge_rollback/);
  assert.equal((await db.query("select lead_id from public.invoices where id=$1", [invoice])).rows[0].lead_id, source);
  assert.equal((await db.query("select is_archived from public.leads where id=$1", [source])).rows[0].is_archived, false);
  assert.equal((await db.query("select id from public.merge_logs where merged_lead_id=$1", [source])).rows.length, 0);
  await db.exec("alter table public.notes drop constraint test_merge_rollback");
  const result = (await asUser(owner, (tx) => tx.query("select public.merge_live_leads($1,$2) as result", [source, target]))).rows[0].result;
  assert.equal(result.id, target);
  assert.equal(result.movedRecords.notes, 1);
  for (const table of ["notes", "emails", "calls", "scheduled_calls", "meetings", "invoices", "chat_sessions", "assignment_log", "gmail_messages"]) {
    assert.equal((await db.query(`select id from public.${table} where lead_id=$1`, [source])).rows.length, 0);
    assert.equal((await db.query(`select id from public.${table} where lead_id=$1`, [target])).rows.length, 1);
  }
  assert.equal((await db.query("select lead_id from public.calls where id=$1", [call])).rows[0].lead_id, target);
  assert.equal((await db.query("select lead_id from public.meetings where id=$1", [meeting])).rows[0].lead_id, target);
  assert.equal((await db.query("select lead_id from public.invoices where id=$1", [invoice])).rows[0].lead_id, target);
  assert.equal((await db.query("select meeting_id from public.meeting_attendees where meeting_id=$1", [meeting])).rows[0].meeting_id, meeting);
  assert.equal((await db.query("select invoice_id from public.invoice_items where invoice_id=$1", [invoice])).rows[0].invoice_id, invoice);
  assert.equal((await db.query("select call_id from public.ivr_events where call_id=$1", [call])).rows[0].call_id, call);
  const archived = (await db.query("select is_archived,merged_into_id from public.leads where id=$1", [source])).rows[0];
  assert.equal(archived.is_archived, true); assert.equal(archived.merged_into_id, target);
  assert.equal((await db.query("select name from public.leads where id=$1", [target])).rows[0].name, "Target");
  assert.ok((await db.query("select call_schedule_revision from public.leads where id=$1", [target])).rows[0].call_schedule_revision > 40);
  const log = (await db.query("select * from public.merge_logs where merged_lead_id=$1", [source])).rows[0];
  assert.equal(log.master_lead_id, target); assert.equal(log.user_id, owner);
  assert.equal(log.field_choices_json.source_snapshot.name, "Source");
  assert.equal((await db.query("select id from public.activities where lead_id=$1", [source])).rows.length, 0);
  assert.equal((await db.query("select id from public.activities where lead_id=$1 and type='merged'", [target])).rows.length, 1);
  await assert.rejects(asUser(owner, (tx) => tx.query("select public.merge_live_leads($1,$2)", [source, target])), /active.*scope/);
});
