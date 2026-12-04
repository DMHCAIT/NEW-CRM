const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, dependencies = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(join(__dirname, "..", file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(code, {
    exports, URL, URLSearchParams, Date, Error,
    require: name => name in dependencies ? dependencies[name] : require(name),
  });
  return exports;
}

const filters = load("src\\lib\\lead-filters.ts");
const analytics = load("src\\lib\\pipeline-analytics.ts", { "@/lib/lead-filters": filters });

test("grouped account options are shown once after hierarchy filtering", () => {
  const options = [
    { id: "counselor-group", name: "Alex Smith", role: "counselor", teamId: "team-1" },
    { id: "counselor-group", name: "Alex Smith", role: "counselor", teamId: "team-2" },
    { id: "counselor-2", name: "Jane", role: "counselor", teamId: "team-2" },
  ];
  assert.equal(analytics.uniquePipelineOptions(options).length, 2);
  const teamOptions = analytics.uniquePipelineOptions(options.filter(item => item.teamId === "team-2"));
  assert.equal(teamOptions.length, 2);
  assert.equal(teamOptions[0].name, "Alex Smith");
});

test("pipeline API validates filters and requires both permissions before querying", async () => {
  const calls = [];
  let user = { profile: { role: "manager" }, permissions: ["pipeline.view", "leads.view"] };
  let result = {
    summary: { total: 0, fee: 0, hotCount: 0, hotFee: 0, prospectCount: 0, prospectFee: 0, otherCount: 0, otherFee: 0, noTeamCount: 0, noTeamFee: 0, noManagerCount: 0, noManagerFee: 0, invalidFeeCount: 0 },
    options: [], breakdown: [], leads: [], hasMore: false,
  };
  class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  const { GET } = load("src\\app\\api\\pipeline\\route.ts", {
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    "@/lib/server/pipeline-analytics": load("src\\lib\\server\\pipeline-analytics.ts"),
    "@/lib/live-leads": { dbError: error => { if (error) throw error; } },
    "@/lib/server/auth": {
      HttpError,
      requireUser: async permission => {
        if (!user.permissions.includes(permission)) throw new HttpError(403, "Denied");
        return { user, supabase: { rpc: async (name, args) => { calls.push({ name, args }); return { data: result, error: null }; } } };
      },
      jsonError: error => Response.json({ error: error.message }, { status: error.status ?? 500 }),
    },
  });
  const request = suffix => new Request(`http://crm.test/api/pipeline?${suffix}`);
  const base = "start=2026-12-01&end=2026-12-31";
  let response = await GET(request(`${base}&team=40000000-0000-4000-8000-000000000003&search=Alice&offset=50`));
  assert.equal(response.status, 200);
  assert.equal(calls[0].name, "crm_pipeline_analytics");
  assert.equal(calls[0].args.p_team, "40000000-0000-4000-8000-000000000003");
  assert.equal(calls[0].args.p_offset, 50);
  assert.equal((await response.json()).role, "manager");
  result = { ...result, summary: { ...result.summary, invalidFeeCount: 1 }, leads: [{ id: "40000000-0000-4000-8000-000000000001", name: "Undated", stage: "Hot", fee: null, date: null, owner: null, team: null }] };
  response = await GET(request("start=&end="));
  assert.equal(response.status, 200);
  assert.equal(calls[1].args.p_start, null);
  assert.equal(calls[1].args.p_end, null);
  assert.equal((await response.json()).leads[0].date, null);
  for (const query of ["start=2026-02-30&end=2026-12-31", "start=2026-12-31&end=2026-12-01", "start=&end=2026-12-31", "start=2026-12-01&end=", "start=", `${base}&team=bad`, `${base}&offset=-1`]) {
    assert.equal((await GET(request(query))).status, 400);
  }
  user = { profile: { role: "manager" }, permissions: ["pipeline.view"] };
  assert.equal((await GET(request(base))).status, 403);
  user = { profile: { role: "accounts" }, permissions: ["pipeline.view", "leads.view"] };
  assert.equal((await GET(request(base))).status, 403);
  assert.equal(calls.length, 2);
  user = { profile: { role: "manager" }, permissions: ["pipeline.view", "leads.view"] };
  result = { ...result, summary: { ...result.summary, fee: "not a number" } };
  assert.equal((await GET(request(base))).status, 500);
});

test("dashboard filters fetch the selected hierarchy and ignore late responses", async t => {
  const states = [], effects = [], requests = [];
  let stateIndex = 0, effectIndex = 0;
  const react = {
    useState(initial) {
      const index = stateIndex++;
      if (!(index in states)) states[index] = typeof initial === "function" ? initial() : initial;
      return [states[index], value => { states[index] = typeof value === "function" ? value(states[index]) : value; }];
    },
    useEffect(callback, dependencies) {
      const index = effectIndex++;
      const previous = effects[index];
      if (!previous || dependencies.some((value, i) => value !== previous.dependencies[i])) {
        previous?.cleanup?.();
        effects[index] = { dependencies, callback };
      }
    },
  };
  const { PipelineAnalyticsDashboard } = load("src\\components\\pipeline-analytics.tsx", {
    react, "next/link": { default: () => null }, "@/lib/lead-filters": filters,
    "@/components/lead-filter-state": { usePipelineReturnState: () => null },
    "@/lib/lead-return": load("src\\lib\\lead-return.ts"),
    "@/lib/pipeline-analytics": analytics,
    "@/lib/crm-data": {
      apiRequest: (path, options) => new Promise(resolve => requests.push({ path, options, resolve })),
      subscribeApiWrites: () => () => {},
    },
  });

  await t.test("analytics lead links restore hierarchy, search and pagination", async () => {
    const states = [], effects = [], requests = [], snapshot = { current: null };
    let stateIndex = 0, effectIndex = 0;
    const react = {
      useState(initial) {
        const index = stateIndex++;
        if (!(index in states)) states[index] = typeof initial === "function" ? initial() : initial;
        return [states[index], value => { states[index] = typeof value === "function" ? value(states[index]) : value; }];
      },
      useEffect(callback, dependencies) {
        const index = effectIndex++, previous = effects[index];
        if (!previous || dependencies.some((value, i) => value !== previous.dependencies[i])) {
          previous?.cleanup?.();
          effects[index] = { dependencies, callback };
        }
      },
    };
    const { PipelineAnalyticsDashboard } = load("src\\components\\pipeline-analytics.tsx", {
      react, "next/link": { default: () => null }, "@/lib/lead-filters": filters,
      "@/components/lead-filter-state": { usePipelineReturnState: () => snapshot },
      "@/lib/lead-return": load("src\\lib\\lead-return.ts"), "@/lib/pipeline-analytics": analytics,
      "@/lib/crm-data": {
        apiRequest: path => new Promise(resolve => requests.push({ path, resolve })),
        subscribeApiWrites: () => () => {},
      },
    });
    const initialState = { view: "analytics", manager: "manager", team: "team", counselor: "counselor", search: "Alex", offset: 0 };
    let props = { initialState };
    const collect = (node, nodes = []) => {
      if (Array.isArray(node)) node.forEach(child => collect(child, nodes));
      else if (node?.props) { nodes.push(node); collect(node.props.children, nodes); }
      return nodes;
    };
    function render() {
      stateIndex = effectIndex = 0;
      const nodes = collect(PipelineAnalyticsDashboard(props));
      for (const effect of effects) if (effect.callback) {
        effect.cleanup = effect.callback(); effect.callback = null;
      }
      return nodes;
    }
    const data = { role: "admin", options: [], breakdown: [], hasMore: true,
      leads: [{ id: "lead-1", name: "Alex", owner: "Owner", team: "Team", stage: "Hot", fee: 100, date: "2026-02-01" }],
      summary: { total: 1, fee: 100, hotCount: 1, hotFee: 100, prospectCount: 0, prospectFee: 0, otherCount: 0, noTeamCount: 0, noManagerCount: 0, invalidFeeCount: 0 } };
    render(); requests[0].resolve(data);
    await new Promise(resolve => setImmediate(resolve));
    render().find(node => node.type === "button" && node.props.children === "Next").props.onClick();
    render(); requests[1].resolve(data);
    await new Promise(resolve => setImmediate(resolve));
    const link = render().find(node => typeof node.props.href === "string" && node.props.href.startsWith("/leads/"));
    assert.equal(new URL(link.props.href, "http://localhost").searchParams.get("returnTo"), "/pipeline?restore=1");
    link.props.onClick();
    assert.deepEqual({ ...snapshot.current }, { ...initialState, offset: 50 });
    states.length = 0; effects.length = 0; props = { initialState: snapshot.current };
    const nodes = render();
    const params = new URL(requests[2].path, "http://localhost").searchParams;
    assert.equal(params.get("start"), "");
    assert.equal(params.get("end"), "");
    assert.equal(params.get("manager"), initialState.manager);
    assert.equal(params.get("team"), initialState.team);
    assert.equal(params.get("counselor"), initialState.counselor);
    assert.equal(params.get("search"), initialState.search);
    assert.equal(params.get("offset"), "50");
    assert.equal(nodes.find(node => node.props.type === "search").props.value, "Alex");
  });
  const collect = (node, nodes = []) => {
    if (Array.isArray(node)) node.forEach(child => collect(child, nodes));
    else if (node?.props) { nodes.push(node); collect(node.props.children, nodes); }
    return nodes;
  };
  function render() {
    stateIndex = effectIndex = 0;
    const nodes = collect(PipelineAnalyticsDashboard());
    for (const effect of effects) if (effect.callback) {
      effect.cleanup = effect.callback();
      effect.callback = null;
    }
    return nodes;
  }
  const select = (nodes, label) => nodes.find(node => node.type === "label" && node.props.children[0] === label).props.children[1];
  const managerId = "40000000-0000-4000-8000-000000000002";
  const otherManagerId = "40000000-0000-4000-8000-000000000004";
  const teamId = "40000000-0000-4000-8000-000000000003";
  const counselorId = "40000000-0000-4000-8000-000000000005";
  const hasBreakdown = (nodes, label) => nodes.some(node => node.type === "h2" && node.props.children[0] === label);
  const summary = { total: 1, fee: 100, hotCount: 1, hotFee: 100, prospectCount: 0, prospectFee: 0, otherCount: 0, otherFee: 0, noTeamCount: 0, noTeamFee: 0, noManagerCount: 0, noManagerFee: 0, invalidFeeCount: 0 };
  const data = {
    role: "admin", summary, breakdown: [
      { kind: "manager", id: managerId, name: "Manager", total: 1, fee: 100, hotCount: 1, prospectCount: 0 },
      { kind: "manager", id: otherManagerId, name: "Other Manager", total: 0, fee: 0, hotCount: 0, prospectCount: 0 },
    ], leads: [], hasMore: false,
    options: [
      { id: managerId, name: "Manager", role: "manager", managerId, teamId: null },
      { id: managerId, name: "Manager", role: "manager", managerId, teamId: null },
      { id: otherManagerId, name: "Other Manager", role: "manager", managerId: otherManagerId, teamId: null },
      { id: teamId, name: "Lead", role: "team_lead", managerId, teamId },
      { id: counselorId, name: "Counselor", role: "counselor", managerId, teamId },
    ],
  };
  render();
  const initialParams = new URL(requests[0].path, "http://crm.test").searchParams;
  assert.equal(requests[0].options.maxAgeMs, 30000, "mounts reuse the same fresh cache as sidebar preparation");
  assert.equal(initialParams.get("start"), "");
  assert.equal(initialParams.get("end"), "");
  requests[0].resolve(data);
  await new Promise(resolve => setImmediate(resolve));
  let nodes = render();
  assert.ok(nodes.some(node => node.type === "strong" && node.props.children === "₹100"));
  const managerOptions = select(nodes, "Manager").props.children[1];
  assert.deepEqual(Array.from(managerOptions, node => node.props.children), ["Manager", "Other Manager"]);
  const ownerOptions = select(nodes, "Lead owner").props.children[1];
  assert.deepEqual(Array.from(ownerOptions, node => node.props.children), ["Manager", "Other Manager", "Lead", "Counselor"]);
  assert.ok(hasBreakdown(nodes, "Manager"));
  assert.ok(nodes.some(node => node.type === "h2" && node.props.children[0] === "Owner"));
  assert.equal(nodes.find(node => node.props.className === "pipeline-stage-fill hot").props.style.width, "100%");
  assert.equal(nodes.find(node => node.props.className === "pipeline-stage-fill prospect").props.style.width, "0%");
  select(nodes, "Manager").props.onChange({ target: { value: managerId } });
  nodes = render();
  assert.ok(!nodes.some(node => node.type === "strong" && node.props.children === "₹100"), "old totals are hidden while filters change");
  assert.equal(new URL(requests[1].path, "http://crm.test").searchParams.get("manager"), managerId);
  select(nodes, "Team / Team Lead").props.onChange({ target: { value: teamId } });
  render();
  assert.equal(new URL(requests[2].path, "http://crm.test").searchParams.get("team"), teamId);
  requests[2].resolve({ ...data, summary: { ...summary, total: 6, hotCount: 6, fee: 200, otherCount: 5 }, breakdown: [
    ...data.breakdown,
    { kind: "team", id: teamId, name: "Lead", total: 6, fee: 200, hotCount: 6, prospectCount: 0 },
    { kind: "counselor", id: teamId, name: "Lead", total: 5, fee: 200, hotCount: 5, prospectCount: 0 },
    { kind: "counselor", id: counselorId, name: "Counselor", total: 1, fee: 0, hotCount: 1, prospectCount: 0 },
  ] });
  await new Promise(resolve => setImmediate(resolve));
  requests[1].resolve({ ...data, summary: { ...summary, fee: 999 } });
  await new Promise(resolve => setImmediate(resolve));
  nodes = render();
  assert.ok(nodes.some(node => node.type === "strong" && node.props.children === "₹200"));
  assert.ok(!nodes.some(node => node.type === "strong" && node.props.children === "₹999"));
  assert.ok(!hasBreakdown(nodes, "Manager"), "team selection hides manager totals");
  assert.ok(hasBreakdown(nodes, "Team"));
  assert.ok(hasBreakdown(nodes, "Owner"));
  assert.ok(!nodes.some(node => node.type === "p" && JSON.stringify(node.props.children).includes("Other assignments")));
  const teamOwners = select(nodes, "Lead owner").props.children[1];
  assert.deepEqual(Array.from(teamOwners, node => node.props.value), [teamId, counselorId], "team lead is selectable as an individual owner");
  const breakdownRows = nodes.filter(node => node.type === "tr" && collect(node).some(child => child.props.className === "pipeline-drilldown"));
  const values = breakdownRows.map(row => collect(row).find(child => child.props.className === "pipeline-breakdown-value").props.children);
  assert.deepEqual(values, ["6", "5", "1"], "team total and direct owner counts are rendered without substitution");
  select(nodes, "Manager").props.onChange({ target: { value: otherManagerId } });
  render();
  assert.equal(new URL(requests[3].path, "http://crm.test").searchParams.get("manager"), otherManagerId);
  assert.equal(new URL(requests[3].path, "http://crm.test").searchParams.get("team"), "");
  requests[3].resolve(data);
  await new Promise(resolve => setImmediate(resolve));
  nodes = render();
  assert.ok(hasBreakdown(nodes, "Manager"), "manager totals return after clearing the team selection");
  assert.ok(!nodes.some(node => node.type === "label" && node.props.children[0] === "Date range"));
  nodes.find(node => node.props.className === "button button-secondary pipeline-analytics-refresh").props.onClick();
  render();
  assert.equal(requests[4].options.maxAgeMs, 0, "manual refresh bypasses cached analytics");
  assert.equal(requests[4].options.usePrefetched, false);
  requests[4].resolve({ ...data, role: "counselor", summary: { ...summary, total: 0, fee: 0, hotCount: 0, hotFee: 0 }, breakdown: [] });
  await new Promise(resolve => setImmediate(resolve));
  nodes = render();
  assert.ok(nodes.some(node => node.props.className === "pipeline-insight-empty"));
  assert.ok(!nodes.some(node => node.props.className === "pipeline-stage-fill hot"));
  assert.ok(!nodes.some(node => node.type === "label" && node.props.children[0] === "Manager"));
  assert.ok(!nodes.some(node => node.type === "h2" && node.props.children === "Manager-wise breakdown"));
  nodes.find(node => node.props.className === "button button-secondary pipeline-analytics-refresh").props.onClick();
  render();
  const allDatesParams = new URL(requests[5].path, "http://crm.test").searchParams;
  assert.equal(allDatesParams.get("start"), "");
  assert.equal(allDatesParams.get("end"), "");
  requests[5].resolve({ ...data, summary: { ...summary, invalidFeeCount: 1 }, leads: [{ id: "lead-1", name: "Undated", owner: null, team: null, stage: "Hot", fee: null, date: null }] });
  await new Promise(resolve => setImmediate(resolve));
  nodes = render();
  assert.ok(nodes.some(node => node.type === "td" && node.props.children === "—"));
  assert.ok(nodes.some(node => node.type === "td" && node.props.children === "Invalid amount"));
  assert.ok(nodes.some(node => node.props.role === "status" && Array.isArray(node.props.children) && node.props.children[0] === "1"));
});
