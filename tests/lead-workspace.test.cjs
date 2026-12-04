const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const id = "10000000-0000-4000-8000-000000000001";
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function fixture({ missingLead = false, denied = false, errorTable, mailboxError = false, leadGate, metadataGate, authorError = false, missingAuthor = false,
  role = "admin", permissions = ["leads.view"], stage = "Closed Won", archived = false, merged = false } = {}) {
  const reads = [];
  const metadataReads = [];
  let mailboxReads = 0;
  let duplicateReads = 0;
  const modifierReads = [];
  const authorReads = [];
  const rows = {
    notes: [{ id: "note", content: "Private note", user_id: "former-author", edited_by_name: "Latest editor" }],
    emails: [{ id: "email", body: "Private message" }],
    activities: [{ id: "activity", type: "updated" }],
    leads: { custom_fields: {}, call_schedule_revision: 0 },
    scheduled_calls: [],
  };
  const supabase = {
    from(table) {
      const read = { table, filters: [] };
      reads.push(read);
      const query = {
        select(columns, options) { read.columns = columns; read.options = options; return query; },
        eq(key, value) { read.filters.push([key, value]); return query; },
        order() { return query; },
        single() { return query; },
        then(resolve, reject) {
          return Promise.resolve({
            data: read.options?.head ? null : rows[table],
            count: read.options?.count ? 7 : null,
            error: table === errorTable ? new Error(`${table} read failed`) : null,
          }).then(resolve, reject);
        },
      };
      return query;
    },
    rpc: async () => { duplicateReads++; return { data: [], error: null }; },
  };
  const mocks = {
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    "@/lib/crm-data": {
      fetchLead: async () => { if (leadGate) await leadGate; return missingLead ? null : { id, stage, isArchived: archived, mergedIntoId: merged ? "merged-record" : undefined }; },
      fetchProfiles: async () => { metadataReads.push("profiles"); if (metadataGate) await metadataGate; return []; },
      fetchStages: async () => { metadataReads.push("stages"); if (metadataGate) await metadataGate; return []; },
    },
    "@/lib/server/auth": {
      HttpError,
      requireUser: async permission => {
        assert.equal(permission, undefined);
        if (denied) throw new HttpError(403, "Permission denied.");
        return { supabase, user: { id: "actor", email: "actor@example.test", profile: { role }, permissions } };
      },
      jsonError: error => Response.json({ error: error.message }, { status: error.status ?? 500 }),
    },
    "@/lib/live-leads": {
      uuid: value => value,
      fetchLeadConfiguration: async () => { metadataReads.push("configuration"); if (metadataGate) await metadataGate; return { fields: [] }; },
      dbError: error => { if (error) throw error; },
    },
    "@/lib/server/login": {},
    "@/lib/server/lead-modifiers": { fetchLeadModifiers: async (_client, ids) => {
      modifierReads.push(ids);
      return [{ modifier_id: "outside", full_name: "Outside Editor" }];
    } },
    "@/lib/supabase/server": { getSupabaseAdminClient: () => ({ from(table) {
      assert.equal(table, "profiles");
      return { select(columns) {
        assert.equal(columns, "id,full_name");
        return { in(column, ids) {
          assert.equal(column, "id");
          authorReads.push(ids);
          return { returns: async () => ({ data: missingAuthor ? [] : [{ id: "former-author", full_name: "Original Author" }], error: authorError ? new Error("Author lookup failed") : null }) };
        } };
      } };
    } }) },
    "@/lib/server/operational-gmail": { currentGmailMailbox: async () => {
      mailboxReads++;
      if (mailboxError) throw new Error("Mailbox unavailable.");
      return { email: "actor@example.test" };
    } },
  };
  const source = ts.transpileModule(readFileSync(path.join(__dirname, "..", "src", "app", "api", "leads", "[id]", "route.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
  }).outputText;
  const api = {};
  new Function("exports", "require", source)(api, name => mocks[name] ?? require(name));
  return {
    reads, metadataReads, modifierReads, authorReads, mailboxReads: () => mailboxReads, duplicateReads: () => duplicateReads,
    get: suffix => api.GET(new Request(`https://crm.example/api/leads/${id}${suffix}`), { params: Promise.resolve({ id }) }),
  };
}

test("initial overview omits note/email bodies, activity and mailbox work while retaining scoped counts", async () => {
  const f = fixture({ mailboxError: true });
  const response = await f.get("?section=overview");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const data = await response.json();
  assert.equal(data.lead.modifiedBy, "Outside Editor");
  assert.deepEqual(f.modifierReads, [[id]]);
  assert.deepEqual(data.counts, { notes: 7, emails: 7 });
  assert.deepEqual(data.notes, []);
  assert.deepEqual(data.emails, []);
  assert.deepEqual(data.activities, []);
  assert.equal(f.mailboxReads(), 0);
  assert.ok(!f.reads.some(read => read.table === "activities"));
  for (const table of ["notes", "emails"]) {
    const read = f.reads.find(read => read.table === table);
    assert.deepEqual(read.options, { count: "exact", head: true });
    assert.deepEqual(read.filters, [["lead_id", id]]);
  }
});

test("overview starts shared metadata while the scoped lead read is still pending", async () => {
  let release;
  const leadGate = new Promise(resolve => { release = resolve; });
  const f = fixture({ leadGate });
  const response = f.get("?section=overview");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.metadataReads.sort(), ["configuration", "profiles", "stages"]);
  assert.equal(f.reads.length, 0, "related records wait for the lead scope check");
  release();
  assert.equal((await response).status, 200);
});

test("slow metadata does not delay authorized lead-related reads", async () => {
  let release;
  const metadataGate = new Promise(resolve => { release = resolve; });
  const f = fixture({ metadataGate });
  const response = f.get("?section=overview");
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(f.reads.some(read => read.table === "scheduled_calls"));
  release();
  assert.equal((await response).status, 200);
});

test("record-only details skip all shared metadata reads but preserve scope and current identity", async () => {
  const f = fixture();
  const response = await f.get("?section=overview&metadata=0");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("server-timing"), /auth;dur=\d+, lead;dur=\d+, related;dur=\d+/);
  const data = await response.json();
  assert.deepEqual(f.metadataReads, []);
  for (const key of ["stages", "profiles", "configuration"]) assert.equal(key in data, false);
  assert.equal(data.lead.id, id);
  assert.equal(data.user.id, "actor");
  assert.equal(data.canScheduleCall, true);
  assert.deepEqual(data.counts, { notes: 7, emails: 7 });
  const full = fixture();
  await full.get("?section=overview");
  assert.deepEqual(full.metadataReads.sort(), ["configuration", "profiles", "stages"]);
  const denied = fixture({ denied: true });
  assert.equal((await denied.get("?section=overview&metadata=0")).status, 403);
  assert.deepEqual(denied.reads, []);
});
test("related sections fetch only the requested history and resolve Gmail only for Emails", async () => {
  for (const section of ["note", "email", "calls", "invoices", "courses"]) {
    const f = fixture();
    const data = await (await f.get(`?section=${section}`)).json();
    assert.equal(data.notes.length, section === "note" ? 1 : 0);
    assert.equal(data.emails.length, section === "email" ? 1 : 0);
    assert.equal(data.activities.length, 0);
    assert.equal(f.mailboxReads(), section === "email" ? 1 : 0);
    for (const read of f.reads.filter(read => ["notes", "emails", "scheduled_calls"].includes(read.table))) {
      assert.ok(read.filters.some(([key, value]) => key === "lead_id" && value === id));
    }
  }
});

test("record and call timelines explicitly opt in to activity reads", async () => {
  for (const section of ["overview", "calls"]) {
    const f = fixture();
    const data = await (await f.get(`?section=${section}&history=1`)).json();
    assert.equal(data.activities.length, 1);
    assert.equal(f.mailboxReads(), 0);
  }
});

test("note sections resolve original authors without relying on active assignment metadata", async () => {
  for (const suffix of ["?section=note&metadata=0", "?section=workspace&metadata=0"]) {
    const f = fixture();
    const response = await f.get(suffix);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.notes[0].author_name, "Original Author");
    assert.equal(data.notes[0].edited_by_name, "Latest editor");
    assert.deepEqual(f.authorReads, [["former-author"]]);
    assert.deepEqual(f.metadataReads, []);
    assert.equal("profiles" in data, false, "historical authors do not become assignment options");
  }
});

test("note author lookup errors are explicit and a missing profile never becomes the editor", async () => {
  const failed = fixture({ authorError: true });
  const response = await failed.get("?section=note");
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /Author lookup failed/);
  const missing = fixture({ missingAuthor: true });
  const data = await (await missing.get("?section=note")).json();
  assert.equal(data.notes[0].author_name, null);
  assert.equal(data.notes[0].edited_by_name, "Latest editor");
  const overview = fixture();
  await overview.get("?section=overview");
  assert.deepEqual(overview.authorReads, [], "count-only requests do not read author profiles");
  for (const options of [{ missingLead: true }, { denied: true }]) {
    const f = fixture(options);
    assert.ok((await f.get("?section=note")).status >= 400);
    assert.deepEqual(f.authorReads, [], "inaccessible notes do not authorize a profile lookup");
  }
});

test("legacy detail requests preserve all histories and mailbox information", async () => {
  const f = fixture();
  const data = await (await f.get("")).json();
  assert.equal(data.notes.length, 1);
  assert.equal(data.emails.length, 1);
  assert.equal(data.activities.length, 1);
  assert.equal(f.mailboxReads(), 1);
});

test("one authorized workspace preparation loads every related history with only one mailbox read", async () => {
  const f = fixture();
  const response = await f.get("?section=workspace&metadata=0");
  assert.equal(response.status, 200);
  const data = await response.json();
  for (const key of ["notes", "activities", "emails"]) assert.equal(data[key].length, 1);
  assert.deepEqual(data.sectionErrors, {});
  assert.deepEqual(f.metadataReads, []);
  assert.equal(f.mailboxReads(), 1);
  for (const read of f.reads.filter(read => ["notes", "emails", "activities", "scheduled_calls"].includes(read.table))) {
    assert.ok(read.filters.some(([key, value]) => key === "lead_id" && value === id));
  }
});

test("preparation reports failed sections without preventing other related lists from loading", async () => {
  const f = fixture({ errorTable: "notes", mailboxError: true });
  const response = await f.get("?section=workspace");
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.match(data.sectionErrors.note, /could not be loaded/);
  assert.match(data.sectionErrors.email, /Mailbox/);
  assert.equal(data.activities.length, 1);
  assert.equal(data.emails.length, 1);
  assert.equal(data.mailbox, null);
});

test("invalid sections, inaccessible leads and denied permissions do not run related queries", async () => {
  for (const [options, suffix, status] of [
    [{}, "?section=invalid", 400],
    [{ missingLead: true }, "?section=overview", 404],
    [{ denied: true }, "?section=email", 403],
    [{ denied: true }, "?section=workspace", 403],
    [{ missingLead: true }, "?section=workspace", 404],
  ]) {
    const f = fixture(options);
    assert.equal((await f.get(suffix)).status, status);
    assert.equal(f.reads.length, 0);
    assert.equal(f.mailboxReads(), 0);
  }
});

test("count, history and mailbox failures remain visible errors rather than empty success responses", async () => {
  for (const [options, section] of [
    [{ errorTable: "notes" }, "overview"],
    [{ errorTable: "activities" }, "calls&history=1"],
    [{ errorTable: "emails" }, "email"],
    [{ mailboxError: true }, "email"],
  ]) {
    const f = fixture(options);
    const response = await f.get(`?section=${section}`);
    assert.equal(response.status, 500);
    assert.ok((await response.json()).error);
  }
});

test("Accounts can open converted lead details without mailbox or duplicate-owner access", async () => {
  for (const stage of ["Closed Won", "Already Enrolled"]) {
    const f = fixture({ role: "accounts", permissions: ["deals.view"], stage });
    const response = await f.get("?section=workspace");
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.lead.id, id);
    assert.equal(data.lead.stage, stage);
    assert.deepEqual(data.duplicates, []);
    assert.equal(data.mailbox, null);
    assert.equal(f.mailboxReads(), 0);
    assert.equal(f.duplicateReads(), 0);
    assert.ok(!data.user.permissions.includes("leads.edit"));
  }
});

test("deal-only detail access denies non-deals, archived, merged, invisible and unauthorized records", async () => {
  for (const [options, status] of [
    [{ stage: "Fresh" }, 404], [{ archived: true }, 404], [{ merged: true }, 404],
    [{ missingLead: true }, 404], [{ permissions: [] }, 403], [{ role: "manager" }, 403],
  ]) {
    const f = fixture({ role: "accounts", permissions: ["deals.view"], ...options });
    assert.equal((await f.get("?section=overview")).status, status);
    assert.deepEqual(f.reads, []);
    assert.equal(f.mailboxReads(), 0);
    assert.equal(f.duplicateReads(), 0);
  }
});
