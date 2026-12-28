const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, mkdirSync, writeFileSync, existsSync } = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const root = path.join(__dirname, "..");
const id = "10000000-0000-4000-8000-000000000001";
const profile = { id, fullName: "Admissions Administrator", email: "admin@example.com", role: "super_admin", status: "active", reportingTo: null, phone: "", ivrExtension: "" };
const permissions = ["dashboard.view", "leads.view", "leads.create", "leads.edit", "leads.assign", "leads.delete", "leads.merge", "leads.import", "pipeline.view", "reports.view", "reports.export", "users.view", "users.manage", "settings.manage", "access.manage", "meetings.view", "invoices.view", "automations.view", "integrations.view"];
const user = { id, email: profile.email, profile, permissions };
const stages = [{ id: "stage-1", name: "New enquiry", color: "#3d75cb", is_terminal: false }, { id: "stage-2", name: "Application under review", color: "#7357a5", is_terminal: false }, { id: "stage-3", name: "Enrolled", color: "#159447", is_terminal: true }];
const lead = { id: "lead-1", name: "Alex Morgan", phone: "+919876543210", altPhone: "", email: "alex@example.com", country: "India", course: "Clinical research", qualification: "Graduate", source: "Website", stage: stages[0].name, stageId: stages[0].id, assignee: profile.fullName, assigneeId: id, followUp: "21 Oct 2026", followUpAt: "2020-01-01T09:00:00Z", createdAt: "2026-10-21T09:00:00Z", modifiedAt: "2026-10-21T09:00:00Z", modifiedBy: profile.fullName, closureFee: 25000, customFields: {} };
const manyScheduledCalls = Array.from({ length: 30 }, (_, index) => ({ id: `scheduled-${index}`, user_id: id, scheduled_at: new Date(Date.UTC(index < 20 ? 2099 : 2020, 11, index + 1, 10)).toISOString(), status: "scheduled" }));
const configuration = {
  fields: [
    { name: "Preferred campus", active: true, type: "dropdown", options: ["Delhi", "Dubai"] },
    { name: "Counselor note", active: true, type: "text", options: [] },
  ],
  duplicateFields: "phone_email",
  creationPolicy: "block",
  picklists: {
    countryCode: ["India (+91)"],
    country: ["India"],
    qualification: ["MBBS"],
    category: ["Certificate"],
    course: ["Clinical cardiology"],
    source: ["Website"],
  },
};
const filter = { id: "filter-1", name: "All accessible leads", criteria: [], matchMode: "all", query: "", quickView: "All accessible leads" };
const live = { user, leads: [lead], profiles: [profile], stages, configuration, filters: [{ id: filter.id, name: filter.name, filter_json: filter }], columns: null };
const report = { id: "report-1", name: "Admissions overview", filter, columns: ["name", "email", "stage"], savedAt: "2026-10-21T09:00:00Z" };
const session = { session_id: "10000000-0000-4000-8000-000000000099", user_id: id, email: profile.email, signed_in_at: "2026-10-21T09:00:00Z", last_seen_at: "2026-10-21T09:30:00Z", expires_at: "2030-01-01T00:00:00Z", device: "Windows computer" };
const configured = { configured: true, missing: [], required: ["PROVIDER_CLIENT_ID"] };
const unconfigured = { configured: false, missing: ["PROVIDER_CLIENT_ID"], required: ["PROVIDER_CLIENT_ID"] };
const Link = ({ children, prefetch, ...props }) => React.createElement("a", props, children);
let currentPath = "/users";

function load(relative, overrides = {}) {
  const filename = path.join(root, relative);
  const api = {};
  const output = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  new Function("exports", "require", output)(api, (name) => {
    if (name.endsWith(".css")) return {};
    if (name === "next/navigation" && name in overrides) return { useSearchParams: () => new URLSearchParams(), ...overrides[name] };
    if (name in overrides) return name === "@/lib/server/auth"
      ? { ...overrides[name], requirePageUser: overrides[name].requirePageUser ?? overrides[name].requireUser }
      : overrides[name];
    if (name === "@/lib/server/auth") return { ...server, requirePageUser: server.requireUser };
    if (name === "@/lib/server/lead-list") return { fetchLeadListData: async () => ({ ...live, hasMore: false, nextCursor: null }) };
    if (name === "@/lib/server/dashboard-summary") return { fetchDashboardSummary: async () => {
      const source = overrides["@/lib/crm-data"] ?? crm;
      const actor = await (overrides["@/lib/server/auth"] ?? server).requireUser();
      return dashboardSummary(await source.fetchLeads(), actor.user);
    } };
    if (name === "next/link") return { __esModule: true, default: Link };
    if (name === "next/dynamic") return { __esModule: true, default: loader => {
      const source = loader.toString();
      if (source.includes("@/components/invoice-workspace")) return load("src\\components\\invoice-workspace.tsx", overrides).InvoiceWorkspace;
      if (source.includes("@/components/course-catalog")) return load("src\\components\\course-catalog.tsx", overrides).CourseCatalog;
      throw new Error("Unmapped dynamic UI fixture.");
    } };
    if (name === "next/navigation") return { usePathname: () => currentPath, useSearchParams: () => new URLSearchParams(), useParams: () => ({ id: relative === "src\\app\\leads\\[id]\\page.tsx" ? lead.id : "report-1", mode: "list" }), useRouter: () => ({ push() {}, replace() {}, prefetch() {} }), notFound() { throw new Error("Not found"); } };
    if (name.startsWith("@/")) {
      const base = name.replace("@/", "src\\").replaceAll("/", "\\");
      return load(`${base}${existsSync(path.join(root, `${base}.ts`)) ? ".ts" : ".tsx"}`, overrides);
    }
    if (name.startsWith(".")) {
      const resolved = path.relative(root, path.resolve(path.dirname(filename), `${name}.tsx`));
      return load(resolved, overrides);
    }
    return require(name);
  });
  return api;
}

function hookStates(values) {
  let index = 0;
  return { ...React, useState: (initial) => [index < values.length ? values[index++] : typeof initial === "function" ? initial() : initial, () => {}], useRef: initial => ({ current: initial }), useEffect() {} };
}
function integrationPageStates({ sourceForm = false, channel = "website", selected = null } = {}) {
  return [sourceForm, channel, "", "stage-1", "", "", null, false, "", null, "",
    selected, false, "", "", false, "", "All integrations", ""];
}
class TestApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}
const crm = {
  ApiError: TestApiError,
  formatDateTime: (value) => value ? new Date(value).toLocaleString("en-IN") : "",
  apiRequest: async () => ({}), errorMessage: (error) => error.message,
  prefetchApiRead: async () => ({}),
  getCachedApiRead: () => undefined,
  getPreparedApiRead: () => undefined,
  getApiReadSnapshot: () => undefined,
  fetchLeads: async () => [lead], fetchStages: async () => stages,
  fetchProfiles: async () => [profile],
};
const actualLeads = load("src\\lib\\live-leads-client.tsx", { "@/lib/crm-data": crm });
const op = load("src\\app\\integrations\\operational-ui.tsx");
const integrationDefinitions = load("src\\lib\\integration-definitions.ts").integrationDefinitions;
const integrationSettings = integrationDefinitions.map(definition => ({
  provider: definition.id, source: "crm", revision: "10000000-0000-4000-8000-000000000011",
  values: Object.fromEntries(definition.fields.filter(field => !field.secret).map(field => [field.key, ({
    SMTP_HOST: "smtp.example.com", SMTP_PORT: "587", SMTP_USER: "finance@example.com", SMTP_FROM: "Finance <finance@example.com>", SMTP_SECURE: "false",
    GOOGLE_CLIENT_ID: "web-client.apps.googleusercontent.com", GOOGLE_REDIRECT_URI: "https://crm.example/api/auth/gmail/callback",
    FACEBOOK_APP_ID: "123456", FACEBOOK_GRAPH_VERSION: "v25.0",
  })[field.key] ?? "configured-value"])),
  saved: Object.fromEntries(definition.fields.map(field => [field.key, true])),
  testedAt: null, testStatus: null, testMessage: null,
}));
const operational = (data) => ({ data, error: "", message: "", loading: false, busy: false, refresh() {}, mutate() {} });
const shell = load("src\\components\\app-shell.tsx", { "@/lib/crm-data": crm }).AppShell;
const baseline = { "@/lib/crm-data": crm };

async function renderPage(file, { states, overrides = {}, shellUser = user, searchParams = {} } = {}) {
  const all = { ...baseline, ...overrides, ...(states ? { react: hookStates(states) } : {}) };
  const Component = load(file, all).default;
  const content = Component.constructor.name === "AsyncFunction" ? await Component({ searchParams: Promise.resolve(searchParams) }) : React.createElement(Component);
  return renderToStaticMarkup(React.createElement(shell, { user: shellUser }, content));
}

const operations = {
  "/api/courses": { courses: [{ id: "course-1", name: "Clinical research", price_inr: 25000, price_usd: 250, price_ibmp_usd: 400, is_active: true }], companies: [
    { code: "DMHCA", legal_name: "DMHCA", address: "Company billing address", tax_id: "", primary_color: "#800020", accent_color: "#f7cbd7" },
    { code: "IBMP", legal_name: "IBMP", address: "Company billing address", tax_id: "", primary_color: "#0b1e3b", accent_color: "#d7b770" },
  ], canManage: true },
  "/api/meetings": { meetings: [{ id: "meeting-1", title: "Admissions consultation", lead_id: lead.id, host_id: id, join_url: null, start_at: "2026-10-21T09:00:00Z", duration_min: 30, status: "scheduled", zoom_meeting_id: null }], leads: [lead], userId: id, canManage: true, zoom: unconfigured },
  "/api/invoices": { invoices: [{ id: "invoice-1", invoice_no: "DMHCA-2026-001", lead_id: lead.id, created_by: id, subtotal: 25000, total: 25000, currency: "INR", tax_amount: 0, discount_amount: 0, discount_percent: 0, payment_type: "one_shot", course_total: 25000, parent_invoice_id: null, payment_verified_by: null, razorpay_short_url: null, razorpay_payment_link_id: null, email_message_id: null, email_lock_at: null, status: "pending_approval", created_at: "2026-10-21T09:00:00Z", due_date: "2026-11-01", invoice_items: [{ description: "Clinical research admission", quantity: 1, unit_price: 25000, amount: 25000 }], invoice_approvals: [] }], leads: [lead], profiles: [{ id, full_name: profile.fullName }], userId: id, canCreate: true, canApprove: true, razorpay: unconfigured, smtp: configured },
  "/api/automations": { automations: [{ id: "rule-1", name: "Follow-up reminder", trigger_config: { type: "manual" }, actions_json: [{ type: "notify_me", days: 1 }], is_active: true }], logs: [], leads: [lead], canManage: true, canEditLeads: true },
  "/api/integrations": { integrations: integrationDefinitions.map(definition => ({ ...configured, id: definition.id, name: definition.name, detail: definition.detail })), unsupported: [], note: "Saved configuration is not proof of a working connection." },
  "/api/integrations/settings": { canManage: true, settings: integrationSettings, appUrl: "https://crm.example" },
  "/api/integrations/telecmi": { canManage: true, users: [{ id, full_name: profile.fullName, email: profile.email, status: "active" }], mappings: [] },
  "/api/integrations/facebook-pages": { pages: [{ page_id: "12345678", page_name: "Admissions India", is_active: true, tokenConfigured: true, tokenMask: "********", created_at: "2026-10-23T09:00:00Z", updated_at: "2026-10-23T09:00:00Z" }] },
  "/api/integrations/sources": { sources: [{ id: "source-1", name: "Website enquiry", is_active: true, allowed_origins: [], intake_source_settings: { channel: "website", owner_id: id, stage_id: "stage-1", facebook_page_id: null, facebook_form_id: null } }], owners: [{ id, full_name: profile.fullName }], stages, canManage: true },
  "/api/integrations/gmail": { connection: null, messages: [], canSync: true, canConnect: true },
};
const opMock = { ...op, useOperationalData: (url) => operational(operations[url]) };
const emptyIntegrationOperations = {
  ...operations,
  "/api/integrations/facebook-pages": { pages: [] },
  "/api/integrations/sources": { ...operations["/api/integrations/sources"], sources: [] },
};
const emptyIntegrationMock = { ...op, useOperationalData: url => operational(emptyIntegrationOperations[url]) };
const liveMock = { ...actualLeads, useDebouncedValue: value => value, useLiveLeadData: () => ({ data: live, loading: false, error: "", reload() {}, setError() {} }) };
function dashboardSummary(records, actor) {
  const { dashboardScope, dashboardGroups, dashboardCombinationGroups, isDashboardConversion } = load("src\\lib\\dashboard.ts");
  const rows = dashboardScope(actor, records, [profile]);
  const today = new Date().toISOString().slice(0, 10);
  const terminal = new Set(stages.filter(stage => stage.is_terminal).map(stage => stage.name));
  const due = rows.filter(row => row.followUpAt && !terminal.has(row.stage));
  const groups = field => dashboardGroups(rows, field).map(group => ({ ...group, stages: Object.fromEntries(group.stages) }));
  const leaders = field => groups(field).filter(group => group.converted > 0).sort((a,b) => b.rate-a.rate || b.converted-a.converted || a.name.localeCompare(b.name)).slice(0,8);
  const daily = {};
  for (const row of rows) if (row.createdAt) daily[row.createdAt.slice(0,10)] = (daily[row.createdAt.slice(0,10)] ?? 0) + 1;
  return {
    total: rows.length, newToday: rows.filter(row => row.createdAt?.startsWith(today)).length,
    converted: rows.filter(isDashboardConversion).length, overdue: due.filter(row => row.followUpAt.slice(0,10) < today).length,
    dueToday: due.filter(row => row.followUpAt.startsWith(today)).length, daily,
    stages: [...new Set(rows.map(row => row.stage))].map(name => ({ stage_name: name, stage_id: rows.find(row => row.stage === name).stageId, total: rows.filter(row => row.stage === name).length })),
    country: groups("country").slice(0,30), course: groups("course").slice(0,30),
    countryLeaders: leaders("country"), courseLeaders: leaders("course"),
    combinations: dashboardCombinationGroups(rows).slice(0,30),
  };
}
const accessData = { profiles: [profile], overrides: [], roles: ["leads.view", "leads.create", "leads.edit", "users.manage", "reports.export", "settings.manage"].map((permission_key) => ({ role: "counselor", permission_key, allowed: false })) };
const query = (data) => {
  const result = { data, error: null, count: data.length };
  const chain = { then: (resolve) => resolve(result) };
  chain.is = (key, value) => {
    result.data = result.data.filter(row => (row[key] ?? null) === value);
    result.count = result.data.length;
    return chain;
  };
  chain.gt = (key, value) => {
    result.data = result.data.filter(row => row[key] > value);
    result.count = result.data.length;
    return chain;
  };
  for (const method of ["select", "order", "limit", "range"]) chain[method] = () => chain;
  return chain;
};
const server = { requireUser: async () => ({ user, supabase: { from: (table) => query(table === "notifications" ? [{ id: "note-1", type: "Follow-up", payload: { message: "Review your pending follow-ups." }, created_at: session.signed_in_at }] : [session]) } }) };
const cases = [
  ["dashboard", "src\\app\\page.tsx", { overrides: { "@/lib/server/auth": server } }],
  ["dashboard-empty", "src\\app\\page.tsx", { overrides: { "@/lib/server/auth": server, "@/lib/crm-data": { ...crm, fetchLeads: async () => [] } } }],
  ["dashboard-conversions", "src\\app\\page.tsx", { overrides: { "@/lib/server/auth": server, "@/lib/crm-data": { ...crm, fetchLeads: async () => [
    { ...lead, stage: "Closed Won", stageId: stages[2].id },
    { ...lead, id: "converted-2", name: "Maya Singh", country: "Canada", course: "Nursing", stage: "Already Enrolled", stageId: stages[2].id },
    { ...lead, id: "open-3", country: "India", course: "Nursing", stage: "Warm" },
  ] } } }],
  ["users", "src\\app\\users\\page.tsx", { states: [{ profiles: [profile], activity: [session], canManage: true, currentUserId: id }] }],
  ["users-create", "src\\app\\users\\page.tsx", { states: [{ profiles: [profile], activity: [], canManage: true, currentUserId: id }, "new", profile, "", "", false, "", null, "", "", true, null, ""] }],
  ["users-password", "src\\app\\users\\page.tsx", { states: [{ profiles: [profile], activity: [], canManage: true, currentUserId: id }, null, profile, "", "", false, "", profile, "", "", true, null, ""] }],
  ["users-delete", "src\\app\\users\\page.tsx", { states: [{ profiles: [profile], activity: [], canManage: true, currentUserId: id }, null, profile, "", "", false, "", null, "", "", true, profile, ""] }],
  ["settings", "src\\app\\settings\\page.tsx", { states: [{ stages, settings: configuration, canManagePicklists: true }, "", "", false, ""] }],
  ["access", "src\\components\\access-editor.tsx", { component: "AccessEditor", states: [accessData, "counselor", {}, "", "", false] }],
  ["access-users", "src\\components\\access-editor.tsx", { component: "AccessEditor", props: { individual: true }, states: [accessData, "", {}, "", "", false] }],
  ["leads", "src\\app\\leads\\page.tsx", { overrides: { "@/lib/live-leads-client": liveMock } }],
  ["leads-selected", "src\\app\\leads\\page.tsx", { states: [filter, "", [lead.id], false, "", "", "", 0, 50], overrides: { "@/lib/live-leads-client": liveMock } }],
  ["leads-transfer", "src\\app\\leads\\page.tsx", { states: [filter, "", [lead.id], false, "", "", "", 0, 50, [], "", false, null, false, "", null, false, "", [null], "transfer"], overrides: { "@/lib/live-leads-client": liveMock } }],
  ["leads-empty", "src\\app\\leads\\page.tsx", { overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, leads: [] }, loading: false, error: "", reload() {}, setError() {} }) } } }],
  ["leads-create", "src\\app\\leads\\new\\page.tsx", { overrides: { "@/lib/live-leads-client": liveMock } }],
  ["leads-conditions", "src\\app\\leads\\page.tsx", { states: [{ ...filter, criteria: [{ id: "stage-filter", field: "stage", operator: "in", value: stages[0].name }, { id: "date-filter", field: "createdAt", operator: "between", value: "2026-10-01", secondValue: "2026-10-31" }] }, "", [], false, "", "", "", 0, ["name", "stage"], true], overrides: { "@/lib/live-leads-client": liveMock } }],
  ["pipeline", "src\\app\\pipeline\\page.tsx", { overrides: { "@/lib/live-leads-client": liveMock } }],
  ["pipeline-empty", "src\\app\\pipeline\\page.tsx", { overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, leads: [] }, loading: false, error: "", reload() {}, setError() {} }) } } }],
  ["lead-import", "src\\app\\leads\\import\\page.tsx", { overrides: { "@/lib/live-leads-client": liveMock } }],
  ["lead-detail", "src\\app\\leads\\[id]\\page.tsx", { overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, lead, notes: [], activities: [], emails: [] }, loading: false, error: "", reload() {}, setError() {} }) } } }],
  ["lead-duplicates", "src\\app\\leads\\[id]\\page.tsx", { states: [false,false,"","","","",true,true,"","","overview"], overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, lead, notes: [], activities: [], emails: [], duplicates: [{ assignee: "Guneswari Bokam", merge_target_id: "duplicate-1" }, { assignee: "Other team counselor", merge_target_id: null }] }, loading: false, error: "", reload() {}, setError() {} }) } } }],
  ["lead-scheduled", "src\\app\\leads\\[id]\\page.tsx", { overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, lead, notes: [], activities: [], emails: [], scheduledCalls: [{ id: "call-1", user_id: id, scheduled_at: "2099-12-01T10:00:00Z", status: "scheduled" }] }, loading: false, error: "", reload() {}, setError() {} }) } } }],
  ["lead-many-calls", "src\\app\\leads\\[id]\\page.tsx", { states: [false,false,"","","","",false,false,"","","calls"], overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, lead, notes: [], activities: [{ id: "call-audit", user_id: id, type: "call", description: "Call rescheduled", created_at: lead.createdAt, meta: { actor_name: profile.fullName, changes: { scheduled_at: { before: "2099-12-01T10:00:00Z", after: "2099-12-02T10:00:00Z" } } } }], emails: [], scheduledCalls: manyScheduledCalls, canScheduleCall: false }, loading: false, error: "", reload() {}, setError() {} }) } } }],
  ["lead-audit", "src\\app\\leads\\[id]\\page.tsx", { overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, lead, notes: [], emails: [], activities: [{ id: "audit", type: "updated", description: "Lead details updated", user_id: id, created_at: lead.createdAt, meta: { actor_name: profile.fullName, changes: { course: { before: "Clinical research", after: "Clinical Embryology" }, stage_id: { before: stages[0].id, after: stages[1].id } } } }] }, loading: false, error: "", reload() {}, setError() {} }) } } }],
  ["lead-schedule", "src\\app\\leads\\[id]\\page.tsx", { states: [false, false, "", "", "", "", false, [], "", "", "overview", true, "2099-12-01T10:00", "", false], overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, lead, notes: [], activities: [], emails: [] }, loading: false, error: "", reload() {}, setError() {} }) } } }],
  ["lead-notes", "src\\app\\leads\\[id]\\page.tsx", { states: [false, false, "", "", "", "", false, [], "", "", "note"], overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, lead, notes: [{ id: "note-1", content: "Discussed course eligibility and the next admission steps.", user_id: id, created_at: lead.createdAt }], activities: [], emails: [] }, loading: false, error: "", reload() {}, setError() {} }) } } }],
  ["lead-emails", "src\\app\\leads\\[id]\\page.tsx", { states: [false, false, "", "", "", "", false, [], "", "", "email"], overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, lead, mailbox: { email: "counselor@gmail.com" }, notes: [], activities: [], emails: [{ id: "email-1", from_email: "counselor@gmail.com", to_email: lead.email, subject: "Your course information", body: "Thank you for your interest. Here are the next steps for your application.", status: "sent", direction: "outbound", created_at: lead.createdAt }] }, loading: false, error: "", reload() {}, setError() {} }) } } }],
  ["reports", "src\\app\\reports\\page.tsx", { overrides: { "@/components/reports-data-provider": { useReportsData: () => ({ user, leads: [lead], reports: [report], filters: live.filters }) } } }],
  ["report-list", "src\\app\\reports\\[id]\\[mode]\\page.tsx", { overrides: { "@/components/reports-data-provider": { useReportsData: () => ({ user, leads: [lead], reports: [report] }) } } }],
  ["report-count", "src\\app\\reports\\[id]\\[mode]\\page.tsx", { overrides: { "next/navigation": { useParams: () => ({ id: report.id, mode: "count" }) }, "@/components/reports-data-provider": { useReportsData: () => ({ user, leads: [lead], reports: [report] }) } } }],
  ["meetings", "src\\app\\meetings\\page.tsx", { states: [true, "", null, "", new Date(2026, 9, 1)], overrides: { "../integrations/operational-ui": opMock } }],
  ["invoices", "src\\app\\invoices\\page.tsx", { states: [true, "", "", "", 0, "", "", "", "", "", "", "", lead.id, null, "", "", "course-1", "DMHCA", "INR", "one_shot"], overrides: { "@/app/integrations/operational-ui": opMock } }],
  ["courses", "src\\app\\courses\\page.tsx", { overrides: { "@/app/integrations/operational-ui": opMock } }],
  ["invoice-detail", "src\\app\\invoices\\page.tsx", { states: [false, "", "", "invoice-1"], overrides: { "@/app/integrations/operational-ui": opMock } }],
  ["lead-invoices", "src\\app\\leads\\[id]\\page.tsx", { states: [false,false,"","","","",false,false,"","","invoices"], overrides: {
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, lead, notes: [], activities: [], emails: [] }, loading: false, error: "", reload() {}, setError() {} }) },
    "@/app/integrations/operational-ui": { ...op, useOperationalData: () => operational(operations["/api/invoices"]) },
  } }],
  ["lead-courses", "src\\app\\leads\\[id]\\page.tsx", { states: [false,false,"","","","",false,false,"","","courses"], overrides: {
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, lead, notes: [], activities: [], emails: [] }, loading: false, error: "", reload() {}, setError() {} }) },
    "@/app/integrations/operational-ui": opMock,
  } }],
  ["course-companies", "src\\app\\courses\\page.tsx", { states: [null, "", "active", "companies", 0], overrides: { "@/app/integrations/operational-ui": opMock } }],
  ["automations", "src\\app\\automations\\page.tsx", { states: [true, null], overrides: { "../integrations/operational-ui": opMock } }],
  ["integrations", "src\\app\\integrations\\page.tsx", { states: [true, "website", "", "stage-1", "", "", null, false, "", null, null], overrides: { "./operational-ui": opMock, "@/app/integrations/operational-ui": opMock } }],
  ["integrations-empty", "src\\app\\integrations\\page.tsx", { overrides: { "./operational-ui": emptyIntegrationMock, "@/app/integrations/operational-ui": emptyIntegrationMock } }],
  ["integrations-clean-source", "src\\app\\integrations\\page.tsx", { states: [true, "website", "", "stage-1", "", "", null, false, "", null, null], overrides: { "./operational-ui": emptyIntegrationMock, "@/app/integrations/operational-ui": emptyIntegrationMock } }],
  ["integrations-setup", "src\\app\\integrations\\page.tsx", { states: integrationPageStates({ selected: "smtp" }), overrides: { "./operational-ui": opMock, "@/app/integrations/operational-ui": opMock } }],
  ["integrations-website-guide", "src\\app\\integrations\\page.tsx", { states: integrationPageStates({ selected: "intake" }), overrides: { "./operational-ui": opMock, "@/app/integrations/operational-ui": opMock } }],
  ["integrations-meta-guide", "src\\app\\integrations\\page.tsx", { states: integrationPageStates({ selected: "facebook" }), overrides: { "./operational-ui": opMock, "@/app/integrations/operational-ui": opMock } }],
  ["integrations-facebook", "src\\app\\integrations\\page.tsx", { states: integrationPageStates({ sourceForm: true, channel: "facebook" }), overrides: { "./operational-ui": opMock, "@/app/integrations/operational-ui": opMock } }],
  ["login-activity", "src\\app\\admin\\login-activity\\page.tsx", { overrides: { "@/lib/server/auth": server } }],
  ["notifications", "src\\app\\notifications\\page.tsx", { overrides: { "@/lib/server/auth": server } }],
  ["help", "src\\app\\help\\page.tsx", {}],
];
cases.push(...cases.filter(([name]) => ["lead-notes", "lead-emails", "lead-many-calls", "lead-audit", "lead-invoices"].includes(name)).map(([name, file, options]) => {
  const states = [false,false,"","","","",false,false,"","",name === "lead-audit" ? "overview" : options.states[10],false,"","",false,Date.now(),"","timeline"];
  return [`${name}-timeline`, file, { ...options, states }];
}));

for (const [name, file, options] of cases) test(`live UI renders ${name} inside the authorized workspace`, async () => {
  currentPath = name.startsWith("users") ? "/users" : name.startsWith("integrations") ? "/integrations" : name === "dashboard" ? "/" : name === "lead-import" ? "/leads/import" : name === "lead-detail" ? "/leads/lead-1" : name === "leads-create" ? "/leads/new" : name === "access-users" ? "/settings/access/users" : name === "access" ? "/settings/access" : name.startsWith("report-") ? `/reports/report-1/${name === "report-count" ? "count" : "list"}` : name === "login-activity" ? "/admin/login-activity" : `/${name}`;
  let html;
  if (options.component) {
    const Component = load(file, { ...baseline, react: hookStates(options.states) })[options.component];
    html = renderToStaticMarkup(React.createElement(shell, { user }, React.createElement(Component, options.props)));
  } else html = await renderPage(file, options);
  assert.match(html, /class="app-layout"/);
  assert.match(html, /class="page-content"/);
  assert.match(html, /<h1/);
  assert.doesNotMatch(html, /Send password setup|Demo mode/);
  if (name === "dashboard") {
    assert.equal((html.match(/class="panel kpi-card"/g) ?? []).length, 4);
    assert.equal((html.match(/class="stage-bar-track"/g) ?? []).length, 3);
    assert.match(html, /Follow-ups needing attention/);
  }
  if (name === "users") assert.match(html, /class="table-sub">admin@example.com/);
  if (name === "meetings") {
    assert.equal((html.match(/class="calendar-cell calendar-date/g) ?? []).length, 42);
    assert.match(html, /class="operational-form"/);
  }
  if (["invoices", "automations", "integrations"].includes(name)) assert.match(html, /class="operational-form(?: invoice-form| integration-source-form)?"/);
  if (name === "lead-import") {
    assert.match(html, /<strong>Import leads<\/strong>/);
    assert.match(html, /class="import-dropzone"/);
    assert.match(html, /Download sample CSV/);
    assert.match(html, /Required columns: name, phone and email/);
    assert.match(html, /countryCode is optional/);
    const uploadMarkup = html.slice(html.indexOf("import-dropzone"), html.indexOf("import-dropzone") + 1200);
    const uploadLimit = uploadMarkup.match(/Up to ([\d.,\u00a0\u202f ]+) leads · Maximum file size 50 MB/);
    assert.ok(uploadLimit, uploadMarkup);
    assert.equal(uploadLimit[1].replace(/\D/g, ""), "200000");
    assert.match(html, /delete both sample rows before importing/);
    assert.match(html, /Notes are added to each lead.{0,8}Notes timeline/);
    assert.match(html, /accept=".csv,.xlsx/);
    assert.match(html, /choose an owner for that lead before importing/i);
  }
  if (name === "lead-detail") {
    assert.match(html, /class="lead-detail-layout lead-refined-workspace lead-crm-workspace"/);
    assert.match(html, /aria-label="Lead sections"/);
    assert.match(html, /role="tablist" aria-label="Overview views"/);
  }
  if (name === "leads") {
    assert.match(html, /class="lead-cell" href="\/leads\/lead-1">Alex Morgan<\/a>/);
    assert.doesNotMatch(html, /class="avatar"/);
  }
  if (name === "settings") {
    for (const field of ["Name", "Email", "Country code", "Phone", "Country", "Qualification", "Category", "Course", "Source", "Stage", "Assignee", "Expected closure fee", "Expected closure date"])
      assert.ok(html.includes(field), `settings field list includes ${field}`);
    assert.match(html, /Preferred campus/);
    assert.match(html, /Delhi/);
    assert.match(html, /Dubai/);
    assert.match(html, /New field type/);
  }
  if (name === "pipeline") {
    assert.match(html, /aria-label="Pipeline view"/);
    assert.match(html, /Pipeline analytics/);
    assert.match(html, />Stage list<\/button>/);
  }
  if (name === "reports") assert.match(html, /class="reports-grid"/);
  if (name === "access-users") assert.match(html, /aria-current="page">User exceptions/);
  if (name === "login-activity") {
    assert.match(html, /Sign out device/);
    assert.match(html, /Windows computer/);
    assert.doesNotMatch(html, /IP address|Device \/ browser|Mozilla|<th>Location/);
  }
  if (process.env.UI_FIXTURE_DIR) {
    const directory = process.env.UI_FIXTURE_DIR;
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, `${name}.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><title>UI validation: ${name}</title></head><body>${html}</body></html>`);
  }
});

test("compact timelines retain actor, timestamps and every field change without padded cards", async () => {
  const data = { ...live, lead, notes: [], emails: [], activities: [
    { id: "first", type: "updated", description: "Lead details updated", user_id: id, created_at: lead.createdAt,
      meta: { actor_name: "First counselor", changes: { billing_address: { before: "Old address", after: "New address" }, custom_fields: { before: { Campus: "Delhi" }, after: { Campus: "Dubai" } } } } },
    { id: "second", type: "created", description: "Lead created", user_id: id, created_at: lead.createdAt, meta: { actor_name: "Second counselor" } },
  ] };
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    states: [false,false,"","","","",false,false,"","","overview",false,"","",false,Date.now(),"","timeline"],
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
  });
  assert.equal((html.match(/class="lead-timeline-day"/g) ?? []).length, 1, "same-day updates share a date heading");
  assert.equal((html.match(/class="lead-event-summary"/g) ?? []).length, 2);
  assert.equal((html.match(/class="lead-change-values"/g) ?? []).length, 2);
  for (const text of ["First counselor", "Second counselor", "Old address", "New address", "Delhi", "Dubai", "Lead created"])
    assert.ok(html.includes(text), text);
  assert.equal((html.match(/dateTime="2026-10-21T09:00:00Z"/g) ?? []).length, 2);
  const invoiceData = structuredClone(operations["/api/invoices"]);
  const invoiceHtml = renderToStaticMarkup(invoiceHarness(invoiceData).render({ timelineOnly: true, leadId: lead.id }));
  assert.match(invoiceHtml, /class="invoice-timeline-day"/);
  assert.match(invoiceHtml, /class="invoice-event-heading"/);
  assert.match(invoiceHtml, /dateTime=/);
  const css = readFileSync(path.join(root, "src", "app", "leads", "leads.css"), "utf8");
  assert.match(css, /\.lead-refined-workspace \.timeline-item \{[^}]*min-height: 0;/);
  assert.match(css, /\.lead-event-card \{[^}]*background: transparent;[^}]*padding: 8px 0;/);
  assert.match(css, /\.lead-event-heading time \{[^}]*margin-left: auto;/);
});

test("section tabs use persistent flat underlines rather than filled rounded boxes", () => {
  const css = readFileSync(path.join(root, "src", "app", "globals.css"), "utf8");
  assert.match(css, /:root body :is\(\[role="tab"\], \.detail-tabs button, \.role-tab, \.workspace-view-tabs > button\) \{\s*background-color: transparent;\s*border-radius: 0;\s*box-shadow: none;/);
  assert.match(css, /\[role="tab"\]\[aria-selected="true"\][^{]+\{\s*color: #176ac0;\s*border-bottom: 3px solid #1677d2;/);
  assert.match(css, /\.workspace-view-tabs > button\):hover:not\(:disabled\) \{\s*color: #176ac0;\s*background-color: transparent;/);
  const modules = readFileSync(path.join(root, "src", "app", "modules.css"), "utf8");
  assert.match(modules, /\.integration-provider-switcher button \{[^}]*border-bottom: 3px solid transparent;[^}]*border-radius: 0;/);
  assert.match(modules, /\.integration-provider-switcher button\[aria-pressed="true"\] \{ border-bottom-color: #1677d2;/);
  assert.match(css, /:focus-visible \{ outline: 2px solid var\(--accent\)/);
});

test("CRM controls and mobile layout share explicit styles rather than browser defaults", () => {
  const css = readFileSync(path.join(root, "src", "app", "modules.css"), "utf8");
  assert.match(css, /\.operational-form > label/);
  assert.match(css, /\.page-content :where\(input/);
  assert.match(css, /minmax\(min\(100%,240px\),1fr\)/);
  assert.match(css, /\.page-content \.live-history-grid/);
  assert.match(readFileSync(path.join(root, "src", "app", "globals.css"), "utf8"), /\.table-sub \{ display: block/);
});

test("sidebar removes Help and support and keeps scrollable responsive navigation", () => {
  const html = renderToStaticMarkup(React.createElement(shell, { user }, "Content"));
  assert.doesNotMatch(html, /Help &amp; support|href="\/help"/);
  for (const label of ["Dashboard", "CRM settings", "Admissions Administrator"]) assert.ok(html.includes(label));
  const css = readFileSync(path.join(root, "src", "app", "globals.css"), "utf8");
  assert.match(css, /\.side-nav \{[^}]*overflow-y: auto;[^}]*scrollbar-width: thin/);
  assert.match(css, /height: 100dvh/);
  assert.match(css, /@media \(max-height: 850px\)/);
  assert.match(css, /width: min\(270px, calc\(100vw - 32px\)\)/);
  assert.match(css, /\.sidebar\.sidebar-open \{[^}]*visibility: visible/);
});

test("desktop sidebar can close and reopen without changing the mobile drawer or page access", async t => {
  const states = [];
  let index = 0;
  const previousPath = currentPath;
  t.after(() => { currentPath = previousPath; });
  const { AppShell } = load("src\\components\\app-shell.tsx", {
    react: { ...hookStates([]), useLayoutEffect() {}, useTransition: () => [false, callback => callback()],
      useState(initial) { const key = index++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
    },
    "@/lib/crm-data": crm,
  });
  const render = () => { index = 0; return AppShell({ user, children: React.createElement("p", null, "Workspace content") }); };
  const toggle = tree => elements(tree).find(node => node.props.className === "icon-button sidebar-toggle");
  const css = readFileSync(path.join(root, "src", "app", "globals.css"), "utf8");
  const { chromium } = require("playwright-core");
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const display = async tree => page.setContent(`<style>${css}</style>${renderToStaticMarkup(tree)}`);
    let tree = render();
    assert.equal(toggle(tree).props["aria-expanded"], true);
    await display(tree);
    assert.equal(await page.locator("#workspace-sidebar").isVisible(), true);
    const expandedLeft = await page.locator(".main-column").evaluate(node => node.getBoundingClientRect().left);
    assert.equal(expandedLeft, 232);
    toggle(tree).props.onClick();
    tree = render();
    assert.equal(toggle(tree).props["aria-label"], "Open sidebar");
    assert.equal(toggle(tree).props["aria-expanded"], false);
    await display(tree);
    assert.equal(await page.locator("#workspace-sidebar").isVisible(), false);
    assert.equal(await page.locator(".main-column").evaluate(node => node.getBoundingClientRect().left), 0);
    assert.equal(await page.locator(".sidebar-toggle").isVisible(), true, "the reopen control must remain reachable");
    currentPath = "/reports";
    tree = render();
    assert.equal(toggle(tree).props["aria-expanded"], false, "keep the chosen state across in-app navigation");
    await page.setViewportSize({ width: 390, height: 700 });
    await display(tree);
    assert.equal(await page.locator(".sidebar-toggle").isVisible(), false);
    assert.equal(await page.locator(".mobile-menu").isVisible(), true);
    elements(tree).find(node => node.props.className === "icon-button mobile-menu").props.onClick();
    tree = render();
    await display(tree);
    assert.equal(await page.locator("#workspace-sidebar").isVisible(), true, "desktop collapse must not block opening the mobile drawer");
    assert.equal(await page.locator(".mobile-scrim").isVisible(), true);
    elements(tree).find(node => node.props.className === "icon-button sidebar-close").props.onClick();
    tree = render();
    await display(tree);
    assert.equal(await page.locator("#workspace-sidebar").isVisible(), false);
    await page.setViewportSize({ width: 900, height: 700 });
    await display(tree);
    assert.equal(await page.locator("#workspace-sidebar").isVisible(), false);
    assert.equal(await page.locator(".main-column").evaluate(node => node.getBoundingClientRect().left), 0);
    toggle(tree).props.onClick();
    tree = render();
    await display(tree);
    assert.equal(await page.locator("#workspace-sidebar").isVisible(), true);
    assert.equal(await page.locator(".main-column").evaluate(node => node.getBoundingClientRect().left), 220);
    assert.equal(await page.getByText("Workspace content", { exact: true }).isVisible(), true);
    assert.equal(await page.locator('a[href="/reports"]').isVisible(), true);
  } finally { await browser.close(); }
});

test("shared sidebar preserves permitted navigation and profile for every role", () => {
  const { DEFAULT_ROLE_PERMISSIONS } = load("src\\lib\\permissions.ts");
  const { navigationItems } = load("src\\lib\\navigation.ts");
  for (const role of ["counselor", "team_lead", "manager", "accounts", "admin", "super_admin"]) {
    const roleUser = { ...user, profile: { ...profile, role }, permissions: DEFAULT_ROLE_PERMISSIONS[role] };
    const html = renderToStaticMarkup(React.createElement(shell, { user: roleUser }, "Workspace"));
    const sidebar = html.match(/<aside[\s\S]*?<\/aside>/)[0];
    const expected = navigationItems.filter(item => (!item.permission || roleUser.permissions.includes(item.permission))
      && (item.href !== "/admin/login-activity" || ["admin", "super_admin"].includes(role)));
    assert.deepEqual([...sidebar.matchAll(/class="nav-link[^"]*" href="([^"]+)"/g)].map(match => match[1]), expected.map(item => item.href), role);
    assert.match(sidebar, /class="brand-name">IBMP<\/div>/);
    assert.doesNotMatch(sidebar, /brand-mark|>DMHCA</);
    assert.match(sidebar, /class="profile-card"/);
    assert.ok(sidebar.includes(role.replaceAll("_", " ")));
    assert.equal(sidebar.includes(">MANAGE<"), expected.some(item => item.group === "manage"), role);
    assert.doesNotMatch(sidebar, /Help &amp; support/);
    if (process.env.UI_FIXTURE_DIR) {
      mkdirSync(process.env.UI_FIXTURE_DIR, { recursive: true });
      writeFileSync(path.join(process.env.UI_FIXTURE_DIR, `sidebar-${role}.html`), `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body>${html}</body></html>`);
    }
  }
  const restricted = { ...user, permissions: ["dashboard.view"] };
  const html = renderToStaticMarkup(React.createElement(shell, { user: restricted }, "Workspace"));
  assert.doesNotMatch(html, />MANAGE<|href="\/users"|href="\/settings"/);
  assert.match(html, /href="\/courses"/, "every signed-in user can access the course catalog");
});

test("shared CRM actions retain visible borders and keyboard focus", () => {
  const css = readFileSync(path.join(root, "src", "app", "globals.css"), "utf8");
  assert.match(css, /:is\(button, a, summary, \[role="button"\]\):focus-visible \{ outline: 2px solid var\(--accent\)/);
  assert.match(css, /\.button-secondary \{[^}]*border-color: #d6deea/);
  assert.match(css, /\.button-primary \{ background: var\(--accent\)/);
  assert.match(css, /\.nav-link:focus-visible \{ background: #254974; color: #fff; \}/);
});

test("decorative surfaces are borderless while form controls keep their boundaries", () => {
  const globals = readFileSync(path.join(root, "src", "app", "globals.css"), "utf8");
  const modules = readFileSync(path.join(root, "src", "app", "modules.css"), "utf8");
  const leadsCss = readFileSync(path.join(root, "src", "app", "leads", "leads.css"), "utf8");
  assert.match(globals, /\.panel \{ background: #fff/);
  assert.doesNotMatch(globals, /\.panel \{[^}]*border:/);
  assert.match(modules, /\.page-content \.panel,\s*\.page-content \[class\*="-card"\] \{ border-color: transparent; \}/);
  assert.match(modules, /\.page-content \.panel-heading \{ border-bottom: 0; \}/);
  assert.match(modules, /\.page-content :where\(input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\):not\(\[type="hidden"\]\), select, textarea\)[\s\S]*?border: 1px solid/);
  assert.match(leadsCss, /\.filter-value-input \{[^}]*border: 1px solid/);
});

test("initial Leads HTML contains server-loaded records without a client loading screen or list request", async () => {
  const client = {};
  const reads = [];
  const data = { ...live, hasMore: false, nextCursor: null };
  const html = await renderPage("src\\app\\leads\\page.tsx", {
    searchParams: { q: "Alex" },
    overrides: {
      "@/lib/server/auth": { requirePageUser: async permission => {
        assert.equal(permission, "leads.view");
        return { supabase: client, user };
      } },
      "@/lib/server/lead-list": { fetchLeadListData: async (supabase, actor, query, size) => {
        reads.push(query);
        assert.equal(supabase, client);
        assert.equal(actor, user);
        assert.equal(query.filter.query, "Alex");
        assert.equal(size, 100);
        return data;
      } },
      "@/lib/live-leads-client": actualLeads,
    },
  });
  assert.equal(reads.length, 1);
  assert.match(html, /Alex Morgan/);
  assert.match(html, /aria-label="Lead results"/);
  assert.doesNotMatch(html, /Loading leads/);
});

test("server-preloaded leads cannot flash through a different retained filter", async () => {
  const html = await renderPage("src\\app\\leads\\page.tsx", {
    overrides: {
      "@/lib/live-leads-client": actualLeads,
      "@/components/lead-filter-state": {
        useLeadFilterState: () => ({ get: () => ({ ...filter, query: "Another student" }) }),
        useLeadNavigation: () => null,
      },
    },
  });
  assert.doesNotMatch(html, /Alex Morgan/);
});

test("Leads server preload preserves authentication failures and database errors", async () => {
  let reads = 0;
  const dependencies = {
    "@/lib/server/auth": { requirePageUser: async () => { throw new Error("Permission denied"); } },
    "@/lib/server/lead-list": { fetchLeadListData: async () => { reads++; throw new Error("Database unavailable"); } },
  };
  await assert.rejects(renderPage("src\\app\\leads\\page.tsx", { overrides: dependencies }), /Permission denied/);
  assert.equal(reads, 0);
  dependencies["@/lib/server/auth"] = { requirePageUser: async () => ({ supabase: {}, user }) };
  await assert.rejects(renderPage("src\\app\\leads\\page.tsx", { overrides: dependencies }), /Database unavailable/);
  assert.equal(reads, 1);
});

test("legacy create-lead links redirect without preloading the list", async () => {
  const Component = load("src\\app\\leads\\page.tsx", {
    "next/navigation": { redirect: destination => { throw new Error(`Redirect: ${destination}`); } },
    "@/lib/server/lead-list": { fetchLeadListData: () => assert.fail("Creation links must not query the lead list") },
  }).default;
  await assert.rejects(Component({ searchParams: Promise.resolve({ create: "1" }) }), /Redirect: \/leads\/new/);
});

test("Leads Note column shows the latest text or attachment label and a dash when no note exists", async () => {
  for (const columns of [null, ["name", "latestNote"]]) {
    const data = { ...live, columns, leads: [
      { ...lead, latestNote: "Requested a callback\nAfter 5 PM" },
      { ...lead, id: "no-note", name: "No notes yet" },
      { ...lead, id: "image-note", name: "Image note lead", latestNote: "Image attachment" },
    ] };
    const html = await renderPage("src\\app\\leads\\page.tsx", {
      overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
    });
    assert.match(html, /<th[^>]*>Note<\/th>/);
    assert.match(html, /title="Requested a callback\nAfter 5 PM"/);
    assert.match(html, /Image attachment/);
    const emptyRow = html.match(/<tr>[^]*?href="\/leads\/no-note"[^]*?<\/tr>/)?.[0];
    assert.ok(emptyRow);
    assert.match(emptyRow, /<td title="—">—<\/td>/);
  }
  const hidden = { ...live, columns: ["name"] };
  const html = await renderPage("src\\app\\leads\\page.tsx", {
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: hidden, loading: false, error: "", reload() {}, setError() {} }) } },
  });
  assert.doesNotMatch(html, /<th[^>]*>Note<\/th>/, "explicit column preferences remain respected");
});

test("lead filters use the retained compact sidebar with columns in the results toolbar", async () => {
  const html = await renderPage("src\\app\\leads\\page.tsx", { overrides: { "@/lib/live-leads-client": liveMock } });
  const sidebar = html.match(/<aside class="lead-filter-sidebar"[\s\S]*?<\/aside>/)?.[0];
  assert.ok(sidebar);
  for (const control of ["Search leads", "My Leads", "Add condition", "Reset", "Saved filters", "Filter name", "Save filter"]) assert.ok(sidebar.includes(control), control);
  assert.doesNotMatch(sidebar, /Condition 1/);
  assert.doesNotMatch(sidebar, /class="data-table"/);
  const results = html.match(/<div class="lead-results">[\s\S]*?<\/div><\/div><dialog/)?.[0] ?? html.slice(html.indexOf('<div class="lead-results">'));
  assert.match(html, /<\/aside><div class="lead-results">/);
  assert.doesNotMatch(results, /aria-label="Search results"|class="active-filters"|1 conditions/);
  assert.match(html, /Columns/);
  assert.match(html, /class="leads-workspace"/);
  assert.match(html, /class="leads-view-bar"/);
  assert.match(html, /aria-label="Lead results"/);
  assert.match(html, /Export CSV/);
  assert.match(html, /New lead/);
  const header = html.match(/<header class="page-heading leads-heading"[\s\S]*?<\/header>/)?.[0];
  assert.ok(header);
  assert.doesNotMatch(header, />Refresh<|Import CSV|href="\/leads\/import"/);
  const css = readFileSync(path.join(root, "src", "app", "leads", "leads.css"), "utf8");
  assert.match(css, /grid-template-columns: 218px minmax\(0,1fr\)/);
  assert.match(css, /@media \(max-width: 940px\)/);
  assert.match(css, /max-height: calc\(100dvh - 94px\)/);
  assert.match(css, /\.leads-workspace \.lead-filter-sidebar \.filter-content \{ padding: 8px 10px 10px; \}/);
  assert.match(css, /\.filter-criterion \{[^}]*gap: 4px; padding: 2px 0; margin: 0 0 4px;/);
});

test("lead page-size selector defaults to 50 and offers all supported sizes", async () => {
  const html = await renderPage("src\\app\\leads\\page.tsx", { overrides: { "@/lib/live-leads-client": liveMock } });
  const selector = html.match(/<select aria-label="Leads per page">[\s\S]*?<\/select>/)?.[0];
  assert.ok(selector);
  assert.match(selector, /<option value="50" selected="">50<\/option>/);
  for (const size of ["10", "20", "100"]) assert.match(selector, new RegExp(`<option value="${size}">${size}<\\/option>`));
  assert.match(selector, /<option value="all">All matching<\/option>/);
});

test("lead totals are exact and page-size independent while All matching publishes rows once", async () => {
  const records = Array.from({ length: 200 }, (_, index) => ({ ...lead, id: `lead-${index}`, name: `Lead ${index}` }));
  const data = { ...live, leads: records.slice(0, 100), hasMore: true, nextCursor: { id: records[99].id, createdAt: records[99].createdAt } };
  const states = [], refs = [], effects = [], countPaths = [], rowPaths = [];
  let index = 0, refIndex = 0, finishAll, allOptions;
  const api = load("src\\components\\leads-workspace.tsx", {
    "@/components/lead-filter-state": { useLeadFilterState: () => null, useLeadNavigation: () => null },
    "@/lib/crm-data": { ...crm, subscribeApiWrites: () => () => {} },
    react: { ...React, useEffect: effect => effects.push(effect), useLayoutEffect() {}, useMemo: factory => factory(),
      useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
      useState(initial) {
        const key = index++;
        if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial;
        return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
      },
    },
    "@/lib/live-leads-client": { ...liveMock,
      useLiveLeadData(path) {
        if (new URL(path, "https://crm.test").searchParams.has("count")) {
          countPaths.push(path);
          return { data: { leads: [], total: 200 }, loading: false, error: "", reload() {} };
        }
        rowPaths.push(path);
        return { data, loading: false, error: "", reload() {}, setError() {} };
      },
      loadAllLeadRows(filter, dashboard, options) {
        allOptions = options;
        return new Promise(resolve => { finishAll = resolve; });
      },
    },
  });
  let headerKey;
  const render = () => {
    index = 0; refIndex = 0;
    const nodes = elements(api.default());
    const header = nodes.find(node => node.type === api.LeadViewBar);
    headerKey ??= header.key;
    assert.equal(header.key, headerKey, "do not restart the count query when page size changes");
    const summary = elements(api.LeadViewBar(header.props));
    assert.equal(summary.find(node => node.props?.className === "leads-view-count").props.children, "200");
    assert.equal(summary.find(node => node.props?.className === "result-count").props.children, "200 leads");
    return nodes;
  };
  for (const size of [10, 20, 50, 100, "all"]) {
    render().find(node => node.props?.["aria-label"] === "Leads per page").props.onChange({ target: { value: String(size) } });
    const nodes = render();
    assert.equal(nodes.filter(node => node.props?.className === "lead-cell").length, size === "all" ? 100 : size);
    assert.equal(new URL(rowPaths.at(-1), "https://crm.test").searchParams.get("pageSize"),
      size === 50 ? null : String(size === "all" ? 100 : size));
  }
  const cleanup = effects.filter(effect => effect.toString().includes("loadAllLeadRows")).at(-1)();
  assert.equal(allOptions.onPage, undefined, "do not publish a partial list on each batch");
  assert.equal(render().filter(node => node.props?.className === "lead-cell").length, 100);
  finishAll(records);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(render().filter(node => node.props?.className === "lead-cell").length, 200);
  cleanup();
  assert.equal(new Set(countPaths).size, 1);
  const params = new URL(countPaths[0], "https://crm.test").searchParams;
  assert.equal(params.get("count"), "1");
  assert.equal(params.has("cursor"), false);
});

test("matching count uses the filtered database total and exposes loading and errors without row-count fallbacks", () => {
  const selected = { ...filter, query: "Alex", quickView: "My Leads", criteria: [{ id: "stage", field: "stage", operator: "is", value: stages[0].name }] };
  for (const result of [
    { data: { total: 123456 }, loading: false, error: "" },
    { data: { total: 0 }, loading: false, error: "" },
    { data: null, loading: true, error: "" },
    { data: null, loading: false, error: "Count query failed" },
  ]) {
    let path, subscribed, reloads = 0;
    const { LeadViewBar } = load("src\\components\\leads-workspace.tsx", {
      react: { ...React, useEffect: effect => effect() },
      "@/lib/crm-data": { ...crm, subscribeApiWrites: (callback, phase) => { assert.equal(phase, "completed"); subscribed = callback; return () => {}; } },
      "@/lib/live-leads-client": { ...liveMock, useLiveLeadData(value) { path = value; return { ...result, reload: async () => { reloads++; } }; } },
    });
    const nodes = elements(LeadViewBar({ filter: selected, dashboard: true, title: "My Leads", children: null }));
    const params = new URL(path, "https://crm.test").searchParams;
    assert.deepEqual(JSON.parse(params.get("filter")), selected);
    assert.equal(params.get("dashboard"), "1");
    assert.equal(params.get("count"), "1");
    const count = nodes.find(node => node.props?.className === "leads-view-count").props.children;
    assert.equal(count, result.data ? result.data.total.toLocaleString() : result.error ? "Unavailable" : "Counting...");
    assert.equal(nodes.some(node => node.props?.role === "alert"), Boolean(result.error));
    subscribed();
    assert.equal(reloads, 1, "refresh totals after writes");
  }
});

test("refresh updates filtered lead rows and count without changing the current view", async () => {
  const selected = { ...filter, query: "Alex", quickView: "My Leads", criteria: [{ id: "stage", field: "stage", operator: "is", value: stages[0].name }] };
  const paths = [], refreshes = [];
  let listData = live, total = 1;
  const api = load("src\\components\\leads-workspace.tsx", {
    react: { ...hookStates([]), useLayoutEffect() {}, useMemo: factory => factory() },
    "@/components/lead-filter-state": { useLeadFilterState: () => null, useLeadNavigation: () => null },
    "@/lib/crm-data": { ...crm, subscribeApiWrites: () => () => {} },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData(path) {
      paths.push(path);
      if (new URL(path, "https://crm.test").searchParams.has("count")) {
        return { data: { total }, loading: false, refreshing: false, error: "", reload: async () => { refreshes.push("count"); total = 2; } };
      }
      return { data: listData, loading: false, refreshing: false, error: "", setError() {}, reload: async () => {
        refreshes.push("rows");
        listData = { ...live, leads: [lead, { ...lead, id: "lead-2", name: "Alex Second" }] };
      } };
    } },
  });
  const render = () => {
    const workspace = elements(api.default({ initialFilter: selected }));
    const header = workspace.find(node => node.type === api.LeadViewBar);
    return { workspace, header, bar: elements(api.LeadViewBar(header.props)) };
  };
  const before = render();
  const initialPaths = [...paths];
  const button = before.bar.find(node => node.props?.["aria-label"] === "Refresh leads");
  assert.ok(button);
  assert.equal(button.props.disabled, false);
  assert.equal(before.bar.find(node => node.props?.className === "leads-view-count").props.children, "1");
  button.props.onClick();
  await Promise.resolve();
  const after = render();
  assert.deepEqual(refreshes.sort(), ["count", "rows"]);
  assert.deepEqual(paths.slice(2), initialPaths);
  assert.deepEqual(after.header.props.filter, selected);
  assert.equal(after.bar.find(node => node.props?.className === "leads-view-count").props.children, "2");
  assert.equal(after.workspace.filter(node => node.props?.className === "lead-cell").length, 2);
});

test("lead column widths stay compact and stable with long values and additional rows", async () => {
  const { chromium } = require("playwright-core");
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const css = ["globals.css", path.join("leads", "leads.css")].map(file => readFileSync(path.join(root, "src", "app", file), "utf8")).join("\n");
  const longCourse = "Fellowship in clinical medicine and advanced specialties ".repeat(20);
  const columns = ["name", "email", "course", "stage", "source", "createdAt", "custom:Counselor note"];
  try {
    for (const viewport of [{ width: 1400, height: 768 }, { width: 390, height: 640 }]) {
      const page = await browser.newPage({ viewport });
      try {
        let firstWidths;
        for (const expanded of [false, true]) {
          const records = expanded ? Array.from({ length: 50 }, (_, index) => ({ ...lead, id: `long-record-${index}`, name: "Long lead name ".repeat(30), email: `${"long".repeat(60)}@example.test`, course: longCourse, customFields: { "Counselor note": "note ".repeat(200) } })) : [lead];
          const html = await renderPage("src\\components\\leads-workspace.tsx", {
            overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: path => ({
              data: new URL(path, "https://crm.test").searchParams.has("count") ? { total: records.length } : { ...live, columns, leads: records },
              loading: false, error: "", reload() {}, setError() {},
            }) } },
          });
          await page.setContent(`<style>${css}</style>${html}`);
          const result = await page.evaluate(() => ({
            widths: [...document.querySelectorAll(".leads-table th")].map(cell => cell.getBoundingClientRect().width),
            tableWidth: document.querySelector(".leads-table").getBoundingClientRect().width,
            lastCourse: document.querySelector(".leads-table tbody tr:last-child td:nth-child(4)").title,
            overflow: getComputedStyle(document.querySelector(".leads-table td:nth-child(4)")).textOverflow,
          }));
          assert.ok(result.widths.every(width => width <= 280), JSON.stringify({ viewport, result }));
          assert.equal(result.overflow, "ellipsis");
          if (expanded) {
            assert.deepEqual(result.widths, firstWidths, "more rows and long text must not widen columns");
            assert.equal(result.lastCourse, longCourse, "keep the full value available on hover");
          } else firstWidths = result.widths;
          assert.ok(result.tableWidth < 1600, JSON.stringify({ viewport, result }));
          const selection = await page.evaluate(() => [...document.querySelectorAll(".lead-selection-cell")].every(cell => {
            const checkbox = cell.querySelector("input").getBoundingClientRect();
            const bounds = cell.getBoundingClientRect();
            return getComputedStyle(cell).textOverflow === "clip" && checkbox.left >= bounds.left && checkbox.right <= bounds.right;
          }));
          assert.ok(selection, "checkboxes must fit without clipping or ellipsis");
          if (expanded) {
            await page.locator(".leads-panel .table-wrap").scrollIntoViewIfNeeded();
            for (const scrollTop of [125, 640, 60, 0]) {
              const header = await page.evaluate(async scrollTop => {
                const scroller = document.querySelector(".leads-panel .table-wrap");
                scroller.scrollTop = scrollTop;
                await new Promise(resolve => requestAnimationFrame(resolve));
                const bounds = scroller.getBoundingClientRect();
                const heading = document.querySelector(".leads-table thead").getBoundingClientRect();
                const x = bounds.left + 60;
                const coverage = [1, 5, heading.height - 1].every(offset =>
                  Boolean(document.elementFromPoint(x, bounds.top + offset)?.closest("thead")));
                return { top: heading.top, scrollerTop: bounds.top, coverage };
              }, scrollTop);
              assert.ok(Math.abs(header.top - header.scrollerTop) < 1, JSON.stringify({ viewport, scrollTop, header }));
              assert.ok(header.coverage, "the header must cover rows beneath it without gaps");
            }
          }
        }
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});

test("lead Back and Next buttons are visible navy controls on desktop and mobile", async () => {
  const { chromium } = require("playwright-core");
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const css = ["globals.css", path.join("leads", "leads.css")].map(file => readFileSync(path.join(root, "src", "app", file), "utf8")).join("\n");
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    overrides: {
      "next/navigation": { useParams: () => ({ id: lead.id }), useRouter: () => ({ push() {} }) },
      "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, lead, notes: [], activities: [], emails: [] }, loading: false, error: "", reload() {}, setError() {} }) },
    },
  });
  try {
    for (const viewport of [{ width: 1400, height: 768 }, { width: 390, height: 640 }]) {
      const page = await browser.newPage({ viewport });
      try {
        await page.setContent(`<style>${css}</style>${html}`);
        const buttons = await page.evaluate(() => [...document.querySelectorAll(".lead-detail-navigation .lead-navigation-button")].map(button => {
          const bounds = button.getBoundingClientRect();
          const style = getComputedStyle(button);
          return { text: button.textContent, background: style.backgroundColor, color: style.color, height: bounds.height, left: bounds.left, right: bounds.right, bottom: bounds.bottom };
        }));
        assert.equal(buttons.length, 2);
        for (const button of buttons) {
          assert.equal(button.background, "rgb(20, 49, 95)");
          assert.equal(button.color, "rgb(255, 255, 255)");
          assert.ok(button.height >= 38 && button.left >= 0 && button.right <= viewport.width && button.bottom <= viewport.height, JSON.stringify({ viewport, button }));
        }
        assert.ok(buttons[0].left < buttons[1].left, "Back is on the left and Next is on the right");
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});

test("page sizes reuse the loaded leads and fetch the next page only on navigation", async () => {
  const records = Array.from({ length: 100 }, (_, i) => ({
    ...lead, id: `lead-${i}`, name: `Lead ${i}`, createdAt: `2026-10-21T09:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}Z`,
  }));
  const states = [], effects = [], speculativeReads = [], errors = [];
  let index = 0, requestPath = "";
  const { default: Workspace } = load("src\\components\\leads-workspace.tsx", {
    "@/components/lead-filter-state": { useLeadFilterState: () => null, useLeadNavigation: () => null },
    react: { ...React, useEffect: effect => effects.push(effect), useLayoutEffect() {}, useMemo: factory => factory(), useRef: initial => ({ current: initial }),
      useState(initial) {
        const key = index++;
        if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial;
        return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
      },
    },
    "@/lib/live-leads-client": {
      ...liveMock,
      loadLeadListData: async path => {
        speculativeReads.push(path);
        throw new Error("canceling statement due to statement timeout");
      },
      useLiveLeadData(path) {
        requestPath = path;
        return { data: { ...live, leads: records, hasMore: true, nextCursor: { id: records[99].id, createdAt: records[99].createdAt } }, loading: false, error: "", reload() {}, setError: error => errors.push(error) };
      },
    },
  });
  const render = () => {
    index = 0;
    effects.length = 0;
    const nodes = elements(Workspace());
    effects.forEach(effect => effect());
    return nodes;
  };
  let nodes = render();
  const initialPath = requestPath;
  assert.equal(new URL(initialPath, "http://crm.local").searchParams.get("pageSize"), "100");
  for (const size of [10, 20, 50, 100]) {
    nodes.find(node => node.props?.["aria-label"] === "Leads per page").props.onChange({ target: { value: String(size) } });
    nodes = render();
    assert.equal(requestPath, initialPath, "changing size does not fetch another page");
    assert.equal(nodes.filter(node => node.type === "input" && node.props?.["aria-label"]?.startsWith("Select Lead ")).length, size);
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(speculativeReads, [], "opening Leads and resizing the page must not start unused database reads");
  assert.deepEqual(errors, [], "an unused next page must not put a timeout banner on loaded leads");
  nodes.find(node => node.props?.["aria-label"] === "Leads per page").props.onChange({ target: { value: "20" } });
  nodes = render();
  nodes.find(node => node.type === "button" && node.props.children === "Next").props.onClick();
  render();
  assert.deepEqual(JSON.parse(new URL(requestPath, "http://crm.local").searchParams.get("cursor")), {
    id: records[19].id, createdAt: records[19].createdAt,
  });
});

test("unfinished lead conditions stay in the sidebar without filtering or hiding leads", async () => {
  const pendingFilter = { ...filter, criteria: [{ id: "condition", field: "stage", operator: "is", value: "" }] };
  let requestPath = "";
  const html = await renderPage("src\\components\\leads-workspace.tsx", {
    states: [pendingFilter],
    overrides: {
      "@/lib/live-leads-client": {
        ...liveMock,
        useLiveLeadData(path) { requestPath = path; return { data: live, loading: false, error: "", reload() {}, setError() {} }; },
      },
    },
  });
  assert.match(html, /Alex Morgan/);
  assert.match(html, /class="filter-criterion"/);
  assert.doesNotMatch(html, /filter-validation|1 conditions|aria-label="Search results"/);
  assert.equal(new URL(requestPath, "http://crm.local").searchParams.has("filter"), false);
});

test("lead filters survive leaving and remounting the list until edited or reset", () => {
  const retainedFilters = new Map();
  const navigation = { current: null };
  let states = [], index = 0, requestPath;
  const { default: Workspace } = load("src\\components\\leads-workspace.tsx", {
    react: { ...React, useEffect() {}, useLayoutEffect() {}, useMemo: factory => factory(), useRef: initial => ({ current: initial }),
      useState(initial) {
        const key = index++;
        if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial;
        return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
      },
    },
    "@/components/lead-filter-state": { useLeadFilterState: () => retainedFilters, useLeadNavigation: () => navigation },
    "@/lib/live-leads-client": { ...liveMock,
      useLiveLeadData(path) {
        requestPath = path;
        return { data: live, loading: false, error: "", reload() {}, setError() {} };
      },
    },
  });
  let nodes;
  const render = props => { index = 0; nodes = elements(Workspace(props)); return nodes.find(node => node.type === actualLeads.LiveFilterEditor); };
  const remount = props => { states = []; return render(props); };
  const initialFilter = actualLeads.emptyFilter();
  const applied = { ...initialFilter, query: "Alex", matchMode: "any", quickView: "My Leads", criteria: [
    { id: "stage", field: "stage", operator: "is", value: stages[0].name },
    { id: "unfinished", field: "assignee", operator: "is", value: "" },
  ] };
  render({ initialFilter }).props.onChange(applied);
  assert.deepEqual(remount({ initialFilter }).props.filter, applied);
  const requested = JSON.parse(new URL(requestPath, "https://crm.test").searchParams.get("filter"));
  assert.equal(requested.query, "Alex");
  assert.equal(requested.quickView, "My Leads");
  assert.deepEqual(requested.criteria, applied.criteria.slice(0, 1));
  nodes.find(node => node.props?.className === "lead-cell").props.onClick();
  assert.deepEqual(navigation.current, { filter: requested, dashboard: false });
  assert.deepEqual(remount({ initialFilter, dashboard: true }).props.filter, initialFilter);
  const searchEntry = { ...initialFilter, query: "another search" };
  assert.deepEqual(remount({ initialFilter: searchEntry }).props.filter, searchEntry);
  const restored = remount({ initialFilter });
  restored.props.onChange({ ...applied, criteria: applied.criteria.slice(1) });
  assert.deepEqual(remount({ initialFilter }).props.filter.criteria, applied.criteria.slice(1));
  remount({ initialFilter }).props.onChange(initialFilter);
  assert.deepEqual(remount({ initialFilter }).props.filter, initialFilter);
  assert.equal(new URL(requestPath, "https://crm.test").searchParams.has("filter"), false);
  retainedFilters.clear();
  assert.deepEqual(remount({ initialFilter }).props.filter, initialFilter);
});

test("Next lead uses active filters and the current cursor across page boundaries, with safe end and error states", async () => {
  const selected = { ...filter, query: "Alex", quickView: "My Leads", criteria: [
    { id: "stage", field: "stage", operator: "is", value: stages[0].name },
  ] };
  for (const outcome of ["next", "end", "error", "assignment-error", "saving", "disabled", "missing-date", "saving-during-request", "unmounted"]) {
    const states = [], refs = [], effects = [], paths = [], destinations = [], assignments = [];
    let index = 0, refIndex = 0, saving = outcome === "saving", complete;
    const navigation = { current: { filter: selected, dashboard: true } };
    const { NextLeadButton } = load("src\\components\\next-lead-button.tsx", {
      "@/components/lead-filter-state": { useLeadNavigation: () => navigation },
      "@/components/call-reminder-popups": { useCallReminders: () => null },
      "@/lib/lead-stage-assignment": { finishLeavingLeadAssignments: async path => {
        assignments.push(path);
        assert.equal(destinations.length, 0, "finish assignment before opening the next lead");
        if (outcome === "assignment-error") throw new Error("Assignment rule needs an active assignee");
      } },
      "next/navigation": { useRouter: () => ({ push: path => destinations.push(path) }) },
      react: { ...React, useEffect: effect => effects.push(effect),
        useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
        useState(initial) {
          const key = index++;
          if (!(key in states)) states[key] = initial;
          return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
        },
      },
      "@/lib/crm-data": { ...crm, apiRequest: async (path, options) => {
        paths.push({ path, options });
        if (outcome === "error") throw new Error("Lead query unavailable");
        if (["saving-during-request", "unmounted"].includes(outcome)) await new Promise(resolve => { complete = resolve; });
        return { leads: outcome === "end" ? [] : [{ ...lead, id: "next-matching-lead" }], hasMore: false, nextCursor: null };
      } },
    });
    const render = () => {
      index = 0; refIndex = 0;
      return elements(NextLeadButton({
        lead: outcome === "missing-date" ? { ...lead, createdAt: undefined } : lead,
        disabled: outcome === "disabled", isSaving: () => saving,
        returnTo: outcome === "next" ? "/pipeline?restore=1" : undefined,
      }));
    };
    const button = () => render().find(node => node.props?.["aria-label"] === "Next lead");
    button().props.onClick();
    if (["saving-during-request", "unmounted"].includes(outcome)) {
      button().props.onClick();
      assert.equal(paths.length, 1, "ignore double clicks while the next-lead query is pending");
      if (outcome === "saving-during-request") saving = true;
      else effects[0]()();
      complete();
    }
    await new Promise(resolve => setImmediate(resolve));
    if (["saving", "disabled", "missing-date"].includes(outcome)) assert.equal(paths.length, 0);
    else {
      const params = new URL(paths[0].path, "https://crm.test").searchParams;
      assert.deepEqual(JSON.parse(params.get("filter")), selected);
      assert.deepEqual(JSON.parse(params.get("cursor")), { id: lead.id, createdAt: lead.createdAt });
      assert.equal(params.get("dashboard"), "1");
      assert.equal(params.get("metadata"), "0");
      assert.equal(params.get("pageSize"), "10", "fetch a bounded page after the current record, not only the already displayed page");
      assert.equal(paths[0].options.maxAgeMs, 0, "recheck live matching leads rather than stale list data");
    }
    assert.deepEqual(destinations, outcome === "next" ? ["/leads/next-matching-lead?returnTo=%2Fpipeline%3Frestore%3D1"] : []);
    assert.equal(assignments.length, ["next", "assignment-error"].includes(outcome) ? 1 : 0, "do not transfer if there is no next lead or a save is in flight");
    if (outcome === "end") {
      assert.equal(button().props.disabled, true);
      assert.ok(render().some(node => node.props?.role === "status" && node.props.children === "No more leads match these filters."));
    }
    if (["error", "assignment-error", "saving", "missing-date", "saving-during-request"].includes(outcome)) {
      assert.ok(render().some(node => node.props?.role === "alert"), outcome);
      assert.equal(button().props.disabled, false, "allow retry after an error");
    }
  }
});

test("My Leads switches on one click without debounce and clears the previous page cursor", () => {
  const states = [];
  let index = 0, settledKey, requestPath, pending = false;
  const mine = { ...lead, id: "my-lead", name: "My assigned lead" };
  const nextCursor = { id: lead.id, createdAt: lead.createdAt };
  const { default: Workspace } = load("src\\components\\leads-workspace.tsx", {
    "@/components/lead-filter-state": { useLeadFilterState: () => null, useLeadNavigation: () => null },
    react: { ...React, useEffect() {}, useLayoutEffect() {}, useMemo: factory => factory(), useRef: initial => ({ current: initial }),
      useState(initial) {
        const key = index++;
        if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial;
        return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
      },
    },
    "@/lib/live-leads-client": {
      ...liveMock,
      useDebouncedValue(value) { settledKey ??= value; return settledKey; },
      useLiveLeadData(path) {
        requestPath = path;
        const selectedFilter = JSON.parse(new URL(path, "http://crm.local").searchParams.get("filter") ?? "{}");
        const myView = selectedFilter.quickView === "My Leads";
        return { data: { ...live, leads: myView && !pending ? [mine] : [lead], hasMore: true, nextCursor },
          loading: myView && pending, error: "", reload() {}, setError() {} };
      },
    },
  });
  const render = () => { index = 0; return elements(Workspace()); };
  const editor = nodes => nodes.find(node => node.type === actualLeads.LiveFilterEditor);
  const clickView = (nodes, label) => elements(editor(nodes).type(editor(nodes).props))
    .find(node => node.type === "button" && node.props.children === label).props.onClick();
  let nodes = render();
  nodes.find(node => node.type === "button" && node.props.children === "Next").props.onClick();
  nodes = render();
  assert.ok(new URL(requestPath, "http://crm.local").searchParams.has("cursor"));
  pending = true;
  clickView(nodes, "My Leads");
  nodes = render();
  const params = new URL(requestPath, "http://crm.local").searchParams;
  assert.equal(JSON.parse(params.get("filter")).quickView, "My Leads", "issue the selected view request before the debounce settles");
  assert.equal(params.has("cursor"), false, "start the selected view on its first page");
  assert.ok(nodes.some(node => node.type === Link && node.props.children === lead.name), "retain the previous view while the new query runs");
  assert.ok(nodes.some(node => node.type === "p" && node.props.role === "status" && String(node.props.children).includes("Previous results shown")));
  assert.equal(nodes.find(node => node.props?.["aria-label"] === "Select page").props.disabled, true);
  assert.ok(!nodes.some(node => node.type === "strong" && node.props.children === "Loading leads..."));
  pending = false;
  nodes = render();
  assert.ok(nodes.some(node => node.type === Link && node.props.children === mine.name), "show the result without another click");
  clickView(nodes, "All accessible leads");
  render();
  assert.equal(new URL(requestPath, "http://crm.local").searchParams.has("filter"), false);
  nodes = render();
  editor(nodes).props.onChange({ ...editor(nodes).props.filter, query: "new search" });
  render();
  assert.equal(new URL(requestPath, "http://crm.local").searchParams.has("filter"), false, "retain debounce for search edits");
});

test("invalid lead filter shows validation only beside its condition", async () => {
  const invalidFilter = { ...filter, criteria: [{ id: "condition", field: "phone", operator: "is", value: "not a phone" }] };
  const html = await renderPage("src\\components\\leads-workspace.tsx", { states: [invalidFilter], overrides: { "@/lib/live-leads-client": liveMock } });
  assert.equal((html.match(/Enter a phone number containing digits\./g) ?? []).length, 1);
  assert.match(html, /class="filter-validation" role="alert">Enter a phone number containing digits\./);
  assert.doesNotMatch(html, /class="helper-banner" role="alert">Enter a phone number containing digits\./);
});

function elements(node) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(elements);
  return [node, ...elements(node.props?.children)];
}

function importHarness({ unassigned = false, failFirstBatch = false, failPdf = false, allDuplicates = false, parsedRows, importStages = [...stages, { ...stages[0], id: "fresh-stage", name: "Fresh" }], timeoutAbove, loseResponseAt, transientResponseAt, alwaysTransient = false, checkTimeoutAbove, duplicateEmail, deleteTimeoutAbove, deleteFailureAt, deleteTransientAt } = {}) {
  const states = [], requests = [], downloads = [], reference = { current: null }, completedBatches = new Map();
  states[14] = false;
  let stateIndex = 0, currentError = "", saved = [], failed = false, deleted = 0, deleteFailed = false;
  const parsed = parsedRows ?? [
    { name: "First student", phone: "880987650001", email: "first@example.test", assignee: unassigned ? "" : user.email },
    { name: "Repeated student", phone: "880987650001", email: "first@example.test", assignee: unassigned ? "" : user.email },
    { name: "Second student", phone: "880987650002", email: "second@example.test", assignee: unassigned ? "" : user.email },
  ];
  const Component = load("src\\app\\leads\\import\\page.tsx", {
    react: {
      ...React, useEffect() {}, useCallback: callback => callback, useRef: () => reference,
      useState(initial) {
        const key = stateIndex++;
        if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial;
        return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
      },
    },
    "@/lib/live-leads-client": { useLiveLeadData: () => ({ data: { ...live, stages: importStages }, error: currentError, loading: false, setError: value => { currentError = value; } }) },
    "@/lib/live-leads-csv": { MAX_LEAD_IMPORT_FILE_BYTES: 50000000, MAX_LEAD_IMPORT_ROWS: 200000, parseLeadSpreadsheet: async () => parsed },
    "@/lib/lead-import-report": { downloadLeadImportPdf: async sheet => {
      if (failPdf) throw new Error("PDF download unavailable");
      downloads.push({ ...sheet });
    } },
    "@/lib/crm-data": { ...crm, apiRequest: async (url, init = {}) => {
      requests.push({ url, ...init });
      if (url.startsWith("/api/leads/imports?")) return { sheets: saved, total: saved.length };
      if (url === "/api/leads/imports") {
        const sheet = { id: "saved-sheet", filename: init.body.filename, total_rows: init.body.totalRows,
          imported_rows: 0, duplicate_rows: init.body.duplicates, status: init.body.totalRows === init.body.duplicates ? "completed" : "importing", created_at: "2026-11-11T09:00:00Z" };
        saved = [sheet];
        return { sheet };
      }
      if (init.method === "DELETE") {
        if (!saved.length) return { deleted, done: true };
        const size = Number(new URL(url, "http://localhost").searchParams.get("batchSize"));
        if (deleteTimeoutAbove && size > deleteTimeoutAbove) throw new Error("canceling statement due to statement timeout");
        if (deleteFailureAt !== undefined && deleted >= deleteFailureAt && !deleteFailed) { deleteFailed = true; throw new Error("Deletion interrupted"); }
        deleted = Math.min(saved[0].imported_rows, deleted + size);
        const done = deleted === saved[0].imported_rows;
        saved = done ? [] : saved.map(sheet => ({ ...sheet, status: "deleting" }));
        if (deleted === deleteTransientAt && !deleteFailed) { deleteFailed = true; throw new TestApiError("Connection interrupted", 503); }
        return { deleted, done };
      }
      assert.equal(url, "/api/leads/import");
      if (init.body.checkOnly) {
        if (checkTimeoutAbove && init.body.rows.length > checkTimeoutAbove) throw new Error("canceling statement due to statement timeout");
        return { duplicates: init.body.rows.flatMap((row, index) => allDuplicates || row.email === duplicateEmail ? [index] : []) };
      }
      if (failFirstBatch && !failed) { failed = true; throw new Error("Connection interrupted"); }
      if (alwaysTransient) throw new TestApiError("The database service is temporarily unavailable. Please retry.", 503);
      if (timeoutAbove && init.body.rows.length > timeoutAbove) throw new Error("canceling statement due to statement timeout");
      const previous = completedBatches.get(init.body.batchIndex);
      if (previous) {
        assert.deepEqual(init.body.rows, previous.rows);
        return previous.result;
      }
      const result = { imported: init.body.rows.length, skipped: 0 };
      completedBatches.set(init.body.batchIndex, { rows: init.body.rows, result });
      saved = saved.map(sheet => {
        const imported_rows = sheet.imported_rows + result.imported;
        return { ...sheet, imported_rows, status: imported_rows + sheet.duplicate_rows === sheet.total_rows ? "completed" : "importing" };
      });
      if (init.body.batchIndex === transientResponseAt && !failed) { failed = true; throw new TestApiError("The database service is temporarily unavailable. Please retry.", 503); }
      if (init.body.batchIndex === loseResponseAt && !failed) { failed = true; throw new Error("Connection interrupted"); }
      return result;
    } },
  }).default;
  return {
    requests, downloads,
    render() { stateIndex = 0; return Component(); },
    async read() {
      const input = elements(this.render()).find(node => node.props?.["aria-label"] === "CSV or Excel file");
      await input.props.onChange({ target: { files: [{ name: "November admissions.xlsx", size: 100 }] } });
    },
  };
}

test("import defaults only empty stages to Fresh regardless of stage order", async () => {
  const ui = importHarness({ parsedRows: [
    { name: "Empty stage", phone: "880987651001", email: "empty-stage@example.test", stage: "", assignee: user.email },
    { name: "Missing stage", phone: "880987651002", email: "missing-stage@example.test", assignee: user.email },
    { name: "Whitespace stage", phone: "880987651003", email: "whitespace-stage@example.test", stage: "  ", assignee: user.email },
    { name: "Supplied stage", phone: "880987651004", email: "supplied-stage@example.test", stage: "Application under review", assignee: user.email },
  ] });
  await ui.read();
  await elements(ui.render()).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  const batch = ui.requests.find(request => request.body?.importId);
  assert.deepEqual(batch.body.rows.map(row => row.stageId), ["fresh-stage", "fresh-stage", "fresh-stage", "stage-2"]);
});

test("import reports missing Fresh instead of defaulting empty stages to another stage", async () => {
  const ui = importHarness({ importStages: stages });
  await ui.read();
  assert.match(renderToStaticMarkup(ui.render()), /An active &quot;Fresh&quot; stage is required/);
  assert.equal(ui.requests.some(request => request.body?.checkOnly || request.body?.importId), false);
});

test("import review compactly assigns owners and shows normalized phones without a wide all-column preview", async () => {
  const ui = importHarness({ unassigned: true });
  await ui.read();
  let tree = ui.render(), nodes = elements(tree);
  assert.equal(nodes.find(node => node.type === "button" && node.props.children === "Import validated leads").props.disabled, true);
  const html = renderToStaticMarkup(tree);
  assert.match(html, /import-review has-assignment/);
  assert.match(html, /2 pending/);
  assert.match(html, /\+880987650001/);
  assert.match(html, /Apply to all/);
  assert.doesNotMatch(html, /First 20 of|Assign them one at a time|<th>countryCode/);
  if (process.env.UI_FIXTURE_DIR) {
    mkdirSync(process.env.UI_FIXTURE_DIR, { recursive: true });
    writeFileSync(path.join(process.env.UI_FIXTURE_DIR, "lead-import-review.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><title>Import review</title></head><body>${renderToStaticMarkup(React.createElement(shell, { user }, tree))}</body></html>`);
  }
  nodes.find(node => node.type === "select").props.onChange({ target: { value: id } });
  nodes.find(node => node.type === "input" && node.props.type === "checkbox").props.onChange({ target: { checked: true } });
  nodes = elements(ui.render());
  nodes.find(node => node.type === "button" && node.props.children === "Assign and continue").props.onClick();
  tree = ui.render();
  assert.doesNotMatch(renderToStaticMarkup(tree), /Assign lead owner/);
  assert.equal(elements(tree).find(node => node.type === "button" && node.props.children === "Import validated leads").props.disabled, false);
});

test("import skips rows missing phone or email @ and accepts any non-empty email containing @", async () => {
  const ui = importHarness({ parsedRows: [
    { name: "Missing phone", phone: "", email: "missing-phone@example.test", assignee: user.email },
    { name: "Missing email", phone: "880987650002", email: "", assignee: user.email },
    { name: "No email marker", phone: "880987650003", email: "no-email-marker", assignee: user.email },
    { name: "", phone: "880987650004", email: "no-name@example.test", assignee: user.email },
    { name: "Invalid mobile", phone: "abc1234567", email: "invalid-mobile@example.test", assignee: user.email },
    { name: "Complete student", phone: "880987650005", email: "schy_74@yahoo.com", course: "", altPhone: "", assignee: user.email },
    { name: "Unusual email", phone: "880987650006", email: "unusual @ format", assignee: user.email },
  ] });
  await ui.read();
  let tree = ui.render();
  let html = renderToStaticMarkup(tree);
  assert.match(html, /5 rows skipped \(5 with missing or invalid required lead fields\)/);
  assert.match(html, /2 of 2 leads/);
  assert.doesNotMatch(html, /Missing phone|Missing email|No email marker/);
  const check = ui.requests.find(request => request.body?.checkOnly);
  assert.deepEqual(check.body.rows.map(row => row.email), ["schy_74@yahoo.com", "unusual @ format"]);
  await elements(tree).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  const batch = ui.requests.find(request => request.body?.importId);
  assert.equal(batch.body.rows.length, 2);
  assert.equal(batch.body.rows[0].course, "");
  assert.equal(batch.body.rows[0].altPhone, "");
  assert.equal(ui.downloads[0].total_rows, 7);
  assert.equal(ui.downloads[0].imported_rows, 2);
  assert.equal(ui.downloads[0].duplicate_rows, 5);
});

test("import skips overlong normalized phones before duplicate checks without blocking valid rows", async () => {
  const ui = importHarness({ parsedRows: [
    { name: "Minimum", phone: "1234567", email: "min@example.test", assignee: user.email },
    { name: "Maximum", phone: "+123456789012345", countryCode: "India (+91)", email: "max@example.test", assignee: user.email },
    { name: "Too long", phone: "+1234567890123456", email: "shared@example.test", assignee: user.email },
    { name: "Country code makes it too long", phone: "81234567890123", countryCode: "India (+91)", email: "prefix@example.test", assignee: user.email },
    { name: "Valid repeated email", phone: "9876543210", countryCode: "India (+91)", email: "shared@example.test", assignee: user.email },
  ] });
  await ui.read();
  const tree = ui.render();
  assert.match(renderToStaticMarkup(tree), /2 rows skipped \(2 with missing or invalid required lead fields\)/);
  const check = ui.requests.find(request => request.body?.checkOnly);
  assert.deepEqual(check.body.rows.map(row => row.phone), ["+1234567", "+123456789012345", "+919876543210"]);
  await elements(tree).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  assert.equal(ui.requests.find(request => request.body?.importId).body.rows.length, 3);
  assert.equal(ui.downloads[0].duplicate_rows, 2);
});

test("import ignores invalid optional values and imports remaining lead fields", async () => {
  const ui = importHarness({ parsedRows: [{
    name: "Before bad cells", phone: "880987650009", email: "before@example.test", assignee: user.email,
    course: "Keep course before", note: "Keep note before", "custom:Preferred campus": "Delhi",
  }, {
    name: "Valid student", phone: "880987650010", email: "valid@example.test", assignee: user.email,
    countryCode: "Invalid country", expectedClosureDate: "2026-02-30", followUpAt: "tomorrow",
    closureFee: "-5", note: "x".repeat(10001), "custom:Disabled": "ignored",
    course: "x".repeat(201), "custom:Preferred campus": "Unknown",
  }, {
    name: "After bad cells", phone: "880987650011", email: "after@example.test", assignee: user.email,
    course: "Keep course after", note: "Keep note after", "custom:Preferred campus": "Dubai",
  }] });
  await ui.read();
  const tree = ui.render();
  assert.match(renderToStaticMarkup(tree), /3 of 3 leads/);
  assert.match(renderToStaticMarkup(tree), /invalid optional cells cleared. Valid values in the same columns are preserved/);
  await elements(tree).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  const batch = ui.requests.find(request => request.body?.importId);
  assert.equal(batch.body.rows.length, 3);
  assert.equal(batch.body.rows[1].countryCode, "");
  assert.equal(batch.body.rows[1].expectedClosureDate, "");
  assert.equal(batch.body.rows[1].followUpAt, "");
  assert.equal(batch.body.rows[1].closureFee, 0);
  assert.deepEqual(batch.body.rows.map(row => row.note), ["Keep note before", "", "Keep note after"]);
  assert.deepEqual(batch.body.rows.map(row => row.course), ["Keep course before", "", "Keep course after"]);
  assert.deepEqual(batch.body.rows.map(row => row.customFields["Preferred campus"]), ["Delhi", "", "Dubai"]);
  assert.equal(ui.downloads[0].imported_rows, 3);
  assert.equal(ui.downloads[0].duplicate_rows, 0);
});

test("import completion automatically downloads exact sheet counts and confirms before deleting its leads", async () => {
  const ui = importHarness();
  await ui.read();
  const button = elements(ui.render()).find(node => node.type === "button" && node.props.children === "Import validated leads");
  await button.props.onClick();
  assert.equal(ui.downloads.length, 1);
  assert.equal(ui.downloads[0].filename, "November admissions.xlsx");
  assert.equal(ui.downloads[0].total_rows, 3);
  assert.equal(ui.downloads[0].imported_rows, 2);
  assert.equal(ui.downloads[0].duplicate_rows, 1);
  assert.equal(ui.downloads[0].status, "completed");
  const batch = ui.requests.find(request => request.body?.importId);
  assert.equal(batch.body.rows[0].phone, "+880987650001");
  assert.equal(batch.body.batchIndex, 0);
  assert.equal(batch.body.importId, "saved-sheet");
  let tree = ui.render();
  assert.match(renderToStaticMarkup(tree), /2 imported/);
  elements(tree).find(node => node.props?.["aria-label"] === "Delete November admissions.xlsx and its imported leads").props.onClick();
  assert.equal(ui.requests.filter(request => request.method === "DELETE").length, 0);
  tree = ui.render();
  assert.match(renderToStaticMarkup(tree), /Existing duplicate leads are not affected/);
  elements(tree).find(node => node.type === "button" && node.props.children === "Delete sheet and leads").props.onClick();
  await new Promise(setImmediate);
  assert.equal(ui.requests.filter(request => request.method === "DELETE").length, 1);
  assert.doesNotMatch(renderToStaticMarkup(ui.render()), />2 imported<|Delete sheet and leads/);
});

test("duplicate checks split on timeout and retain local and database duplicate row mapping", async () => {
  const parsedRows = Array.from({ length: 7 }, (_, index) => ({
    name: `Lead ${index}`, phone: String(880100000000 + index), email: `lead-${index}@example.test`, assignee: user.email,
  }));
  parsedRows[5].email = parsedRows[0].email;
  const ui = importHarness({ parsedRows, checkTimeoutAbove: 2, duplicateEmail: "lead-4@example.test" });
  await ui.read();
  const checks = ui.requests.filter(request => request.body?.checkOnly);
  assert.deepEqual(checks.slice(0, 3).map(request => request.body.rows.length), [6, 3, 1]);
  assert.match(renderToStaticMarkup(ui.render()), /2 duplicates/);
  await elements(ui.render()).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  assert.deepEqual(ui.requests.find(request => request.body?.importId).body.rows.map(row => row.email),
    ["lead-0@example.test", "lead-1@example.test", "lead-2@example.test", "lead-3@example.test", "lead-6@example.test"]);
});

test("sheet deletion splits timed-out batches and resumes after interruption", async () => {
  const parsedRows = Array.from({ length: 5 }, (_, index) => ({
    name: `Lead ${index}`, phone: String(880200000000 + index), email: `delete-${index}@example.test`, assignee: user.email,
  }));
  const ui = importHarness({ parsedRows, deleteTimeoutAbove: 2, deleteFailureAt: 2 });
  await ui.read();
  await elements(ui.render()).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  elements(ui.render()).find(node => node.props?.["aria-label"] === "Delete November admissions.xlsx and its imported leads").props.onClick();
  elements(ui.render()).find(node => node.type === "button" && node.props.children === "Delete sheet and leads").props.onClick();
  await new Promise(setImmediate);
  assert.match(renderToStaticMarkup(ui.render()), /Deletion interrupted/);
  assert.match(renderToStaticMarkup(ui.render()), /Deletion incomplete/);
  assert.match(renderToStaticMarkup(ui.render()), /Resume deletion/);
  elements(ui.render()).find(node => node.type === "button" && node.props.children === "Delete sheet and leads").props.onClick();
  await new Promise(setImmediate);
  assert.match(renderToStaticMarkup(ui.render()), /removed 5 imported leads/);
  assert.doesNotMatch(renderToStaticMarkup(ui.render()), /Deletion incomplete/);
});

test("sheet deletion retries a lost response using cumulative counts", async () => {
  const parsedRows = Array.from({ length: 5 }, (_, index) => ({
    name: `Lead ${index}`, phone: String(880300000000 + index), email: `lost-delete-${index}@example.test`, assignee: user.email,
  }));
  const ui = importHarness({ parsedRows, deleteTimeoutAbove: 2, deleteTransientAt: 2 });
  await ui.read();
  await elements(ui.render()).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  elements(ui.render()).find(node => node.props?.["aria-label"] === "Delete November admissions.xlsx and its imported leads").props.onClick();
  elements(ui.render()).find(node => node.type === "button" && node.props.children === "Delete sheet and leads").props.onClick();
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.match(renderToStaticMarkup(ui.render()), /removed 5 imported leads/);
});

test("interrupted import retries the same sheet and batch, while PDF errors never claim download success", async () => {
  const ui = importHarness({ failFirstBatch: true });
  await ui.read();
  await elements(ui.render()).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  assert.equal(ui.downloads.length, 0);
  await elements(ui.render()).find(node => node.type === "button" && node.props.children === "Retry import").props.onClick();
  assert.equal(ui.requests.filter(request => request.url === "/api/leads/imports").length, 1);
  const batches = ui.requests.filter(request => request.body?.importId);
  assert.deepEqual(batches[0].body, batches[1].body);
  assert.equal(ui.downloads[0].imported_rows, 2);
  const brokenPdf = importHarness({ failPdf: true });
  await brokenPdf.read();
  await elements(brokenPdf.render()).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  const html = renderToStaticMarkup(brokenPdf.render());
  assert.match(html, /Import completed, but the PDF could not be downloaded/);
  assert.doesNotMatch(html, /PDF summary downloaded/);
  assert.match(html, /Download PDF for November admissions.xlsx/);
});

test("large imports split timed-out batches and replay an interrupted batch without duplicating leads", async () => {
  const parsedRows = Array.from({ length: 4310 }, (_, index) => ({
    name: `Lead ${index}`, phone: String(880100000000 + index), email: `lead-${index}@example.test`, assignee: user.email,
  }));
  const ui = importHarness({ parsedRows, timeoutAbove: 40, loseResponseAt: 3 });
  await ui.read();
  await elements(ui.render()).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  let batches = ui.requests.filter(request => request.body?.importId);
  assert.deepEqual(batches.slice(0, 5).map(request => request.body.rows.length), [500, 250, 125, 62, 31]);
  assert.deepEqual(batches.slice(0, 5).map(request => request.body.batchIndex), [0, 0, 0, 0, 0]);
  assert.match(renderToStaticMarkup(ui.render()), /93 leads confirmed imported/);
  assert.equal(ui.downloads.length, 0);
  await elements(ui.render()).find(node => node.type === "button" && node.props.children === "Retry import").props.onClick();
  batches = ui.requests.filter(request => request.body?.importId);
  const interrupted = batches.filter(request => request.body.batchIndex === 3);
  assert.equal(interrupted.length, 2);
  assert.deepEqual(interrupted[0].body, interrupted[1].body);
  assert.equal(ui.requests.filter(request => request.url === "/api/leads/imports").length, 1);
  assert.equal(ui.downloads[0].total_rows, 4310);
  assert.equal(ui.downloads[0].imported_rows, 4310);
  assert.equal(ui.downloads[0].duplicate_rows, 0);
});

test("fast imports grow batches up to the request limit to reduce round trips", async () => {
  const parsedRows = Array.from({ length: 4310 }, (_, index) => ({
    name: `Lead ${index}`, phone: String(880400000000 + index), email: `fast-${index}@example.test`, assignee: user.email,
  }));
  const ui = importHarness({ parsedRows });
  await ui.read();
  assert.deepEqual(ui.requests.filter(request => request.body?.checkOnly).map(request => request.body.rows.length), [2000, 2000, 310]);
  await elements(ui.render()).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  assert.deepEqual(ui.requests.filter(request => request.body?.importId).map(request => request.body.rows.length), [500, 1000, 2000, 810]);
  assert.equal(ui.downloads[0].imported_rows, 4310);
});

test("import safely retries a transient provider failure after a batch committed", async () => {
  const ui = importHarness({ transientResponseAt: 0 });
  await ui.read();
  await elements(ui.render()).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  const batches = ui.requests.filter(request => request.body?.importId);
  assert.equal(batches.length, 2);
  assert.deepEqual(batches[0].body, batches[1].body);
  assert.equal(ui.downloads[0].imported_rows, 2);
  assert.equal(ui.downloads[0].duplicate_rows, 1);
});

test("import stops retrying and reports a persistent provider outage", async () => {
  const ui = importHarness({ alwaysTransient: true });
  await ui.read();
  await elements(ui.render()).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  const batches = ui.requests.filter(request => request.body?.importId);
  assert.equal(batches.length, 4);
  assert.ok(batches.every(request => JSON.stringify(request.body) === JSON.stringify(batches[0].body)));
  assert.match(renderToStaticMarkup(ui.render()), /database service is temporarily unavailable/);
  assert.equal(ui.downloads.length, 0);
});

test("import surfaces a timeout that persists for a single lead", async () => {
  const ui = importHarness({ parsedRows: [{ name: "Lead", phone: "880987650001", email: "one@example.test", assignee: user.email }], timeoutAbove: -1 });
  await ui.read();
  await elements(ui.render()).find(node => node.type === "button" && node.props.children === "Import validated leads").props.onClick();
  assert.match(renderToStaticMarkup(ui.render()), /canceling statement due to statement timeout/);
  assert.equal(ui.requests.filter(request => request.body?.importId).length, 1);
  assert.equal(ui.downloads.length, 0);
});

test("all-duplicate sheets still save history and automatically download a zero-import PDF", async () => {
  const ui = importHarness({ allDuplicates: true });
  await ui.read();
  const button = elements(ui.render()).find(node => node.type === "button" && node.props.children === "Save skipped-row report");
  assert.equal(button.props.disabled, false);
  await button.props.onClick();
  assert.equal(ui.downloads.length, 1);
  assert.equal(ui.downloads[0].total_rows, 3);
  assert.equal(ui.downloads[0].imported_rows, 0);
  assert.equal(ui.downloads[0].duplicate_rows, 3);
  assert.equal(ui.requests.filter(request => request.body?.importId).length, 0);
});

function invoiceHarness(data = operations["/api/invoices"], initial = [], overrides = {}, stateOverrides = {}, effects) {
  const states = [...initial], requests = [], urls = [];
  let index = 0;
  const { InvoiceWorkspace } = load("src\\components\\invoice-workspace.tsx", {
    ...baseline,
    react: { ...React, useEffect(callback) { effects?.push(callback); }, useRef: () => ({ current: null }), useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = value; }]; } },
    "@/app/integrations/operational-ui": { ...op, ...overrides, useOperationalData: url => {
      urls.push(url);
      return { ...operational(data), ...stateOverrides, mutate: async (...args) => { requests.push(args); return true; } };
    } },
  });
  return { states, requests, urls, render(props = {}) { index = 0; return InvoiceWorkspace(props); } };
}

test("open invoice checks lightweight payment status automatically without overlapping or hidden-tab reads", async () => {
  const previous = { window: global.window, document: global.document, fetch: global.fetch };
  const data = structuredClone(operations["/api/invoices"]);
  const invoice = data.invoices[0];
  invoice.status = "sent"; invoice.paid_at = null;
  const effects = [], requests = [], listeners = new Map();
  let tick, refreshes = 0, complete;
  global.window = {
    setInterval(callback, delay) { assert.equal(delay, 2000); tick = callback; return 1; },
    clearInterval(id) { assert.equal(id, 1); },
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
  };
  global.document = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
  global.fetch = async (url, options) => {
    requests.push([url, options]);
    return new Promise(resolve => { complete = value => resolve({ ok: true, json: async () => value }); });
  };
  let cleanup;
  try {
    const ui = invoiceHarness(data, [false, "", "", invoice.id], {}, { refresh: async () => { refreshes++; } }, effects);
    ui.render();
    cleanup = effects[0]();
    assert.equal(requests.length, 1, "opening details immediately checks the saved status");
    await tick();
    assert.equal(requests.length, 1, "in-flight checks cannot overlap");
    complete({ status: "sent", paidAt: null });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(refreshes, 0, "unchanged status must not reload the register");
    global.document.visibilityState = "hidden";
    await tick();
    assert.equal(requests.length, 1);
    global.document.visibilityState = "visible";
    const pending = tick();
    complete({ status: "paid", paidAt: "2026-11-09T10:00:00Z" });
    await pending;
    assert.equal(refreshes, 1, "a signed provider update refreshes balances and the green Paid view");
    assert.equal(requests[0][0], `/api/invoices/${invoice.id}/status`);
    assert.equal(requests[0][1].cache, "no-store");
    cleanup(); cleanup = null;
    assert.equal(listeners.size, 0);
    await tick();
    assert.equal(requests.length, 2, "closed details must stop checking");
  } finally {
    cleanup?.();
    global.window = previous.window; global.document = previous.document; global.fetch = previous.fetch;
  }
});

test("invoice staff can request discount approval using the real catalog response without gaining company editing access", async () => {
  for (const role of ["counselor", "team_lead", "manager", "admin", "super_admin"]) {
    const catalogData = operations["/api/courses"];
    const tables = [];
    let companyError = null;
    const catalogRoute = load("src\\app\\api\\courses\\route.ts", {
      "next/server": { NextResponse: Response },
      "@/lib/server/auth": {
        requireUser: async () => ({
          user: { ...user, profile: { ...profile, role }, permissions: ["invoices.view", "invoices.create"] },
          supabase: { from: table => {
            tables.push(table);
            assert.ok(["courses", "invoice_companies"].includes(table));
            const result = () => ({ data: table === "courses" ? catalogData.courses : catalogData.companies,
              error: table === "invoice_companies" ? companyError : null });
            const query = { select: () => query, order: () => query, limit: () => query,
              then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject) };
            return query;
          } },
        }),
        HttpError: class extends Error { constructor(status, message) { super(message); this.status = status; } },
        jsonError: error => Response.json({ error: error.message }, { status: error.status ?? 500 }),
      },
      "@/lib/server/operational": { databaseError: error => { if (error) throw error; } },
      "@/lib/server/login": { checkOrigin() {} },
    });
    const response = await catalogRoute.GET();
    assert.equal(response.status, 200);
    const catalog = await response.json();
    const isAdmin = ["admin", "super_admin"].includes(role);
    assert.equal(catalog.canManage, isAdmin);
    assert.deepEqual(tables, ["courses", "invoice_companies"]);
    for (const [company, currency] of [["DMHCA", "INR"], ["DMHCA", "USD"], ["IBMP", "USD"]]) {
      let submitted;
      const { InvoiceCreateForm } = load("src\\components\\invoice-create-form.tsx", {
        react: hookStates([lead.id, { lead: { id: lead.id, email: lead.email }, canSaveAddress: true },
          "", "Lead address", "course-1", company, currency, "one_shot", "", "", "10"]),
        "@/app/integrations/operational-ui": {
          ...opMock, useOperationalData: () => operational(catalog),
          formValues: () => ({ lead_id: lead.id, course_id: "course-1", company_code: company, currency,
            billing_address: "Lead address", discount_reason: "Enrollment concession" }),
        },
      });
      const nodes = elements(InvoiceCreateForm({ leadId: lead.id, leads: [lead], parents: [], busy: false,
        onSubmit: async payload => { submitted = payload; return true; }, onClose() {} }));
      const save = nodes.find(node => node.type === "button" && node.props.className === "button button-primary");
      assert.equal(save.props.children, "Save & request approval");
      assert.equal(save.props.disabled, false, `${role} must be able to request approval for ${company} ${currency}`);
      assert.equal(nodes.find(node => node.props?.["aria-label"] === "Approver").props.value, "Accounts or Super Admin");
      assert.equal(nodes.find(node => node.props?.name === "discount_reason").props.required, true);
      await nodes.find(node => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: {} });
      assert.equal(submitted.discount_percent, 10);
      assert.equal(submitted.currency, currency);
    }
    if (!isAdmin) {
      const reads = tables.length;
      const denied = await catalogRoute.POST(new Request("https://crm.example/api/courses", {
        method: "POST", body: JSON.stringify({ kind: "company", values: { code: "DMHCA" } }),
      }));
      assert.equal(denied.status, 403);
      assert.equal(tables.length, reads, "invoice creation must not grant company editing");
    }
    companyError = new Error("Company query failed");
    const failed = await catalogRoute.GET();
    assert.equal(failed.status, 500);
    assert.match((await failed.json()).error, /Company query failed/);
  }
});

test("invoice form selects independent company prices, locks IBMP to USD and uses DMHCA branding", () => {
  const billing = { lead: { id: lead.id, email: lead.email }, canSaveAddress: true };
  for (const [company,currency,expected] of [["DMHCA","INR","25000.00"],["DMHCA","USD","250.00"],["IBMP","USD","400.00"]]) {
    const { InvoiceCreateForm } = load("src\\components\\invoice-create-form.tsx", {
      react:hookStates([lead.id,billing,"","Address","course-1",company,currency,"one_shot","","","0"]),
      "@/app/integrations/operational-ui":opMock,
    });
    const tree = InvoiceCreateForm({leadId:lead.id,leads:[lead],parents:[],busy:false,onSubmit:async()=>true,onClose(){}});
    const nodes = elements(tree);
    assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Price").props.value,expected);
    const currencySelect = nodes.find(node=>node.props?.name==="currency");
    const options = elements(currencySelect).filter(node=>node.type==="option").map(node=>node.props.value);
    assert.deepEqual(options,company==="IBMP"?["USD"]:["INR","USD"]);
    assert.match(renderToStaticMarkup(tree),/DMHCA logo/);
  }
});

test("IBMP invoices cannot be saved when their own USD catalog price is missing", () => {
  const catalog = structuredClone(operations["/api/courses"]);
  catalog.courses[0].price_ibmp_usd = null;
  const { InvoiceCreateForm } = load("src\\components\\invoice-create-form.tsx", {
    react:hookStates([lead.id,{lead:{id:lead.id,email:lead.email}},"","Address","course-1","IBMP","USD","one_shot","","","0"]),
    "@/app/integrations/operational-ui":{...opMock,useOperationalData:()=>operational(catalog)},
  });
  const tree = InvoiceCreateForm({leadId:lead.id,leads:[lead],parents:[],busy:false,onSubmit:async()=>true,onClose(){}});
  assert.match(renderToStaticMarkup(tree),/Set this course&#x27;s IBMP USD price/);
  const save = elements(tree).find(node=>node.type==="button" && node.props.className==="button button-primary");
  assert.equal(save.props.disabled,true);
});

test("Super Admin invoice register checks for new approval requests even when initially empty", async () => {
  const previous = { window: global.window, document: global.document };
  const data = structuredClone(operations["/api/invoices"]);
  const request = { ...data.invoices[0], discount_percent: 10 };
  data.invoices = [];
  data.canApproveDiscount = true;
  const effects = [];
  let tick, refreshes = 0, stopped = false;
  global.window = {
    setInterval(callback, delay) { assert.equal(delay, 15000); tick = callback; return 1; },
    clearInterval() { stopped = true; }, addEventListener() {}, removeEventListener() {},
  };
  global.document = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
  let cleanup;
  try {
    const ui = invoiceHarness(data, [], {}, { refresh: async () => { refreshes++; data.invoices = [request]; } }, effects);
    ui.render();
    cleanup = effects[0]();
    assert.equal(typeof tick, "function", "an empty Super Admin register must still poll for requests");
    global.document.visibilityState = "hidden";
    await tick();
    assert.equal(refreshes, 0);
    global.document.visibilityState = "visible";
    await tick();
    assert.equal(refreshes, 1);
    assert.ok(elements(ui.render()).some(node => node.props?.["aria-label"] === `Approve and send invoice ${request.invoice_no}`));
    cleanup(); cleanup = null;
    assert.equal(stopped, true);
  } finally {
    cleanup?.();
    global.window = previous.window; global.document = previous.document;
  }
});

test("invoice form scopes to the lead, previews percentage discounts and submits the invoice contract", async () => {
  const payload = { lead_id: lead.id, course_id: "course-1", company_code: "DMHCA", currency: "INR", billing_address: "Lead address",
    tax_amount: "4410.00", discount_percent: "2", due_date: "2026-12-01", save_billing_address: "on" };
  const ui = invoiceHarness(undefined, [true, "", "", ""]);
  const form = elements(ui.render({ leadId: lead.id })).find(node => node.type?.name === "InvoiceCreateForm");
  assert.equal(ui.urls[0], "/api/invoices?leadId=lead-1");
  assert.equal(form.props.leadId,lead.id);
  const { InvoiceCreateForm } = load("src\\components\\invoice-create-form.tsx", {
    react: hookStates([lead.id,{lead:{id:lead.id,name:lead.name,email:lead.email,billing_address:"Lead address",phone:"+91 98765 43210",owner_name:"Dilip Yerra"},canSaveAddress:true},"","Lead address","course-1","DMHCA","INR","one_shot","","","2","18"]),
    "@/app/integrations/operational-ui":{...opMock,formValues:()=>payload},
  });
  const nodes=elements(InvoiceCreateForm(form.props));
  assert.ok(!nodes.some(node => node.props?.name === "notes"));
  assert.ok(!nodes.some(node => node.type === "h3" && node.props.children === "Additional Details"));
  assert.equal(nodes.find(node => node.props?.name === "lead_id").props.value, lead.id);
  assert.ok(nodes.some(node => node.props?.ariaLabel === "Invoice course"));
  assert.ok(!nodes.some(node => node.props?.name === "unit_price"));
  assert.equal(nodes.find(node => node.props?.name === "discount_reason").props.required, true);
  assert.equal(nodes.find(node => node.props?.name === "discount_percent").props.max, 100);
  const field = label => nodes.find(node => node.props?.["aria-label"] === label).props.value;
  assert.equal(field("Lead Owner"), "Dilip Yerra");
  assert.equal(field("Mobile"), "+91 98765 43210");
  assert.equal(field("Total Price"), "25000.00");
  assert.equal(field("Total Discount"), "500.00");
  assert.equal(field("Total Tax"), "4410.00");
  assert.equal(field("Total Amount"), "28910.00");
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Tax %").props.readOnly,true);
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Tax %").props.onChange,undefined);
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Due Date").props.readOnly,true);
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Due Date").props.onChange,undefined);
  assert.equal(nodes.find(node=>node.props?.name==="discount_percent").props.readOnly,false);
  assert.equal(nodes.find(node => node.props?.name === "tax_amount").props.value, "4410.00");
  assert.equal(field("Approver"), "Accounts or Super Admin");
  await nodes.find(node => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: {} });
  assert.deepEqual(ui.requests, [["/api/invoices", "POST", {...payload,parent_invoice_id:"",discount_percent:2,tax_percent:18,save_billing_address:true,
    document_details: { student_id: "", billing_phone: "", place_of_supply: "", course_details: "", sac_code: "" },
  }]]);
  assert.equal(ui.states[0], false);
});

test("invoice form selects several courses and previews their shared discount and total", async () => {
  const catalog = structuredClone(operations["/api/courses"]);
  catalog.courses.push({ id: "course-2", name: "Second course", price_inr: 10000, price_usd: 100, price_ibmp_usd: 120, is_active: true });
  let submitted;
  const { InvoiceCreateForm } = load("src\\components\\invoice-create-form.tsx", {
    react: hookStates([lead.id, { lead: { id: lead.id, email: lead.email } }, "", "Lead address",
      "course-1", "DMHCA", "INR", "one_shot", "", "", "10", 0, "2030-01-01", [], { context: "", values: {} }, ["course-2"]]),
    "@/app/integrations/operational-ui": { ...opMock, useOperationalData: () => operational(catalog),
      formValues: () => ({ lead_id: lead.id, company_code: "DMHCA", currency: "INR", billing_address: "Lead address", discount_reason: "Discount" }) },
  });
  const nodes = elements(InvoiceCreateForm({ leadId: lead.id, leads: [lead], parents: [], busy: false,
    onSubmit: async payload => { submitted = payload; return true; }, onClose() {} }));
  const picker = nodes.find(node => node.props?.ariaLabel === "Invoice course");
  assert.equal(picker.props.multiple, true);
  assert.deepEqual(picker.props.value, ["course-1", "course-2"]);
  assert.equal(nodes.find(node => node.props?.["aria-label"] === "Total Price").props.value, "35000.00");
  assert.equal(nodes.find(node => node.props?.["aria-label"] === "Total Discount").props.value, "3500.00");
  assert.equal(nodes.find(node => node.props?.["aria-label"] === "Total Amount").props.value, "37170.00");
  await nodes.find(node => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: {} });
  assert.deepEqual(submitted.course_ids, ["course-1", "course-2"]);
  assert.equal(submitted.discount_percent, 10);
});

test("continuing a combined enrollment keeps its original courses and prices", async () => {
  const catalog = structuredClone(operations["/api/courses"]);
  catalog.courses.push({ id: "course-2", name: "Second course", price_inr: 10000, price_usd: 100, price_ibmp_usd: 120, is_active: false });
  const parent = { id: "root", lead_id: lead.id, course_id: "course-1", company_code: "DMHCA", currency: "INR",
    multi_course_snapshot: [{ id: "course-1", name: "Clinical research", price: 100 }, { id: "course-2", name: "Second course", price: 200 }],
    enrollment_subtotal: 300, enrollment_discount: 30, enrollment_tax: 48.6, tax_percent: 18, discount_percent: 10,
    balance: 318.6, available_balance: 218.6, next_installment: 2, installments: [] };
  let submitted;
  const { InvoiceCreateForm } = load("src\\components\\invoice-create-form.tsx", {
    react: hookStates([lead.id, { lead: { id: lead.id, email: lead.email } }, "", "Lead address",
      "course-1", "DMHCA", "INR", "installments", "root", "100", "0"]),
    "@/app/integrations/operational-ui": { ...opMock, useOperationalData: () => operational(catalog),
      formValues: () => ({ lead_id: lead.id, company_code: "DMHCA", currency: "INR", billing_address: "Lead address" }) },
  });
  const nodes = elements(InvoiceCreateForm({ enrollment: parent, leads: [lead], parents: [parent], busy: false,
    onSubmit: async payload => { submitted = payload; return true; }, onClose() {} }));
  assert.deepEqual(nodes.find(node => node.props?.ariaLabel === "Invoice course").props.value, ["course-1", "course-2"]);
  assert.equal(nodes.find(node => node.props?.["aria-label"] === "Total Price").props.value, "300.00");
  await nodes.find(node => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: {} });
  assert.deepEqual(submitted.course_ids, ["course-1", "course-2"]);
  assert.equal(submitted.parent_invoice_id, "root");
  assert.equal(submitted.discount_percent, 10);
});

test("hidden optional details are preserved when adding an installment to an existing enrollment", async () => {
  const details = { student_id: "ST-1", place_of_supply: "Delhi", course_details: "Online", sac_code: "9992" };
  const parent = { id: "root", lead_id: lead.id, course_id: "course-1", company_code: "DMHCA", currency: "INR",
    enrollment_subtotal: 300, enrollment_tax: 0, enrollment_discount: 0, discount_percent: 0, tax_percent: 0,
    balance: 200, next_installment: 2, document_details: details };
  let submitted;
  const { InvoiceCreateForm } = load("src\\components\\invoice-create-form.tsx", {
    react: hookStates([lead.id, { lead: { id: lead.id, email: lead.email } }, "", "Address", "course-1", "DMHCA", "INR", "installments", "root", "100", "0"]),
    "@/app/integrations/operational-ui": { ...opMock, formValues: () => ({ detail_billing_phone: "12345" }) },
  });
  const tree = InvoiceCreateForm({ leads: [lead], parents: [parent], busy: false,
    onSubmit: async payload => { submitted = payload; return true; }, onClose() {} });
  await elements(tree).find(node => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: {} });
  assert.deepEqual(submitted.document_details, { ...details, billing_phone: "12345" });
});

test("invoice details always reflect current record status, provider locks and permissions", () => {
  const data = structuredClone(operations["/api/invoices"]);
  const invoice = data.invoices[0];
  const ui = invoiceHarness(data, [false, "", "", invoice.id]);
  let nodes = elements(ui.render());
  assert.ok(nodes.some(node => node.type === "button" && node.props.children === "Reject"));
  invoice.status = "sent";
  invoice.payment_link_lock_at = "2026-10-21T10:00:00Z";
  invoice.email_lock_at = "2026-10-21T10:00:00Z";
  nodes = elements(ui.render());
  assert.ok(!nodes.some(node => node.type === "button" && node.props.children === "Reject"));
  assert.ok(!nodes.some(node => JSON.stringify(node).toLowerCase().includes("qr")));
  assert.ok(nodes.some(node => node.type === "button" && node.props.disabled && Array.isArray(node.props.children) && node.props.children.includes("Email reconciliation required")));
  data.canApprove = false; data.canCreate = false;
  nodes = elements(ui.render());
  assert.ok(!nodes.some(node => node.type === "button" && (JSON.stringify(node.props.children).includes("Email invoice") || JSON.stringify(node.props.children).includes("Verify external payment"))));
  assert.ok(nodes.some(node => node.type === "button" && node.props.children === "PDF"));
});

test("Accounts can add installments only for deal leads", () => {
  const data = structuredClone(operations["/api/invoices"]);
  const invoice = data.invoices[0];
  invoice.payment_type = "installments";
  data.installmentParents = [{ id: invoice.id, lead_id: invoice.lead_id, available_balance: 100 }];
  data.restrictedInvoiceLeads = true;
  const ui = invoiceHarness(data);
  const hasAddButton = () => elements(ui.render()).some(node => node.type === "button" && JSON.stringify(node.props.children).includes("Add next installment"));
  assert.equal(hasAddButton(), true);
  data.leads = [];
  assert.equal(hasAddButton(), false);
  data.restrictedInvoiceLeads = false;
  assert.equal(hasAddButton(), true, "existing administrator access remains unchanged");
});

test("invoice PDF downloads validate bytes and show failures without navigating away", async t => {
  const original={fetch:global.fetch,document:global.document,window:global.window,create:URL.createObjectURL,revoke:URL.revokeObjectURL};
  t.after(()=>{
    global.fetch=original.fetch;
    if(original.document===undefined)delete global.document;else global.document=original.document;
    if(original.window===undefined)delete global.window;else global.window=original.window;
    URL.createObjectURL=original.create;URL.revokeObjectURL=original.revoke;
  });
  let response,clicks=0,downloadName,requested;
  global.fetch=async url=>{requested=url;return response;};
  global.document={body:{appendChild(){}},createElement:()=>({set download(value){downloadName=value;},click(){clicks++;},remove(){}})};
  global.window={setTimeout:callback=>callback()};
  URL.createObjectURL=blob=>{assert.ok(blob.size>5);return "blob:test-invoice";};
  URL.revokeObjectURL=value=>assert.equal(value,"blob:test-invoice");
  const ui=invoiceHarness();
  const click=async()=>{
    const button=elements(ui.render()).find(node=>node.type==="button"&&node.props.children==="PDF");
    button.props.onClick();
    await new Promise(resolve=>setImmediate(resolve));
    await new Promise(resolve=>setImmediate(resolve));
    return elements(ui.render());
  };
  response=new Response("%PDF-1.7\ninvoice",{headers:{"Content-Type":"application/pdf"}});
  await click();
  assert.equal(requested,"/api/invoices/invoice-1/pdf");
  assert.equal(clicks,1);
  assert.equal(downloadName,"DMHCA-2026-001.pdf");
  for(const [value,message] of [
    [Response.json({error:"Sign in again to download."},{status:401}),"Sign in again to download."],
    [new Response("<html>Login</html>",{headers:{"Content-Type":"text/html"}}),"The server did not return an invoice PDF."],
    [new Response("broken",{headers:{"Content-Type":"application/pdf"}}),"The invoice PDF is incomplete."],
  ]){
    response=value;
    const nodes=await click();
    assert.ok(nodes.some(node=>node.props?.role==="alert"&&String(node.props.children).includes(message)),message);
    assert.equal(clicks,1,"failed responses must not download");
  }
});

test("admin invoice register provides confirmed approval without opening details", t => {
  const previous = global.confirm;
  t.after(() => { if (previous === undefined) delete global.confirm; else global.confirm = previous; });
  const data = structuredClone(operations["/api/invoices"]);
  const invoice = data.invoices[0];
  const ui = invoiceHarness(data);
  const approval = elements(ui.render()).find(node => node.props?.["aria-label"] === `Approve and send invoice ${invoice.invoice_no}`);
  assert.ok(approval, "approval must be visible directly in the register");
  assert.equal(approval.props.disabled, false);
  let message;
  global.confirm = value => { message = value; return false; };
  approval.props.onClick();
  assert.equal(ui.requests.length, 0);
  assert.match(message, /emailed automatically/);
  global.confirm = () => true;
  approval.props.onClick();
  assert.deepEqual(ui.requests, [[`/api/invoices/${invoice.id}`, "PATCH", { action: "approve" }]]);
});

test("Super Admin sees submitted discount requests and can approve them from the invoice register", t => {
  const previous = global.confirm;
  t.after(() => { if (previous === undefined) delete global.confirm; else global.confirm = previous; });
  const data = structuredClone(operations["/api/invoices"]);
  data.canApproveDiscount = false;
  const invoice = data.invoices[0];
  invoice.discount_percent = 10;
  const label = `Approve and send invoice ${invoice.invoice_no}`;
  assert.ok(!elements(invoiceHarness(data).render()).some(node => node.props?.["aria-label"] === label));
  data.canApproveDiscount = true;
  const ui = invoiceHarness(data);
  const nodes = elements(ui.render());
  assert.ok(nodes.some(node => node.props?.children === "Awaiting approval"));
  const approval = nodes.find(node => node.props?.["aria-label"] === label);
  assert.ok(approval);
  global.confirm = () => true;
  approval.props.onClick();
  assert.deepEqual(ui.requests, [[`/api/invoices/${invoice.id}`, "PATCH", { action: "approve" }]]);
});

test("register approval respects permission, tax review, decided states and busy operations", () => {
  const data = structuredClone(operations["/api/invoices"]);
  const invoice = data.invoices[0];
  const approvalLabel = `Approve and send invoice ${invoice.invoice_no}`;
  const nodes = () => elements(invoiceHarness(data).render());
  data.canApprove = false;
  assert.ok(!nodes().some(node => node.props?.["aria-label"] === approvalLabel));
  data.canApprove = true; invoice.tax_review_required = true;
  assert.ok(!nodes().some(node => node.props?.["aria-label"] === approvalLabel));
  const ui = invoiceHarness(data);
  const review = elements(ui.render()).find(node => node.props?.children === "Review tax before approval");
  assert.ok(review);
  review.props.onClick();
  assert.equal(ui.states[3], invoice.id);
  assert.equal(ui.requests.length, 0, "tax review opens details without approving or changing pricing");
  invoice.tax_review_required = false;
  for (const status of ["sent", "paid", "expired", "rejected", "cancelled"]) {
    invoice.status = status;
    assert.ok(!nodes().some(node => node.props?.["aria-label"] === approvalLabel), status);
  }
  invoice.status = "pending_approval";
  const busy = invoiceHarness(data, [], {}, { busy: true });
  assert.equal(elements(busy.render()).find(node => node.props?.["aria-label"] === approvalLabel).props.disabled, true);
});

test("installment form continues the matching enrollment with its remaining balance and approved pricing", () => {
  const data = structuredClone(operations["/api/invoices"]);
  data.installmentParents = [{ id: "root-invoice", invoice_no: "INV-ROOT", course_total: 300, currency: "INR", balance: 200, lead_id:lead.id,course_id:"course-1",company_code:"DMHCA",
    enrollment_subtotal:300,enrollment_discount:0,enrollment_tax:0,tax_percent:0,discount_percent:0,next_installment:2,pending:false },
    { id:"other-company",invoice_no:"IBMP-ROOT",course_total:300,currency:"INR",balance:200,lead_id:lead.id,course_id:"course-1",company_code:"IBMP" }];
  data.courseBalances = { "root-invoice": 200 };
  const {InvoiceCreateForm}=load("src\\components\\invoice-create-form.tsx",{
    react:hookStates([lead.id,null,"","Address","course-1","DMHCA","INR","installments","root-invoice","100","0","0"]),
    "@/app/integrations/operational-ui":opMock,
  });
  const nodes=elements(InvoiceCreateForm({leads:[lead],parents:data.installmentParents,busy:false,onSubmit:async()=>true,onClose(){}}));
  assert.ok(nodes.some(node => node.type === "option" && node.props.value === "root-invoice" && /200/.test(JSON.stringify(node.props.children))));
  assert.ok(!nodes.some(node=>node.type==="option"&&node.props.value==="other-company"));
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Installment 2 amount").props.max,200);
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Price").props.value,"300.00");
  assert.ok(nodes.some(node => node.type === "dt" && node.props.children === "Already paid"));
  assert.ok(nodes.some(node => node.type === "strong" && node.props.children === "2nd installment"));
});

test("invoice timeline uses only persisted events with actors and never renders billing controls", () => {
  const data = structuredClone(operations["/api/invoices"]);
  const invoice = data.invoices[0];
  invoice.status = "sent";
  invoice.invoice_approvals = [{ id: "decision", decision: "approved", requested_by: id, decided_by: id, created_at: lead.createdAt, decided_at: "2026-10-22T10:00:00Z", comment: "Course fee verified" }];
  invoice.sent_at = "2026-10-22T11:00:00Z";
  invoice.paid_at = "2026-10-23T12:00:00Z";
  const html = renderToStaticMarkup(invoiceHarness(data).render({ leadId: lead.id, timelineOnly: true }));
  for (const value of ["Invoices timeline", "Invoice issued", "Invoice approved", "Course fee verified", profile.fullName, "SMTP delivery service", "Verified payment"]) assert.ok(html.includes(value), value);
  assert.doesNotMatch(html, /<form|Create invoice|Invoice register|invoice-metrics/);
  assert.ok(html.indexOf("Payment received") < html.indexOf("Invoice issued"));
  assert.equal((html.match(/class="invoice-event"/g) ?? []).length, 4);
});

test("first installment previews full catalog pricing separately from the payable amount",()=>{
  const {InvoiceCreateForm}=load("src\\components\\invoice-create-form.tsx",{
    react:hookStates([lead.id,{lead:{id:lead.id,email:lead.email},canSaveAddress:true},"","Address","course-1","DMHCA","INR","installments","","5000","10","18"]),
    "@/app/integrations/operational-ui":opMock,
  });
  const nodes=elements(InvoiceCreateForm({leads:[lead],parents:[],busy:false,onSubmit:async()=>true,onClose(){}}));
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Price").props.value,"25000.00");
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Total Amount").props.value,"26550.00");
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Installment 1 amount").props.value,"5000");
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Installment 1 amount").props.max,26550);
  assert.ok(nodes.some(node=>node.type === "strong" && node.props.children === "1st installment"));
});

test("installment editor derives due dates, permits partial schedules and submits a retry-safe plan", async () => {
  const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const due = new Date(new Date(`${date}T00:00:00Z`).getTime() + 4 * 86400000).toISOString().slice(0, 10);
  const payloads = [];
  function form(secondAmount) {
    const { InvoiceCreateForm } = load("src\\components\\invoice-create-form.tsx", {
      react: hookStates([lead.id, { lead: { id: lead.id, email: lead.email } }, "", "Address", "course-1", "DMHCA", "INR",
        "installments", "", "5000", "0", 0, date, [{ amount: secondAmount, invoice_date: date }]]),
      "@/app/integrations/operational-ui": { ...opMock, formValues: () => ({ lead_id: lead.id, due_date: due }) },
    });
    const tree = InvoiceCreateForm({ leads: [lead], parents: [], busy: false, onSubmit: async values => { payloads.push(values); return false; }, onClose() {} });
    if (secondAmount === "24500" && process.env.UI_FIXTURE_DIR) {
      mkdirSync(process.env.UI_FIXTURE_DIR, { recursive: true });
      writeFileSync(path.join(process.env.UI_FIXTURE_DIR, "installment-plan.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><main class="page-content">${renderToStaticMarkup(tree)}</main></body></html>`);
    }
    return elements(tree);
  }
  const valid = form("24500");
  assert.equal(valid.find(node => node.props?.["aria-label"] === "Due Date").props.value, due);
  assert.equal(valid.find(node => node.type === "button" && node.props.type !== "button").props.disabled, false);
  const submit = valid.find(node => node.type === "form").props.onSubmit;
  await submit({ preventDefault() {}, currentTarget: {} });
  await submit({ preventDefault() {}, currentTarget: {} });
  assert.equal(payloads[0].request_id, payloads[1].request_id);
  assert.match(payloads[0].request_id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(payloads[0].installments, [{ amount: 5000, invoice_date: date }, { amount: 24500, invoice_date: date }]);
  const partial = form("20000");
  assert.equal(partial.find(node => node.type === "button" && node.props.type !== "button").props.disabled, false);
  const invalid = form("24501");
  assert.equal(invalid.find(node => node.type === "button" && node.props.type !== "button").props.disabled, true);
  assert.ok(invalid.some(node => node.props?.role === "alert"));
});

test("matching enrollments allow later installments while reserving existing unpaid amounts",()=>{
  const parent={id:"root",invoice_no:"INV-ROOT",lead_id:lead.id,course_id:"course-1",company_code:"DMHCA",currency:"INR",
    course_total:300,balance:200,enrollment_subtotal:300,enrollment_discount:0,enrollment_tax:0,
    discount_percent:0,tax_percent:0,next_installment:2,pending:true,available_balance:100};
  const {InvoiceCreateForm}=load("src\\components\\invoice-create-form.tsx",{
    react:hookStates([lead.id,{lead:{id:lead.id,email:lead.email},canSaveAddress:true},"","Address","course-1","DMHCA","INR","installments","","100","99","99"]),
    "@/app/integrations/operational-ui":opMock,
  });

  test("USD course invoices always show read-only zero tax while allowing a discount approval request",()=>{
    const {InvoiceCreateForm}=load("src\\components\\invoice-create-form.tsx",{
      react:hookStates([lead.id,{lead:{id:lead.id,email:lead.email},canSaveAddress:true},"","Address","course-1","DMHCA","USD","one_shot","","","5"]),
      "@/app/integrations/operational-ui":opMock,
    });
    const nodes=elements(InvoiceCreateForm({leads:[lead],parents:[],busy:false,onSubmit:async()=>true,onClose(){}}));
    const tax=nodes.find(node=>node.props?.["aria-label"]==="Tax %");
    assert.equal(tax.props.value,0);assert.equal(tax.props.readOnly,true);assert.equal(tax.props.onChange,undefined);
    assert.equal(nodes.find(node=>node.props?.name==="discount_percent").props.readOnly,false);
    assert.equal(nodes.find(node=>node.props?.name==="discount_reason").props.required,true);
  });
  const nodes=elements(InvoiceCreateForm({leads:[lead],parents:[parent],busy:false,onSubmit:async()=>true,onClose(){}}));
  assert.equal(nodes.find(node=>node.props?.name==="parent_invoice_id").props.value,"root");
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Installment 2 amount").props.max,100);
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Discount %").props.readOnly,true);
  assert.equal(nodes.find(node=>node.props?.["aria-label"]==="Tax %").props.value,0);
  assert.equal(nodes.find(node=>node.type==="button"&&node.props.type!=="button").props.disabled,false);
});

test("add-next-installment access reopens the existing course rather than a new agreement", () => {
  const data = structuredClone(operations["/api/invoices"]);
  const root = data.invoices[0];
  Object.assign(root, { status: "sent", payment_type: "installments", course_id: "course-1", discount_percent: 0 });
  const parent = { id: root.id, lead_id: root.lead_id, course_id: "course-1", course_name: "Clinical research", company_code: "DMHCA",
    currency: "INR", available_balance: 100, balance: 200, next_installment: 2, enrollment_subtotal: 300, enrollment_tax: 0,
    tax_percent: 0, discount_percent: 0, installments: [{ id: root.id, number: 1, amount: 100, invoice_no: root.invoice_no, invoice_date: "2026-11-06", due_date: "2026-11-10", status: "sent" }] };
  data.installmentParents = [parent];
  const ui = invoiceHarness(data);
  const add = elements(ui.render()).find(node => node.type === "button" && node.props.children === "Add next installment");
  assert.ok(add); add.props.onClick();
  const form = elements(ui.render()).find(node => node.type?.name === "InvoiceCreateForm");
  assert.equal(form.props.enrollment.id, root.id);
  const { InvoiceCreateForm } = load("src\\components\\invoice-create-form.tsx", { react: hookStates([]), "@/app/integrations/operational-ui": opMock });
  const nodes = elements(InvoiceCreateForm(form.props));
  assert.equal(nodes.find(node => node.props?.name === "course_id").props.value, "course-1");
  assert.equal(nodes.find(node => node.props?.name === "parent_invoice_id").props.value, root.id);
  assert.equal(nodes.find(node => node.props?.name === "payment_type").props.value, "installments");
  assert.ok(nodes.some(node => node.type === "strong" && node.props.children === "1st installment"));
  assert.ok(nodes.some(node => node.type === "strong" && node.props.children === "2nd installment"));
  data.canCreate = false;
  assert.equal(elements(invoiceHarness(data).render()).some(node => node.type === "button" && node.props.children === "Add next installment"), false);
});

test("invoice outstanding and projected payment balances remain distinct from unallocated balance", () => {
  for (const useServerBalance of [true, false]) {
    const data = structuredClone(operations["/api/invoices"]);
    const root = data.invoices[0];
    Object.assign(root, { payment_type: "installments", status: "scheduled", total: 65000, course_total: 165000, parent_invoice_id: null });
    data.invoices = [root,
      { ...root, id: "cancelled", parent_invoice_id: root.id, status: "cancelled", total: 10000 },
      { ...root, id: "rejected", parent_invoice_id: root.id, status: "rejected", total: 10000 },
      { ...root, id: "other-course", parent_invoice_id: null, total: 80000 }];
    data.courseBalances = { [root.id]: 165000 };
    data.installmentParents = useServerBalance ? [{ id: root.id, available_balance: 100000 }] : [];
    const ui = invoiceHarness(data, [false, "", "", root.id]);
    const check = (remaining, paid, outstanding) => {
      const nodes = elements(ui.render());
      const preview = nodes.find(node => node.props?.["aria-label"] === "Saved invoice preview");
      const html = renderToStaticMarkup(preview);
      assert.match(html, new RegExp(`Balance still unpaid</td><td[^>]*>₹${outstanding}\\.00`));
      if (root.status !== "paid") assert.match(html, new RegExp(`Balance after this installment is paid</td><td[^>]*>₹${remaining}\\.00`));
      const summary = nodes.find(node => node.props?.className === "zf-payment-summary");
      assert.match(renderToStaticMarkup(summary), new RegExp(`Paid</dt><dd>₹${paid}\\.00`));
      assert.match(renderToStaticMarkup(summary), new RegExp(`Outstanding</dt><dd>₹${outstanding}\\.00`));
    };
    check("1,00,000", "0", "1,65,000");
    root.status = "paid";
    data.courseBalances[root.id] = 100000;
    check("1,00,000", "65,000", "1,00,000");
    data.invoices.push({ ...root, id: "second", parent_invoice_id: root.id, status: "scheduled", total: 100000 });
    if (useServerBalance) data.installmentParents[0].available_balance = 0;
    check("0", "65,000", "1,00,000");
  }
});

test("invoice register course balance deducts all valid installments from the course total", () => {
  const data = structuredClone(operations["/api/invoices"]);
  const root = data.invoices[0];
  Object.assign(root, { payment_type: "installments", status: "sent", total: 100, course_total: 300, parent_invoice_id: null });
  data.invoices = [root,
    { ...root, id: "second", parent_invoice_id: root.id, status: "scheduled", total: 50 },
    { ...root, id: "cancelled", parent_invoice_id: root.id, status: "cancelled", total: 100 },
    { ...root, id: "rejected", parent_invoice_id: root.id, status: "rejected", total: 100 }];
  data.courseBalances = { [root.id]: 300 };
  data.installmentParents = [{ id: root.id, available_balance: 125 }];
  assert.match(renderToStaticMarkup(invoiceHarness(data).render()), /Course balance: ₹125\.00/);

  data.installmentParents = [];
  assert.match(renderToStaticMarkup(invoiceHarness(data).render()), /Course balance: ₹150\.00/);
});

test("both brands omit internal delivery, duplicate installment and approval metadata from invoice previews", () => {
  for (const code of ["DMHCA", "IBMP"]) {
    const data = structuredClone(operations["/api/invoices"]);
    const invoice = data.invoices[0];
    Object.assign(invoice, {
      company_code: code, payment_type: "installments", installment_number: 1,
      course_total: 2000, total: 1000, currency: "USD", status: "sent",
      created_at: new Date().toISOString(), email_message_id: null,
      invoice_approvals: [{ id: "approval", decision: "approved", requested_by: id,
        decided_by: id, created_at: new Date().toISOString(), decided_at: new Date().toISOString(), comment: "Internal approval comment" }],
    });
    const nodes = elements(invoiceHarness(data, [false, "", "", invoice.id]).render());
    const paper = nodes.find(node => node.props?.className === "invoice-paper");
    assert.ok(paper);
    const html = renderToStaticMarkup(paper);
    assert.match(html, /INVOICE DETAILS/);
    assert.doesNotMatch(html, /invoice-record-meta|invoice-delivery-state|invoice-approval-history/);
    assert.doesNotMatch(html, /Email delivery has not been confirmed|Confirmed course payments|Course fee less all created installments|Approval history|Internal approval comment/);
    assert.ok(!nodes.some(node => node.props?.className === "invoice-record-meta"), "no empty metadata box");
    assert.ok(nodes.some(node => node.props?.className === "zf-payment-summary"), "CRM installment summary remains");
  }
});

test("CRM Pay Now opens direct checkout for the exact installment or full-payment and disappears on Paid", () => {
  for (const payment_type of ["one_shot", "installments"]) {
    const data = structuredClone(operations["/api/invoices"]);
    const invoice = data.invoices[0];
    Object.assign(invoice, { payment_type, status: "sent", total: 53100, course_total: 143100,
      created_at: new Date().toISOString(), payment_url: "https://invoice.example.com/api/invoice-status/opaque/pay" });
    const ui = invoiceHarness(data, [false, "", "", invoice.id]);
    const html = renderToStaticMarkup(ui.render());
    assert.match(html, /href="https:\/\/invoice\.example\.com\/api\/invoice-status\/opaque\/pay"/);
    assert.match(html, /class="invoice-pay-button"/);
    assert.doesNotMatch(html, /Pay Now ₹/);
    assert.match(html, /₹53,100\.00/);
    assert.match(html, /target="_blank" rel="noopener noreferrer"/);
    assert.doesNotMatch(html, /Pay Now · View invoice/);
    invoice.status = "paid"; invoice.paid_at = new Date().toISOString();
    const paid = renderToStaticMarkup(ui.render());
    assert.doesNotMatch(paid, /Pay Now/);
    assert.match(paid, /Amount paid/);
    assert.match(paid, /No further payment is required/);
    assert.match(paid, /is-paid/);
    assert.match(paid, /Paid on:/);
  }
});

test("public Pay Now has no amount in its label, preserves totals and becomes a paid confirmation", () => {
  const status = { invoiceNo: "INV-EXACT", issueDate: new Date().toISOString(), dueDate: null, billingName: "Customer",
    items: [], subtotal: 1000, discountAmount: 0, discountReason: null, taxAmount: 0, total: 1000, currency: "USD",
    status: "sent", courseTotal: 2000, installmentNumber: 1, paymentType: "installments",
    company: { code: "IBMP", name: "IBMP", address: "", taxId: "" }, primaryColor: "#091b3c", accentColor: "#188574",
    paymentUrl: `/api/invoice-status/${"a".repeat(43)}/pay`, expiresAt: null };
  for (const paymentType of ["installments", "one_shot"]) {
    status.paymentType = paymentType;
    for (const state of ["sent", "paid"]) {
      status.status = state;
      const Page = load("src\\app\\invoice-status\\[token]\\page.tsx", { react: hookStates([status, "", false, ""]) }).default;
      const html = renderToStaticMarkup(Page());
      if (state === "sent") {
        assert.match(html, /class="invoice-pay-button"/);
        assert.doesNotMatch(html, /Pay Now \$/);
        assert.match(html, /\$1,000\.00/);
        assert.match(html, /target="_blank" rel="noopener noreferrer"/);
        assert.doesNotMatch(html, /Pay Now \$2,000\.00/);
      } else {
        assert.doesNotMatch(html, /Pay Now/);
        assert.match(html, /Amount paid/);
        assert.match(html, /Payment has been verified/);
      }
    }
  }
});

test("public return page uses exactly the shared DMHCA and IBMP invoice structure", () => {
  const { buildInvoiceHtml } = load("src\\lib\\invoice-document.ts");
  for (const code of ["DMHCA", "IBMP"]) {
    const issueDate = new Date().toISOString();
    const status = { invoiceNo: "INV-SAME", issueDate, dueDate: null, billingName: "Customer",
      billingEmail: "customer@example.com", billingAddress: "Customer address", items: [],
      subtotal: 100, discountAmount: 0, discountReason: null, taxAmount: 0, total: 100, currency: "INR",
      status: "paid", courseTotal: null, installmentNumber: null, paymentType: "one_shot", notes: null,
      company: { code, name: code, address: "Company address", taxId: "" }, paymentUrl: null, expiresAt: null };
    const Page = load("src\\app\\invoice-status\\[token]\\page.tsx", { react: hookStates([status, ""]) }).default;
    const html = renderToStaticMarkup(Page());
    const shared = buildInvoiceHtml({ invoice_no: status.invoiceNo, status: "paid", lead_id: "", created_at: issueDate,
      invoice_date: issueDate, due_date: null, billing_name: status.billingName, billing_email: status.billingEmail,
      billing_address: status.billingAddress, invoice_items: [], subtotal: 100, discount_amount: 0, discount_reason: null,
      tax_amount: 0, total: 100, currency: "INR", notes: null, payment_type: "one_shot",
      company_snapshot: { code, legal_name: code, address: "Company address", tax_id: "", primary_color: "#000000", accent_color: "#000000" } });
    assert.ok(html.includes(shared), `${code} must not render a separate public invoice design`);
  }
});

test("branded invoice editor omits optional detail fields and delivery panel while retaining approval actions", () => {
  for (const code of ["DMHCA", "IBMP"]) {
    const data = structuredClone(operations["/api/invoices"]);
    const invoice = data.invoices[0];
    const issuer = { ...operations["/api/courses"].companies.find(company => company.code === code), address: "Company billing address" };
    Object.assign(invoice, { company_snapshot: issuer, billing_name: lead.name, billing_email: lead.email, billing_address: "Customer billing address" });
    const html = renderToStaticMarkup(invoiceHarness(data, [false, "", "", invoice.id]).render({ leadId: lead.id }));
    assert.match(html, /Saved invoice preview/);
    assert.match(html, /DMHCA logo/);
    for (const value of ["BILL TO", "INVOICE DETAILS", "PAYMENT SCHEDULE", "PAYMENT DETAILS", "Clinical research admission"]) assert.ok(html.includes(value), value);
    const billing = { lead: { ...lead, billing_address: "Customer billing address", owner_name: "Current owner", owner_email: "owner@example.com" }, canSaveAddress: true };
    const { InvoiceCreateForm } = load("src\\components\\invoice-create-form.tsx", {
      react: hookStates([lead.id, billing, "", billing.lead.billing_address, "course-1", code, code === "IBMP" ? "USD" : "INR", "one_shot", "", "", "10"]),
      "@/app/integrations/operational-ui": opMock,
    });
    const formHtml = renderToStaticMarkup(InvoiceCreateForm({ leadId: lead.id, leads: [lead], parents: [], busy: false, onSubmit: async () => true, onClose() {} }));
    assert.doesNotMatch(formHtml, /Approval first, email automatically|Automatic invoice delivery|zf-delivery-card/);
    for (const key of ["student_id", "place_of_supply", "course_details", "sac_code"]) {
      assert.doesNotMatch(formHtml, new RegExp(`name="detail_${key}"`));
    }
    assert.match(formHtml, /owner@example.com/);
    assert.match(formHtml, /Save &amp; request approval/);
    assert.match(formHtml, /Preview branded invoice/);
    if (process.env.UI_FIXTURE_DIR) {
      mkdirSync(process.env.UI_FIXTURE_DIR, { recursive: true });
      for (const [name, body] of [[`${code}-invoice`, html], [`${code}-editor`, formHtml]]) {
        writeFileSync(path.join(process.env.UI_FIXTURE_DIR, `${name}.html`), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body style="background:#f3f6fb;padding:20px"><main style="max-width:1250px;margin:auto">${body}</main></body></html>`);
      }
    }
  }
});

test("saved invoice email warnings remain alerts after refreshing the CRM record", async () => {
  const states = [];
  let index = 0;
  const module = load("src\\app\\integrations\\operational-ui.tsx", {
    react: { ...React, useEffect() {}, useCallback: callback => callback, useRef: initial => ({ current: initial }),
      useState(initial) { const key = index++; states[key] = initial; return [initial, value => { states[key] = value; }]; } },
    "@/lib/crm-data": { apiRequest: async (_url, options) => options.method === "POST"
      ? { message: "Invoice saved, but email failed.", warning: "Invoice saved, but email failed." } : operations["/api/invoices"] },
  });
  const state = module.useOperationalData("/api/invoices");
  assert.equal(await state.mutate("/api/invoices", "POST", {}), true, "the saved record must not be recreated");
  assert.equal(states[1], "Invoice saved, but email failed.");
  assert.equal(states[4], "", "a delivery failure must not display a green success banner");
  assert.equal(states[3], false);
});

test("course details show only that enrollment's installments and visible external payment fields", async () => {
  const data = structuredClone(operations["/api/invoices"]);
  const root = data.invoices[0];
  Object.assign(root, { payment_type: "installments", status: "scheduled", discount_percent: 0, total: 100, course_total: 300,
    installment_number: 1, invoice_date: "2026-11-06", due_date: "2026-11-10", can_reconcile_payment: true });
  const child = { ...root, id: "child", parent_invoice_id: root.id, invoice_no: "INV-CHILD", installment_number: 2, total: 50 };
  const other = { ...root, id: "other", invoice_no: "OTHER-COURSE", parent_invoice_id: null, invoice_items: [{ description: "Different course", quantity: 1, unit_price: 50, amount: 50 }] };
  data.invoices.push(child, other);
  data.installmentParents = [{ id: root.id, available_balance: 150, balance: 300, course_total: 300, next_installment: 3 }];
  const ui = invoiceHarness(data, [false, "", "", child.id], { formValues: () => ({ url: "https://rzp.io/i/verified" }) });
  let nodes = elements(ui.render());
  const section = nodes.find(node => node.props?.["aria-label"] === "Course installments");
  const html = renderToStaticMarkup(section);
  assert.match(html, /1st installment/); assert.match(html, /2nd installment/);
  assert.match(html, /150\.00/);
  assert.doesNotMatch(html, /OTHER-COURSE|Different course/);
  const form = nodes.find(node => node.type === "form" && elements(node).some(child => child.props?.name === "url"));
  assert.ok(form, "scheduled installments may already have been paid externally");
  if (process.env.UI_FIXTURE_DIR) {
    mkdirSync(process.env.UI_FIXTURE_DIR, { recursive: true });
    writeFileSync(path.join(process.env.UI_FIXTURE_DIR, "course-payments.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><main class="page-content">${renderToStaticMarkup(ui.render())}</main></body></html>`);
  }
  await form.props.onSubmit({ preventDefault() {}, currentTarget: {} });
  assert.deepEqual(ui.requests[0], ["/api/invoices/child", "PATCH", { action: "verify_payment_url", url: "https://rzp.io/i/verified" }]);
  assert.ok(nodes.some(node => node.props?.name === "reference"));
  assert.ok(nodes.some(node => node.props?.name === "evidence"));
  child.status = "paid";
  nodes = elements(ui.render());
  assert.equal(nodes.some(node => node.props?.["aria-label"] === "Record external payment"), false);
  child.status = "scheduled"; root.status = "pending_approval";
  assert.equal(elements(ui.render()).some(node => node.props?.["aria-label"] === "Record external payment"), false);
});

test("invoice search and status filters combine, while metrics keep currencies separate", () => {
  const data = structuredClone(operations["/api/invoices"]);
  data.invoices[0].status = "sent";
  data.invoices.push({ ...data.invoices[0], id: "invoice-2", invoice_no: "USD-002", currency: "USD", total: 100 });
  const ui = invoiceHarness(data);
  let nodes = elements(ui.render());
  const metric = nodes.find(node => node.props?.className === "panel invoice-metric is-blue");
  const value = elements(metric).find(node => node.type === "strong").props.children;
  assert.match(value, /25,000/);
  assert.match(value, /100/);
  assert.match(value, / \/ /);
  nodes.find(node => node.props?.["aria-label"] === "Search invoices").props.onChange({ target: { value: "usd" } });
  nodes = elements(ui.render());
  assert.equal(nodes.filter(node => node.props?.className === "invoice-number-button").length, 1);
  nodes.find(node => node.props?.ariaLabel === "Invoice status").props.onChange("paid");
  nodes = elements(ui.render());
  assert.equal(nodes.filter(node => node.props?.className === "invoice-number-button").length, 0);
  assert.ok(nodes.some(node => node.type === "h3" && node.props.children === "No matching invoices"));
});

test("lead invoice navigation respects permissions and preserves isolated main and Timeline views", async () => {
  for (const allowed of [true, false]) for (const view of ["overview", "timeline"]) {
    const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
      states: [false,false,"","","","",false,false,"","","invoices",false,"","",false,Date.now(),"",view],
      overrides: {
        "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, user: allowed ? user : { ...user, permissions: ["leads.view"] }, lead, notes: [], emails: [], activities: [] }, loading: false, error: "", reload() {}, setError() {} }) },
        "@/app/integrations/operational-ui": { ...op, useOperationalData: url => { assert.match(url, /^\/api\/invoices\?leadId=/); return operational(operations["/api/invoices"]); } },
      },
    });
    if (!allowed) { assert.doesNotMatch(html, /id="lead-section-invoices"|class="invoice-workspace/); continue; }
    assert.match(html, /lead-section-invoices/);
    assert.match(html, /aria-label="Invoices views"/);
    if (view === "timeline") { assert.match(html, /Invoices timeline/); assert.doesNotMatch(html, /Invoices for this lead/); }
    else { assert.match(html, /Invoices for this lead/); assert.doesNotMatch(html, /Invoices timeline/); }
  }
});

test("lead overview groups contact, admissions and additional fields without removing editable information", async () => {
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, lead, notes: [], activities: [], emails: [] }, loading: false, error: "", reload() {}, setError() {} }) } },
  });
  for (const section of ["Contact information", "Admissions &amp; ownership", "Additional information"]) assert.ok(html.includes(section), section);
  assert.equal((html.match(/class="lead-field-section"/g) ?? []).length, 3);
  for (const name of ["Lead name", "Email", "Phone", "Alternate phone", "Country", "Course", "Qualification", "Speciality", "Category", "Source", "Stage", "Lead owner", "Expected closure fee", "Expected closure date", "Next follow-up", "Preferred campus", "Counselor note"])
    assert.ok(html.includes(`aria-label="${name}"`), name);
  assert.doesNotMatch(html, /aria-label="Country code"/);
  assert.equal((html.match(/class="lead-inline-field"/g) ?? []).length, 18);
  assert.match(html, /aria-label="Expected closure date"[^>]*type="date"/);
  assert.match(html, /type="datetime-local"/);
  assert.match(html, /Autosave enabled/);
  assert.match(html, /Last modified/);
  assert.match(html, /Modified by/);
});

test("invoice pagination bounds rendered rows while filters and totals include later pages", () => {
  const base = operations["/api/invoices"];
  const invoices = Array.from({ length: 61 }, (_, index) => ({ ...base.invoices[0], id: `row-${index}`, invoice_no: `INV-${String(index).padStart(3, "0")}`, status: index === 60 ? "paid" : "sent" }));
  const ui = invoiceHarness({ ...base, invoices });
  const nodes = () => elements(ui.render());
  const rows = () => nodes().find(node => node.type === "tbody").props.children;
  assert.equal(rows().length, 25);
  nodes().find(node => node.type === "button" && node.props.children === "Next").props.onClick();
  assert.equal(rows().length, 25);
  nodes().find(node => node.type === "button" && node.props.children === "Next").props.onClick();
  assert.equal(rows().length, 11);
  assert.equal(nodes().find(node => node.type === "button" && node.props.children === "Next").props.disabled, true);
  nodes().find(node => node.props?.["aria-label"] === "Search invoices").props.onChange({ target: { value: "INV-060" } });
  assert.equal(rows().length, 1);
  assert.equal(ui.states[4], 0);
  nodes().find(node => node.props?.["aria-label"] === "Search invoices").props.onChange({ target: { value: "" } });
  nodes().find(node => node.props?.ariaLabel === "Invoice status").props.onChange("paid");
  assert.equal(rows().length, 1);
  assert.equal(rows()[0].key, "row-60");
  const allView = nodes().find(node => node.type === "nav" && node.props["aria-label"] === "Invoice register views").props.children[0];
  assert.equal(allView.props.children[1].props.children, 61);
});

test("all lead selection loads every cursor page using bounded requests", async () => {
  const firstCursor = { id: "20000000-0000-4000-8000-000000000001", createdAt: "2026-10-21T09:00:00Z" };
  const calls = [];
  const api = load("src\\lib\\live-leads-client.tsx", {
    "@/lib/crm-data": {
      ...crm,
      apiRequest: async (url, options) => {
        calls.push({ url, options });
        return calls.length === 1
          ? { leads: [{ id: "first" }], hasMore: true, nextCursor: firstCursor }
          : { leads: [{ id: "later" }], hasMore: false, nextCursor: null };
      },
    },
  });
  const progress = [];
  const rows = await api.loadAllLeadRows(filter, false, { onPage: leads => progress.push(leads.map(row => row.id)) });
  assert.deepEqual(rows.map(row => row.id), ["first", "later"]);
  assert.deepEqual(progress, [["first"], ["first", "later"]]);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    const url = new URL(call.url, "http://crm.local");
    assert.equal(url.searchParams.get("pageSize"), "100");
    assert.equal(url.searchParams.get("metadata"), "0");
    assert.equal(call.options.maxAgeMs, 0);
  }
  assert.equal(new URL(calls[1].url, "http://crm.local").searchParams.get("cursor"), JSON.stringify(firstCursor));
});

test("all lead selection continues from the already loaded first page", async () => {
  const calls = [];
  const api = load("src\\lib\\live-leads-client.tsx", {
    "@/lib/crm-data": {
      ...crm,
      apiRequest: async url => {
        calls.push(url);
        return { leads: [{ id: "later" }], hasMore: false, nextCursor: null };
      },
    },
  });
  const rows = await api.loadAllLeadRows(filter, false, {
    initialPage: { leads: [{ id: "first" }], hasMore: true, nextCursor: { id: "20000000-0000-4000-8000-000000000001", createdAt: "2026-10-21T09:00:00Z" } },
  });
  assert.deepEqual(rows.map(row => row.id), ["first", "later"]);
  assert.equal(calls.length, 1, "do not refetch the already loaded first page");
  assert.match(calls[0], /metadata=0/);
});

test("all lead selection rejects a repeated pagination cursor", async () => {
  const repeatedCursor = { id: "20000000-0000-4000-8000-000000000001", createdAt: "2026-10-21T09:00:00Z" };
  const api = load("src\\lib\\live-leads-client.tsx", {
    "@/lib/crm-data": {
      ...crm,
      apiRequest: async () => ({ leads: [], hasMore: true, nextCursor: repeatedCursor }),
    },
  });
  await assert.rejects(api.loadAllLeadRows(filter), /page cursor did not advance/);
});

test("all lead loading stops scheduling pages when the filter changes", async () => {
  let active = true, release, calls = 0;
  const firstCursor = { id: "20000000-0000-4000-8000-000000000001", createdAt: "2026-10-21T09:00:00Z" };
  const api = load("src\\lib\\live-leads-client.tsx", {
    "@/lib/crm-data": {
      ...crm,
      apiRequest: () => {
        calls++;
        return new Promise(resolve => { release = resolve; });
      },
    },
  });
  const progress = [];
  const pending = api.loadAllLeadRows(filter, false, {
    initialPage: { leads: [{ id: "first" }], hasMore: true, nextCursor: firstCursor },
    shouldContinue: () => active,
    onPage: rows => progress.push(rows.map(row => row.id)),
  });
  active = false;
  release({ leads: [{ id: "stale" }], hasMore: true, nextCursor: firstCursor });
  await pending;
  assert.equal(calls, 1);
  assert.deepEqual(progress, [["first"]]);
});

test("invoice register filters by invoice month and inclusive invoice-date range", () => {
  const base = operations["/api/invoices"];
  const invoices = [
    { ...base.invoices[0], id: "jan-invoice", invoice_no: "INV-JAN", invoice_date: "2026-01-31" },
    { ...base.invoices[0], id: "feb-early", invoice_no: "INV-FEB-01", invoice_date: "2026-02-01" },
    { ...base.invoices[0], id: "feb-late", invoice_no: "INV-FEB-28", invoice_date: "2026-02-28" },
  ];
  const ui = invoiceHarness({ ...base, invoices });
  const nodes = () => elements(ui.render());
  const rows = () => nodes().find(node => node.type === "tbody").props.children;
  nodes().find(node => node.props?.["aria-label"] === "Invoice month").props.onChange({ target: { value: "2026-02" } });
  assert.deepEqual(rows().map(row => row.key), ["feb-early", "feb-late"]);
  nodes().find(node => node.props?.["aria-label"] === "Invoice date from").props.onChange({ target: { value: "2026-02-15" } });
  assert.deepEqual(rows().map(row => row.key), ["feb-late"]);
  nodes().find(node => node.props?.["aria-label"] === "Invoice date to").props.onChange({ target: { value: "2026-02-28" } });
  assert.deepEqual(rows().map(row => row.key), ["feb-late"], "the date range includes invoices on its end date");
  nodes().find(node => node.props?.["aria-label"] === "Invoice date to").props.onChange({ target: { value: "2026-02-27" } });
  assert.equal(rows().length, 0, "the date range excludes invoices after its end date");
  assert.ok(nodes().some(node => node.type === "h3" && node.props.children === "No matching invoices"));
});

test("course catalog searches all records, paginates, omits company setup and preserves embedded scope", () => {
  const data = { ...operations["/api/courses"], courses: Array.from({ length: 61 }, (_, index) => ({ ...operations["/api/courses"].courses[0], id: `course-${index}`, name: `Course ${String(index).padStart(3, "0")}`, is_active: index !== 60 })) };
  const states = [];
  let index = 0, invoiceOpens = 0;
  const { CourseCatalog } = load("src\\components\\course-catalog.tsx", {
    react: { ...React, useEffect() {}, useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = value; }]; } },
    "@/app/integrations/operational-ui": { ...op, useOperationalData: () => operational(data) },
  });
  const nodes = (props = {}) => { index = 0; return elements(CourseCatalog(props)); };
  assert.equal(nodes().find(node => node.type === "tbody").props.children.length, 25);
  nodes().find(node => node.type === "button" && node.props.children === "Next").props.onClick();
  nodes().find(node => node.type === "button" && node.props.children === "Next").props.onClick();
  assert.equal(nodes().find(node => node.type === "tbody").props.children.length, 10);
  nodes().find(node => node.type === "select").props.onChange({ target: { value: "" } });
  nodes().find(node => node.props?.["aria-label"] === "Search courses").props.onChange({ target: { value: "course 060" } });
  assert.equal(nodes().find(node => node.type === "tbody").props.children.length, 1);
  assert.equal(states[3], 0);
  assert.ok(!nodes().some(node => node.type === "nav" || node.type === "form"));
  const html = renderToStaticMarkup(CourseCatalog({}));
  assert.doesNotMatch(html, /Invoice companies|Legal billing name|Save DMHCA profile/);
  const embedded = nodes({ leadCourse: "Course 060", onOpenInvoices: () => { invoiceOpens++; } });
  assert.ok(!embedded.some(node => node.type === "nav" || node.type === "form"));
  assert.ok(!embedded.some(node => node.type === "button" && node.props.children === "Edit"));
  embedded.find(node => node.type === "button" && node.props.children === "Open lead invoices").props.onClick();
  assert.equal(invoiceOpens, 1);
});

test("non-admin course catalog users can browse but do not get course editing controls", () => {
  const states = [];
  let index = 0;
  const data = { ...operations["/api/courses"], canManage: false };
  const { CourseCatalog } = load("src\\components\\course-catalog.tsx", {
    react: { ...React, useEffect() {}, useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = value; }]; } },
    "@/app/integrations/operational-ui": { ...op, useOperationalData: () => operational(data) },
  });
  const nodes = elements(CourseCatalog({}));
  assert.ok(nodes.some(node => node.type === "tbody"));
  index = 0;
  assert.doesNotMatch(renderToStaticMarkup(CourseCatalog({})), /Add course|>Edit</);
  assert.ok(!nodes.some(node => node.type === "form"));
});

test("course editor groups details and pricing, preserves values and closes only after a confirmed save", async () => {
  const states = [], submissions = [];
  let index = 0, success = false, busy = false;
  const data = operations["/api/courses"];
  const { CourseCatalog } = load("src\\components\\course-catalog.tsx", {
    react: { ...React, useEffect() {}, useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = value; }]; } },
    "@/app/integrations/operational-ui": {
      ...op, formValues: () => ({ name: "Updated course", price_inr: "140000", price_usd: "2000", price_ibmp_usd: "", is_active: "on" }),
      useOperationalData: () => ({ ...operational(data), busy, mutate: async (...args) => { submissions.push(args); return success; } }),
    },
  });
  const nodes = () => { index = 0; return elements(CourseCatalog({})); };
  nodes().find(node => node.type === "button" && node.props.children === "Edit").props.onClick();
  assert.equal(nodes().find(node => node.type === "form").props.className, "course-edit-form");
  assert.deepEqual(nodes().filter(node => node.type === "legend").map(node => node.props.children), ["Course details", "Standard pricing"]);
  for (const key of ["name", "price_inr", "price_usd", "price_ibmp_usd"]) {
    assert.equal(nodes().find(node => node.props?.name === key).props.defaultValue, data.courses[0][key]);
  }
  const submit = () => nodes().find(node => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: {} });
  await submit();
  assert.ok(nodes().some(node => node.type === "form"), "a failed save keeps the form and entered values");
  assert.deepEqual(submissions[0], ["/api/courses", "POST", { kind: "course", id: data.courses[0].id,
    values: { name: "Updated course", price_inr: "140000", price_usd: "2000", price_ibmp_usd: "", is_active: true } }]);
  busy = true;
  assert.ok(nodes().filter(node => node.type === "fieldset").every(node => node.props.disabled));
  assert.ok(nodes().find(node => node.type === "button" && node.props.children === "Cancel").props.disabled);
  busy = false; success = true;
  await submit();
  assert.ok(!nodes().some(node => node.type === "form"));
});

test("lead record requests section-specific data and never renders stale section bodies during a switch", async () => {
  let request;
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    states: [false,false,"","","","",false,false,"","","email"],
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: path => {
      request = path;
      return { data: { ...live, lead, notes: [{ id: "old-note", content: "Stale previous section", created_at: lead.createdAt }], activities: [], emails: [] }, loading: true, error: "", reload() {}, setError() {} };
    } } },
  });
  assert.match(request, /\?section=email$/);
  assert.match(html, /aria-label="Emails loading"/);
  assert.doesNotMatch(html, /Stale previous section|Compose email|No email history yet/);
});

test("shared CRM theme preserves field boundaries, focus and error states", () => {
  const css = readFileSync(path.join(root, "src", "app", "globals.css"), "utf8");
  const modules = readFileSync(path.join(root, "src", "app", "modules.css"), "utf8");
  assert.doesNotMatch(css, /border-color: transparent !important|outline: none !important/);
  assert.match(css, /:focus-visible \{ outline: 2px solid var\(--accent\)/);
  assert.doesNotMatch(css, /\.panel \{[^}]*border:/);
  assert.match(modules, /\.page-content :where\(input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\):not\(\[type="hidden"\]\), select, textarea\)[\s\S]*?border: 1px solid/);
  assert.match(css, /\[aria-invalid="true"\][\s\S]*?background-color: #fff1f0/);
  assert.match(css, /aria-selected="true"[^{]*\{[^}]*border-bottom: 3px solid #1677d2/);
});

test("all icon search controls share nonwrapping, shrinkable input geometry and a whole-field focus indicator", () => {
  const css = readFileSync(path.join(root, "src", "app", "modules.css"), "utf8");
  const shared = css.slice(css.lastIndexOf("\n.page-content label:is(.toolbar-search"));
  for (const selector of [".toolbar-search", ".pipeline-search", ".integration-search", ".lead-column-search", ".attendee-search", ".searchable-dropdown-search"]) {
    assert.ok(css.includes(selector), selector);
  }
  const rules = css.slice(css.indexOf("\n.page-content label:is(.toolbar-search"));
  assert.match(rules, /flex-wrap: nowrap/);
  assert.match(rules, /> input[\s\S]*?flex: 1 1 0;[\s\S]*?width: 0;/);
  assert.match(rules, /> svg[\s\S]*?position: static;[\s\S]*?flex: 0 0 16px;/);
  assert.match(rules, /:focus-within[\s\S]*?box-shadow: 0 0 0 3px/);
  assert.ok(shared.length > 0);
});

test("operational sections show a section skeleton instead of default empty records while data loads", async () => {
  const loading = { data: null, error: "", message: "", loading: true, busy: false, refresh() {}, mutate() {} };
  for (const [title, file] of [
    ["Meetings", "src\\app\\meetings\\page.tsx"], ["Invoices", "src\\app\\invoices\\page.tsx"],
    ["Courses", "src\\app\\courses\\page.tsx"], ["Automations", "src\\app\\automations\\page.tsx"],
    ["Integrations", "src\\app\\integrations\\page.tsx"],
  ]) {
    const html = await renderPage(file, { overrides: { "@/app/integrations/operational-ui": { ...op, useOperationalData: () => loading } } });
    assert.ok(html.includes(`Opening ${title.toLowerCase()}...`), title);
    assert.doesNotMatch(html, /class="data-table|class="invoice-metrics|class="calendar-grid|No meetings|No automation rules|No matching invoices/);
  }
});

test("email composer combines addresses and connection controls without changing sender gates", async () => {
  for (const connected of [true, false]) {
    const data = { ...live, lead, notes: [], activities: [], emails: [], mailbox: connected ? { email: user.email ?? profile.email } : null };
    const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
      states: [false,false,"","Message body","Course information","",false,false,"","","email"],
      overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...data, user: { ...user, email: profile.email } }, loading: false, error: "", reload() {}, setError() {} }) } },
    });

    test("managed email composer needs no employee Connect Gmail and blocks out-of-domain mailboxes", async () => {
      for (const eligible of [true, false]) {
        const mailbox = eligible ? { email: profile.email, managed: true } :
          { email: "", managed: true, reason: "Managed Gmail is restricted to your Workspace domain." };
        const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
          states: [false, false, "", "Message body", "Course information", "", false, false, "", "", "email"],
          overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
            data: { ...live, lead, notes: [], activities: [], emails: [], mailbox },
            loading: false, error: "", reload() {}, setError() {},
          }) } },
        });
        assert.doesNotMatch(html, />Connect Gmail<|>Reconnect Gmail</);
        if (eligible) {
          assert.match(html, /Workspace-managed/);
          assert.match(html, /Loading your signature and invoice details/);
          assert.match(html, /no individual Google connection is required/);
        } else {
          assert.match(html, /restricted to your Workspace domain/);
          assert.match(html, /class="gmail-send-button" disabled=""/);
        }
      }
    });
    assert.match(html, /gmail-address-row/);
    assert.match(html, /gmail-compose-status/);
    assert.match(html, /aria-label="Email subject"/);
    for (const name of ["Course enquiry", "Follow-up", "Invoice reminder"]) assert.ok(html.includes(name));
    assert.ok(html.includes(profile.email));
    assert.ok(html.includes(lead.email));
    assert.match(html, /No shared SMTP sender is used/);
    if (connected) { assert.match(html, /Gmail connected/); assert.doesNotMatch(html, /lead-compose-warning/); }
    else { assert.match(html, /Mailbox not connected/); assert.match(html, /lead-compose-warning/); assert.match(html, /class="gmail-send-button" disabled=""/); }
  }
});

test("dashboard role scope includes only assigned personal, recursive team or organization leads", () => {
  const { dashboardScope } = load("src\\lib\\dashboard.ts");
  const profiles = [
    { ...profile, id: "manager", role: "manager" },
    { ...profile, id: "team", role: "team_lead", reportingTo: "manager" },
    { ...profile, id: "counselor", role: "counselor", reportingTo: "team" },
    { ...profile, id: "other", reportingTo: null },
  ];
  const leads = ["manager", "team", "counselor", "other", undefined].map((owner, index) => ({ ...lead, id: String(index), assigneeId: owner }));
  for (const [role, owner, expected] of [
    ["counselor", "counselor", ["2"]],
    ["team_lead", "team", ["1", "2"]],
    ["manager", "manager", ["0", "1", "2"]],
    ["admin", "other", ["0", "1", "2", "3", "4"]],
    ["super_admin", "other", ["0", "1", "2", "3", "4"]],
  ]) {
    assert.deepEqual(dashboardScope({ ...user, id: owner, profile: { ...profile, role } }, leads, profiles).map(item => item.id), expected);
  }
  assert.equal(dashboardScope({ ...user, id: "counselor", profile: { ...profile, role: "counselor" } }, leads, [...profiles, { ...profile, id: "other", reportingTo: "counselor" }]).length, 1);
});

test("dashboard course/country conversions and drilldowns match exact records including empty values", () => {
  const { dashboardGroups, dashboardLink, readDashboardFilter, dashboardCriterion, CONVERSION_STAGES } = load("src\\lib\\dashboard.ts");
  const { filterLeads } = load("src\\lib\\lead-filters.ts");
  const records = [
    { ...lead, id: "1", course: "Medicine", country: "India", stage: "Closed Won" },
    { ...lead, id: "2", course: "Medicine", country: "India", stage: "Closed Lost" },
    { ...lead, id: "3", course: "Nursing", country: "Canada", stage: "Already Enrolled" },
    { ...lead, id: "4", course: "", country: "", stage: "Warm" },
  ];
  const courses = dashboardGroups(records, "course");
  assert.equal(courses.find(item => item.name === "Medicine").rate, 50);
  assert.equal(courses.find(item => item.name === "Nursing").rate, 100);
  assert.equal(dashboardGroups(records, "country").find(item => item.name === "India").converted, 1);
  assert.deepEqual(dashboardGroups([], "course"), []);
  for (const field of ["course", "country"]) {
    for (const group of dashboardGroups(records, field)) {
      const criteria = [dashboardCriterion(field, group.name ? "is" : "is_empty", group.name)];
      const read = extra => readDashboardFilter(new URL(dashboardLink([...criteria, ...extra]), "http://localhost").searchParams.get("dashboard"));
      assert.equal(filterLeads(records, read([])).length, group.total);
      assert.equal(filterLeads(records, read([dashboardCriterion("stage", "in", CONVERSION_STAGES.join("\n"))])).length, group.converted);
      for (const [stage, count] of group.stages) {
        assert.equal(filterLeads(records, read([dashboardCriterion("stage", "is", stage)])).length, count);
      }
    }
  }
  assert.throws(() => readDashboardFilter('{"criteria":[]}'), /invalid/);
  assert.throws(() => readDashboardFilter("broken"));
});

test("dashboard date drilldowns preserve UTC midnight boundaries regardless of local timezone", () => {
  const { filterDashboardLeads, dashboardCriterion, dashboardLink, readDashboardFilter } = load("src\\lib\\dashboard.ts");
  const records = [
    { ...lead, id: "before", createdAt: "2026-10-21T23:59:00Z" },
    { ...lead, id: "after", createdAt: "2026-10-22T00:01:00Z" },
  ];
  const filter = readDashboardFilter(new URL(dashboardLink([dashboardCriterion("createdAt", "is", "2026-10-22")]), "http://localhost").searchParams.get("dashboard"));
  const previous = process.env.TZ;
  try {
    process.env.TZ = "Asia/Kolkata";
    assert.deepEqual(filterDashboardLeads(records, filter, user.id).map(item => item.id), ["after"]);
    process.env.TZ = "America/Los_Angeles";
    assert.deepEqual(filterDashboardLeads(records, filter, user.id).map(item => item.id), ["after"]);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test("dashboard column charts retain axes for empty data and plot exact values with linked bars", () => {
  const { DashboardBarChart } = load("src\\components\\dashboard-bar-chart.tsx");
  const empty = renderToStaticMarkup(React.createElement(DashboardBarChart, { label: "Empty chart", categories: [], percent: true, emptyMessage: "No records" }));
  assert.match(empty, /dashboard-gridline/);
  assert.match(empty, /100%/);
  assert.match(empty, /No data to plot/);
  assert.doesNotMatch(empty, /dashboard-chart-bar/);
  const props = { label: "Conversions", percent: true, emptyMessage: "No records", categories: [
    { label: "India / Medicine", href: "/leads?all", detail: "1 / 2 leads", segments: [{ label: "Converted", value: 50, color: "#32a698", href: "/leads?converted" }] },
    { label: "Canada / Medicine", href: "/leads?canada", detail: "0 / 1 leads", segments: [{ label: "Converted", value: 0, color: "#32a698", href: "/leads?zero" }] },
  ] };
  const nodes = elements(DashboardBarChart(props));
  const rects = nodes.filter(node => node.type === "rect");
  assert.equal(rects[0].props.height, 90);
  assert.equal(rects[1].props.height, 0);
  assert.equal(rects[2].props.fill, "transparent", "zero conversions have a clickable baseline target, not a false bar");
  assert.ok(nodes.some(node => node.type === Link && node.props.href === "/leads?converted"));
  assert.ok(nodes.some(node => node.type === Link && node.props.href === "/leads?zero"));
});

test("dashboard chart maximum-value labels stay clear of the axis caption", () => {
  const { DashboardBarChart } = load("src\\components\\dashboard-bar-chart.tsx");
  for (const [percent, value] of [[false, 48], [true, 100]]) {
    const nodes = elements(DashboardBarChart({
      label: "Label spacing", percent, emptyMessage: "No records",
      categories: [{ label: "First category", href: "/leads", segments: [{ label: "Leads", value, color: "#32a698", href: "/leads" }] }],
    }));
    const caption = nodes.find(node => node.props.className === "dashboard-axis-caption");
    const total = nodes.find(node => node.props.className === "dashboard-bar-value");
    assert.ok(total.props.y - caption.props.y >= 24, "reserve separate vertical space for the caption and tallest bar label");
  }
});

test("country/course conversion bars use pair-specific totals and drilldowns", async () => {
  const { dashboardCombinationGroups, filterDashboardLeads, readDashboardFilter } = load("src\\lib\\dashboard.ts");
  const records = [
    { ...lead, id: "1", country: "India", course: "Medicine", stage: "Closed Won" },
    { ...lead, id: "2", country: " india ", course: "medicine", stage: "Warm" },
    { ...lead, id: "3", country: "India", course: "Nursing", stage: "Already Enrolled" },
    { ...lead, id: "4", country: "Canada", course: "Medicine", stage: "Closed Lost" },
    { ...lead, id: "5", country: "", course: "", stage: "Warm" },
  ];
  const groups = dashboardCombinationGroups(records);
  assert.equal(groups.length, 4);
  assert.deepEqual(groups[0], { country: "India", course: "Nursing", total: 1, converted: 1, rate: 100 });
  assert.equal(groups.find(group => group.country === "India" && group.course === "Medicine").rate, 50);
  assert.equal(groups.find(group => group.country === "Canada").rate, 0);
  assert.deepEqual(dashboardCombinationGroups([]), []);
  const Component = load("src\\app\\page.tsx", {
    "@/lib/server/auth": { requireUser: async () => ({ user, supabase: {} }) },
    "@/lib/crm-data": { ...crm, fetchLeads: async () => records },
  }).default;
  const nodes = elements(await Component());
  const chart = nodes.find(node => node.props?.label === "Country + course conversion");
  assert.ok(chart);
  const rows = chart.props.categories;
  assert.equal(rows.length, 4);
  for (const row of rows) {
    const read = href => readDashboardFilter(new URL(href, "http://localhost").searchParams.get("dashboard"));
    const all = filterDashboardLeads(records, read(row.href), user.id);
    const converted = filterDashboardLeads(records, read(row.segments[0].href), user.id);
    const expected = groups.find(group => group.country.toLowerCase() === all[0].country.trim().toLowerCase() && group.course.toLowerCase() === all[0].course.trim().toLowerCase());
    assert.equal(all.length, expected.total);
    assert.equal(converted.length, expected.converted);
    assert.equal(read(row.segments[0].href).criteria.length, 3);
    assert.equal(read(row.segments[0].href).matchMode, "all");
    assert.equal(row.segments[0].value, expected.rate);
  }
});

test("chart segments, donut slices and follow-up bars open exactly their displayed lead counts", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const records = [
    { ...lead, id: "won", stage: "Closed Won", course: "Medicine", followUpAt: `${today}T08:00:00Z` },
    { ...lead, id: "enrolled", stage: "Already Enrolled", course: "Nursing", country: "Canada", followUpAt: undefined },
    { ...lead, id: "due", stage: stages[0].name, course: "Medicine", followUpAt: `${today}T00:01:00Z` },
    { ...lead, id: "overdue", stage: stages[0].name, country: "", course: "", followUpAt: "2020-01-01T00:00:00Z" },
  ];
  const Component = load("src\\app\\page.tsx", {
    "@/lib/server/auth": { requireUser: async () => ({ user, supabase: {} }) },
    "@/lib/crm-data": { ...crm, fetchLeads: async () => records },
  }).default;
  const tree = elements(await Component());
  const nodes = [...tree, ...tree.filter(node => typeof node.type === "function" && node.type.name === "DashboardBarChart").flatMap(node => elements(node.type(node.props)))];
  const { readDashboardFilter, filterDashboardLeads } = load("src\\lib\\dashboard.ts");
  const chartLinks = nodes.filter(node => node.props?.href?.startsWith("/leads?dashboard=") && (
    node.props.className === "dashboard-followup-row" || ((node.type === "a" || node.type === Link) && node.props["aria-label"]?.endsWith(" leads"))
  ));
  assert.ok(chartLinks.length >= 8);
  for (const link of chartLinks) {
    const label = link.props["aria-label"];
    const expected = label.match(/(\d+) (?:converted |other )?leads$/);
    assert.ok(expected, label);
    const filter = readDashboardFilter(new URL(link.props.href, "http://localhost").searchParams.get("dashboard"));
    assert.equal(filterDashboardLeads(records, filter, user.id).length, Number(expected[1]), label);
  }
});

test("dashboard chart colors are muted and stage colors match across panels", async () => {
  const Component = load("src\\app\\page.tsx", {
    "@/lib/server/auth": { requireUser: async () => ({ user, supabase: {} }) },
    "@/lib/crm-data": { ...crm, fetchLeads: async () => [lead, { ...lead, id: "won", stage: "Closed Won" }] },
  }).default;
  const nodes = elements(await Component());
  const charts = nodes.filter(node => typeof node.type === "function" && node.type.name === "DashboardBarChart");
  const colors = charts.flatMap(chart => chart.props.categories.flatMap(category => category.segments.map(segment => segment.color)));
  colors.push(...nodes.flatMap(node => [node.props?.pathLength ? node.props.stroke : undefined, node.props?.style?.background]).filter(color => /^#[0-9a-f]{6}$/i.test(color ?? "")));
  assert.ok(colors.length > 5);
  for (const color of colors) {
    const channels = color.slice(1).match(/../g).map(channel => parseInt(channel, 16) / 255);
    const max = Math.max(...channels), min = Math.min(...channels);
    const saturation = max === min ? 0 : (max - min) / (1 - Math.abs(max + min - 1));
    assert.ok(saturation <= 0.3, `${color} should remain low saturation`);
  }
  const breakdown = charts.find(chart => chart.props.label === "Leads by course and stage");
  for (const row of nodes.filter(node => node.props?.className === "stage-row dashboard-stage-row")) {
    const children = elements(row);
    const name = children.find(node => node.type === "span").props.children;
    const bar = children.find(node => node.props?.className === "stage-bar");
    const segment = breakdown.props.categories.flatMap(category => category.segments).find(segment => segment.label === name);
    if (segment) assert.equal(bar.props.style.background, segment.color);
  }
});

test("dashboard renders course/country analyses and linked metrics for each role", async () => {
  for (const role of ["counselor", "team_lead", "manager", "admin", "super_admin"]) {
    const scopedUser = { ...user, profile: { ...profile, role } };
    const records = [{ ...lead, stage: "Closed Won" }, { ...lead, id: "foreign", name: "Outside scope", assigneeId: "other", country: "Hidden country", course: "Hidden course" }];
    const html = await renderPage("src\\app\\page.tsx", {
      shellUser: scopedUser,
      overrides: {
        "@/lib/server/auth": { requireUser: async () => ({ user: scopedUser, supabase: { from: () => query([]) } }) },
        "@/lib/crm-data": { ...crm, fetchLeads: async () => records },
      },
    });
    for (const title of ["Leads by course", "Leads by country", "Course conversion leaders", "Country conversion leaders", "Converted leads"]) assert.ok(html.includes(title));
    assert.match(html, /href="\/leads\?dashboard=/);
    assert.ok(html.indexOf("<h2>Lead activity</h2>") < html.indexOf("<h2>Leads by course</h2>"));
    const dashboardContent = html.slice(html.indexOf('class="dashboard-workspace"'));
    assert.doesNotMatch(dashboardContent, /Create lead|href="\/leads\?create=1"/);
    assert.doesNotMatch(dashboardContent, /<table|Recent leads|class="activity-list"/);
    assert.match(dashboardContent, /class="dashboard-chart-bar"/);
    assert.match(dashboardContent, /class="dashboard-donut"/);
    assert.match(dashboardContent, /class="dashboard-followup-row"/);
    if (!["admin", "super_admin"].includes(role)) assert.doesNotMatch(html, /Hidden country|Hidden course|Outside scope/);
    else assert.match(html, /Hidden country/);
  }
});

test("dashboard links apply their filter on the first Leads request without flashing all leads", async () => {
  const dashboard = load("src\\lib\\dashboard.ts");
  const href = dashboard.dashboardLink([dashboard.dashboardCriterion("country", "is", "India")], "India leads");
  let search = new URL(href, "http://localhost").searchParams;
  const states = [], refs = [], paths = [];
  const preloads = [];
  let index = 0, refIndex = 0, error = "";
  const records = [
    lead,
    { ...lead, id: "other-country", country: "Canada" },
    { ...lead, id: "other-owner", assigneeId: "other" },
  ];
  const Component = load("src\\app\\leads\\page.tsx", {
    "@/lib/server/lead-list": { fetchLeadListData: async (_supabase, _user, query) => { preloads.push(query); return live; } },
    "@/components/lead-filter-state": { useLeadFilterState: () => null, useLeadNavigation: () => null },
    "next/navigation": { useSearchParams: () => search, useRouter: () => ({ replace() {} }) },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: path => {
      paths.push(path);
      const params = new URL(path,"http://localhost").searchParams;
      const actor = { ...user, profile: { ...profile, role: "counselor" } };
      const scoped = params.get("dashboard") === "1" ? dashboard.dashboardScope(actor,records,[profile]) : records;
      const selected = params.has("filter") ? dashboard.filterDashboardLeads(scoped,JSON.parse(params.get("filter")),actor.id) : scoped;
      return { data: { ...live, leads: selected, user: actor }, loading: false, error, reload() {}, setError(value) { error = value; } };
    } },
    react: {
      ...React,
      useEffect() {}, useLayoutEffect() {},
      useMemo: factory => factory(),
      useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
      useState(initial) { const key = index++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
    },
  }).default;
  const renderRoute = () => Component({ searchParams: Promise.resolve(Object.fromEntries(search)) });
  const route = await renderRoute();
  assert.equal(preloads.length, 1);
  assert.equal(preloads[0].dashboard, true);
  assert.equal(preloads[0].filter.criteria[0].value, "India");
  const nodes = elements(route.type(route.props));
  const links = nodes.filter(node => node.props?.className === "lead-cell");
  assert.deepEqual(links.map(node => node.props.href), ["/leads/lead-1"]);
  assert.ok(nodes.some(node => node.props?.title === "India leads" && node.props?.dashboard === true));
  assert.equal(paths.length, 1);
  assert.equal(new URL(paths[0], "http://localhost").searchParams.get("dashboard"), "1");
  search = new URLSearchParams("dashboard=invalid");
  assert.match(renderToStaticMarkup(await renderRoute()), /role="alert"/);
  assert.equal(paths.length, 1, "invalid filters must not request the unfiltered lead list");
  assert.equal(preloads.length, 1, "invalid filters must not preload unfiltered leads on the server");
  search = new URLSearchParams();
  assert.notEqual((await renderRoute()).key, route.key, "returning to all leads resets the filter workspace");
});

test("pipeline stage list filters, pages and updates records with permission and save guards", async () => {
  const states = [], refs = [], requests = [];
  let index = 0, refIndex = 0, error = "", finishSave, failSave, reloads = 0;
  const pipelineStages = [{ id: "hot", name: "Hot" }, { id: "prospect", name: "Prospect" }, { id: "cold", name: "Cold" }];
  const nextCursor = { id: "lead-2", createdAt: "2026-10-20T09:00:00Z" };
  let pipelineData = {
    ...live, stages: pipelineStages,
    leads: [
      { ...lead, stageId: "hot", stage: "Hot" },
      { ...lead, id: "lead-2", name: "Bea Evans", assigneeId: undefined, assignee: "", stageId: "prospect", stage: "Prospect" },
      { ...lead, id: "lead-3", name: "Zara Patel", stageId: "cold", stage: "Cold" },
    ],
  };
  const Component = load("src\\app\\pipeline\\page.tsx", {
    "@/components/lead-filter-state": { usePipelineReturnState: () => null },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: path => {
      const params = new URL(path,"http://localhost").searchParams;
      assert.equal(params.get("layout"), "table");
      const filter = params.has("filter") ? JSON.parse(params.get("filter")) : { ...liveMock.emptyFilter() };
      const owners = params.getAll("owner"), stage = params.get("stage"), sort = params.get("sort") ?? "newest";
      let rows = load("src\\lib\\lead-filters.ts").filterLeads(pipelineData.leads,filter,new Date(),{ currentUserId: user.id });
      rows = rows.filter(row => ["Hot", "Prospect"].includes(row.stage)
        && (!owners.length || owners.includes(row.assigneeId || "__unassigned"))
        && (!stage || row.stageId === stage));
      const time = (value, fallback) => value ? Date.parse(value) : fallback;
      rows.sort((a,b) => (sort === "name" ? a.name.localeCompare(b.name) : sort === "followUp"
        ? time(a.followUpAt,Infinity)-time(b.followUpAt,Infinity) : time(b.createdAt,0)-time(a.createdAt,0)) || a.name.localeCompare(b.name));
      const secondPage = params.has("cursor");
      return { data: { ...pipelineData, leads: secondPage ? rows.slice(1) : rows.slice(0, 1),
        hasMore: !secondPage && rows.length > 1, nextCursor: rows.length > 1 ? nextCursor : null },
        loading: false, error, reload: async () => { reloads++; }, setError: value => { error = value; } };
    } },
    "@/lib/crm-data": { ...crm, apiRequest: (...args) => { requests.push(args); return new Promise((resolve, reject) => { finishSave = resolve; failSave = reject; }); } },
    react: {
      ...React,
      useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
      useState(initial) { const key = index++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
    },
  }).default;
  let shell = elements(Component());
  assert.ok(shell.some(node => node.type?.name === "PipelineAnalyticsDashboard"));
  shell.find(node => node.type === "button" && node.props.children === "Stage list").props.onClick();
  index = 0;
  shell = elements(Component());
  const table = shell.find(node => node.type?.name === "PipelineTable");
  assert.ok(table);
  states.length = 0;
  const render = () => { index = 0; refIndex = 0; return elements(table.type(table.props)); };
  const menu = label => render().find(node => node.props?.ariaLabel === label);
  const names = () => render().filter(node => node.props?.className === "pipeline-lead-name").map(node => node.props.children);
  const button = name => render().find(node => node.type === "button" && node.props.children === name);
  const search = value => render().find(node => node.props?.["aria-label"] === "Search pipeline").props.onChange({ target: { value } });
  const clear = () => render().find(node => node.type === "button" && Array.isArray(node.props.children) && node.props.children.includes("Clear filters")).props.onClick();
  assert.deepEqual(names(), ["Alex Morgan"]);
  assert.deepEqual(menu("Filter by stage").props.options.map(option => option.label), ["Hot and Prospect", "Hot", "Prospect"]);
  button("Next").props.onClick();
  assert.deepEqual(names(), ["Bea Evans"]);
  button("Previous").props.onClick();
  assert.deepEqual(names(), ["Alex Morgan"]);
  assert.equal(menu("Filter by owner").props.multiple, true);
  menu("Filter by owner").props.onChange(["__unassigned"]);
  assert.deepEqual(names(), ["Bea Evans"]);
  menu("Filter by owner").props.onChange(["__unassigned", id]);
  assert.deepEqual(names(), ["Alex Morgan"]);
  button("Next").props.onClick();
  assert.deepEqual(names(), ["Bea Evans"]);
  clear();
  menu("Filter by stage").props.onChange("prospect");
  assert.deepEqual(names(), ["Bea Evans"]);
  clear();
  render().find(node => node.type === "input" && node.props.type === "checkbox").props.onChange({ target: { checked: true } });
  assert.deepEqual(names(), ["Alex Morgan"]);
  clear();
  search("no matches");
  assert.deepEqual(names(), []);
  clear();
  menu("Sort pipeline").props.onChange("name");
  assert.deepEqual(names(), ["Alex Morgan"]);
  await menu("Stage for Alex Morgan").props.onChange("hot");
  assert.equal(requests.length, 0, "same-stage moves do not write");
  menu("Stage for Alex Morgan").props.onChange("prospect");
  menu("Stage for Alex Morgan").props.onChange("cold");
  assert.equal(requests.length, 1, "only one move may save at a time");
  assert.deepEqual(requests[0], ["/api/leads/lead-1", { method: "PATCH", body: { stageId: "prospect" } }]);
  finishSave({});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reloads, 1);
  assert.ok(render().some(node => node.props?.role === "status"));
  menu("Stage for Alex Morgan").props.onChange("cold");
  failSave(new Error("Stage update denied"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(error, "Stage update denied");
  assert.equal(reloads, 1);
  pipelineData = { ...pipelineData, leads: pipelineData.leads.map(item => item.id === "lead-1" ? { ...item, closureFee: null } : item) };
  assert.ok(render().some(node => node.type === "td" && node.props.children === "Invalid amount"));
  pipelineData = { ...pipelineData, user: { ...user, permissions: ["pipeline.view"] } };
  assert.equal(menu("Stage for Alex Morgan"), undefined);
});

test("Pipeline stage-list lead links restore the selected filters and cursor page", () => {
  const states = [], refs = [], snapshot = { current: null }, paths = [];
  let index = 0, refIndex = 0, restore = false;
  const cursor = { id: "lead-2", createdAt: "2026-10-20T09:00:00Z" };
  const Page = load("src\\app\\pipeline\\page.tsx", {
    "next/navigation": { useSearchParams: () => new URLSearchParams(restore ? "restore=1" : "") },
    "@/components/lead-filter-state": { usePipelineReturnState: () => snapshot },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: path => {
      paths.push(path);
      return { data: { ...live, stages: [{ id: "hot", name: "Hot" }], hasMore: true, nextCursor: cursor },
        loading: false, error: "", reload() {}, setError() {} };
    } },
    react: { ...React,
      useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
      useState(initial) { const key = index++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
    },
  }).default;
  const renderPageNodes = () => { index = 0; return elements(Page()); };
  let page = renderPageNodes();
  page.find(node => node.type === "button" && node.props.children === "Stage list").props.onClick();
  page = renderPageNodes();
  let table = page.find(node => node.type?.name === "PipelineTable");
  states.length = 0;
  const renderTable = () => { index = 0; refIndex = 0; return elements(table.type(table.props)); };
  renderTable().find(node => node.props["aria-label"] === "Search pipeline").props.onChange({ target: { value: "Alex" } });
  renderTable().find(node => node.props.ariaLabel === "Filter by owner").props.onChange([id, "__unassigned"]);
  renderTable().find(node => node.props.ariaLabel === "Filter by stage").props.onChange("hot");
  renderTable().find(node => node.props.ariaLabel === "Sort pipeline").props.onChange("name");
  renderTable().find(node => node.type === "input" && node.props.type === "checkbox").props.onChange({ target: { checked: true } });
  renderTable().find(node => node.type === "button" && node.props.children === "Next").props.onClick();
  const link = renderTable().find(node => node.props.className === "pipeline-lead-name");
  assert.equal(new URL(link.props.href, "http://localhost").searchParams.get("returnTo"), "/pipeline?restore=1");
  link.props.onClick();
  assert.deepEqual(snapshot.current, { view: "table", query: "Alex", mine: true, owners: [id, "__unassigned"], stage: "hot", sort: "name", page: 1, cursors: [null, cursor] });
  restore = true; states.length = 0; refs.length = 0;
  page = renderPageNodes();
  table = page.find(node => node.type?.name === "PipelineTable");
  assert.ok(table);
  states.length = 0;
  const nodes = renderTable();
  assert.equal(nodes.find(node => node.props["aria-label"] === "Search pipeline").props.value, "Alex");
  assert.equal(nodes.find(node => node.props.ariaLabel === "Filter by stage").props.value, "hot");
  assert.ok(nodes.some(node => node.type === "span" && Array.isArray(node.props.children) && node.props.children.join("") === "Page 2"));
  const params = new URL(paths.at(-1), "http://localhost").searchParams;
  assert.deepEqual(params.getAll("owner"), [id, "__unassigned"]);
  assert.equal(params.get("stage"), "hot");
  assert.equal(params.get("sort"), "name");
  assert.ok(params.has("cursor"));
  states.length = 0;
  page = renderPageNodes();
  page.find(node => node.type === "button" && node.props.children === "Analytics").props.onClick();
  page = renderPageNodes();
  page.find(node => node.type === "button" && node.props.children === "Stage list").props.onClick();
  page = renderPageNodes();
  assert.equal(page.find(node => node.type?.name === "PipelineTable").props.initialState, undefined);
});

test("Pipeline shows the exact filtered total independently of its page and reports count errors", () => {
  const states = [], refs = [], snapshot = { current: null };
  let index = 0, refIndex = 0, countResult = { data: { total: 115 }, loading: false, refreshing: false, error: "", reload: async () => {} };
  const Page = load("src\\app\\pipeline\\page.tsx", {
    "@/components/lead-filter-state": { usePipelineReturnState: () => snapshot },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: path => new URL(path, "http://localhost").searchParams.has("count")
      ? countResult
      : { data: { ...live, stages: [{ id: "hot", name: "Hot" }], hasMore: true, nextCursor: { id: lead.id, createdAt: lead.createdAt } },
        loading: false, error: "", reload() {}, setError() {} } },
    react: { ...React, useEffect() {},
      useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
      useState(initial) { const key = index++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
    },
  }).default;
  const renderPage = () => { index = 0; return elements(Page()); };
  renderPage().find(node => node.type === "button" && node.props.children === "Stage list").props.onClick();
  const table = renderPage().find(node => node.type?.name === "PipelineTable");
  states.length = 0;
  const renderTable = () => { index = 0; refIndex = 0; return elements(table.type(table.props)); };
  let nodes = renderTable();
  const count = () => renderTable().find(node => node.type?.name === "PipelineCount");
  const renderCount = () => { const component = count(); return elements(component.type(component.props)); };
  assert.equal(renderCount().find(node => node.props["aria-label"] === "Total matching leads").props.children, "115 total");
  nodes.find(node => node.props.ariaLabel === "Filter by owner").props.onChange([id, "__unassigned"]);
  const filteredPath = count().props.path;
  assert.deepEqual(new URL(filteredPath, "http://localhost").searchParams.getAll("owner"), [id, "__unassigned"]);
  renderTable().find(node => node.type === "button" && node.props.children === "Next").props.onClick();
  assert.equal(count().props.path, filteredPath, "pagination does not change or recount the filter total");
  countResult = { ...countResult, data: null, error: "Database unavailable" };
  assert.equal(renderCount().find(node => node.props["aria-label"] === "Total matching leads").props.children, "Count unavailable");
  assert.ok(renderCount().some(node => node.props.role === "alert"));
});

test("integration setup exposes masked credentials, login warnings and separate SMTP test controls", async t => {
  const html = await renderPage("src\\app\\integrations\\page.tsx", {
    states: integrationPageStates({ selected: "smtp" }),
    overrides: { "./operational-ui": opMock, "@/app/integrations/operational-ui": opMock },
  });

  await t.test("empty integration sections show concise guidance rather than blank table headers", async () => {
    const html = await renderPage("src\\app\\integrations\\page.tsx", {
      overrides: { "./operational-ui": emptyIntegrationMock, "@/app/integrations/operational-ui": emptyIntegrationMock },
    });
    assert.doesNotMatch(html, /<table|<thead/);
    for (const text of ["No Facebook Pages connected", "No lead sources yet", "Your mailbox is not connected", "View Gmail setup guide"]) assert.ok(html.includes(text), text);
    assert.match(html, /<details class="integration-section-help"><summary>About inbox sync/);
    assert.doesNotMatch(html, /class="operational-form integration-source-form"/);
  });

  await t.test("source creation keeps required fields aligned and secondary settings collapsed", async () => {
    const html = await renderPage("src\\app\\integrations\\page.tsx", {
      states: [true, "website", "", "stage-1", "", "", null, false, "", null, null],
      overrides: { "./operational-ui": emptyIntegrationMock, "@/app/integrations/operational-ui": emptyIntegrationMock },
    });
    assert.match(html, /aria-label="Create lead source"/);
    assert.match(html, /<details class="integration-source-advanced"><summary>Advanced/);
    assert.match(html, /class="integration-form-footer"/);
    assert.match(html, /type="button"[^>]*>Cancel<\/button>/);
    assert.match(html, /<label><span>Source name <span class="integration-required">\*<\/span><\/span><input/);
    assert.doesNotMatch(html, /No lead sources yet|Close source form/);
    const form = html.match(/<form class="operational-form integration-source-form"[\s\S]*?<\/form>/)?.[0];
    assert.ok(form);
    assert.equal((form.match(/>Create source<\/button>/g) ?? []).length, 1);
  });

  await t.test("lead editors can sync their mailbox while integration viewers are not required", async () => {
    const mailbox = { ...operations["/api/integrations/gmail"], canConnect: false, canSync: true, connection: {
      email: "counselor@example.com", last_synced_at: null, last_error: null, initialSync: false, hasPendingPage: false, syncInProgress: false,
    } };
    const mock = { ...op, useOperationalData: url => operational({ ...emptyIntegrationOperations, "/api/integrations/gmail": mailbox }[url]) };
    const html = await renderPage("src\\app\\integrations\\page.tsx", { overrides: { "./operational-ui": mock, "@/app/integrations/operational-ui": mock } });
    assert.match(html, /Sync inbox/);
    assert.doesNotMatch(html, /Connect Gmail|Disconnect locally/);
  });

  await t.test("source form cancel preserves the existing channel and makes the header action available again", () => {
    const states = [];
    let index = 0;
    const Component = load("src\\app\\integrations\\page.tsx", {
      "./operational-ui": emptyIntegrationMock,
      react: { ...React, useEffect() {}, useRef: () => ({ current: null }), useState(initial) {
        const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = value; }];
      } },
    }).default;
    const render = () => { index = 0; return elements(Component()); };
    const section = () => render().find(node => node.props?.id === "integration-sources");
    elements(section()).find(node => node.type === "button" && node.props.children?.[1] === "Create source").props.onClick();
    assert.ok(render().some(node => node.props?.["aria-label"] === "Create lead source"));
    render().find(node => node.type === "button" && node.props.children === "Cancel").props.onClick();
    assert.ok(!render().some(node => node.props?.["aria-label"] === "Create lead source"));
    assert.ok(elements(section()).some(node => node.type === "button"));
  });

  await t.test("source creation shows one-time credentials locally and preserves the form on failure", async t => {
    const previous = global.confirm;
    t.after(() => { if (previous === undefined) delete global.confirm; else global.confirm = previous; });
    global.confirm = () => false;
    const states = [], requests = [];
    let index = 0, failure = "", response = { id: "created-source-id", apiKey: "one-time-test-key" };
    const mock = { ...emptyIntegrationMock, formValues: () => ({ name: "DMHCA Website", owner_id: id, stage_id: "stage-1" }),
      operationRequest: async (...args) => { requests.push(args); if (failure) throw new Error(failure); return response; } };
    const Component = load("src\\app\\integrations\\page.tsx", {
      "./operational-ui": mock,
      react: { ...React, useEffect() {}, useRef: () => ({ current: null }), useState(initial) {
        const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = value; }];
      } },
    }).default;
    const render = () => { index = 0; return elements(Component()); };
    const sourceNodes = () => elements(render().find(node => node.props?.id === "integration-sources"));
    const open = () => sourceNodes().find(node => node.type === "button" && node.props.children?.[1] === "Create source").props.onClick();
    const form = () => render().find(node => node.props?.["aria-label"] === "Create lead source");
    open();
    form().props.onInvalidCapture({ target: { name: "owner_id" } });
    assert.ok(sourceNodes().some(node => node.props?.children === "Select an active counselor in Assign new leads to."));
    failure = "A source with this name already exists.";
    await form().props.onSubmit({ preventDefault() {}, currentTarget: {} });
    assert.ok(form(), "failed creation retains entered form");
    assert.ok(sourceNodes().some(node => node.props?.children === failure));
    failure = "";
    await form().props.onSubmit({ preventDefault() {}, currentTarget: {} });
    assert.equal(requests.at(-1)[0], "/api/integrations/sources");
    assert.equal(requests.at(-1)[2].channel, "website");
    assert.equal(form(), undefined);
    const receipt = sourceNodes().find(node => node.props?.["aria-label"] === "Created source credentials");
    assert.ok(receipt);
    const fields = elements(receipt).filter(node => node.type === "input");
    assert.deepEqual(fields.map(node => node.props.value), ["created-source-id", "one-time-test-key"]);
    assert.ok(fields.every(node => node.props.readOnly));
    assert.equal(sourceNodes().find(node => node.type === "button" && node.props.children?.[1] === "Create source").props.disabled, true);
    const dismiss = () => sourceNodes().find(node => node.type === "button" && node.props.children === "I saved it — dismiss").props.onClick();
    dismiss();
    assert.ok(sourceNodes().some(node => node.props?.["aria-label"] === "Created source credentials"));
    global.confirm = () => true;
    dismiss();
    open();
    response = { id: "unexpected-no-key" };
    await form().props.onSubmit({ preventDefault() {}, currentTarget: {} });
    assert.ok(form());
    assert.ok(sourceNodes().some(node => node.type === "p" && typeof node.props.children === "string" && node.props.children.includes("did not return source credentials")));
  });
  for (const label of ["Zoom", "Razorpay", "SMTP", "Gmail mailbox", "Website / chatbot", "Facebook Lead Ads", "Admissions India", "Save credentials", "Send test email", "future sign-ins"]) assert.ok(html.includes(label), label);
  assert.match(html, /<input(?=[^>]*name="SMTP_PASSWORD")(?=[^>]*type="password")(?=[^>]*value="")[^>]*>/);
  assert.match(html, /Saved securely/);
  assert.match(html, /<select[^>]*name="SMTP_PORT"/);
  assert.match(html, /<select[^>]*name="SMTP_SECURE"/);
  assert.match(html, /Automatic \(based on port\)/);
  assert.match(html, /aria-describedby="help-SMTP_PASSWORD"/);
  assert.match(html, /id="help-SMTP_PASSWORD"/);
  const credentialsForm = html.match(/<form[^>]*class="integration-credential-form"[\s\S]*?<\/form>/)?.[0];
  assert.ok(credentialsForm);
  assert.doesNotMatch(credentialsForm, /integration-smtp-test/);
});

test("connected mailbox hides the general inbox and directs users to lead conversations", async () => {
  const data = { ...emptyIntegrationOperations, "/api/integrations/gmail": { ...operations["/api/integrations/gmail"], connection: {
    email: "admin@example.com", last_synced_at: null, last_error: null, initialSync: false, hasPendingPage: false, syncInProgress: false,
  } } };
  const mock = { ...op, useOperationalData: url => operational(data[url]) };
  const html = await renderPage("src\\app\\integrations\\page.tsx", { overrides: { "./operational-ui": mock, "@/app/integrations/operational-ui": mock } });
  assert.match(html, /Your full inbox is not displayed in CRM/);
  assert.match(html, /Open a lead&#x27;s Emails tab/);
  assert.match(html, /Sync inbox/);
  assert.doesNotMatch(html, /Your mailbox is not connected|No accessible sender match|<table|>Read</);
});

test("integration credential actions preserve secrets, block draft testing and show failures without clearing input", async () => {
  const states = [], requests = [];
  let index = 0, failed = false, resets = 0, changes = 0;
  const react = { ...React, useEffect() {}, useRef: value => ({ current: value }),
    useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = value; }]; } };
  const { IntegrationConnections } = load("src\\components\\integration-connections.tsx", {
    react,
    "@/app/integrations/operational-ui": { ...opMock, formValues: () => ({ SMTP_HOST: "smtp2.example.com", SMTP_PASSWORD: "" }),
      operationRequest: async (...args) => { requests.push(args); if (failed) throw new Error("Provider unavailable"); return { message: "Saved encrypted" }; } },
  });
  const render = () => { index = 0; return elements(IntegrationConnections({ integrations: operations["/api/integrations"].integrations, onChange: () => { changes++; } })); };
  const button = label => render().find(node => node.type === "button" && (node.props.children === label || node.props.children?.[0] === label));
  elements(render().find(node => node.props?.className?.includes("integration-provider-zoom"))).find(node => node.type === "button").props.onClick();
  assert.ok(render().some(node => node.props?.["aria-label"] === "Zoom configuration"));
  button("SMTP").props.onClick();
  let form = render().find(node => node.type === "form");
  assert.ok(elements(form).find(node => node.props?.name === "SMTP_PASSWORD").props.defaultValue === "");
  form.props.onChange();
  assert.equal(button("Test saved connection").props.disabled, true);
  const event = { preventDefault() {}, currentTarget: { reset() { resets++; } } };
  await form.props.onSubmit(event);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests[0][2].values.SMTP_PASSWORD, "");
  assert.equal(requests[0][2].revision, integrationSettings.find(setting => setting.provider === "smtp").revision);
  assert.equal(resets, 1);
  assert.equal(changes, 1);
  assert.equal(button("Test saved connection").props.disabled, false);
  await button("Test saved connection").props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests.at(-1)[2].action, "test");
  assert.equal(requests.at(-1)[2].values, undefined);
  failed = true;
  form = render().find(node => node.type === "form");
  form.props.onChange();
  form.props.onSubmit(event);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(resets, 1);
  assert.ok(render().some(node => node.props?.error === "Provider unavailable"));
  assert.equal(button("Test saved connection").props.disabled, true);
});

test("read-only integration viewers receive setup guidance without credential forms", () => {
  const { IntegrationConnections } = load("src\\components\\integration-connections.tsx", {
    react: hookStates(["gmail"]),
    "@/app/integrations/operational-ui": { ...opMock, useOperationalData: () => operational({ canManage: false, settings: [], appUrl: "https://crm.example" }) },
  });

  test("managed integration form shows domain and write-only JSON instead of OAuth client credentials", () => {
    const { IntegrationConnections } = load("src\\components\\integration-connections.tsx", {
      react: hookStates(["gmail", false, "", "", false, "", "All integrations", "workspace"]),
      "@/app/integrations/operational-ui": { ...opMock, useOperationalData: () => operational({
        canManage: true, appUrl: "https://crm.example",
        settings: [{ provider: "gmail", source: "crm", revision: "saved",
          values: { GOOGLE_MAILBOX_MODE: "workspace", GOOGLE_WORKSPACE_DOMAIN: "dmhca.in" },
          saved: { GOOGLE_SERVICE_ACCOUNT_JSON: true } }],
      }) },
    });
    const html = renderToStaticMarkup(React.createElement(IntegrationConnections, { integrations: [], onChange() {} }));
    assert.match(html, /name="GOOGLE_WORKSPACE_DOMAIN"/);
    assert.match(html, /<textarea[^>]*name="GOOGLE_SERVICE_ACCOUNT_JSON"/);
    assert.match(html, /Leave blank to keep saved secret/);
    assert.match(html, /organization-wide mailbox authority/);
    assert.doesNotMatch(html, /name="GOOGLE_CLIENT_ID"|name="GOOGLE_CLIENT_SECRET"|name="GOOGLE_REDIRECT_URI"/);
  });

  const html = renderToStaticMarkup(React.createElement(IntegrationConnections, { integrations: [], onChange() {} }));
  assert.match(html, /Only an Admin or Super Admin/);
  assert.match(html, /Setup guide/);
  assert.doesNotMatch(html, /<form|name="GOOGLE_CLIENT_SECRET"/);
});

test("Meta Page checks display ten instant forms with explicit routing and delivery guidance", () => {
  const forms = Array.from({ length: 10 }, (_, index) => ({ id: String(100 + index), name: `Meta form ${index + 1}`, status: "ACTIVE" }));
  for (const formsTruncated of [false, true]) {
    const { FacebookPageConnections } = load("src\\components\\facebook-page-connections.tsx", {
      react: hookStates([null, {
        page: { id: "1", name: "Admissions" }, forms, formsTruncated, subscriptionVerified: true,
        message: "Read-only checks only.",
      }]),
      "@/app/integrations/operational-ui": {
        ...opMock, useOperationalData: () => operational({ pages: [] }),
      },
    });
    const html = renderToStaticMarkup(FacebookPageConnections({ canManage: true }));
    assert.match(html, /10 forms returned/);
    for (const form of forms) {
      assert.ok(html.includes(form.name));
      assert.ok(html.includes(`<code>${form.id}</code>`));
    }
    assert.match(html, /Listed forms are not automatically routed/);
    assert.match(html, /href="#integration-sources"/);
    assert.match(html, /Meta.*Lead Ads Testing Tool/);
    assert.match(html, /Forms on the same Page share its token/);
    assert.equal(html.includes("Only the first page of forms is displayed"), formsTruncated);
    assert.equal(FacebookPageConnections({ canManage: false }), null);
  }
});

test("Facebook form creation distinguishes Page fallback from exact form routing and masks Page tokens", async () => {
  const facebookPages = load("src\\components\\facebook-page-connections.tsx", {
    react: hookStates([""]),
    "@/app/integrations/operational-ui": opMock,
  });
  const html = await renderPage("src\\app\\integrations\\page.tsx", {
    states: integrationPageStates({ sourceForm: true, channel: "facebook" }),
    overrides: { "./operational-ui": opMock, "@/app/integrations/operational-ui": opMock,
      "@/components/facebook-page-connections": facebookPages },
  });
  for (const name of ["facebook_page_id", "facebook_form_id", "access_token", "owner_id"]) assert.ok(html.includes(`name="${name}"`), name);
  assert.match(html, /<input(?=[^>]*name="access_token")(?=[^>]*type="password")[^>]*>/);
  for (const text of ["One Page-wide fallback is allowed", "Token saved securely", "Replace token", "Check forms &amp; subscription", "not your Meta App ID"]) assert.ok(html.includes(text), text);
});

test("integration catalog searches, filters, restores selection and confirms unsaved navigation", t => {
  const previous = global.confirm;
  t.after(() => { if (previous === undefined) delete global.confirm; else global.confirm = previous; });
  const states = [];
  let index = 0, confirmations = 0, discard = false;
  global.confirm = () => { confirmations++; return discard; };
  const { IntegrationConnections } = load("src\\components\\integration-connections.tsx", {
    react: { ...React, useEffect() {}, useRef: () => ({ current: null }), useState(initial) {
      const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = value; }];
    } },
    "@/app/integrations/operational-ui": opMock,
  });
  const render = () => { index = 0; return elements(IntegrationConnections({ integrations: operations["/api/integrations"].integrations, onChange() {} })); };
  const cards = () => render().filter(node => node.props?.className?.includes("panel integration-card"));
  const click = text => render().find(node => node.type === "button" && node.props.children === text).props.onClick();
  const search = value => render().find(node => node.props?.["aria-label"] === "Search integrations").props.onChange({ target: { value } });
  assert.equal(cards().length, integrationDefinitions.length);
  click("Email");
  assert.equal(cards().length, 2);
  search("  GMAIL ");
  assert.equal(cards().length, 1);
  search("not-a-provider");
  assert.equal(cards().length, 0);
  assert.ok(render().some(node => node.props?.role === "status"));
  search("");
  click("All integrations");
  const card = cards().find(node => node.props.className.includes("integration-provider-intake"));
  elements(card).find(node => node.type === "button").props.onClick();
  assert.equal(cards().length, 0, "setup replaces the catalog rather than appending below it");
  render().find(node => node.type === "form").props.onChange();
  click("SMTP");
  assert.ok(render().some(node => node.props?.["aria-label"] === "Website / chatbot configuration"));
  assert.equal(confirmations, 1);
  discard = true;
  click("SMTP");
  assert.ok(render().some(node => node.props?.["aria-label"] === "SMTP configuration"));
  render().find(node => node.props?.["aria-label"] === "Close integration settings").props.onClick();
  assert.equal(cards().length, integrationDefinitions.length);
});

test("every provider has actionable setup, field guidance, verification and troubleshooting", () => {
  const { integrationGuides, integrationFieldHelp } = load("src\\lib\\integration-guides.ts");
  const { IntegrationSetupGuide } = load("src\\components\\integration-setup-guide.tsx");
  for (const provider of integrationDefinitions) {
    const guide = integrationGuides[provider.id];
    assert.ok(guide.needs.length >= 3);
    assert.ok(guide.steps.length >= 3);
    assert.ok(guide.problems.length >= 2);
    assert.ok(guide.docs.url.startsWith("https://"));
    for (const field of provider.fields) assert.ok(integrationFieldHelp[field.key], field.key);
    const html = renderToStaticMarkup(React.createElement(IntegrationSetupGuide, { provider: provider.id, appUrl: "https://crm.example" }));
    for (const title of ["What you will need", "Verify the complete workflow", "Troubleshooting"]) assert.ok(html.includes(title), `${provider.id}: ${title}`);
  }
});

test("TeleCMI setup shows a local-only connection check and admin-only agent mapping form", () => {
  const { IntegrationConnections } = load("src\\components\\integration-connections.tsx", {
    react: hookStates(["telecmi"]), "@/app/integrations/operational-ui": opMock,
  });
  const tree = IntegrationConnections({ integrations: operations["/api/integrations"].integrations, onChange() {} });
  const testButton = elements(tree).find(node => node.type === "button" && node.props.children === "Check saved setup");
  assert.ok(testButton);
  assert.equal(testButton.props.disabled, false);
  assert.match(renderToStaticMarkup(tree), /Click to call rings your mapped TeleCMI agent first/);
  for (const canManage of [true, false]) {
    const { TelecmiAgentMappings } = load("src\\components\\telecmi-agent-mappings.tsx", {
      react: hookStates([]), "@/app/integrations/operational-ui": { ...opMock, useOperationalData: () => operational({ ...operations["/api/integrations/telecmi"], canManage }) },
    });
    const markup = renderToStaticMarkup(TelecmiAgentMappings());
    assert.match(markup, /TeleCMI agent mapping/);
    assert.match(markup, /TeleCMI controls whether its Windows\/desktop app, mobile app/);
    assert.match(markup, /Click to call rings your mapped TeleCMI agent first/);
    if (canManage) {
      assert.match(markup, /aria-label="Save TeleCMI agent mapping"/);
      assert.ok(markup.includes(profile.email));
    }
    else assert.doesNotMatch(markup, /<form|Save agent mapping/);
  }
});

test("website developer handoff signs the exact posted JSON and preserves the enquiry ID", async () => {
  const { IntakeDeveloperHandoff } = load("src\\components\\integration-setup-guide.tsx");
  const codeNode = elements(IntakeDeveloperHandoff({ appUrl: "https://crm.example" })).find(node => node.type === "code" && typeof node.props.children === "string" && node.props.children.startsWith("// Server-side"));
  assert.ok(codeNode);
  const script = ts.transpileModule(codeNode.props.children, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 } }).outputText;
  const env = { CRM_BASE_URL: "https://crm.example", CRM_SOURCE_ID: "source-id", CRM_SOURCE_API_KEY: "source-key", CRM_INTAKE_SIGNING_KEY: "test-signing-key" };
  const submission = { id: "persisted-submission-1", name: "Visitor", phone: "+919876543210", email: "visitor@example.com" };
  const requests = [];
  const execute = response => new Function("exports", "require", "process", "submission", "fetch", `return (async () => {${script}})();`)({}, require, { env }, submission, async (url, init) => { requests.push({ url, init }); return response; });
  await execute({ ok: true, status: 200 });
  const { url, init } = requests[0];
  assert.equal(url, "https://crm.example/api/webhooks/lead-intake");
  assert.equal(init.headers.Authorization, "Bearer source-key");
  assert.equal(init.headers["x-crm-source"], env.CRM_SOURCE_ID);
  const expected = require("node:crypto").createHmac("sha256", env.CRM_INTAKE_SIGNING_KEY).update(init.headers["x-crm-timestamp"] + "." + init.body).digest("hex");
  assert.equal(init.headers["x-crm-signature"], `v1=${expected}`);
  assert.equal(JSON.parse(init.body).event_id, submission.id);
  await assert.rejects(execute({ ok: false, status: 503 }), /HTTP 503/);
  assert.equal(JSON.parse(requests[1].init.body).event_id, submission.id);
});

test("New lead uses a separate route and preserves creation permissions", async () => {
  const list = await renderPage("src\\app\\leads\\page.tsx", { overrides: { "@/lib/live-leads-client": liveMock } });
  assert.match(list, /href="\/leads\/new"[^>]*>[\s\S]*?New lead/);
  assert.doesNotMatch(list, /Cancel new lead|<h2>Create lead<\/h2>/);
  const form = await renderPage("src\\app\\leads\\new\\page.tsx", { overrides: { "@/lib/live-leads-client": liveMock } });
  assert.doesNotMatch(form, /Lead information|Enter the contact and admission details/);
  assert.match(form, /Preferred campus/);
  assert.match(form, /Choose preferred campus/);
  assert.match(form, /Counselor note/);
  assert.match(form, /Create lead/);
  assert.match(form, /Back to leads/);
  assert.doesNotMatch(form, /class="data-table"/);
  const denied = await renderPage("src\\app\\leads\\new\\page.tsx", { overrides: {
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: { ...live, user: { ...user, permissions: ["leads.view"] } }, loading: false, error: "", setError() {} }) },
  } });
  assert.match(denied, /You do not have permission to create leads/);
  assert.doesNotMatch(denied, /class="live-lead-form"/);
});

test("new leads expose an optional next follow-up and submit the selected local date as UTC", async () => {
  const states = [], submissions = [];
  let index = 0;
  const initial = actualLeads.leadDraft();
  const { LeadForm } = load("src\\lib\\live-leads-client.tsx", {
    "@/lib/crm-data": crm,
    react: { ...React, useEffect() {}, useState(value) {
      const key = index++;
      if (!(key in states)) states[key] = typeof value === "function" ? value() : value;
      return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
    } },
  });
  const render = () => {
    index = 0;
    return elements(LeadForm({ initial, stages, profiles: [profile], canAssign: true,
      newLead: true, busy: false, onSave: async draft => { submissions.push(draft); } }));
  };
  const followUp = () => render().find(node => node.type === "input" && node.props.type === "datetime-local");
  assert.ok(followUp(), "the creation form must display the next follow-up date/time input");
  assert.match(renderToStaticMarkup(render()[0]), /Next follow-up/);
  assert.equal(followUp().props.required, undefined);
  assert.equal(followUp().props.value, "");
  const localDate = "2099-12-01T10:30";
  followUp().props.onChange({ target: { value: localDate } });
  assert.equal(followUp().props.value, localDate);
  const submit = () => render()[0].props.onSubmit({ preventDefault() {} });
  await submit();
  assert.equal(submissions[0].followUpAt, new Date(localDate).toISOString());
  followUp().props.onChange({ target: { value: "" } });
  await submit();
  assert.equal(submissions[1].followUpAt, null);
});

test("eligible duplicate enable asks for a stage and submits the existing lead", async () => {
  const initial = { ...actualLeads.leadDraft(), email: "match@example.test" };
  const matches = [{ match_field: "email", lead_id: "sales-lead", lead_name: null, assignee: "DMHCA Sales", in_bucket: false }];
  const states = [initial, matches, null, "", JSON.stringify([initial.phone, initial.countryCode, initial.email])];
  const enabled = [];
  let index = 0;
  const Component = load("src\\lib\\live-leads-client.tsx", { "@/lib/crm-data": crm, react: {
    ...React, useEffect() {}, useState(value) {
      const key = index++;
      if (!(key in states)) states[key] = typeof value === "function" ? value() : value;
      return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
    },
  } }).LeadForm;
  const render = canEnable => {
    index = 0;
    return elements(Component({ initial, stages: [{ ...stages[0], is_active: true }], profiles: [profile], canAssign: true,
      newLead: true, busy: false, canEnable, onSave: async () => {}, onEnable: async (...args) => enabled.push(args) }));
  };
  const button = (nodes, text) => nodes.find(node => node.type === "button" && node.props.children === text);
  assert.equal(button(render(false), "Enable"), undefined);
  button(render(true), "Enable").props.onClick();
  let nodes = render(true);
  assert.equal(button(nodes, "Confirm enable").props.disabled, true);
  nodes.find(node => node.type === "select" && node.props.id === "enable-stage-email").props.onChange({ target: { value: "stage-1" } });
  nodes = render(true);
  assert.equal(button(nodes, "Confirm enable").props.disabled, false);
  button(nodes, "Confirm enable").props.onClick();
  assert.deepEqual(enabled, [["sales-lead", "stage-1", initial]]);
  nodes.find(node => node.type === "input" && node.props.id === "lead-email").props.onChange({ target: { value: "new@example.test" } });
  assert.equal(button(render(true), "Enable"), undefined, "stale duplicate results are hidden");
});

test("duplicate hints show owners without links to inaccessible leads", () => {
  const initial = { ...actualLeads.leadDraft(), email: "match@example.test" };
  const matches = [
    { match_field: "email", lead_id: "own-lead", lead_name: "Own lead", assignee: "Current Counselor", in_bucket: true },
    { match_field: "email", lead_id: null, lead_name: null, assignee: "Rubeena", in_bucket: false },
    { match_field: "email", lead_id: null, lead_name: null, assignee: "Another counselor", in_bucket: false },
    { match_field: "email", lead_id: "second-lead", lead_name: "Second lead", assignee: "Team Counselor", in_bucket: true },
  ];
  const states = [initial, matches, null, "", JSON.stringify([initial.phone, initial.countryCode, initial.email])];
  let index = 0;
  const Component = load("src\\lib\\live-leads-client.tsx", { "@/lib/crm-data": crm, react: {
    ...React, useEffect() {}, useState(value) {
      const key = index++;
      if (!(key in states)) states[key] = typeof value === "function" ? value() : value;
      return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
    },
  } }).LeadForm;
  index = 0;
  const html = renderToStaticMarkup(Component({
    initial, stages, profiles: [profile], canAssign: true, newLead: true, busy: false,
    canEnable: false, onSave: async () => {}, onEnable: async () => {},
  }));
  assert.match(html, /Current Counselor/);
  assert.match(html, /Team Counselor/);
  assert.match(html, /Own lead/);
  assert.match(html, /matches a lead assigned to <strong>Rubeena<\/strong>/);
  assert.match(html, /matches a lead assigned to <strong>Another counselor<\/strong>/);
  assert.match(html, /The lead is not available to view/);
  assert.equal((html.match(/View lead/g) ?? []).length, 2);
});

test("duplicate hints identify unavailable owners for both phone and email without exposing lead links", () => {
  for (const field of ["phone", "email"]) {
    const initial = { ...actualLeads.leadDraft(), [field]: field === "phone" ? "+919876543210" : "match@example.test" };
    const matches = [
      { match_field: field, lead_id: null, lead_name: null, assignee: "Other counselor", in_bucket: false },
      { match_field: field, lead_id: null, lead_name: null, assignee: "", in_bucket: false },
    ];
    const Component = load("src\\lib\\live-leads-client.tsx", { "@/lib/crm-data": crm,
      react: hookStates([initial, matches, null, "", JSON.stringify([initial.phone, initial.countryCode, initial.email])]),
    }).LeadForm;
    const html = renderToStaticMarkup(Component({
      initial, stages, profiles: [profile], canAssign: true, newLead: true, busy: false, onSave: async () => {},
    }));
    assert.match(html, new RegExp(`Duplicate: this ${field} matches a lead assigned to <strong>Other counselor</strong>`));
    assert.match(html, /<strong>Unassigned<\/strong>/);
    assert.doesNotMatch(html, /View lead/);
  }
});

test("duplicate lookup errors are visible and previous matches do not appear for changed contact details", async () => {
  const initial = { ...actualLeads.leadDraft(), email: "first@example.test" };
  const matches = [{ match_field: "email", lead_id: "first", lead_name: "First lead", assignee: "Counselor", in_bucket: true }];
  const firstKey = JSON.stringify([initial.phone, initial.countryCode, initial.email]);
  const states = [initial, matches, null, "", firstKey, firstKey, ""];
  const effects = [];
  let index = 0, rejectLookup;
  const Component = load("src\\lib\\live-leads-client.tsx", {
    "@/lib/crm-data": { ...crm, apiRequest: () => new Promise((_resolve, reject) => { rejectLookup = reject; }) },
    react: { ...React, useEffect: effect => effects.push(effect), useState(value) {
      const key = index++;
      if (!(key in states)) states[key] = typeof value === "function" ? value() : value;
      return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
    } },
  }).LeadForm;
  const render = () => {
    index = 0; effects.length = 0;
    return Component({ initial, stages, profiles: [profile], canAssign: true, newLead: true, busy: false, onSave: async () => {} });
  };
  assert.match(renderToStaticMarkup(render()), /First lead/);
  states[0] = { ...initial, email: "second@example.test" };
  states[4] = JSON.stringify([initial.phone, initial.countryCode, states[0].email]);
  assert.doesNotMatch(renderToStaticMarkup(render()), /First lead/);
  effects[2]();
  rejectLookup(new Error("Lookup unavailable"));
  await new Promise(resolve => setImmediate(resolve));
  const html = renderToStaticMarkup(render());
  assert.match(html, /Could not check for duplicate leads/);
  assert.doesNotMatch(html, /First lead/);
});

test("duplicate lookup displays the matching name and link while entering phone or email", async () => {
  for (const field of ["phone", "email"]) {
    const initial = { ...actualLeads.leadDraft(), [field]: field === "phone" ? "+919876543210" : "match@example.test" };
    const states = [], effects = [];
    let index = 0, request;
    const Component = load("src\\lib\\live-leads-client.tsx", {
      "@/lib/crm-data": { ...crm, apiRequest: async path => {
        request = path;
        return { matches: [{ match_field: field, lead_id: "match-id", lead_name: "Existing lead", assignee: "Counselor", in_bucket: true }] };
      } },
      react: { ...React, useEffect: effect => effects.push(effect), useState(value) {
        const key = index++;
        if (!(key in states)) states[key] = typeof value === "function" ? value() : value;
        return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
      } },
    }).LeadForm;
    const render = () => {
      index = 0; effects.length = 0;
      return Component({ initial, stages, profiles: [profile], canAssign: true, newLead: true, busy: false, onSave: async () => {} });
    };
    render();
    effects[2]();
    await new Promise(resolve => setImmediate(resolve));
    const html = renderToStaticMarkup(render());
    assert.equal(new URL(request, "https://crm.test").searchParams.get(field), initial[field]);
    assert.match(html, new RegExp(`Duplicate: this ${field} already exists`));
    assert.match(html, /Existing lead/);
    assert.match(html, /Counselor/);
    assert.match(html, /href="\/leads\/match-id"/);
  }
});

test("duplicate hints show one card when phone and email match the same lead", () => {
  const initial = { ...actualLeads.leadDraft(), email: "match@example.test" };
  const matches = [
    { match_field: "phone", lead_id: "same-lead", lead_name: "Same Lead", assignee: "DMHCA Sales", in_bucket: true },
    { match_field: "email", lead_id: "same-lead", lead_name: "Same Lead", assignee: "DMHCA Sales", in_bucket: true },
  ];
  const states = [initial, matches, null, "", JSON.stringify([initial.phone, initial.countryCode, initial.email])];
  let index = 0;
  const Component = load("src\\lib\\live-leads-client.tsx", { "@/lib/crm-data": crm, react: {
    ...React, useEffect() {}, useState(value) {
      const key = index++;
      if (!(key in states)) states[key] = typeof value === "function" ? value() : value;
      return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
    },
  } }).LeadForm;
  index = 0;
  const html = renderToStaticMarkup(Component({
    initial, stages, profiles: [profile], canAssign: true, newLead: true, busy: false,
    canEnable: false, onSave: async () => {}, onEnable: async () => {},
  }));
  assert.equal((html.match(/DMHCA Sales/g) ?? []).length, 1);
  assert.equal((html.match(/View lead/g) ?? []).length, 1);
});

test("dedicated lead creation saves, confirms duplicates and surfaces failures", async (t) => {
  const previousConfirm = global.confirm;
  t.after(() => { if (previousConfirm === undefined) delete global.confirm; else global.confirm = previousConfirm; });
  const states = [], refs = [], requests = [], routes = [];
  let index = 0, refIndex = 0, error = "", respond;
  const Component = load("src\\app\\leads\\new\\page.tsx", {
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: live, error, loading: false, setError(value) { error = value; } }) },
    "@/lib/crm-data": { ...crm, apiRequest: async (...args) => { requests.push(args); return respond(); } },
    "next/navigation": { useRouter: () => ({ push: route => routes.push(route) }) },
    react: { ...React, useMemo: fn => fn(), useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
      useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = value; }]; } },
  }).default;
  const render = () => { index = 0; refIndex = 0; return elements(Component()); };
  const form = () => render().find(node => node.type === actualLeads.LeadForm);
  assert.equal(form().props.initial.assigneeId, user.id);
  assert.equal(form().props.initial.stageId, stages[0].id);
  assert.equal(form().props.canAssign, true);
  const draft = actualLeads.leadDraft(lead);
  let finish;
  respond = () => new Promise(resolve => { finish = resolve; });
  const save = form().props.onSave(draft);
  assert.equal(form().props.busy, true);
  await form().props.onSave(draft);
  assert.equal(requests.length, 1);
  finish({ id: "created-id" });
  await save;
  assert.deepEqual(routes, ["/leads/created-id"]);
  respond = () => { throw new Error("Database unavailable"); };
  await form().props.onSave(draft);
  assert.equal(error, "Database unavailable");
  assert.equal(routes.length, 1);
  global.confirm = () => false;
  respond = () => { throw new Error("Duplicate warning: matching phone"); };
  const before = requests.length;
  await form().props.onSave(draft);
  assert.equal(requests.length, before + 1);
  assert.equal(form().props.busy, false);
  global.confirm = () => true;
  respond = () => { if (!requests.at(-1)[1].body.duplicateOverride) throw new Error("Duplicate warning: matching phone"); return { id: "duplicate-id" }; };
  await form().props.onSave(draft);
  assert.equal(requests.at(-1)[1].body.duplicateOverride, true);
  assert.equal(routes.at(-1), "/leads/duplicate-id");
});

test("speciality is optional below qualification and uses defaults with older configurations", async () => {
  assert.equal(actualLeads.leadDraft().speciality, "");
  assert.equal(actualLeads.leadDraft({ ...lead, speciality: "Radiology" }).speciality, "Radiology");
  const initial = actualLeads.leadDraft(lead);
  const Component = load("src\\lib\\live-leads-client.tsx", { "@/lib/crm-data": crm, react: hookStates([initial, []]) }).LeadForm;
  const nodes = elements(Component({ initial, stages, profiles: [profile], canAssign: true, onSave: async () => {}, busy: false, newLead: true, picklists: configuration.picklists }));
  const dropdowns = nodes.filter(node => node.props?.ariaLabel);
  const speciality = dropdowns.find(node => node.props.ariaLabel === "Speciality");
  assert.equal(speciality.props.required, false);
  assert.equal(speciality.props.options.length, 33);
  assert.ok(dropdowns.findIndex(node => node === speciality) > dropdowns.findIndex(node => node.props.ariaLabel === "Qualification"));
  assert.ok(speciality.props.options.some(option => option.value === "ENT (Otorhinolaryngology)"));
  const options = elements(actualLeads.LiveFilterEditor({
    filter: { ...filter, criteria: [{ id: "s", field: "speciality", operator: "is", value: "" }] },
    leads: [{ ...lead, speciality: "Observed speciality" }], picklists: configuration.picklists, onChange() {},
  })).find(node => node.props?.ariaLabel === "Filter value").props.options;
  assert.ok(options.some(option => option.value === "Cardiology"));
  assert.ok(options.some(option => option.value === "Observed speciality"));
});

test("user editor separates profile, signature and access with safe preview and busy protection", async () => {
  const formProfile = { ...profile, emailSignatureHtml: '<p><a href="https://example.test">Signature</a></p>' };
  const html = await renderPage("src\\app\\users\\page.tsx", {
    states: [{ profiles: [profile], activity: [], canManage: true, currentUserId: id }, id, formProfile, "", "", true],
  });
  for (const label of ["Profile &amp; reporting", "Email signature", "Account access", "Signature preview"]) assert.ok(html.includes(label), label);
  assert.match(html, /<details class="user-signature-code"><summary>Paste HTML code or upload an HTML file<\/summary>/);
  assert.match(html, /title="Email signature preview"[^>]*sandbox=""/);
  assert.match(html, /<fieldset disabled="" class="users-editor-fields"/);
  assert.match(html, /disabled="">Cancel<\/button>/);
  assert.match(html, /Saving\.\.\./);
  assert.doesNotMatch(html, /Confirm password/);
});

test("organized Leads workspace retains permissions and selection actions", async () => {
  const readonly = { ...live, user: { ...user, profile: { ...profile, role: "counselor" }, permissions: ["leads.view"] } };
  const html = await renderPage("src\\app\\leads\\page.tsx", {
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data: readonly, loading: false, error: "", reload() {}, setError() {} }) } },
  });
  const header = html.match(/<header class="page-heading leads-heading"[\s\S]*?<\/header>/)?.[0];
  assert.ok(header);
  assert.doesNotMatch(header, /Export CSV|New lead|Import CSV|Refresh/);
  assert.match(html, /aria-label="Lead results"/);
  assert.match(html, /Columns/);
  const selectedHtml = await renderPage("src\\app\\leads\\page.tsx", {
    states: [filter, "", [lead.id], false, "", "", "", 0, 50],
    overrides: { "@/lib/live-leads-client": liveMock },
  });
  assert.match(selectedHtml, /class="lead-bulk-actions"/);
  for (const label of ["1 selected", "Transfer", "Update status", "Delete"]) assert.ok(selectedHtml.includes(label), label);
});

test("selected lead actions respect roles even when a counselor has assignment and delete overrides", async () => {
  for (const role of ["counselor", "team_lead", "manager", "admin", "super_admin"]) {
    const data = { ...live, user: { ...user, profile: { ...profile, role } } };
    const html = await renderPage("src\\app\\leads\\page.tsx", {
      states: [filter, "", [lead.id], false, "", "", "", 0, 50],
      overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
    });
    const bar = html.match(/<section class="lead-bulk-actions"[\s\S]*?<\/section>/)[0];
    assert.match(bar, /class="lead-bulk-buttons"/);
    assert.match(bar, />Update status<\/button>/);
    assert.equal(bar.includes(">Transfer</button>"), role !== "counselor", role);
    assert.equal(bar.includes(">Delete</button>"), ["admin", "super_admin"].includes(role), role);
    assert.doesNotMatch(bar, /<select|searchable-dropdown/);
  }
  const css = readFileSync(path.join(root, "src", "app", "leads", "leads.css"), "utf8");
  assert.match(css, /\.lead-bulk-buttons \{[^}]*justify-content: flex-end;[^}]*margin-left: auto;/);
});

test("transfer dialog requires an assignee and defaults to keeping every lead's current stage", async () => {
  const html = await renderPage("src\\app\\leads\\page.tsx", {
    states: [filter, "", [lead.id], false, "", "", "", 0, 50, [], "", false, null, false, "", null, false, "", [null], "transfer"],
    overrides: { "@/lib/live-leads-client": liveMock },
  });
  assert.match(html, /aria-label="Transfer assignee"/);
  assert.match(html, /aria-label="Bulk stage"/);
  assert.match(html, /Keep current stage/);
  const dialog = html.match(/<dialog[\s\S]*?<\/dialog>/)?.[0];
  assert.ok(dialog);
  assert.doesNotMatch(dialog, /<select/);
  assert.match(html, /disabled="">Confirm transfer<\/button>/);
});

test("bulk transfer sends one batched request with an optional stage and retains leads not updated", async () => {
  for (const stageId of ["", stages[1].id]) {
    const states = [filter, "", [lead.id, "lead-2"], false, "", "", "", 0, "newest", 50, [], "", false, null, false, "", null, false, "", [null], null];
    const refs = [];
    let index = 0, refIndex = 0, error = "";
    const requests = [];
    const data = { ...live, leads: [lead, { ...lead, id: "lead-2", stageId: stages[2].id }] };
    const Component = load("src\\components\\leads-workspace.tsx", {
      "@/components/lead-filter-state": { useLeadFilterState: () => null, useLeadNavigation: () => null },
      react: { ...React, useEffect() {}, useLayoutEffect() {}, useMemo: factory => factory(),
        useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
        useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
      },
      "@/lib/crm-data": { ...crm, apiRequest: async (url, options) => {
        requests.push({ url, ...options });
        return { updatedIds: [lead.id] };
      } },
      "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, error, loading: false, reload: async () => {}, setError: value => { error = value; } }) },
    }).default;
    const render = () => { index = 0; refIndex = 0; return elements(Component()); };
    render().find(node => node.type === "button" && node.props["aria-label"] === "Transfer").props.onClick();
    assert.equal(states[20], "transfer");
    const selects = render();
    const assignee = selects.find(node => node.props?.ariaLabel === "Transfer assignee");
    const stage = selects.find(node => node.props?.ariaLabel === "Bulk stage");
    assert.equal(assignee.props.required, true);
    assert.equal(stage.props.optionsMaxHeight, 176);
    assert.deepEqual(stage.props.options, [{ value: "", label: "Keep current stage" }, ...stages.map(item => ({ value: item.id, label: item.name }))]);
    assignee.props.onChange(profile.id);
    stage.props.onChange(stageId);
    render().find(node => node.type === "form" && node.props.onSubmit).props.onSubmit({ preventDefault() {} });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "/api/leads/bulk");
    assert.equal(requests[0].method, "POST");
    assert.deepEqual(requests[0].body, { ids: [lead.id, "lead-2"], assigneeId: profile.id, ...(stageId ? { stageId } : {}) });
    assert.deepEqual(states[2], ["lead-2"]);
    assert.match(error, /1 of 2 leads updated.*unavailable or could not be updated/);
  }
});

test("bulk deletion runs at most three requests concurrently and settles in-flight changes before reporting failures", async () => {
  for (const fail of [false, true]) {
    const records = Array.from({ length: 7 }, (_, index) => ({ ...lead, id: `bulk-${index}` }));
    const states = [filter, "", records.map(row => row.id), false, "", "", "", 0, "newest", 50, [], "", false, null, false, "", null, false, "", [null], null];
    const refs = [], pending = new Map(), requests = [];
    let index = 0, refIndex = 0, error = "", peak = 0, refreshed = false;
    const Component = load("src\\components\\leads-workspace.tsx", {
      "@/components/lead-filter-state": { useLeadFilterState: () => null, useLeadNavigation: () => null },
      react: { ...React, useEffect() {}, useLayoutEffect() {}, useMemo: factory => factory(),
        useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
        useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
      },
      "@/lib/crm-data": { ...crm, apiRequest: (url, options) => {
        requests.push({ url, ...options });
        return new Promise((resolve, reject) => {
          pending.set(url, { resolve, reject });
          peak = Math.max(peak, pending.size);
        });
      } },
      "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
        data: { ...live, leads: records }, error, loading: false,
        reload: async () => { assert.equal(pending.size, 0); refreshed = true; },
        setError: value => { error = value; },
      }) },
    }).default;
    const render = () => { index = 0; refIndex = 0; return elements(Component()); };
    render().find(node => node.props?.["aria-label"] === "Delete").props.onClick();
    render().find(node => node.type === "form" && node.props.onSubmit).props.onSubmit({ preventDefault() {} });
    assert.equal(pending.size, 3, "do not serialize the first batch");
    if (fail) {
      const [url, operation] = [...pending][1];
      pending.delete(url); operation.reject(new Error("Transfer denied"));
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(refreshed, false, "wait for other writes already in flight");
    }
    while (pending.size) {
      for (const [url, operation] of [...pending]) { pending.delete(url); operation.resolve({}); }
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(peak, 3, "bound backend load to three concurrent updates");
    assert.equal(refreshed, true);
    assert.equal(requests.length, fail ? 3 : 7, "stop scheduling new writes after a failure");
    assert.equal(states[2].length, fail ? 5 : 0, "retain failed and unattempted selections");
    if (fail) assert.match(error, /2 of 7 leads updated.*Transfer denied/);
    else assert.equal(error, "");
  }
});

test("bulk status updates use bounded batches and retain failed and unattempted leads", async () => {
  for (const fail of [false, true]) {
    const records = Array.from({ length: 210 }, (_, index) => ({ ...lead, id: `stage-${index}` }));
    const states = [filter, "", records.map(row => row.id), false, "", "", "", 0, "newest", "all", [], "", false, null, false, "", null, false, "", [null], null];
    const refs = [], requests = [];
    let index = 0, refIndex = 0, error = "", reloads = 0;
    const Component = load("src\\components\\leads-workspace.tsx", {
      "@/components/lead-filter-state": { useLeadFilterState: () => null, useLeadNavigation: () => null },
      react: { ...React, useEffect() {}, useLayoutEffect() {}, useMemo: factory => factory(),
        useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
        useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
      },
      "@/lib/crm-data": { ...crm, apiRequest: async (url, options) => {
        requests.push({ url, ...options });
        if (fail && requests.length === 2) throw new Error("Write failed");
        return { updatedIds: options.body.ids };
      } },
      "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
        data: { ...live, leads: records }, error, loading: false,
        reload: async () => { reloads++; }, setError: value => { error = value; },
      }) },
    }).default;
    const render = () => { index = 0; refIndex = 0; return elements(Component()); };
    render().find(node => node.props?.["aria-label"] === "Update status").props.onClick();
    render().find(node => node.props?.ariaLabel === "Bulk stage").props.onChange(stages[1].id);
    render().find(node => node.type === "form" && node.props.onSubmit).props.onSubmit({ preventDefault() {} });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests.map(request => request.body.ids.length), fail ? [25, 25, 25, 25] : [25, 25, 25, 25, 25, 25, 25, 25, 10]);
    assert.ok(requests.every(request => request.url === "/api/leads/bulk" && request.body.action === "stage"));
    assert.equal(states[2].length, fail ? 135 : 0);
    assert.equal(reloads, 1);
    if (fail) assert.match(error, /50|75 of 210 leads updated.*Write failed/);
    else assert.equal(error, "");
  }
});

test("assignment automations use collapsed searchable selectors for single owners and rotation pools", async () => {
  const users = [
    { id: "owner-a", full_name: "Assignee Alpha", active: true },
    { id: "owner-b", full_name: "Assignee Beta", active: true },
    { id: "inactive", full_name: "Inactive assignee", active: false },
  ];
  const selector = () => null;
  for (const canManage of [true, false]) {
    const states = [{
      canManage, users, rules: [
        { rule_key: "facebook", enabled: true, strategy: "round_robin", owner_ids: ["owner-a", "inactive"], next_owner_index: 0 },
        { rule_key: "website", enabled: false, strategy: "single", owner_ids: ["owner-b"], next_owner_index: 0 },
        { rule_key: "cold", enabled: false, strategy: "single", owner_ids: [], next_owner_index: 0 },
      ],
    }, "", "", false, null];
    let index = 0;
    const requests = [];
    const { LeadAssignmentAutomations } = load("src\\components\\lead-assignment-automations.tsx", {
      react: { ...React, useEffect() {}, useState(initial) {
        const key = index++;
        if (!(key in states)) states[key] = initial;
        return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
      } },
      "@/components/searchable-dropdown": { SearchableDropdown: selector },
      "@/lib/crm-data": { ...crm, apiRequest: async (url, init) => { requests.push({ url, ...init }); return { rule: init.body }; } },
    });
    const render = () => { index = 0; return elements(LeadAssignmentAutomations()); };
    let nodes = render();
    const selectors = nodes.filter(node => node.type === selector);
    assert.equal(selectors.length, 6);
    assert.ok(selectors.every(node => node.props.disabled === !canManage));
    assert.ok(!nodes.some(node => node.type === "input" && node.props.type === "radio"));
    const rotation = selectors.find(node => node.props.id === "assignment-facebook");
    const single = selectors.find(node => node.props.id === "assignment-website");
    const cold = selectors.find(node => node.props.id === "assignment-cold");
    assert.equal(cold.props.ariaLabel, "Cold stage: Select an assignee");
    assert.equal(cold.props.multiple, undefined);
    assert.equal(rotation.props.multiple, true);
    assert.deepEqual(rotation.props.value, ["owner-a", "inactive"]);
    assert.equal(rotation.props.options.find(option => option.value === "inactive").disabled, false, "allow removing an inactive rotation member");
    assert.equal(single.props.options.find(option => option.value === "inactive").disabled, true);
    assert.equal(single.props.value, "owner-b");
    if (!canManage) continue;
    single.props.onChange("owner-a");
    rotation.props.onChange(["owner-b"]);
    assert.deepEqual(states[0].rules[1].owner_ids, ["owner-a"]);
    assert.deepEqual(states[0].rules[0].owner_ids, ["owner-b"]);
    nodes = render();
    const card = nodes.find(node => node.type === "article" && elements(node).some(child => child.props.id === "assignment-facebook"));
    const save = elements(card).find(node => node.type === "button");
    await save.props.onClick();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests[0].body, { rule_key: "facebook", enabled: true, strategy: "round_robin", owner_ids: ["owner-b"] });
    cold.props.onChange("owner-a");
    const coldCard = () => render().find(node => node.type === "article" && elements(node).some(child => child.props.id === "assignment-cold"));
    elements(coldCard()).find(node => node.type === "input" && node.props.type === "checkbox").props.onChange({ target: { checked: true } });
    elements(coldCard()).find(node => node.type === "button").props.onClick();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests[1].body, { rule_key: "cold", enabled: true, strategy: "single", owner_ids: ["owner-a"] });
  }
});

test("Deals page restricts roles and queries only the two converted stages", async () => {
  let actor = { ...user, profile: { ...profile, role: "accounts" }, permissions: ["deals.view"] };
  const calls = [];
  const rows = Array.from({ length: 51 }, (_, index) => ({
    id: `deal-${index}`, name: `Deal ${index}`, email: "deal@example.test", phone: "123",
    course: "Course", stage_id: "won", created_at: "2026-01-01",
  }));
  let queryError = null;
  const stageRows = [{ id: "won", name: "Closed Won" }, { id: "enrolled", name: "Already Enrolled" }, { id: "fresh", name: "Fresh" }];
  const totals = { won: 1234, enrolled: 87 };
  const scopedClient = { rpc() { assert.fail("Deals must not depend on an unapplied RPC"); } };
  const adminClient = { from(table) {
    return { select: async () => ({
      data: table === "lead_stages" ? stageRows : [], error: null,
    }) };
  } };
  async function fetchDealPage(client, stages, page, dates) {
    assert.equal(client, adminClient);
    if (!stages.length) return { leads: [], counts: [] };
    const args = {
      stage_ids: stages.map(stage => stage.id), converted_from: dates?.from ?? null, converted_to: dates?.to ?? null,
      timezone_name: dates?.timezone ?? process.env.CRM_TIMEZONE ?? "Asia/Kolkata", page_size: 50, page_offset: (page - 1) * 50,
    };
    calls.push(args);
    if (queryError) throw queryError;
    return {
      leads: rows.filter(row => args.stage_ids.includes(row.stage_id)),
      counts: Object.entries(totals).filter(([id]) => args.stage_ids.includes(id)).map(([stage_id, total]) => ({
        stage_id, total: args.converted_from ? 60 : total,
      })),
    };
  }
  const Page = load("src\\app\\deals\\page.tsx", {
    "@/lib/server/auth": { HttpError: class extends Error { constructor(status, message) { super(message); this.status = status; } },
      requirePageUser: async permission => { assert.equal(permission, undefined); return { user: actor, supabase: scopedClient }; } },
    "@/lib/server/deals": { fetchDealPage, fetchDealSnapshot: async () => null },
    "@/lib/server/operational": { databaseError: error => { if (error) throw error; } },
    "@/lib/supabase/server": { getSupabaseAdminClient: () => adminClient },
  }).default;
  const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  assert.deepEqual(calls[0], {
    stage_ids: ["won", "enrolled"], converted_from: null, converted_to: null,
    timezone_name: process.env.CRM_TIMEZONE || "Asia/Kolkata", page_size: 50, page_offset: 0,
  });
  assert.match(html, /Deal 0/);
  assert.doesNotMatch(html, /Deal 50/);
  assert.match(html, /class="deal-name-link" href="\/leads\/deal-0\?returnTo=%2Fdeals"/);
  assert.doesNotMatch(html, /Open lead|deal-open-link|on this page<\/span>/);
  assert.match(html, /status-pill pill-green/);
  assert.match(html, /<dt>Total deals<\/dt><dd>1,321<\/dd>/);
  assert.match(html, /<dt>Closed Won<\/dt><dd>1,234<\/dd>/);
  assert.match(html, /<dt>Already Enrolled<\/dt><dd>87<\/dd>/);
  assert.match(html, /Next/);
  const monthHtml = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({
    stage: "closed_won", period: "month", month: "02", year: "2024", page: "2",
  }) }));
  assert.deepEqual(calls.at(-1), {
    stage_ids: ["won"], converted_from: "2024-02-01", converted_to: "2024-02-29",
    timezone_name: process.env.CRM_TIMEZONE || "Asia/Kolkata", page_size: 50, page_offset: 50,
  });
  assert.match(monthHtml, /<button[^>]*>Next<\/button>/);
  assert.match(monthHtml, /<dt>Total deals<\/dt><dd>60<\/dd>/);
  const yearHtml = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ period: "year", year: "2025" }) }));
  assert.equal(calls.at(-1).converted_from, "2025-01-01");
  assert.equal(calls.at(-1).converted_to, "2025-12-31");
  assert.match(yearHtml, /<button[^>]*>Next<\/button>/);
  const css = readFileSync(path.join(root, "src", "app", "globals.css"), "utf8");
  const browser = await require("playwright-core").chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><main class="page-content">${html}</main></body></html>`);
    const firstLead = page.locator(".deal-name-link").first();
    await firstLead.hover();
    assert.equal(await firstLead.evaluate(node => getComputedStyle(node).textDecorationLine), "none");
    assert.equal(await firstLead.locator("span").last().evaluate(node => getComputedStyle(node).textDecorationLine), "none");
    await firstLead.focus();
    assert.equal(await firstLead.evaluate(node => node === document.activeElement), true);
    assert.equal(await firstLead.getAttribute("href"), "/leads/deal-0?returnTo=%2Fdeals");
    assert.equal(await page.locator(".deals-table thead th").count(), 7);
    assert.equal(await page.locator("tbody tr").first().getByRole("link").count(), 1);
    assert.equal(await page.getByRole("definition").first().textContent(), "1,321");
    assert.equal(await page.getByRole("combobox", { name: "Stage", exact: true }).inputValue(), "all");
    assert.equal(await page.getByRole("combobox", { name: "Converted date", exact: true }).inputValue(), "all");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(await page.locator(".table-wrap").evaluate(node => node.scrollWidth > node.clientWidth), true);
    assert.equal(await page.locator(".deals-summary").evaluate(node => node.getBoundingClientRect().right <= innerWidth), true);
    for (const [markup, period] of [[monthHtml, "month"], [yearHtml, "year"]]) {
      await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><main class="page-content">${markup}</main></body></html>`);
      assert.equal(await page.getByRole("combobox", { name: "Converted date", exact: true }).inputValue(), period);
      assert.equal(await page.getByRole("spinbutton", { name: "Year", exact: true }).inputValue(), period === "month" ? "2024" : "2025");
      if (period === "month") {
        assert.equal(await page.getByRole("combobox", { name: "Month", exact: true }).inputValue(), "02");
        assert.equal(await page.getByRole("combobox", { name: "Month", exact: true }).locator("option").count(), 12);
      }
      for (const width of [1366, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${period} at ${width}px`);
        assert.equal(await page.getByRole("button", { name: "Apply filters" }).evaluate(node => {
          const box = node.getBoundingClientRect();
          return box.left >= 0 && box.right <= innerWidth;
        }), true);
      }
      await page.getByText("About conversion dates", { exact: true }).click();
      assert.equal(await page.getByText(/Leads without a recorded conversion date appear only in All time/).isVisible(), true);
    }
  } finally { await browser.close(); }
  if (process.env.UI_FIXTURE_DIR) {
    mkdirSync(process.env.UI_FIXTURE_DIR, { recursive: true });
    writeFileSync(path.join(process.env.UI_FIXTURE_DIR, "deals.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><title>Deals preview</title></head><body><main class="page-content">${html}</main></body></html>`);
    writeFileSync(path.join(process.env.UI_FIXTURE_DIR, "deals-month.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><title>Deals month preview</title></head><body><main class="page-content">${monthHtml}</main></body></html>`);
  }
  const secondPage = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ page: "2" }) }));
  assert.equal(calls.at(-1).page_offset, 50);
  assert.match(secondPage, /<button[^>]*>Previous<\/button>/);
  assert.match(secondPage, /<dt>Total deals<\/dt><dd>1,321<\/dd>/);
  const filtered = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({
    stage: "closed_won", period: "custom", from: "2026-11-01", to: "2026-11-20", page: "2",
  }) }));
  assert.deepEqual(calls.at(-1), {
    stage_ids: ["won"], converted_from: "2026-11-01", converted_to: "2026-11-20",
    timezone_name: process.env.CRM_TIMEZONE || "Asia/Kolkata", page_size: 50, page_offset: 50,
  });
  assert.match(filtered, /<dt>Total deals<\/dt><dd>60<\/dd>/);
  assert.match(filtered, /<dt>Already Enrolled<\/dt><dd>0<\/dd>/);
  assert.match(filtered, /<button[^>]*>Next<\/button>/);
  assert.match(filtered, /name="from"[^>]*value="2026-11-01"/);
  assert.match(filtered, /name="to"[^>]*value="2026-11-20"/);
  assert.match(filtered, /<button[^>]*type="button"[^>]*>Clear filters<\/button>/);
  await Page({ searchParams: Promise.resolve({ stage: "already_enrolled", period: "today" }) });
  const todayCall = calls.at(-1);
  assert.deepEqual(todayCall.stage_ids, ["enrolled"]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: todayCall.timezone_name, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  assert.equal(todayCall.converted_from, today);
  assert.equal(todayCall.converted_to, today);
  for (const invalid of [
    { stage: "fresh" }, { period: "unknown" }, { period: "custom", from: "2026-02-30", to: "2026-03-01" },
    { period: "custom", from: "2026-11-20", to: "2026-11-01" }, { period: "custom", from: "2026-11-20" },
    { period: "month", month: "02" }, { period: "month", month: "13", year: "2026" },
    { period: "month", month: "00", year: "2026" }, { period: "year", year: "0000" },
    { period: "year", year: "10000" }, { period: "year", year: "20e3" },
  ]) {
    const callsBefore = calls.length;
    await assert.rejects(Page({ searchParams: Promise.resolve(invalid) }), error => error.status === 400);
    assert.equal(calls.length, callsBefore);
  }
  rows.length = 0;
  const empty = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  assert.match(empty, /No deals on this page/);
  assert.doesNotMatch(empty, /class="deal-name-link"|>Next</);
  assert.match(empty, /<dt>Total deals<\/dt><dd>1,321<\/dd>/, "an empty page does not erase the full totals");
  queryError = new Error("Deal query unavailable");
  await assert.rejects(Page({ searchParams: Promise.resolve({}) }), /Deal query unavailable/);
  queryError = null;
  stageRows.length = 0;
  const readsBeforeEmptyStages = calls.length;
  const noStages = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  assert.equal(calls.length, readsBeforeEmptyStages);
  assert.match(noStages, /<dt>Total deals<\/dt><dd>0<\/dd>/);
  assert.match(noStages, /<dt>Closed Won<\/dt><dd>0<\/dd>/);
  assert.match(noStages, /<dt>Already Enrolled<\/dt><dd>0<\/dd>/);
  actor = { ...actor, profile: { ...actor.profile, role: "manager" } };
  assert.match(renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) })), /Converted leads/);
});

function dealQueryFixture() {
  const stages = [
    { id: "10000000-0000-4000-8000-000000000001", name: "Closed Won" },
    { id: "10000000-0000-4000-8000-000000000002", name: "Already Enrolled" },
    { id: "10000000-0000-4000-8000-000000000003", name: "Fresh" },
  ];
  const reads = [], rows = [];
  const control = { error: false, malformed: false, noCount: false, emptyScan: false };
  function add(name, stageIndex, events, extra = {}) {
    const record = {
      id: `20000000-0000-4000-8000-${String(rows.length + 1).padStart(12, "0")}`,
      name, email: null, phone: null, course: null, stage_id: stages[stageIndex].id,
      created_at: new Date(Date.UTC(2026, 0, 1, 0, rows.length)).toISOString(),
      is_archived: false, merged_into_id: null, events, ...extra,
    };
    rows.push(record);
    return record;
  }
  function event(stageIndex, created_at = "2026-11-20T12:00:00Z", previous = stages[2].id, user_id = "30000000-0000-4000-8000-000000000001") {
    return { type: "updated", created_at, user_id, meta: { stage_id: stages[stageIndex].id, previous_stage_id: previous } };
  }
  const supabase = require("@supabase/supabase-js").createClient("https://deals.example.test", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, options) => {
      const url = new URL(input);
      assert.equal(url.pathname, "/rest/v1/leads", "only existing-table reads, never RPCs or writes");
      assert.ok(["GET", "HEAD"].includes(options.method));
      const search = url.searchParams;
      const read = { search, method: options.method, projectedRows: 0 };
      reads.push(read);
      assert.equal(search.get("is_archived"), "eq.false");
      assert.equal(search.get("merged_into_id"), "is.null");
      if (control.error) return Response.json({ message: "Deals read unavailable" }, { status: 400 });
      const filter = (value, rule) => rule.startsWith("eq.") ? value === rule.slice(3) : rule.slice(4, -1).split(",").includes(value);
      let selected = rows.filter(row => !row.is_archived && !row.merged_into_id
        && search.getAll("stage_id").every(rule => filter(row.stage_id, rule))
        && (!search.has("id") || filter(row.id, search.get("id"))));
      const snapshot = search.get("select").includes("conversion_0:");
      const projection = snapshot || search.get("select").includes("conversion:");
      const stageEntry = (stageId, item) => item.meta.stage_id === stageId
        && (item.type === "created" || item.type === "updated" && Object.hasOwn(item.meta, "previous_stage_id") && item.meta.previous_stage_id !== stageId);
      const isEntry = (row, item) => stageEntry(row.stage_id, item);
      if (projection && !snapshot && search.has("candidate.meta->>stage_id")) {
        selected = selected.filter(row => row.events.some(item => isEntry(row, item)
          && search.getAll("candidate.created_at").every(rule => rule.startsWith("gte.")
            ? Date.parse(item.created_at) >= Date.parse(rule.slice(4))
            : Date.parse(item.created_at) < Date.parse(rule.slice(3)))));
      }
      selected.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id));
      const headers = control.noCount ? {} : { "content-range": `0-0/${selected.length}` };
      if (options.method === "HEAD") return new Response(null, { headers });
      const start = Number(search.get("offset") || 0);
      selected = selected.slice(start, start + Math.min(Number(search.get("limit") || 200), 200));
      const data = selected.map(row => {
        if (!projection || snapshot) {
          const { events, is_archived, merged_into_id, ...detail } = row;
          if (snapshot) for (const [index, stage] of stages.slice(0, 2).entries()) {
            const alias = `conversion_${index}`;
            assert.equal(search.get(`${alias}.meta->>stage_id`), `eq.${stage.id}`);
            assert.equal(search.get(`${alias}.limit`), "1");
            assert.equal(search.get(`${alias}.order`), "created_at.desc,id.desc");
            assert.equal(search.get(`${alias}.or`), `(type.eq.created,and(type.eq.updated,meta->previous_stage_id.not.is.null,or(meta->>previous_stage_id.is.null,meta->>previous_stage_id.neq.${stage.id})))`);
            detail[alias] = events.filter(item => stageEntry(stage.id, item))
              .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 1)
              .map(({ created_at, user_id }) => ({ created_at, user_id: user_id ?? null }));
          }
          return detail;
        }
        const stageId = row.stage_id;
        const expected = search.has("candidate.meta->>stage_id")
          ? "id,stage_id,assignee_id,closure_fee,custom_fields,created_at,candidate:activities!inner(),conversion:activities(created_at,user_id)"
          : "id,stage_id,assignee_id,closure_fee,custom_fields,created_at,conversion:activities(created_at,user_id)";
        assert.equal(search.get("select"), expected, "scan no contact data");
        if (search.has("candidate.meta->>stage_id")) {
          assert.equal(search.get("candidate.meta->>stage_id"), `eq.${stageId}`);
          assert.equal(search.get("candidate.or"), search.get("conversion.or"));
        }
        assert.equal(search.get("conversion.meta->>stage_id"), `eq.${stageId}`);
        assert.equal(search.get("conversion.or"), `(type.eq.created,and(type.eq.updated,meta->previous_stage_id.not.is.null,or(meta->>previous_stage_id.is.null,meta->>previous_stage_id.neq.${stageId})))`);
        assert.equal(search.get("conversion.order"), "created_at.desc,id.desc");
        assert.equal(search.get("conversion.limit"), "1");
        assert.equal(search.has("conversion.created_at"), false, "date filtering must happen after choosing the latest entry");
        const conversion = row.events.filter(item => isEntry(row, item))
          .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 1)
          .map(({ created_at, user_id }) => ({ created_at, user_id: user_id ?? null }));
        return {
          id: row.id, stage_id: row.stage_id, assignee_id: row.assignee_id ?? null,
          closure_fee: row.closure_fee ?? null, created_at: row.created_at, conversion,
        };
      });
      if (projection) read.projectedRows = data.length;
      return Response.json(control.malformed ? null : projection && control.emptyScan ? [] : data, { headers });
    } },
  });
  const { fetchDealPage, fetchDealSnapshot } = load("src\\lib\\server\\deals.ts", {
    "@/lib/server/auth": { HttpError: class extends Error { constructor(status, message) { super(message); this.status = status; } } },
  });
  return {
    stages, reads, rows, control, add, event,
    snapshot: () => fetchDealSnapshot(supabase, stages),
    read: (page = 1, dates = null, selected = stages) => fetchDealPage(supabase, selected, page, dates),
  };
}

test("Deals snapshots are complete below 500 records, use the current stage's latest entry and fall back above the bound", async () => {
  const { stages, reads, add, event, snapshot } = dealQueryFixture();
  const won = add("Won with other-stage activity", 0, [event(0, "2026-11-19T18:30:00Z"), event(1, "2026-11-21T12:00:00Z")]);
  const reentered = add("Reentered later", 0, [event(0), event(0, "2026-12-01T12:00:00Z")]);
  const missing = add("Legacy date unknown", 1, [{ type: "created", created_at: "2026-11-20T12:00:00Z", meta: {} }]);
  for (let index = 3; index < 334; index++) add(`Converted ${index}`, index % 2, [event(index % 2)]);
  const rows = await snapshot();
  assert.equal(rows.length, 334, "server response caps must not silently truncate the snapshot");
  assert.equal(reads.length, 2, "the synthetic server caps each response at 200 rows");
  assert.equal(rows.find(row => row.id === won.id).converted_at, "2026-11-19T18:30:00Z");
  assert.equal(rows.find(row => row.id === won.id).converted_by_id, "30000000-0000-4000-8000-000000000001");
  assert.equal(rows.find(row => row.id === reentered.id).converted_at, "2026-12-01T12:00:00Z");
  assert.equal(rows.find(row => row.id === missing.id).converted_at, null);
  const reordered = rows.map(row => ({ ...row })).sort((a, b) =>
    (Date.parse(b.converted_at ?? "") || 0) - (Date.parse(a.converted_at ?? "") || 0));
  const { filterDealSnapshot: filterSnapshot } = load("src\\lib\\deals.ts");
  const newestFirst = filterSnapshot([...rows].reverse(), stages, { ...load("src\\lib\\deal-filters.ts").dealFilterSchema.parse({}) },
    1, "2026-11-20", "Asia/Kolkata");
  assert.equal(newestFirst.leads[0].converted_at, reordered[0].converted_at,
    "snapshot deals are ordered by latest stage conversion, not lead creation");
  const { filterDealSnapshot } = load("src\\lib\\deals.ts");
  const { dealFilterSchema } = load("src\\lib\\deal-filters.ts");
  const today = filterDealSnapshot(rows, stages, dealFilterSchema.parse({ period: "today" }), 1, "2026-11-20", "Asia/Kolkata");
  assert.equal(today.counts.reduce((sum, stage) => sum + stage.total, 0), 332);
  for (let index = 334; index < 500; index++) add(`Converted ${index}`, 0, [event(0)]);
  assert.equal((await snapshot()).length, 500, "the exact snapshot bound must remain complete");
  add("Converted 501", 0, [event(0)]);
  const readsBefore = reads.length;
  assert.equal(await snapshot(), null, "large lists retain authenticated server pagination rather than using a partial snapshot");
  assert.equal(reads.length - readsBefore, 1, "do not download an unbounded large list");
});

test("Deals achievement totals include only Closed Won and aggregate through the reporting hierarchy", () => {
  const { dealFilterSchema } = load("src\\lib\\deal-filters.ts");
  const { filterDealSnapshot } = load("src\\lib\\deals.ts");
  const stages = [{ id: "won", name: "Closed Won" }, { id: "enrolled", name: "Already Enrolled" }];
  const profiles = [
    { id: "manager", fullName: "Sales Manager", role: "manager", reportingTo: null, status: "active" },
    { id: "team", fullName: "Team Lead", role: "team_lead", reportingTo: "manager", status: "active" },
    { id: "owner-a", fullName: "Owner A", role: "counselor", reportingTo: "team", status: "active" },
    { id: "owner-b", fullName: "Owner B", role: "counselor", reportingTo: "team", status: "active" },
  ];
  const record = (id, stage_id, assignee_id, closure_fee, converted_by_id) => ({
    id, name: id, email: null, phone: null, course: null, stage_id, assignee_id, closure_fee,
    converted_by_id,
    created_at: "2026-11-20T12:00:00.000Z", converted_at: "2026-11-20T12:00:00.000Z",
  });
  const rows = [
    record("won-a", "won", "support", 125000, "owner-a"),
    record("won-b", "won", "support", "75000", "owner-b"),
    record("enrolled-a", "enrolled", "support", 500000, "owner-a"),
  ];
  const result = filterDealSnapshot(rows, stages, dealFilterSchema.parse({}), 1, "2026-11-20", "UTC", profiles);
  assert.equal(result.summary.achievedFee, 200000, "Already Enrolled is a deal but never contributes to achieved value");
  assert.deepEqual(
    result.breakdown.filter(item => item.kind === "team").map(item => [item.id, item.deals, item.achievedFee]),
    [["team", 2, 200000]],
  );
  assert.deepEqual(
    result.breakdown.filter(item => item.kind === "owner").map(item => [item.id, item.deals, item.achievedFee]),
    [["owner-a", 1, 125000], ["owner-b", 1, 75000]],
  );
  const selected = filterDealSnapshot(rows, stages, dealFilterSchema.parse({ manager: "manager", team: "team", owner: "owner-b" }),
    1, "2026-11-20", "UTC", profiles);
  assert.equal(selected.counts.find(item => item.stage_id === "won").total, 1);
  assert.equal(selected.summary.achievedFee, 75000);
});

test("Deals scopes credited owners by counselor, team and manager hierarchy", () => {
  const { dealScopeOwnerIds } = load("src\\lib\\deals.ts");
  const profiles = [
    { id: "manager", fullName: "Manager", role: "manager", reportingTo: null, status: "active" },
    { id: "team", fullName: "Team", role: "team_lead", reportingTo: "manager", status: "active" },
    { id: "counselor-a", fullName: "A", role: "counselor", reportingTo: "team", status: "active" },
    { id: "counselor-b", fullName: "B", role: "counselor", reportingTo: "team", status: "active" },
    { id: "outside", fullName: "Outside", role: "counselor", reportingTo: null, status: "active" },
  ];
  assert.deepEqual([...dealScopeOwnerIds("counselor-a", "counselor", profiles)], ["counselor-a"]);
  assert.deepEqual([...dealScopeOwnerIds("team", "team_lead", profiles)].sort(), ["counselor-a", "counselor-b", "team"]);
  assert.deepEqual([...dealScopeOwnerIds("manager", "manager", profiles)].sort(),
    ["counselor-a", "counselor-b", "manager", "team"]);
  assert.equal(dealScopeOwnerIds("admin", "admin", profiles), null);
});

test("Deals snapshots surface failed, malformed, missing-count and incomplete reads instead of using partial data", async () => {
  const { control, add, event, snapshot } = dealQueryFixture();
  add("Converted", 0, [event(0)]);
  for (const failure of ["error", "malformed", "noCount", "emptyScan"]) {
    control[failure] = true;
    await assert.rejects(snapshot(), undefined, failure);
    control[failure] = false;
  }
});

test("Deals existing-schema queries count beyond row caps and use latest stage entries before filtering dates", async () => {
  const fixture = dealQueryFixture();
  const { stages, reads, add, event, read } = fixture;
  for (let index = 0; index < 1107; index++) add(`Won ${index}`, 0, [event(0)]);
  for (let index = 0; index < 87; index++) add(`Enrolled ${index}`, 1, [event(1)]);
  const before = add("Before midnight, edited later", 0, [event(0, "2026-11-19T18:29:59Z"), event(0, "2026-11-20T12:00:00Z", stages[0].id)]);
  const end = add("Next day", 0, [event(0, "2026-11-20T18:30:00Z")]);
  const start = add("Midnight start", 0, [event(0, "2026-11-19T18:30:00Z")]);
  const reentered = add("Later reentry", 0, [event(0), event(0, "2026-12-01T12:00:00Z")]);
  const unknown = add("No reliable entry", 0, [
    { type: "created", created_at: "2026-11-20T12:00:00Z", meta: {} },
    { type: "updated", created_at: "2026-11-20T12:00:00Z", meta: { stage_id: stages[0].id } },
  ]);
  const created = add("Recorded initial stage", 0, [{ type: "created", created_at: "2026-11-20T12:00:00Z", meta: { stage_id: stages[0].id } }]);
  const fromNull = add("Previously no stage", 0, [event(0, "2026-11-20T12:00:00Z", null)]);
  add("Not converted", 2, [event(2)]);
  add("Archived", 0, [event(0)], { is_archived: true });
  add("Merged", 0, [event(0)], { merged_into_id: start.id });
  for (let index = 0; index < 2000; index++) {
    add(`Old conversion ${index}`, 0, [event(0, "2026-01-01T12:00:00Z")], { created_at: "2025-01-01T00:00:00Z" });
  }
  const counts = result => Object.fromEntries(result.counts.map(row => [row.stage_id, row.total]));
  const all = await read();
  assert.deepEqual(counts(all), { [stages[0].id]: 3114, [stages[1].id]: 87 });
  assert.equal(all.leads.length, 51);
  assert.equal(reads.some(row => row.search.has("conversion.limit")), true, "all-time queries retain the person who converted the lead");
  const dates = { from: "2026-11-20", to: "2026-11-20", timezone: "Asia/Kolkata" };
  const readsBeforeDates = reads.length;
  const filtered = await read(1, dates);
  assert.deepEqual(counts(filtered), { [stages[0].id]: 1110, [stages[1].id]: 87 });
  assert.equal(filtered.leads.length, 51);
  assert.ok(reads.slice(readsBeforeDates).reduce((sum, read) => sum + read.projectedRows, 0) < 1500,
    "date queries must not scan all 3,201 converted leads; 2,000 unrelated historical conversions are excluded in the database");
  assert.ok(reads.length - readsBeforeDates <= 8, "filtering this fixture needs at most eight reads, rather than eighteen full-scan reads");
  const ids = filtered.leads.map(row => row.id);
  for (const excluded of [before, end, reentered, unknown]) assert.equal(ids.includes(excluded.id), false);
  assert.ok(filtered.leads.every(lead => stages.slice(0, 2).some(stage => stage.id === lead.stage_id)),
    "conversion filtering still returns only deal stages");
  assert.ok(reads.some(row => row.search.get("offset") === "1000"), "traverse beyond the server's 200-row cap and first 1,000 leads");
  for (const detail of reads.filter(row => row.search.has("id"))) assert.ok(detail.search.get("id").split(",").length <= 51);
  const next = await read(2, dates);
  assert.deepEqual(counts(next), counts(filtered), "summary counts ignore pagination");
  assert.notEqual(next.leads[0].id, filtered.leads[0].id);
  assert.equal(next.leads[0].id, filtered.leads[50].id, "the lookahead record starts the next page");
  const last = await read(24, dates);
  assert.equal(last.leads.length, 47, "the final page remains reachable beyond default row caps");
  const closed = await read(1, dates, [stages[0]]);
  assert.deepEqual(counts(closed), { [stages[0].id]: 1110 });
  assert.ok(closed.leads.every(row => row.stage_id === stages[0].id));
  const bothDays = await read(1, { ...dates, to: "2026-11-21" });
  assert.equal(counts(bothDays)[stages[0].id], 1111);
  const none = await read(1, { ...dates, from: "2025-01-01", to: "2025-01-01" });
  assert.equal(none.leads.length, 0);
  assert.deepEqual(Object.values(counts(none)), [0, 0]);
  const readsBefore = reads.length;
  assert.deepEqual(await read(1, dates, [stages[2]]), { leads: [], counts: [] });
  assert.equal(reads.length, readsBefore, "non-deal stages can never be queried");
});

test("Deals conversion filtering respects DST days and surfaces incomplete or failed reads", async () => {
  const { add, event, read, control, stages } = dealQueryFixture();
  add("Before", 0, [event(0, "2026-11-01T03:59:59Z")]);
  const start = add("Start", 0, [event(0, "2026-11-01T04:00:00Z")]);
  const late = add("Last second", 0, [event(0, "2026-11-02T04:59:59Z")]);
  add("End", 0, [event(0, "2026-11-02T05:00:00Z")]);
  const dates = { from: "2026-11-01", to: "2026-11-01", timezone: "America/New_York" };
  const result = await read(1, dates);
  assert.deepEqual(result.leads.map(row => row.id).sort(), [start.id, late.id].sort());
  assert.equal(result.counts.find(row => row.stage_id === stages[0].id).total, 2, "fall-back day spans 25 hours");
  for (const year of ["0001", "9999"]) {
    const boundary = add(`Calendar boundary ${year}`, 0, [event(0, `${year}-12-31T12:00:00Z`)]);
    const selected = await read(1, { from: `${year}-01-01`, to: `${year}-12-31`, timezone: "UTC" });
    assert.deepEqual(selected.leads.map(row => row.id), [boundary.id], "UTC candidate bounds must support the full allowed calendar range");
  }
  control.error = true;
  await assert.rejects(read(), /Deals read unavailable/);
  control.error = false;
  control.malformed = true;
  await assert.rejects(read(1, dates), /Deal results could not be loaded/);
  control.malformed = false;
  control.noCount = true;
  await assert.rejects(read(), /Deal totals could not be loaded/);
  control.noCount = false;
  control.emptyScan = true;
  await assert.rejects(read(1, dates), /Conversion dates could not be fully loaded/);
});

test("Deals filter submissions validate conversion ranges and reset pagination", () => {
  const destinations = [], errors = [];
  let values = {};
  const OriginalFormData = global.FormData;
  global.FormData = class { get(key) { return values[key] ?? null; } };
  try {
    const { DealFiltersForm } = load("src\\components\\deal-filters.tsx", {
      react: { ...React, useState: initial => [initial, next => errors.push(next)] },
    });
    const filters = { stage: "all", period: "custom", from: "", to: "" };
    const tree = DealFiltersForm({ filters, timezone: "Asia/Kolkata", today: "2026-11-20",
      onApply: next => destinations.push(load("src\\lib\\deal-filters.ts").dealPageHref(next)) });
    const form = elements(tree).find(node => node.type === "form");
    const submit = () => form.props.onSubmit({ preventDefault() {}, currentTarget: {} });
    values = { stage: "closed_won", period: "today", page: "4" };
    submit();
    assert.equal(destinations.at(-1), "/deals?stage=closed_won&period=today");
    values = { stage: "already_enrolled", period: "custom", from: "2026-11-01", to: "2026-11-20", page: "4" };
    submit();
    assert.equal(destinations.at(-1), "/deals?stage=already_enrolled&period=custom&from=2026-11-01&to=2026-11-20");
    values = { stage: "closed_won", period: "month", month: "02", year: "2024", page: "4" };
    submit();
    assert.equal(destinations.at(-1), "/deals?stage=closed_won&period=month&month=02&year=2024");
    values = { stage: "all", period: "year", year: "2025", month: "11", from: "2026-11-20", page: "4" };
    submit();
    assert.equal(destinations.at(-1), "/deals?period=year&year=2025", "irrelevant dates/month and pagination are cleared");
    const validSubmissions = destinations.length;
    for (const range of [
      { from: "2026-11-20", to: "2026-11-01" }, { from: "2026-02-30", to: "2026-03-01" },
      { from: "0000-01-01", to: "2026-11-20" }, { from: "2026-11-20" },
    ]) {
      values = { stage: "all", period: "custom", ...range };
      submit();
      assert.equal(destinations.length, validSubmissions);
      assert.match(errors.at(-1), /date|dates/);
    }
    for (const invalid of [
      { period: "month", month: "", year: "2026" }, { period: "month", month: "13", year: "2026" },
      { period: "month", month: "11", year: "" }, { period: "year", year: "0000" },
      { period: "year", year: "2026.5" },
    ]) {
      values = { stage: "all", ...invalid };
      submit();
      assert.equal(destinations.length, validSubmissions);
      assert.match(errors.at(-1), /month|year/);
    }
    values = { stage: "all", period: "all", from: "2026-11-20", page: "4" };
    submit();
    assert.equal(destinations.at(-1), "/deals");
    const clear = elements(tree).find(node => node.type === "button" && node.props.children === "Clear filters");
    assert.equal(clear.props.type, "button", "Clear must not submit or bubble as a link to the app-shell section navigator");
    clear.props.onClick();
    assert.equal(destinations.at(-1), "/deals");
  } finally {
    global.FormData = OriginalFormData;
  }
});

test("Deals calendar controls switch modes with CRM defaults and handle leap/non-leap years", () => {
  const { dealFilterSchema, dealConversionRange } = load("src\\lib\\deal-filters.ts");
  const states = [];
  let stateIndex = 0;
  const { DealFiltersForm } = load("src\\components\\deal-filters.tsx", {
    react: { ...React, useState(initial) {
      const key = stateIndex++;
      if (!(key in states)) states[key] = initial;
      return [states[key], value => { states[key] = value; }];
    }, useTransition: () => [false, callback => callback()] },
  });
  const render = () => {
    stateIndex = 0;
    return elements(DealFiltersForm({ filters: dealFilterSchema.parse({}), timezone: "Asia/Kolkata", today: "2026-01-01", onApply() {} }));
  };
  let nodes = render();
  assert.equal(nodes.some(node => node.props.name === "month"), false);
  nodes.find(node => node.props.name === "period").props.onChange({ target: { value: "month" } });
  nodes = render();
  assert.equal(nodes.find(node => node.props.name === "month").props.defaultValue, "01");
  assert.equal(nodes.find(node => node.props.name === "year").props.defaultValue, "2026");
  nodes.find(node => node.props.name === "period").props.onChange({ target: { value: "year" } });
  nodes = render();
  assert.equal(nodes.some(node => node.props.name === "month"), false);
  assert.equal(nodes.some(node => node.props.name === "year"), true);
  nodes.find(node => node.props.name === "period").props.onChange({ target: { value: "custom" } });
  nodes = render();
  assert.equal(nodes.some(node => node.props.name === "year"), false);
  assert.equal(nodes.some(node => node.props.name === "from"), true);
  for (const [month, year, to] of [["02", "2024", "2024-02-29"], ["02", "2025", "2025-02-28"], ["02", "2100", "2100-02-28"], ["12", "9999", "9999-12-31"]]) {
    assert.deepEqual(dealConversionRange(dealFilterSchema.parse({ period: "month", month, year }), "2026-01-01"),
      { from: `${year}-${month}-01`, to });
  }
  assert.deepEqual(dealConversionRange(dealFilterSchema.parse({ period: "year", year: "0001" }), "2026-01-01"),
    { from: "0001-01-01", to: "0001-12-31" });
});

function dealWorkspaceFixture(t, { stale = false, snapshot = true, request = async () => { throw new Error("Unexpected request"); } } = {}) {
  const { dealFilterSchema } = load("src\\lib\\deal-filters.ts");
  const { filterDealSnapshot } = load("src\\lib\\deals.ts");
  const stages = [{ id: "won", name: "Closed Won" }, { id: "enrolled", name: "Already Enrolled" }];
  const filters = dealFilterSchema.parse({});
  const rows = Array.from({ length: 334 }, (_, index) => ({
    id: `deal-${index}`, name: `Deal ${index}`, email: null, phone: null, course: null,
    stage_id: index === 333 ? "enrolled" : "won",
    assignee_id: "support", converted_by_id: "owner-a",
    created_at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    converted_at: index === 0 ? "2026-11-20T12:00:00Z" : "2026-10-01T12:00:00Z",
  }));
  const data = {
    snapshot: snapshot ? rows : null, stages, filters, page: 1, timezone: "Asia/Kolkata", today: "2026-11-20",
    profiles: [
      { id: "owner-a", fullName: "Owner A", role: "counselor", reportingTo: null, status: "active" },
      { id: "owner-b", fullName: "Owner B", role: "counselor", reportingTo: null, status: "active" },
      { id: "support", fullName: "Support", role: "team_lead", reportingTo: null, status: "active" },
    ],
    canAssign: true,
    loadedAt: Date.now() - (stale ? 60000 : 0),
    result: filterDealSnapshot(rows, stages, filters, 1, "2026-11-20", "Asia/Kolkata"),
  };
  const oldWindow = global.window, oldDocument = global.document;
  const listeners = new Map(), history = [], requests = [];
  global.window = {
    location: new URL("http://localhost/deals"),
    confirm: () => true,
    history: { pushState(_state, _title, href) { history.push(href); global.window.location = new URL(href, "http://localhost"); } },
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
    scrollTo() { assert.fail("filtering must not reset scrolling"); },
  };
  global.document = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
  const states = [], refs = [], memos = [], effects = [];
  const pendingEffects = [];
  let stateIndex = 0, refIndex = 0, memoIndex = 0, effectIndex = 0;
  const memo = (factory, dependencies) => {
    const key = memoIndex++;
    const previous = memos[key];
    if (!previous || dependencies.some((value, index) => value !== previous.dependencies[index])) {
      memos[key] = { value: factory(), dependencies };
    }
    return memos[key].value;
  };
  const { DealsWorkspace } = load("src\\components\\deals-workspace.tsx", {
    react: { ...React,
      useState(initial) {
        const key = stateIndex++;
        if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial;
        return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
      },
      useRef(initial) { const key = refIndex++; return refs[key] ??= { current: initial }; },
      useMemo: memo, useCallback: (callback, dependencies) => memo(() => callback, dependencies),
      useEffect(effect, dependencies) {
        const key = effectIndex++, previous = effects[key];
        if (!previous || dependencies.some((value, index) => value !== previous.dependencies[index])) {
          pendingEffects.push(() => {
            previous?.cleanup?.();
            effects[key] = { dependencies, cleanup: effect() };
          });
        }
      },
    },
    "next/navigation": { useRouter() { assert.fail("Deals filtering must not navigate through the page router"); } },
    "@/lib/crm-data": {
      apiRequest: async (url, options) => { requests.push({ url, options }); return request(url, options); },
      errorMessage: failure => failure.message,
    },
  });
  let props = data;
  const render = () => {
    stateIndex = 0; refIndex = 0; memoIndex = 0; effectIndex = 0;
    return elements(DealsWorkspace({ initialData: props }));
  };
  render();
  while (pendingEffects.length) pendingEffects.shift()();
  t.after(() => {
    for (const effect of effects) effect?.cleanup?.();
    if (oldWindow === undefined) delete global.window; else global.window = oldWindow;
    if (oldDocument === undefined) delete global.document; else global.document = oldDocument;
  });
  return {
    data, rows, requests, history, listeners, render, filters: dealFilterSchema.parse.bind(dealFilterSchema),
    apply(filters) { render().find(node => node.props.onApply).props.onApply(dealFilterSchema.parse(filters)); },
    total() { return render().find(node => node.type === "dd").props.children; },
    replace(next) { props = next; render(); while (pendingEffects.length) pendingEffects.shift()(); },
  };
}

test("Deals snapshot Apply, Clear, pagination and browser history update immediately without network or page navigation", t => {
  const fixture = dealWorkspaceFixture(t);
  assert.equal(fixture.total(), "334");
  fixture.render().find(node => node.type === "button" && node.props.children === "Next").props.onClick();
  assert.equal(window.location.search, "?page=2");
  let link = fixture.render().find(node => node.props.className === "deal-name-link");
  assert.equal(new URL(link.props.href, "http://localhost").searchParams.get("returnTo"), "/deals?page=2");
  fixture.apply({ period: "today" });
  assert.equal(fixture.total(), "1");
  assert.equal(window.location.search, "?period=today", "applying filters resets pagination");
  assert.equal(fixture.render().find(node => node.props.onApply).props.pending, false);
  fixture.apply({});
  assert.equal(fixture.total(), "334");
  assert.equal(window.location.search, "");
  const changes = fixture.history.length;
  fixture.apply({});
  assert.equal(fixture.history.length, changes, "unchanged filters do nothing");
  window.location = new URL("http://localhost/deals?period=month&month=10&year=2026");
  fixture.listeners.get("popstate")();
  assert.equal(fixture.total(), "333");
  assert.equal(fixture.history.length, changes, "Back/Forward must not push another history entry");
  fixture.apply({ period: "year", year: "2026", stage: "already_enrolled" });
  assert.equal(fixture.total(), "1");
  link = fixture.render().find(node => node.props.className === "deal-name-link");
  assert.equal(new URL(link.props.href, "http://localhost").searchParams.get("returnTo"), window.location.pathname + window.location.search);
  assert.equal(fixture.requests.length, 0, "fresh snapshot changes must never wait for the server");
  const { filterDealSnapshot } = load("src\\lib\\deals.ts");
  const samples = Array.from({ length: 5 }, () => {
    const start = performance.now();
    filterDealSnapshot(fixture.rows, fixture.data.stages, fixture.filters({ period: "today" }), 1, fixture.data.today, fixture.data.timezone);
    return performance.now() - start;
  }).sort((a, b) => a - b);
  assert.ok(samples[2] < 100, `334-lead filter median must stay below 100ms, got ${samples[2].toFixed(2)}ms`);
  console.info(`334-lead local filter median: ${samples[2].toFixed(2)}ms; Apply/Clear network requests: 0`);
});

test("Deals Lead owner changes optimistically without changing Support owner", async t => {
  let owner = "owner-a";
  const fixture = dealWorkspaceFixture(t, { request: async (url, options) => {
    if (options.body?.ownerId) owner = options.body.ownerId;
    return {
      ...fixture.data,
      snapshot: fixture.rows.map(row => ({ ...row, converted_by_id: owner })),
      loadedAt: Date.now(),
    };
  } });
  const selected = () => fixture.render().find(node => node.type === "select"
    && String(node.props["aria-label"] ?? "").startsWith("Lead owner for Deal "));
  assert.equal(selected().props.value, "owner-a");
  const change = selected().props.onChange({ target: { value: "owner-b" } });
  assert.equal(selected().props.value, "owner-b", "selection updates immediately while the request runs");
  const support = fixture.render().find(node => node.type === "span" && node.props.children === "Support");
  assert.ok(support, "Support owner remains displayed as the fixed assignment");
  await change;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.requests[0].url, "/api/deals");
  assert.equal(fixture.requests[0].options.body.ownerId, "owner-b");
  assert.equal(fixture.requests[0].options.body.leadId, "deal-0");
  assert.equal(fixture.requests.some(request => request.options.method === undefined), false,
    "a successful owner change stays immediate instead of immediately replacing itself with a refetch");
});

test("Deals stale snapshots stay interactive during refresh, ignore old responses and refresh from new server props", async t => {
  const pending = [];
  const fixture = dealWorkspaceFixture(t, { stale: true, request: () => new Promise((resolve, reject) => pending.push({ resolve, reject })) });
  fixture.apply({ period: "today" });
  assert.equal(fixture.total(), "1", "do not block current results behind a refresh");
  assert.equal(fixture.render().find(node => node.props.onApply).props.pending, false);
  fixture.apply({ period: "month", month: "10", year: "2026" });
  assert.equal(fixture.total(), "333");
  pending[0].resolve({ ...fixture.data, snapshot: [], loadedAt: Date.now() });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.total(), "333", "an obsolete refresh must not replace the current filter");
  pending[1].reject(new Error("Refresh unavailable"));
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(fixture.render().some(node => node.props.role === "alert" && node.props.children.includes("Refresh unavailable")));
  assert.equal(fixture.total(), "333", "failed refreshes retain existing records with an explicit error");
  const next = { ...fixture.data, snapshot: fixture.rows.slice(0, 1), loadedAt: Date.now() };
  fixture.replace(next);
  assert.equal(fixture.total(), "1", "router.refresh after a CRM write replaces the old snapshot");
  assert.equal(fixture.render().some(node => node.props.role === "alert"), false);
});

test("Deals large-list requests use JSON and retry the requested filter after failure", async t => {
  const pending = [];
  const fixture = dealWorkspaceFixture(t, { snapshot: false, request: () => new Promise((resolve, reject) => pending.push({ resolve, reject })) });
  fixture.apply({ period: "today" });
  assert.equal(fixture.requests[0].url, "/api/deals?period=today");
  assert.equal(fixture.render().find(node => node.props.onApply).props.pending, true);
  pending[0].reject(new Error("Query unavailable"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.render().find(node => node.props.onApply).props.pending, false);
  fixture.render().find(node => node.type === "button" && node.props.children === "Retry update").props.onClick();
  assert.equal(fixture.requests[1].url, "/api/deals?period=today", "retry the failed selection, not the previously displayed filter");
  pending[1].resolve({ ...fixture.data, filters: fixture.filters({ period: "today" }), result: {
    leads: [fixture.rows[0]], counts: [{ stage_id: "won", total: 1 }, { stage_id: "enrolled", total: 0 }],
  }, loadedAt: Date.now() });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.total(), "1");
  assert.equal(window.location.search, "?period=today");
});

test("Deals refresh switches safely to server pagination when the dataset outgrows its snapshot", async t => {
  let resolve;
  const fixture = dealWorkspaceFixture(t, { stale: true, request: () => new Promise(done => { resolve = done; }) });
  fixture.apply({ period: "today" });
  assert.equal(fixture.total(), "1");
  resolve({ ...fixture.data, snapshot: null, filters: fixture.filters({ period: "today" }), loadedAt: Date.now(),
    result: { leads: [fixture.rows[0]], counts: [{ stage_id: "won", total: 501 }, { stage_id: "enrolled", total: 0 }] },
  });
  await new Promise(done => setImmediate(done));
  assert.equal(fixture.total(), "501");
  fixture.apply({});
  assert.equal(fixture.requests.length, 2, "growth beyond the bound must use server results, not a truncated local snapshot");
  resolve({ ...fixture.data, loadedAt: Date.now() });
  await new Promise(done => setImmediate(done));
});

test("Deals JSON refresh checks permissions and eligible roles before metadata or customer reads", async () => {
  class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  let role = "accounts", denied = false, snapshotFailure = false, metadataReads = 0;
  const signedInClient = {};
  const adminClient = { from(table) {
    assert.ok(["lead_stages", "profiles"].includes(table), "admin access is restricted to protected deal metadata");
    metadataReads++;
    return { select: async () => ({ data: table === "lead_stages" ? [{ id: "won", name: "Closed Won" }] : [], error: null }) };
  } };
  const route = load("src\\app\\api\\deals\\route.ts", {
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    "@/lib/server/auth": {
      HttpError,
      requireUser: async permission => {
        assert.equal(permission, undefined);
        if (denied) throw new HttpError(401, "Sign in");
        return { supabase: signedInClient, user: { ...user, profile: { ...profile, role }, permissions: ["deals.view"] } };
      },
      jsonError: error => Response.json({ error: error.message }, { status: error.status ?? 500 }),
    },
    "@/lib/server/deals": {
      fetchDealSnapshot: async client => {
        assert.equal(client, adminClient, "deal reads use the server client and are owner-scoped before serialization");
        if (snapshotFailure) throw new Error("Deals read unavailable");
        return [];
      },
      fetchDealPage() { assert.fail("empty snapshot needs no extra lead reads"); },
    },
    "@/lib/supabase/server": { getSupabaseAdminClient: () => adminClient },
  });
  const read = query => route.GET(new Request(`http://localhost/api/deals${query ?? ""}`));
  for (const allowed of ["counselor", "team_lead", "manager", "accounts", "admin", "super_admin"]) {
    role = allowed;
    const response = await read("?period=today");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.match(response.headers.get("server-timing"), /auth;dur=.*data;dur=/);
  }
  const before = metadataReads;
  role = "accounts";
  assert.equal((await read("?period=invalid")).status, 400);
  denied = true;
  assert.equal((await read()).status, 401);
  assert.equal(metadataReads, before, "denied/invalid requests must not fetch metadata or leads");
  denied = false; snapshotFailure = true;
  assert.equal((await read()).status, 500, "read failures must not look like a successful empty Deals list");
});

test("Deals owner endpoint saves only credited owner metadata for eligible deals", async () => {
  class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  let update;
  const leadId = "20000000-0000-4000-8000-000000000001";
  const ownerId = "20000000-0000-4000-8000-000000000002";
  const supabase = { from(table) {
    if (table === "profiles") {
      const chain = { select: () => chain, eq: () => chain, is: () => chain,
        maybeSingle: async () => ({ data: { id: ownerId }, error: null }) };
      return chain;
    }
    assert.equal(table, "leads");
    const chain = {
      select: () => chain, eq: () => chain, is: () => chain,
      update(value) { update = value; return chain; },
      maybeSingle: async () => ({
        data: update ? { id: leadId } : { id: leadId, custom_fields: { Existing: "kept" }, stage: { name: "Closed Won" } },
        error: null,
      }),
    };
    return chain;
  } };
  const route = load("src\\app\\api\\deals\\route.ts", {
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    "@/lib/server/auth": {
      HttpError, readJson: request => request.json(),
      requireUser: async () => ({ supabase, user: { ...user, permissions: ["leads.edit", "leads.assign"] } }),
      jsonError: error => Response.json({ error: error.message }, { status: error.status ?? 500 }),
    },
    "@/lib/server/login": { checkOrigin() {} },
    "@/lib/live-leads": { DEAL_OWNER_FIELD: "__deal_owner_id", dbError(error) { if (error) throw error; }, uuid: value => value },
    "@/lib/server/deal-workspace": { fetchDealWorkspace() { assert.fail("PATCH does not reload Deals"); } },
  });
  const response = await route.PATCH(new Request("http://localhost/api/deals", {
    method: "PATCH", body: JSON.stringify({ leadId, ownerId }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(update, { custom_fields: { Existing: "kept", __deal_owner_id: ownerId }, modified_by: user.id });
  const adminDenied = load("src\\app\\api\\deals\\route.ts", {
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    "@/lib/server/auth": {
      HttpError, readJson: request => request.json(),
      requireUser: async () => ({ supabase, user: { ...user, profile: { ...profile, role: "admin" }, permissions: ["leads.edit", "leads.assign"] } }),
      jsonError: error => Response.json({ error: error.message }, { status: error.status ?? 500 }),
    },
    "@/lib/server/login": { checkOrigin() {} },
    "@/lib/server/deal-workspace": { fetchDealWorkspace() { assert.fail("PATCH does not reload Deals"); } },
  }).PATCH(new Request("http://localhost/api/deals", { method: "PATCH", body: JSON.stringify({ leadId, ownerId }) }));
  assert.equal((await adminDenied).status, 403, "only Super Admin may modify Deal owner");
});

test("Accounts deal details remain read-only and return to Deals without general lead navigation", async () => {
  const actor = { ...user, profile: { ...profile, role: "accounts" }, permissions: ["deals.view", "invoices.view"] };
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", { overrides: {
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
      data: { ...live, user: actor, lead: { ...lead, stage: "Closed Won" }, notes: [], activities: [], emails: [] },
      loading: false, error: "", reload() {}, setError() {},
    }) },
  } });
  assert.match(html, /href="\/deals"[^>]*>[\s\S]*?Back to deals/);
  assert.match(html, /Read only/);
  assert.doesNotMatch(html, /aria-label="Next lead"|Click to call|Autosave enabled/);
});

test("lead detail Back preserves validated source during loading, errors, and loaded states", async () => {
  const { leadReturnDestination } = load("src\\lib\\lead-return.ts");
  for (const invalid of ["https://evil.test/deals", "//evil.test/deals", "/deals/other", "/deals#section", "/pipeline", "/pipeline?restore=1&extra=1", "/deals\\..\\users"]) {
    assert.equal(leadReturnDestination(invalid), null, invalid);
  }
  for (const returnTo of ["/pipeline?restore=1", "/deals?period=year&year=2026&page=2", "https://evil.test/deals", ""]) {
    const destination = leadReturnDestination(returnTo);
    for (const status of ["loading", "error", "loaded"]) {
      const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", { overrides: {
        "next/navigation": { useParams: () => ({ id: lead.id }), useRouter: () => ({ push() {} }),
          useSearchParams: () => new URLSearchParams({ returnTo }) },
        "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
          data: status === "loaded" ? { ...live, lead, notes: [], activities: [], emails: [] } : null,
          loading: status === "loading", error: status === "error" ? "Unavailable" : "", reload() {}, setError() {},
        }) },
      } });
      const backHref = (destination?.href ?? "/leads").replaceAll("&", "&amp;");
      assert.ok(html.includes(`href="${backHref}"`), `${status}: ${returnTo}`);
      assert.ok(html.includes(destination?.label ?? "Back to leads"), `${status}: ${returnTo}`);
    }
  }
});

test("stage automation creation selects an available stage and displays the saved rule", async () => {
  const states = [{
    canManage: true, users: [{ id: "owner", full_name: "Owner", active: true }],
    rules: [{ rule_key: "stage:existing", enabled: true, strategy: "single", owner_ids: ["owner"], next_owner_index: 0 }],
    stages: [{ id: "new", name: "Qualified", is_active: true }, { id: "existing", name: "Existing", is_active: true },
      { id: "junk", name: "Junk", is_active: true }, { id: "retired", name: "Retired", is_active: false }],
  }, "", "", false, null];
  const requests = [];
  let index = 0;
  const { LeadAssignmentAutomations } = load("src\\components\\lead-assignment-automations.tsx", {
    react: { ...React, useEffect() {}, useState(initial) {
      const key = index++;
      if (!(key in states)) states[key] = initial;
      return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
    } },
    "@/components/searchable-dropdown": { SearchableDropdown: () => null },
    "@/lib/crm-data": { ...crm, apiRequest: async (url, init) => { requests.push({ url, ...init }); return { rule: init.body }; } },
  });
  const render = () => { index = 0; return elements(LeadAssignmentAutomations()); };
  render().find(node => node.type === "button" && node.props.children === "Create stage automation").props.onClick();
  let nodes = render();
  const form = nodes.find(node => node.type === "form");
  const selects = elements(form).filter(node => node.type === "select");
  const options = elements(selects[0]).filter(node => node.type === "option").map(node => node.props.value);
  assert.deepEqual(options, ["", "new"]);
  selects[0].props.onChange({ target: { value: "new" } });
  selects[1].props.onChange({ target: { value: "owner" } });
  render().find(node => node.type === "form").props.onSubmit({ preventDefault() {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests[0].body, { rule_key: "stage:new", enabled: true, strategy: "single", owner_ids: ["owner"] });
  nodes = render();
  assert.ok(nodes.some(node => node.type === "h3" && node.props.children === "Qualified stage"));
  assert.ok(!nodes.some(node => node.type === "form"));
});

test("searchable dropdown portals into its dialog and supports filtering, scroll limits and selection", t => {
  const previousDocument = global.document;
  const dialog = {};
  const body = {};
  global.document = { body };
  t.after(() => { if (previousDocument === undefined) delete global.document; else global.document = previousDocument; });
  const options = Array.from({ length: 30 }, (_, index) => ({ value: String(index), label: `Counselor ${String(index).padStart(2, "0")}` }));
  const states = [true, "", { left: 10, top: 10, width: 300, maxHeight: 240 }];
  let stateIndex = 0, refIndex = 0, target, selected;
  const refs = [{ current: { closest: selector => { assert.equal(selector, "dialog"); return dialog; } } }, { current: { focus() {} } }];
  const { SearchableDropdown } = load("src\\components\\searchable-dropdown.tsx", {
    react: { ...React, useEffect() {}, useLayoutEffect() {}, useId: () => "test-options", useMemo: factory => factory(),
      useState(initial) { const key = stateIndex++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = value; }]; },
      useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
    },
    "react-dom": { createPortal(content, container) { target = container; return content; } },
  });
  const render = () => { stateIndex = 0; refIndex = 0; return elements(SearchableDropdown({ ariaLabel: "Transfer assignee", placeholder: "Choose assignee", options, value: "", onChange: value => { selected = value; }, optionsMaxHeight: 176 })); };
  let nodes = render();
  assert.equal(target, dialog);
  assert.equal(nodes.filter(node => node.props?.role === "option").length, 30);
  assert.equal(nodes.find(node => node.props?.role === "listbox").props.style.maxHeight, 176);
  nodes.find(node => node.type === "input" && node.props.type === "search").props.onChange({ target: { value: "Counselor 29" } });
  nodes = render();
  assert.equal(nodes.filter(node => node.props?.role === "option").length, 1);
  nodes.find(node => node.props?.role === "option").props.onClick();
  assert.equal(selected, "29");
  assert.equal(states[0], false);
  states[0] = true; states[1] = "no match";
  assert.ok(render().some(node => node.props?.children === "No matching options"));
  refs[0].current.closest = () => null;
  render();
  assert.equal(target, body);
});

test("lead columns float without layout shifts and save each checkbox change automatically", async (t) => {
  const states = [];
  const refs = [];
  let index = 0;
  let refIndex = 0;
  const requests = [];
  let finishSave;
  let failSave;
  const previousDocument = global.document;
  global.document = { body: {} };
  t.after(() => {
    if (previousDocument === undefined) delete global.document;
    else global.document = previousDocument;
  });
  const Component = load("src\\components\\leads-workspace.tsx", {
    "@/components/lead-filter-state": { useLeadFilterState: () => null, useLeadNavigation: () => null },
    "@/lib/live-leads-client": liveMock,
    "react-dom": { createPortal: (content) => content },
    "@/lib/crm-data": { ...crm, apiRequest: (...args) => {
      requests.push(args);
      return new Promise((resolve, reject) => { finishSave = resolve; failSave = reject; });
    } },
    react: {
      ...React,
      useEffect() {},
      useLayoutEffect() {},
      useRef(initial) {
        const key = refIndex++;
        if (!(key in refs)) refs[key] = { current: initial };
        return refs[key];
      },
      useMemo: (factory) => factory(),
      useState(initial) {
        const key = index++;
        if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial;
        return [states[key], (value) => { states[key] = typeof value === "function" ? value(states[key]) : value; }];
      },
    },
  }).default;
  const render = () => { index = 0; refIndex = 0; return elements(Component()); };
  const toggle = () => render().find((node) => node.type === "button" && Array.isArray(node.props.children) && node.props.children.includes("Columns"));
  const search = (value) => render().find((node) => node.props?.["aria-label"] === "Search columns").props.onChange({ target: { value } });
  const options = () => render().filter((node) => node.props?.className === "lead-column-option");

  toggle().props.onClick();
  assert.equal(options().length, 26);
  for (const label of ["Country code", "Alternate phone", "Billing address", "Speciality", "Expected closure fee", "Expected closure date", "Preferred campus", "Counselor note", "Note"]) {
    assert.ok(options().some(option => option.props.children[1].props.children === label), label);
  }
  search("  EMAIL ");
  assert.equal(options().length, 1);
  assert.equal(options()[0].props.children[1].props.children, "Email");
  options()[0].props.children[0].props.onChange({ target: { checked: true } });
  assert.equal(requests.length, 1);
  assert.ok(requests[0][1].body.columns.includes("email"));
  assert.ok(options().every((node) => node.props.children[0].props.disabled));
  options()[0].props.children[0].props.onChange({ target: { checked: true } });
  assert.equal(requests.length, 1, "concurrent checkbox saves must not overwrite each other");
  finishSave({});
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(options()[0].props.children[0].props.checked, true);
  search("phone");
  options()[0].props.children[0].props.onChange({ target: { checked: false } });
  assert.ok(!requests[1][1].body.columns.includes("phone"));
  assert.ok(requests[1][1].body.columns.includes("email"));
  finishSave({});
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(options()[0].props.children[0].props.checked, false);
  search("email");
  assert.equal(options()[0].props.children[0].props.checked, true);
  search("does not exist");
  assert.equal(options().length, 0);
  assert.ok(render().some((node) => node.props?.role === "status" && node.props.children === "No columns match your search."));
  search("");
  assert.equal(options().length, 26);
  assert.ok(!render().some((node) => node.type === "button" && ["Cancel", "Save columns"].includes(node.props.children)));
  search("email");
  options()[0].props.children[0].props.onChange({ target: { checked: false } });
  failSave(new Error("Preference save failed"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(options()[0].props.children[0].props.checked, true);
  assert.ok(render().some((node) => node.props?.role === "alert" && node.props.children === "Preference save failed"));
  assert.equal(options()[0].props.children[0].props.disabled, false);
  toggle().props.onClick();
  toggle().props.onClick();
  assert.equal(options().length, 26);
  assert.equal(options().find((node) => node.props.children[1].props.children === "Email").props.children[0].props.checked, true);

  for (const option of options()) {
    const input = option.props.children[0];
    if (input.props.checked && option.props.children[1].props.children !== "Lead name") {
      const label = option.props.children[1].props.children;
      search(label);
      options().find((node) => node.props.children[1].props.children === label).props.children[0].props.onChange({ target: { checked: false } });
      finishSave({});
      await new Promise((resolve) => setImmediate(resolve));
    }
  }
  search("Lead name");
  assert.equal(options()[0].props.children[0].props.disabled, true);
  const requestCount = requests.length;
  options()[0].props.children[0].props.onChange({ target: { checked: false } });
  assert.equal(requests.length, requestCount);
  assert.ok(render().some((node) => node.props?.role === "alert" && node.props.children === "Keep at least one column visible."));

  const css = readFileSync(path.join(root, "src", "app", "leads", "leads.css"), "utf8");
  assert.match(css, /\.lead-column-list \{[^}]*max-height: 140px;[^}]*overflow-y: auto/);
  assert.match(css, /\.lead-column-option \{[^}]*display: flex/);
  assert.match(css, /\.lead-column-options \{[^}]*position: fixed/);
});

test("many lead conditions scroll without a scrollbar while saved filters remain visible", async () => {
  let current = { ...filter, criteria: [] };
  const props = () => ({ filter: current, leads: [], stages, profiles: [profile], onChange: next => { current = next; } });
  for (let index = 0; index < 30; index++) {
    elements(actualLeads.LiveFilterEditor(props())).find(node => node.props?.className === "text-link").props.onClick();
  }
  assert.equal(current.criteria.length, 30);
  assert.equal(new Set(current.criteria.map(criterion => criterion.id)).size, 30);
  const menus = elements(actualLeads.LiveFilterEditor(props())).filter(node => node.props?.ariaLabel === "Filter value");
  menus.at(-1).props.onChange(stages[1].name);
  assert.equal(current.criteria.at(-1).value, stages[1].name);
  assert.equal(current.criteria[0].value, "");

  const html = renderToStaticMarkup(React.createElement(actualLeads.LiveFilterEditor, props()));
  const css = readFileSync(path.join(root, "src", "app", "leads", "leads.css"), "utf8");
  const { chromium } = require("playwright-core");
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    for (const viewport of [{ width: 1400, height: 768 }, { width: 800, height: 640 }, { width: 390, height: 640 }]) {
      const page = await browser.newPage({ viewport });
      try {
        await page.setContent(`<style>body { margin: 0; } ${css}</style><div class="page-content leads-workspace"><div class="leads-layout"><aside class="lead-filter-sidebar">${html}<section class="panel saved-filter-panel"><div class="panel-heading"><h2>Saved filters</h2></div><div class="saved-filter-controls"><button>Choose saved filter</button><input aria-label="Filter name"><button>Save filter</button><button>Delete filter</button></div></section></aside></div></div>`);
        const result = await page.evaluate(() => {
          const sidebar = document.querySelector(".lead-filter-sidebar");
          const editor = document.querySelector(".filter-panel");
          const saved = document.querySelector(".saved-filter-panel");
          const savedVisible = () => {
            const bounds = sidebar.getBoundingClientRect();
            const savedBounds = saved.getBoundingClientRect();
            return savedBounds.top >= bounds.top && savedBounds.bottom <= bounds.bottom && savedBounds.bottom <= window.innerHeight;
          };
          const savedVisibleAtTop = savedVisible();
          const lastCondition = document.querySelector(".filter-criterion:last-child");
          lastCondition.scrollIntoView({ block: "center" });
          const bounds = editor.getBoundingClientRect();
          const conditionBounds = lastCondition.getBoundingClientRect();
          const conditionVisible = conditionBounds.top >= bounds.top && conditionBounds.bottom <= bounds.bottom;
          const conditionScroll = editor.scrollTop;
          const savedVisibleAtBottom = savedVisible();
          editor.scrollTop = 0;
          return {
            count: document.querySelectorAll(".filter-criterion").length,
            conditionVisible, conditionScroll,
            savedVisibleAtTop, savedVisibleAtBottom, savedVisibleAfterScrollUp: savedVisible(),
            scrollbarHidden: getComputedStyle(editor).scrollbarWidth === "none" && getComputedStyle(editor, "::-webkit-scrollbar").display === "none",
            scrollable: editor.scrollHeight > editor.clientHeight,
            bounded: sidebar.clientHeight < window.innerHeight,
          };
        });
        assert.equal(result.count, 30);
        assert.ok(result.scrollable && result.bounded, JSON.stringify({ viewport, result }));
        assert.ok(result.conditionVisible && result.conditionScroll > 0, JSON.stringify({ viewport, result }));
        assert.ok(result.savedVisibleAtTop && result.savedVisibleAtBottom && result.savedVisibleAfterScrollUp, JSON.stringify({ viewport, result }));
        assert.ok(result.scrollbarHidden, JSON.stringify({ viewport, result }));
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});

test("live filter menus use real configuration, multi-select values and safe field changes", () => {
  let current = { ...filter, criteria: [{ id: "condition", field: "stage", operator: "is", value: "" }] };
  const render = () => elements(actualLeads.LiveFilterEditor({ filter: current, leads: [], stages, profiles: [profile], onChange: next => { current = next; } }));
  const menu = label => render().find(node => node.props?.ariaLabel === label);
  assert.equal(render().some(node => node.props?.["aria-label"] === "Condition matching"), false);
  current = { ...current, criteria: [...current.criteria, { id: "condition-2", field: "stage", operator: "is", value: "" }] };
  assert.equal(render().some(node => node.props?.["aria-label"] === "Condition matching"), true);
  current = { ...current, criteria: current.criteria.slice(0, 1) };
  assert.deepEqual(menu("Filter value").props.options.map(option => option.label), stages.map(stage => stage.name).sort());
  menu("Filter value").props.onChange(stages[0].name);
  assert.equal(current.criteria[0].value, stages[0].name);
  menu("Filter operator").props.onChange("in");
  assert.equal(current.criteria[0].value, "");
  assert.equal(menu("Filter values").props.multiple, true);
  menu("Filter values").props.onChange(stages.slice(0, 2).map(stage => stage.name));
  assert.equal(current.criteria[0].value, stages.slice(0, 2).map(stage => stage.name).join("\n"));
  menu("Filter field").props.onChange("assignee");
  assert.equal(current.criteria[0].operator, "is");
  assert.equal(current.criteria[0].value, "");
  assert.ok(menu("Filter value").props.options.some(option => option.label === profile.fullName));
  menu("Filter field").props.onChange("createdAt");
  menu("Filter operator").props.onChange("between");
  assert.ok(render().some(node => node.props?.["aria-label"] === "Filter end date"));
  menu("Filter field").props.onChange("untouched");
  assert.equal(current.criteria[0].operator, "is_true");
  assert.equal(menu("Filter value"), undefined);
  const before = current;
  menu("Filter field").props.onChange("not-a-field");
  assert.equal(current, before);
  render().find(node => node.props?.["aria-label"] === "Remove condition").props.onClick();
  assert.equal(current.criteria.length, 0);
});

test("last modified options include editors from the whole accessible bucket", () => {
  let current = { ...filter, criteria: [{ id: "editor", field: "modifiedBy", operator: "is", value: "Outside editor" }] };
  const menu = () => elements(actualLeads.LiveFilterEditor({
    filter: current, leads: [{ ...lead, modifiedBy: "Outside editor" }], profiles: [profile],
    modifiers: ["Outside editor", "Another editor"], onChange: next => { current = next; },
  })).find(node => node.props?.ariaLabel === "Filter value");
  const options = menu().props.options.map(option => option.value);
  assert.ok(options.includes("Outside editor"));
  assert.ok(options.includes("Another editor"));
  menu().props.onChange("Another editor");
  assert.equal(current.criteria[0].value, "Another editor");
});

test("last modified choices exclude unavailable editors without discarding saved selections", () => {
  let current = { ...filter, criteria: [{ id: "editor", field: "modifiedBy", operator: "is", value: "Inactive editor" }] };
  const render = () => elements(actualLeads.LiveFilterEditor({
    filter: current, leads: [{ ...lead, modifiedBy: "Inactive editor" }],
    modifiers: ["Active editor"], onChange: next => { current = next; },
  }));
  let menu = render().find(node => node.props?.ariaLabel === "Filter value");
  assert.deepEqual(menu.props.options.map(option => option.value), ["Active editor"]);
  assert.equal(menu.props.value, "Inactive editor");
  const Dropdown = load("src\\components\\searchable-dropdown.tsx").SearchableDropdown;
  assert.match(renderToStaticMarkup(React.createElement(Dropdown, menu.props)), /Inactive editor \(unavailable\)/);
  current = { ...current, criteria: [{ ...current.criteria[0], operator: "in", value: "Inactive editor\nActive editor" }] };
  let nodes = render();
  menu = nodes.find(node => node.props?.ariaLabel === "Filter values");
  assert.deepEqual(menu.props.options.map(option => option.value), ["Active editor"]);
  nodes.find(node => node.type === "button" && Array.isArray(node.props.children) && node.props.children.includes("Inactive editor")).props.onClick();
  assert.equal(current.criteria[0].value, "Active editor");
});

test("saved editor selections remain visible while editor choices load", () => {
  const current = { ...filter, criteria: [{ id: "editor", field: "modifiedBy", operator: "is", value: "Outside editor" }] };
  const nodes = elements(actualLeads.LiveFilterEditor({
    filter: current, leads: [], modifiersPending: true, onChange() {},
  }));
  const menu = nodes.find(node => node.props?.ariaLabel === "Filter value");
  assert.equal(menu.props.disabled, true);
  assert.deepEqual(menu.props.options.map(option => option.value), ["Outside editor"]);
  const Dropdown = load("src\\components\\searchable-dropdown.tsx").SearchableDropdown;
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(Dropdown, menu.props)), /unavailable/);
});

test("every filter field and operator remains available through searchable menus", () => {
  const filters = load("src\\lib\\lead-filters.ts");
  for (const field of filters.FILTER_FIELDS) {
    const criterion = { id: "criterion", field: field.key, operator: filters.defaultOperator(field.key), value: "" };
    const nodes = elements(actualLeads.LiveFilterEditor({ filter: { ...filter, criteria: [criterion] }, leads: [lead], onChange() {} }));
    assert.equal(nodes.find(node => node.props?.ariaLabel === "Filter field").props.options.length, filters.FILTER_FIELDS.length);
    assert.deepEqual(nodes.find(node => node.props?.ariaLabel === "Filter operator").props.options, filters.operatorsForField(field.key));
  }
});

test("Most Recent Visits shows only four source choices with no date controls or explanatory text", () => {
  let current = { ...filter, criteria: [{ id: "recent", field: "recentVisitSource", operator: "is", value: "" }] };
  const render = () => elements(actualLeads.LiveFilterEditor({
    filter: current, leads: [{ ...lead, source: "Facebook" }],
    onChange: next => { current = next; },
  }));
  const menu = label => render().find(node => node.props?.ariaLabel === label);
  const expected = ["Website", "DMHCA-Chatbot", "DMHCA-Contact form", "Website-IBMP"];
  assert.deepEqual(menu("Filter value").props.options.map(option => option.value), expected);
  assert.ok(!render().some(node => node.type === "input" && node.props.type === "date"));
  assert.ok(!render().some(node => typeof node.props?.children === "string" && node.props.children.includes("leads with a recorded visit")));
  menu("Filter value").props.onChange("DMHCA-Contact form");
  assert.equal(current.criteria[0].value, "DMHCA-Contact form");
  menu("Filter operator").props.onChange("in");
  assert.equal(menu("Filter values").props.multiple, true);
  assert.deepEqual(menu("Filter values").props.options.map(option => option.value), expected);
  menu("Filter values").props.onChange(["Website", "Website-IBMP"]);
  assert.equal(current.criteria[0].value, "Website\nWebsite-IBMP");
});

test("lead workspace keeps notes separate from overview and email history", async () => {
  const data = { ...live, lead, notes: [{ id: "note-1", content: "Actual saved consultation note", created_at: lead.createdAt, user_id: id }], activities: [], emails: [] };
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    states: [false, false, "", "", "", "", false, [], "", "", "note"],
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
  });

  test("each section has an isolated Timeline tab for editors and read-only viewers", async () => {
    const data = { ...live, lead, notes: [{id:"note",content:"Unique saved note",created_at:lead.createdAt,user_id:id}],
      emails: [{id:"mail",subject:"Unique saved email",body:"Email body",status:"sent",direction:"outbound",from_email:"admin@example.com",to_email:lead.email,created_at:lead.createdAt,user_id:id}],
      scheduledCalls: manyScheduledCalls,
      activities: [
        {id:"call",type:"call",description:"Unique call event",created_at:lead.createdAt,user_id:id},
        {id:"change",type:"updated",description:"Unique lead edit",created_at:lead.createdAt,user_id:id},
      ],
    };
    for (const readOnly of [false,true]) {
      for (const [section,label,event,others] of [
        ["overview","Overview","Unique lead edit",["Unique call event","Unique saved note","Unique saved email"]],
        ["note","Notes","Unique saved note",["Unique call event","Unique lead edit","Unique saved email"]],
        ["email","Emails","Unique saved email",["Unique call event","Unique lead edit","Unique saved note"]],
        ["calls","Calls","Unique call event",["Unique lead edit","Unique saved note","Unique saved email"]],
      ]) {
        const html = await renderPage("src\\app\\leads\\[id]\\page.tsx",{
          states:[false,false,"draft note","draft email","draft subject","",false,false,"","",section,false,"","",false,Date.now(),"","timeline"],
          overrides:{"@/lib/live-leads-client":{...liveMock,useLiveLeadData:()=>({data:{...data,user:readOnly?{...user,permissions:["leads.view"]}:user},loading:false,error:"",reload(){},setError(){}})}},
        });
        assert.match(html,new RegExp(`role="tablist" aria-label="${label} views"`));
        assert.ok(html.includes(event),`${section}: ${event}`);
        for (const other of others) assert.ok(!html.includes(other),`${section} must not show ${other}`);
        assert.doesNotMatch(html,/<textarea|class="lead-calls-scroll"|Lead information|Compose email|Add a note/);
        assert.match(html,/dateTime="2026-10-21T09:00:00Z"/);
        assert.match(html,/Admissions Administrator/);
      }
    }
  });

  test("Notes, Emails and Calls Timeline switching preserves drafts and resets on left navigation", () => {
    const states = [],refs=[];
    let index=0,refIndex=0;
    const data={...live,lead,notes:[],emails:[],activities:[],scheduledCalls:[]};
    const Component=load("src\\app\\leads\\[id]\\page.tsx",{
      "@/components/lead-note-composer": { LeadNoteComposer: function LeadNoteComposer(props) { return React.createElement("textarea", { value: props.content, readOnly: true }); } },
      react:{...React,useEffect(){},useRef(initial){const key=refIndex++;return refs[key]??(refs[key]={current:initial});},
        useState(initial){const key=index++;if(!(key in states))states[key]=typeof initial==="function"?initial():initial;return[states[key],value=>{states[key]=value;}];}},
      "@/lib/crm-data":crm,
      "@/lib/live-leads-client":{...liveMock,useLiveLeadData:()=>({data,loading:false,error:"",reload(){},setError(){}})},
    }).default;
    const render=()=>{index=0;refIndex=0;return Component();};
    const nodes=()=>elements(render());
    for(const [section,label] of [["note","Notes"],["email","Emails"],["calls","Calls"]]){
      nodes().find(node=>node.props?.id===`lead-section-${section}`).props.onClick();
      assert.match(renderToStaticMarkup(render()),new RegExp(`${label} views`));
      if(section!=="calls"){
        if (section === "email") nodes().find(node => node.type?.name === "LeadEmailComposer").props.onContent(`${section} draft`);
        else {
          const composer = nodes().find(node => node.type?.name === "LeadNoteComposer");
          composer.props.onContentChange(`${section} draft`);
          composer.props.onImagesChange([{ filename: "draft.png", type: "image/png", data: "draft-image" }]);
        }
      }
      nodes().find(node=>node.props?.id===`lead-${section}-tab-timeline`).props.onClick();
      assert.match(renderToStaticMarkup(render()),new RegExp(`${section==="email"?"Email":label} timeline`));
      assert.doesNotMatch(renderToStaticMarkup(render()),/<textarea/);
      let focused="";
      nodes().find(node=>node.props?.role==="tablist").props.onKeyDown({key:"Home",preventDefault(){},currentTarget:{querySelector:selector=>({focus(){focused=selector;}})}});
      assert.equal(focused,`#lead-${section}-tab-overview`);
      if (section === "email") assert.equal(nodes().find(node => node.type?.name === "LeadEmailComposer").props.content, `${section} draft`);
      else if(section!=="calls") {
        const composer = nodes().find(node => node.type?.name === "LeadNoteComposer");
        assert.equal(composer.props.content, `${section} draft`);
        assert.equal(composer.props.images[0].filename, "draft.png");
      }
    }
    assert.equal(states[2],"note draft");
    assert.equal(states[3],"email draft");
  });
  assert.match(html, /Actual saved consultation note/);
  assert.match(html, /Add a note/);
  assert.match(html, /Add note/);
  assert.match(html, /Notes timeline/);
  assert.doesNotMatch(html, /Overview timeline|Email timeline|Edit lead|SMTP account/);
  assert.doesNotMatch(html, /No records yet/);
});

test("editing a lead note saves the selected note and updates the timeline without changing attachments", async () => {
  const states = [], refs = [], writes = [];
  let stateIndex = 0, refIndex = 0, refreshes = 0;
  const image = { id: "image-1", filename: "note.png" };
  let data = { ...live, lead, notes: [
    { id: "note-1", content: "Original", images: [image], created_at: lead.createdAt, user_id: id },
    { id: "note-2", content: "Older", images: [], created_at: "2026-10-20T09:00:00Z", user_id: id },
    { id: "note-3", content: "Oldest", images: [], created_at: "2026-10-19T09:00:00Z", user_id: id },
  ], activities: [], emails: [] };
  const Component = load("src\\app\\leads\\[id]\\page.tsx", {
    react: { ...React, useEffect() {},
      useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
      useState(initial) { const key = stateIndex++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
    },
    "next/navigation": { useParams: () => ({ id: lead.id }), useRouter: () => ({}) },
    "@/lib/crm-data": { ...crm, apiRequest: async (url, options) => { writes.push({ url, options }); return { ok: true }; } },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
      data, error: "", loading: false, setError() {}, acceptData: update => { data = update(data); },
      reload: async () => { refreshes++; },
    }) },
  }).default;
  const render = () => { stateIndex = 0; refIndex = 0; return elements(Component()); };
  render().find(node => node.props.id === "lead-section-note").props.onClick();
  const editors = () => render().filter(node => node.type?.name === "LeadNoteText");
  assert.deepEqual(editors().map(node => node.props.canEdit), [true, false, false]);
  const editor = editors()[0];
  assert.equal(editor.props.canEdit, true);
  assert.equal(editor.props.hasImages, true);
  await editor.props.onSave("Updated", "Original");
  assert.deepEqual(writes, [{ url: `/api/leads/${lead.id}/actions`, options: { body: { action: "edit_note", noteId: "note-1", content: "Updated", originalContent: "Original" } } }]);
  assert.equal(data.notes[0].content, "Updated");
  assert.deepEqual(data.notes[0].images, [image]);
  assert.equal(refreshes, 1);
  data = { ...data, notes: [{ id: "new-note", content: "New", created_at: "2026-10-22T09:00:00Z", user_id: id }, ...data.notes] };
  assert.deepEqual(editors().map(node => node.props.canEdit), [true, false, false, false], "only the newly added note can be edited");
  data = { ...data, user: { ...user, permissions: ["leads.view"] } };
  assert.ok(editors().every(node => !node.props.canEdit));
});

test("the Notes timeline preserves creation details and shows the latest recorded editor and time", async () => {
  for (const [editor, editedAt] of [["First editor", "2026-12-03T11:00:00Z"], ["Latest editor", "2026-12-04T10:00:00Z"]]) {
    const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
      states: [false, false, "", "", "", "", false, [], "", "", "note"],
      overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
        data: { ...live, lead, notes: [
          { id: "edited-note", content: "Updated note", created_at: "2026-12-01T10:00:00Z", user_id: id,
            edited_at: editedAt, edited_by: "different-user", edited_by_name: editor },
          { id: "legacy-note", content: "Legacy note", created_at: "2026-11-30T10:00:00Z", user_id: id },
        ], activities: [], emails: [] }, loading: false, error: "", reload() {}, setError() {},
      }) } },
    });
    assert.ok(html.includes('dateTime="2026-12-01T10:00:00Z"'));
    assert.ok(html.includes(`dateTime="${editedAt}"`));
    assert.match(html, new RegExp(`Last edited by ${editor}`));
    assert.equal((html.match(/Last edited by/g) ?? []).length, 1, "do not invent edit metadata for older notes");
  }
});

test("the Notes timeline shows resolved original authors absent from assignment profiles", async () => {
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    states: [false, false, "", "", "", "", false, [], "", "", "note"],
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
      data: { ...live, lead, profiles: [], notes: [
        { id: "note", content: "Saved note", created_at: lead.createdAt, user_id: "former-author",
          author_name: "Original Author", edited_at: "2026-12-04T10:00:00Z", edited_by_name: "Latest Editor" },
      ], activities: [], emails: [] }, loading: false, error: "", reload() {}, setError() {},
    }) } },
  });
  assert.match(html, /class="timeline-title">Original Author</);
  assert.match(html, /Last edited by Latest Editor/);
  assert.doesNotMatch(html, /User name unavailable|Note author unavailable/);
});

test("the Notes timeline shows an edit button only on the latest note", async () => {
  const notes = Array.from({ length: 30 }, (_, index) => ({
    id: `note-${index}`, content: index ? `Older note ${index}` : "Latest note",
    created_at: new Date(Date.UTC(2026, 9, 30 - index)).toISOString(), user_id: id,
  }));
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    states: [false, false, "", "", "", "", false, [], "", "", "note"],
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
      data: { ...live, lead, notes, activities: [], emails: [] }, loading: false, error: "", reload() {}, setError() {},
    }) } },
  });
  assert.equal((html.match(/>Edit note<\/button>/g) ?? []).length, 1);
  assert.ok(html.indexOf("Latest note") < html.indexOf(">Edit note</button>"));
  assert.ok(html.indexOf(">Edit note</button>") < html.indexOf("Older note 1"));
  assert.match(html, /Show older activity/);
});

test("note saves unlock after database confirmation without waiting for the timeline refresh", async () => {
  const states = [], refs = [], writes = [];
  let stateIndex = 0, refIndex = 0, confirmSave, finishRefresh, refreshes = 0, settled = false;
  const data = { ...live, lead, notes: [], activities: [], emails: [] };
  const Component = load("src\\app\\leads\\[id]\\page.tsx", {
    react: { ...React, useEffect() {},
      useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
      useState(initial) { const key = stateIndex++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
    },
    "next/navigation": { useParams: () => ({ id: lead.id }), useRouter: () => ({}) },
    "@/lib/crm-data": { ...crm, apiRequest: (url, options) => {
      writes.push({ url, options }); return new Promise(resolve => { confirmSave = resolve; });
    } },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
      data, error: "", loading: false, setError() {},
      reload: () => { refreshes++; return new Promise(resolve => { finishRefresh = resolve; }); },
    }) },
  }).default;
  const render = () => { stateIndex = 0; refIndex = 0; return elements(Component()); };
  render().find(node => node.props.id === "lead-section-note").props.onClick();
  const composer = () => render().find(node => node.type?.name === "LeadNoteComposer");
  const saving = composer().props.onSave("Confirmed note", []).then(() => { settled = true; });
  assert.equal(composer().props.disabled, true);
  assert.equal(settled, false);
  assert.equal(refreshes, 0, "do not refresh or report success before persistence");
  confirmSave({ ok: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, true, "a pending timeline request must not keep the note in Saving");
  assert.equal(composer().props.disabled, false);
  assert.equal(refreshes, 1);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].options.body, { action: "note", content: "Confirmed note", images: [] });
  await saving;
  finishRefresh();
  await new Promise(resolve => setImmediate(resolve));
});

test("note save failures preserve the save error while refresh failures never ask users to resend", async () => {
  for (const outcome of ["save-failure", "refresh-failure", "navigated"]) {
    const states = [], refs = [], errors = [];
    let stateIndex = 0, refIndex = 0, refreshes = 0, rejectRefresh, currentId = lead.id;
    const data = { ...live, lead, notes: [], activities: [], emails: [] };
    const Component = load("src\\app\\leads\\[id]\\page.tsx", {
      react: { ...React, useEffect() {},
        useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
        useState(initial) { const key = stateIndex++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
      },
      "next/navigation": { useParams: () => ({ id: currentId }), useRouter: () => ({}) },
      "@/lib/crm-data": { ...crm, apiRequest: async () => {
        if (outcome === "save-failure") throw new Error("Database rejected the note");
        return { ok: true };
      } },
      "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
        data, error: "", loading: false, setError: error => errors.push(error),
        reload: () => { refreshes++; return new Promise((resolve, reject) => { rejectRefresh = reject; }); },
      }) },
    }).default;
    const render = () => { stateIndex = 0; refIndex = 0; return elements(Component()); };
    render().find(node => node.props.id === "lead-section-note").props.onClick();
    const save = render().find(node => node.type?.name === "LeadNoteComposer").props.onSave("Keep this note", []);
    if (outcome === "save-failure") {
      await assert.rejects(save, /Database rejected the note/);
      assert.equal(refreshes, 0);
    } else {
      await new Promise(resolve => setImmediate(resolve));
      if (outcome === "navigated") { currentId = "another-lead"; render(); }
      rejectRefresh(new Error("Timeline unavailable"));
      await save;
      await new Promise(resolve => setImmediate(resolve));
      if (outcome === "refresh-failure") assert.match(errors.at(-1), /Note saved.*Do not resend.*Timeline unavailable/);
      else assert.deepEqual(errors, [""], "a previous lead's refresh error must not appear on the next lead");
    }
  }
});

test("image-only notes render compact attachments without loading full timeline images", async () => {
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    states: [false,false,"","","","",false,false,"","","note"],
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
      data: { ...live, lead, notes: [{ id: "image-note", content: "", user_id: id, created_at: lead.createdAt, images: [{ id: "note-image", filename: "admission.png" }] }], activities: [], emails: [] },
      loading: false, error: "", reload() {}, setError() {},
    }) } },
  });
  assert.match(html, /Upload image/);
  assert.match(html, /Paste with Ctrl/);
  assert.match(html, /Added a note/);
  assert.match(html, /lead-event-note/);
  assert.match(html, /aria-label="View admission.png" aria-haspopup="dialog"/);
  assert.match(html, /View image/);
  assert.doesNotMatch(html, /src="\/api\/leads\/report-1\/notes\/note-image"|target="_blank"[^>]*>.*admission.png/);
  assert.doesNotMatch(html, /<span class="lead-event-category">Record activity/);
});

test("lead overview prepares its related records but defers invoice, course and email-context requests until intent", async () => {
  for (const ready of [false, true]) {
    const effects = [], reads = [], chunks = [];
    const data = ready ? { ...live, lead, notes: [], activities: [], emails: [] } : null;
    const Component = load("src\\app\\leads\\[id]\\page.tsx", {
      react: { ...hookStates([]), useEffect: effect => effects.push(effect) },
      "next/dynamic": { __esModule: true, default: () => () => null },
      "next/navigation": { useParams: () => ({ id: lead.id }), useRouter: () => ({}) },
      "@/components/invoice-workspace": { get InvoiceWorkspace() { chunks.push("invoices"); return () => null; } },
      "@/components/course-catalog": { get CourseCatalog() { chunks.push("courses"); return () => null; } },
      "@/lib/crm-data": { ...crm, prefetchApiRead: async path => { reads.push(path); } },
      "@/lib/live-leads-client": {
        ...liveMock,
        loadLeadDetailData: async path => { reads.push(path); return { sectionErrors: {} }; },
        useLiveLeadData: () => ({ data, loading: !ready, error: "", reload() {}, setError() {}, acceptData() {} }),
      },
    }).default;
    const tree = Component();
    const cleanup = effects[2]();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(reads.includes(`/api/leads/${lead.id}?section=workspace`), ready, "related reads must not compete with the initial lead request");
    assert.deepEqual(reads.filter(path => path.includes("invoices") || path.includes("courses") || path.includes("email-context")), []);
    assert.deepEqual(chunks, [], "unopened financial tabs must not compete with the selected lead");
    if (ready) {
      elements(tree).find(node => node.props.id === "lead-section-invoices").props.onMouseEnter();
      await new Promise(resolve => setImmediate(resolve));
      assert.ok(reads.includes(`/api/invoices?leadId=${lead.id}`));
      assert.deepEqual(chunks, ["invoices"]);
      assert.equal(reads.includes("/api/courses"), false);
    }
    cleanup?.();
  }
});

test("inline lead saves accept the server record without a second full detail request and preserve failed edits", async () => {
  const states = [], refs = [], writes = [];
  let stateIndex = 0, refIndex = 0, reloads = 0, resolveSave, rejectSave;
  let data = { ...live, lead, notes: [], activities: [], emails: [], canScheduleCall: false };
  const Component = load("src\\app\\leads\\[id]\\page.tsx", {
    "next/navigation": { useParams: () => ({ id: lead.id }), useRouter: () => ({}) },
    react: {
      ...React, useEffect() {},
      useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
      useState(initial) { const key = stateIndex++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
    },
    "@/lib/crm-data": { ...crm, apiRequest: (url, options) => {
      writes.push({ url, options });
      return new Promise((resolve, reject) => { resolveSave = resolve; rejectSave = reject; });
    } },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
      data, error: "", loading: false, reload: async () => { reloads++; }, setError() {},
      acceptData: update => { data = update(data); },
    }) },
  }).default;
  const render = () => { stateIndex = 0; refIndex = 0; return elements(Component()); };
  const save = render().find(node => node.props.label === "Lead name").props.onSave("  Changed  ");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes.length, 1);
  assert.equal(data.lead.name, lead.name, "do not claim a save before server confirmation");
  resolveSave({ lead: { ...lead, name: "Changed", modifiedAt: "2099-01-01T00:00:00Z" }, scheduleUnlocked: true });
  await save;
  assert.equal(data.lead.name, "Changed", "use server-normalized values, not the submitted patch");
  assert.equal(data.canScheduleCall, true);
  assert.equal(reloads, 0);
  const failed = render().find(node => node.props.label === "Email").props.onSave("new@example.test");
  await new Promise(resolve => setImmediate(resolve));
  rejectSave(new Error("Database unavailable"));
  await assert.rejects(failed, /Database unavailable/);
  assert.equal(data.lead.email, lead.email);
  assert.equal(states[0], false);
  const retry = render().find(node => node.props.label === "Email").props.onSave("new@example.test");
  await new Promise(resolve => setImmediate(resolve));
  resolveSave({ lead: { ...data.lead, email: "new@example.test" }, scheduleUnlocked: false });
  await retry;
  assert.equal(data.lead.email, "new@example.test");
  assert.equal(data.canScheduleCall, true);
  assert.equal(reloads, 0);
});

test("deferred stage assignment waits for saved edits and departure, retaining failed requests for retry", async t => {
  const previousWindow = global.window;
  const storage = new Map(), writes = [];
  global.window = { sessionStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) } };
  t.after(() => { if (previousWindow === undefined) delete global.window; else global.window = previousWindow; });
  let failure = false, finishSave, confirmation;
  const module = load("src\\lib\\lead-stage-assignment.ts", {
    "@/lib/crm-data": { ...crm, apiRequest: async (path, options) => {
      writes.push({ path, options });
      if (failure) throw new Error("Assignment unavailable");
      if (confirmation) await confirmation;
      return { completed: true };
    } },
  });
  const leadId = "30000000-0000-4000-8000-000000000001";
  const token = "40000000-0000-4000-8000-000000000001";
  module.initializeStageAssignments(id);
  const saved = new Promise(resolve => { finishSave = resolve; });
  const cleanup = module.registerLeadSaveQueue({ leadId, wait: () => saved, isSaving: () => true });
  const leaving = module.finishLeavingLeadAssignments("/leads");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes.length, 0);
  module.rememberStageAssignment(id, leadId, token);
  finishSave();
  await leaving;
  cleanup();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, `/api/leads/${leadId}/assignment`);
  assert.deepEqual(writes[0].options.body, { token });
  module.rememberStageAssignment(id, leadId, token);
  await module.finishLeavingLeadAssignments(`/leads/${leadId}`);
  assert.equal(writes.length, 1, "staying on the lead must never transfer it");
  failure = true;
  await assert.rejects(module.finishLeavingLeadAssignments("/pipeline"), /Assignment unavailable/);
  assert.match(storage.get(`crm-stage-assignments:${id}`), new RegExp(token));
  failure = false;
  await module.finishLeavingLeadAssignments("/pipeline");
  assert.equal(storage.get(`crm-stage-assignments:${id}`), "[]");
  let confirm;
  confirmation = new Promise(resolve => { confirm = resolve; });
  module.rememberStageAssignment(id, leadId, token);
  const firstDeparture = module.finishLeavingLeadAssignments("/leads");
  await new Promise(resolve => setImmediate(resolve));
  const newer = "40000000-0000-4000-8000-000000000002";
  module.rememberStageAssignment(id, leadId, newer);
  confirm();
  await firstDeparture;
  assert.match(storage.get(`crm-stage-assignments:${id}`), new RegExp(newer), "an earlier departure must not discard a newer saved stage");
  confirmation = null;
  await module.finishLeavingLeadAssignments("/leads");
  assert.equal(storage.get(`crm-stage-assignments:${id}`), "[]");
});

test("deferred stage assignment restores pending departures and uses keepalive on page exit", async t => {
  const previousWindow = global.window, previousFetch = global.fetch;
  const leadId = "30000000-0000-4000-8000-000000000001";
  const token = "40000000-0000-4000-8000-000000000001";
  const storage = new Map([[`crm-stage-assignments:${id}`, JSON.stringify([[leadId, token]])]]);
  const writes = [];
  global.window = { sessionStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) } };
  global.fetch = async (path, options) => { writes.push({ path, options }); return Response.json({ completed: true }); };
  t.after(() => {
    if (previousWindow === undefined) delete global.window; else global.window = previousWindow;
    global.fetch = previousFetch;
  });
  const module = load("src\\lib\\lead-stage-assignment.ts", { "@/lib/crm-data": { ...crm, clearApiReadCache() {} } });
  module.initializeStageAssignments(id);
  assert.equal(module.hasLeavingLeadWork(`/leads/${leadId}`), false);
  assert.equal(module.hasLeavingLeadWork("/leads"), true);
  module.finishStageAssignmentsOnUnload();
  assert.equal(writes[0].options.keepalive, true);
  assert.deepEqual(JSON.parse(writes[0].options.body), { token });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(storage.get(`crm-stage-assignments:${id}`), "[]");
  module.rememberStageAssignment(id, leadId, token);
  module.initializeStageAssignments("different-user");
  assert.equal(module.hasLeavingLeadWork("/leads"), false, "never replay another user's pending requests");
});

test("sidebar and Back links complete assignment before routing and show errors without leaving", async t => {
  const previousWindow = global.window, previousElement = global.Element;
  const href = "https://crm.test/leads";
  global.window = { location: { href: "https://crm.test/leads/current", origin: "https://crm.test", pathname: "/leads/current", search: "" } };
  global.Element = class {
    closest() { return { href, target: "", hasAttribute: () => false }; }
  };
  t.after(() => {
    if (previousWindow === undefined) delete global.window; else global.window = previousWindow;
    if (previousElement === undefined) delete global.Element; else global.Element = previousElement;
  });
  const states = [], refs = [], destinations = [], assignments = [];
  let index = 0, refIndex = 0, fail = true;
  const { AppShell } = load("src\\components\\app-shell.tsx", {
    react: { ...hookStates([]), useLayoutEffect() {}, useTransition: () => [false, callback => callback()],
      useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
      useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = value; }]; } },
    "next/navigation": { usePathname: () => "/leads/current", useRouter: () => ({ push: path => destinations.push(path), prefetch() {} }) },
    "@/lib/crm-data": crm,
    "@/lib/lead-stage-assignment": {
      hasLeavingLeadWork: () => true,
      finishLeavingLeadAssignments: async path => {
        assignments.push(path);
        assert.equal(destinations.length, 0);
        if (fail) throw new Error("Choose an active assignee before leaving");
      },
    },
  });
  const render = () => { index = 0; refIndex = 0; return elements(AppShell({ user, children: null })); };
  const event = () => ({ defaultPrevented: false, button: 0, target: new global.Element(), preventDefault() {} });
  await render().find(node => node.props.className === "app-layout").props.onClickCapture(event());
  assert.deepEqual(destinations, []);
  assert.ok(render().some(node => node.props.role === "alert" && renderToStaticMarkup(node).includes("Choose an active assignee")));
  fail = false;
  render().find(node => node.type === "button" && node.props.children === "Retry assignment").props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(destinations, ["/leads"]);
  assert.deepEqual(assignments, ["/leads", "/leads"]);
});

test("stage saves keep the lead open and register pending assignment without navigation", async () => {
  const registered = [], destinations = [];
  let data = { ...live, lead, notes: [], activities: [], emails: [] };
  const token = "40000000-0000-4000-8000-000000000001";
  const Component = load("src\\app\\leads\\[id]\\page.tsx", {
    react: hookStates([]),
    "next/navigation": { useParams: () => ({ id: lead.id }), useRouter: () => ({ push: path => destinations.push(path) }) },
    "@/lib/crm-data": { ...crm, apiRequest: async () => ({
      lead: { ...lead, stage: "Cold", stageId: "cold-stage" }, assignmentPendingId: token, scheduleUnlocked: true,
    }) },
    "@/lib/lead-stage-assignment": { rememberStageAssignment: (...args) => registered.push(args) },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
      data, error: "", loading: false, reload() {}, setError() {}, acceptData: update => { data = update(data); },
    }) },
  }).default;
  await elements(Component()).find(node => node.props.label === "Stage").props.onSave("cold-stage");
  assert.equal(data.lead.stage, "Cold");
  assert.equal(data.lead.assigneeId, lead.assigneeId);
  assert.equal(data.assignmentPendingId, token);
  assert.deepEqual(destinations, []);
  assert.deepEqual(registered, [[id, lead.id, token]]);
});

test("stage automation redirects out-of-scope leads without retrying a successful save", async () => {
  const destinations = [], writes = [];
  const data = { ...live, lead, notes: [], activities: [], emails: [] };
  const Component = load("src\\app\\leads\\[id]\\page.tsx", {
    react: hookStates([]),
    "next/navigation": { useParams: () => ({ id: lead.id }), useRouter: () => ({ push: path => destinations.push(path) }) },
    "@/lib/crm-data": { ...crm, apiRequest: async (path, options) => {
      writes.push({ path, options }); return { id: lead.id, reassigned: true };
    } },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
      data, error: "", loading: false, reload: () => assert.fail("Do not reload a transferred lead"),
      setError() {}, acceptData: () => assert.fail("Do not replace lead data with an inaccessible record"),
    }) },
  }).default;
  const field = elements(Component()).find(node => node.props.label === "Stage");
  assert.ok(field);
  await field.props.onSave("junk-stage");
  assert.deepEqual(destinations, ["/leads?reassigned=1"]);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].options.body, { stageId: "junk-stage" });
  const LeadsPage = load("src\\app\\leads\\page.tsx", {
    "next/navigation": { useSearchParams: () => new URLSearchParams("reassigned=1"), useRouter: () => ({}) },
    "@/components/leads-workspace": { __esModule: true, default: () => null },
    react: hookStates([]),
  }).default;
  assert.match(renderToStaticMarkup(await LeadsPage({ searchParams: Promise.resolve({ reassigned: "1" }) })), /Stage saved.*reassigned/);
});

test("lead overview exposes inline fields with no separate edit or save button", async () => {
  const data = { ...live, lead, notes: [], activities: [{ id: "change-1", description: "Lead stage changed", type: "updated", created_at: lead.createdAt, user_id: id }], emails: [], mailbox: null };
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
  });

  test("Overview Timeline tab clearly shows actor and field changes without showing lead fields", async () => {
    const data = { ...live, lead, notes: [], emails: [], activities: [{ id: "audit", type: "updated", description: "Lead details updated", user_id: id, created_at: lead.createdAt, meta: { actor_name: "Original counselor", changes: { course: { before: "Old course", after: "New course" }, stage_id: { before: stages[0].id, after: stages[1].id }, custom_fields: { before: { Campus: "Delhi" }, after: { Campus: "Dubai" } } } } }] };
    const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", { states: [false,false,"","","","",false,false,"","","overview",false,"","",false,Date.now(),"","timeline"], overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } } });
    assert.match(html,/role="tablist" aria-label="Overview views"/);
    assert.doesNotMatch(html,/aria-label="Lead name"|Lead information/);
    assert.match(html,/aria-label="Lead sections"/);
    for (const text of ["Overview timeline","Original counselor","Old course","New course","Delhi","Dubai",stages[0].name,stages[1].name]) assert.ok(html.includes(text), text);
    assert.match(html,/dateTime="2026-10-21T09:00:00Z"/);
  });

  test("locked call workflow disables new scheduling but provides real call change actions and a call timeline", async () => {
    const data = { ...live, lead, canScheduleCall: false, scheduledCalls: [manyScheduledCalls[0]], notes: [], emails: [], activities: [] };
    const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
      states: [false,false,"","","","",false,false,"","","calls"],
      overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
    });
    assert.match(html,/disabled=""[^>]*><svg[\s\S]*?Schedule a call/);
    assert.match(html,/Update a lead field/);
    assert.match(html,/Reschedule/);
    assert.match(html,/>Complete<\/button>/);
    assert.match(html,/>Cancel call<\/button>/);
    assert.doesNotMatch(html,/Calls timeline/);
  });
  assert.match(html, /Autosave enabled/);
  assert.match(html, /aria-label="Lead name"/);
  assert.match(html, /role="tablist" aria-label="Overview views"/);
  assert.doesNotMatch(html, /Overview timeline|Lead stage changed/);
  assert.doesNotMatch(html, /Edit lead|Save lead|Notes timeline|Email timeline/);
  assert.doesNotMatch(html, /Send email|Archive lead|>Refresh<|Merge duplicates|View duplicates/);
});

test("Overview local tabs switch independently, support keyboard and reset from left navigation", () => {
  const states = [], refs = [];
  let index = 0, refIndex = 0;
  const data = { ...live, lead, notes: [], emails: [], activities: [{id:"change",type:"updated",description:"Unique change",created_at:lead.createdAt,user_id:id}] };
  const Component = load("src\\app\\leads\\[id]\\page.tsx", {
    react: { ...React, useEffect() {},
      useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = {current:initial}); },
      useState(initial) { const key = index++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key], value => { states[key] = value; }]; },
    },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({data,loading:false,error:"",reload() {},setError() {}}) },
  }).default;
  const render = () => {index=0;refIndex=0;return Component();};
  let tree = render();
  assert.doesNotMatch(renderToStaticMarkup(tree),/Unique change|Overview timeline/);
  elements(tree).find(node => node.props?.id === "lead-overview-tab-timeline").props.onClick();
  tree = render();
  assert.match(renderToStaticMarkup(tree),/Unique change/);
  assert.doesNotMatch(renderToStaticMarkup(tree),/Lead information|aria-label="Lead name"/);
  let focused = "";
  const key = value => elements(render()).find(node => node.props?.role === "tablist").props.onKeyDown({key:value,preventDefault(){},currentTarget:{querySelector: selector => ({focus(){focused=selector;}})}});
  key("Home");
  assert.equal(focused,"#lead-overview-tab-overview");
  assert.match(renderToStaticMarkup(render()),/Lead information/);
  key("ArrowRight");
  assert.match(renderToStaticMarkup(render()),/Unique change/);
  elements(render()).find(node => node.props?.id === "lead-section-note").props.onClick();
  assert.match(renderToStaticMarkup(render()),/Notes views/);
  elements(render()).find(node => node.props?.id === "lead-section-overview").props.onClick();
  assert.match(renderToStaticMarkup(render()),/Lead information/);
  assert.doesNotMatch(renderToStaticMarkup(render()),/Unique change/);
});

test("duplicate actions show only matching owners, with merge enabled only for server-approved bucket destinations", async () => {
  for (const eligible of [false,true]) {
    const data = { ...live, lead, notes: [], activities: [], emails: [], duplicates: [
      { assignee: "Outside counselor", merge_target_id: null },
      ...(eligible ? [{ assignee: "Inside counselor", merge_target_id: "inside-lead" }] : []),
    ] };
    const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
      states: [false,false,"","","","",true,true,"","","overview"],
      overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
    });
    assert.match(html,/View duplicates/);
    assert.match(html,/Outside counselor/);
    assert.doesNotMatch(html,/href="\/leads\/(?:inside|outside)-lead"|Archive lead|>Refresh<|Send email/);
    if (eligible) {
      assert.match(html,/Inside counselor/);
      assert.match(html,/Select for merge/);
    } else {
      assert.match(html,/disabled="" title="Both leads must be within your merge bucket/);
      assert.doesNotMatch(html,/Select for merge|Confirm merge/);
    }
  }
});

test("view-only users can reveal cross-bucket assignee names but cannot merge", async () => {
  const data = { ...live, user: { ...user, permissions: ["leads.view"] }, lead, notes: [], activities: [], emails: [], duplicates: [{ assignee: "Another team counselor", merge_target_id: null }] };
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    states: [false,false,"","","","",false,true,"","","overview"],
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
  });
  assert.match(html,/Another team counselor/);
  assert.match(html,/View duplicates/);
  assert.match(html,/disabled="" title="Both leads/);
  assert.doesNotMatch(html,/Select for merge|Confirm merge/);
});

test("duplicate View reveals owners without a broad lead fetch and merges only the selected approved destination", async () => {
  const states = [false,false,"","","","",false,false,"","","overview"];
  const refs = [], requests = [], navigations = [];
  let index = 0, refIndex = 0;
  const previousConfirm = global.confirm;
  global.confirm = () => true;
  try {
    const data = { ...live, lead, notes: [], activities: [], emails: [], duplicates: [{ assignee: "Bucket counselor", merge_target_id: "approved-destination" }, { assignee: "Outside team", merge_target_id: null }] };
    const Component = load("src\\app\\leads\\[id]\\page.tsx", {
      react: { ...React, useEffect() {},
        useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
        useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
      },
      "next/navigation": { useParams: () => ({ id: lead.id }), useRouter: () => ({ push: value => navigations.push(value) }) },
      "@/lib/crm-data": { ...crm, apiRequest: async (url, options) => { requests.push({ url, ...options }); return { id: "approved-destination" }; } },
      "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, error: "", loading: false, reload: async () => {}, setError() {} }) },
    }).default;
    const render = () => { index = 0; refIndex = 0; return elements(Component()); };
    const button = text => render().find(node => node.type === "button" && (node.props.children === text || (Array.isArray(node.props.children) && node.props.children.includes(text))));
    render().find(node => node.type === "button" && node.props["aria-controls"] === "lead-duplicate-owners").props.onClick();
    assert.equal(states[7],true);
    assert.equal(requests.length,0);
    button("Merge duplicates").props.onClick();
    const choices = render().filter(node => node.type === "button" && node.props.children === "Select for merge");
    assert.equal(choices.length,1);
    choices[0].props.onClick();
    assert.equal(states[8],"approved-destination");
    button("Confirm merge").props.onClick();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests,[{ url: `/api/leads/${lead.id}/merge`, body: { targetId: "approved-destination" } }]);
    assert.deepEqual(navigations,["/leads/approved-destination"]);
  } finally {
    if (previousConfirm === undefined) delete global.confirm; else global.confirm = previousConfirm;
  }
});

test("lead detail enables TeleCMI click-to-call while retaining saved call appointments", async () => {
  const data = { ...live, lead, notes: [], activities: [], emails: [], scheduledCalls: [
    { id: "future-call", user_id: id, scheduled_at: "2099-12-01T10:00:00Z", status: "scheduled" },
    { id: "past-call", user_id: id, scheduled_at: "2020-01-01T10:00:00Z", status: "scheduled" },
    { id: "cancelled-call", user_id: id, scheduled_at: "2098-12-01T10:00:00Z", status: "cancelled" },
  ] };
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
  });
  assert.doesNotMatch(html, /href="tel:/);
  assert.match(html, /class="button lead-call-button"/);
  assert.doesNotMatch(html, /class="button lead-call-button" disabled=""/);
  assert.match(html, /TeleCMI rings your mapped agent first/);
  assert.match(html, /Click to call/);
  assert.match(html, /Schedule a call/);
  assert.match(html, /Next scheduled call/);
  assert.match(html, /1 past due/);
  assert.match(html, /2099/);
  assert.doesNotMatch(html, /2098/);
});

test("TeleCMI counsellor clicks submit only a request ID and block double-clicks without integration permissions", async () => {
  for (const refreshFails of [false, true]) {
    const states = [], requests = [], errors = [];
    let index = 0, release, reloads = 0;
    const counselor = { ...user, profile: { ...profile, role: "counselor" }, permissions: ["leads.view", "leads.edit"] };
    const data = { ...live, user: counselor, lead, notes: [], activities: [], emails: [], scheduledCalls: [] };
    const Component = load("src\\app\\leads\\[id]\\page.tsx", {
      react: { ...React, useEffect() {}, useRef: initial => ({ current: initial }),
        useState(initial) { const key = index++; states[key] = typeof initial === "function" ? initial() : initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
      },
      "@/lib/crm-data": { ...crm, apiRequest: (url, init) => {
        requests.push({ url, ...init });
        return new Promise(resolve => { release = resolve; });
      } },
      "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
        data, loading: false, error: "", setError: value => errors.push(value),
        async reload() { reloads++; if (refreshFails) throw new Error("Refresh failed"); },
      }) },
    }).default;
    const button = elements(Component()).find(node => node.type === "button" && node.props.className === "button lead-call-button");
    assert.equal(button.props.disabled, false);
    button.props.onClick();
    button.props.onClick();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, "POST");
    assert.deepEqual(Object.keys(requests[0].body).sort(), ["action", "requestId"]);
    assert.equal(requests[0].body.action, "telecmi_call");
    assert.match(requests[0].body.requestId, /^[0-9a-f-]{36}$/);
    release({ message: "TeleCMI accepted the call request." });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(reloads, 1);
    assert.equal(states[5], "TeleCMI accepted the call request.");
    if (refreshFails) assert.match(errors.at(-1), /call request was accepted.*before retrying/);
    else assert.equal(errors.at(-1), "");
    assert.equal(requests.length, 1, "refresh failures must not resend a call");
  }
});

test("TeleCMI Calls timeline shows the actual counsellor, mapped agent and provider request", async () => {
  const data = { ...live, lead, notes: [], emails: [], scheduledCalls: [], activities: [{
    id: "telecmi-activity", type: "call", user_id: id, created_at: "2026-11-11T10:00:00Z",
    description: "TeleCMI accepted call request; connection not confirmed",
    meta: { provider: "telecmi", actor_name: "Counsellor One", agent_id: "agent-one", provider_request_id: "provider-one" },
  }] };
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    states: [false, false, "", "", "", "", false, false, "", "", "calls", false, "", "", false, Date.now(), "", "timeline"],
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
  });
  assert.match(html, /Counsellor One/);
  assert.match(html, /TeleCMI agent: agent-one/);
  assert.match(html, /Request: provider-one/);
  assert.match(html, /connection not confirmed/);
});

test("many appointments keep the overview compact and all calls appear sorted in the Calls workspace", async () => {
  const data = { ...live, lead, notes: [], activities: [], emails: [], scheduledCalls: [...manyScheduledCalls].reverse() };
  const options = { overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } } };
  const overview = await renderPage("src\\app\\leads\\[id]\\page.tsx", options);
  assert.equal((overview.match(/class="panel lead-call-summary"/g) ?? []).length,1);
  const summary = overview.match(/<section class="panel lead-call-summary"[\s\S]*?<\/section>/)[0];
  assert.equal((summary.match(/<time /g) ?? []).length,1);
  assert.match(summary,/20 upcoming/);
  assert.match(summary,/10 past due/);
  assert.match(summary,/View all calls \(30\)/);
  assert.match(summary,/dateTime="2099-12-01T10:00:00.000Z"/);
  assert.doesNotMatch(overview,/class="lead-call-row"|class="lead-call-card"/);
  const calls = await renderPage("src\\app\\leads\\[id]\\page.tsx", { ...options, states: [false,false,"","","","",false,false,"","","calls"] });
  assert.equal((calls.match(/class="lead-call-row"/g) ?? []).length,30);
  assert.match(calls,/aria-label="Upcoming calls"/);
  assert.match(calls,/aria-label="Past due calls"/);
  assert.ok(calls.indexOf('dateTime="2099-12-01T10:00:00.000Z"',calls.indexOf('aria-label="Upcoming calls"')) < calls.indexOf('dateTime="2099-12-20T10:00:00.000Z"'));
  assert.ok(calls.indexOf('dateTime="2020-12-30T10:00:00.000Z"') < calls.indexOf('dateTime="2020-12-21T10:00:00.000Z"'));
  assert.match(calls,/role="region" aria-label="Call appointments" tabindex="0"/);
  assert.doesNotMatch(calls,/Compose email|Add a note|<form/);
  const css = readFileSync(path.join(root,"src","app","leads","leads.css"),"utf8");
  assert.match(css,/\.lead-calls-scroll \{[^}]*max-height: 460px;[^}]*overflow-y: auto;/);
});

test("Calls empty and past-due-only states remain available without invented upcoming appointments", async () => {
  for (const readOnly of [false,true]) {
    for (const scheduledCalls of [[],[{ id: "past", user_id: id, scheduled_at: "2020-01-01T10:00:00Z", status: "scheduled" }]]) {
      const data = { ...live, user: readOnly ? { ...user, permissions: ["leads.view"] } : user, lead, notes: [], activities: [], emails: [], scheduledCalls };
      const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
        states: [false,false,"","","","",false,false,"","","calls"],
        overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
      });
      assert.match(html,/aria-current="page"[^>]*>[\s\S]*?Calls/);
      assert.match(html, scheduledCalls.length ? /No upcoming calls/ : /No calls scheduled yet/);
      if (readOnly) assert.doesNotMatch(html,/Schedule a call/);
      assert.doesNotMatch(html,/Compose email|Add a note/);
    }
  }
});

test("View all calls navigates to the Calls workspace and notification dismissal clears the message", () => {
  const states = [false,false,"","","","Call saved",false,false,"","","overview"];
  let index = 0;
  const data = { ...live, lead, notes: [], activities: [], emails: [], scheduledCalls: manyScheduledCalls };
  const Component = load("src\\app\\leads\\[id]\\page.tsx", {
    react: { ...React, useEffect() {}, useRef: initial => ({ current: initial }),
      useState(initial) { const key = index++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key],value => { states[key] = value; }]; },
    },
    "@/lib/crm-data": crm,
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) },
  }).default;
  const nodes = elements(Component());
  nodes.find(node => node.type === "button" && Array.isArray(node.props.children) && node.props.children[0] === "View all calls (").props.onClick();
  assert.equal(states[10],"calls");
  nodes.find(node => node.type === "button" && node.props["aria-label"] === "Dismiss notification").props.onClick();
  assert.equal(states[5],"");
});

test("due indicators update while the page stays open and the clock timer is cleaned up", () => {
  const previousWindow = global.window, originalNow = Date.now;
  const states = [], effects = [];
  let index = 0, tick, cleared = false, now = originalNow();
  Date.now = () => now;
  global.window = {
    setInterval(callback, delay) { assert.equal(delay,30000); tick = callback; return 17; },
    clearInterval(timer) { assert.equal(timer,17); cleared = true; },
  };
  try {
    const data = { ...live, lead, notes: [], activities: [], emails: [], scheduledCalls: [{ id: "due-soon", user_id: id, scheduled_at: new Date(now + 1000).toISOString(), status: "scheduled" }] };
    const Component = load("src\\app\\leads\\[id]\\page.tsx", {
      react: { ...React, useEffect: effect => effects.push(effect), useRef: initial => ({ current: initial }),
        useState(initial) { const key = index++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key],value => { states[key] = value; }]; },
      },
      "@/lib/crm-data": crm,
      "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) },
    }).default;
    const render = () => { index = 0; return renderToStaticMarkup(Component()); };
    assert.match(render(),/1 upcoming/);
    const cleanup = effects[0]();
    now += 30000; tick();
    const after = render();
    assert.match(after,/No upcoming calls/);
    assert.match(after,/1 past due/);
    cleanup();
    assert.equal(cleared,true);
  } finally {
    Date.now = originalNow;
    if (previousWindow === undefined) delete global.window; else global.window = previousWindow;
  }
});

test("schedule dialog exposes required local date, ownership and honest reminder limitations", async () => {
  const data = { ...live, lead, notes: [], activities: [], emails: [] };
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    states: [false, false, "", "", "", "", false, [], "", "", "overview", true, "2099-12-01T10:00", "Server rejected appointment.", false],
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
  });
  assert.match(html, /aria-labelledby="schedule-call-title"/);
  assert.match(html, /type="datetime-local" required/);
  assert.match(html, /Scheduled for you \(Admissions Administrator\)/);
  assert.match(html, /does not place an automatic call or send a reminder/);
  assert.match(html, /role="alert"[^>]*>Server rejected appointment/);
});

test("invalid phone disables dialing and lead viewers cannot call or schedule", async () => {
  for (const readOnly of [false, true]) {
    const data = { ...live, user: readOnly ? { ...user, permissions: ["leads.view"] } : user, lead: { ...lead, phone: "invalid-phone" }, notes: [], activities: [], emails: [] };
    const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
      overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
    });

    test("scheduling validates before posting, prevents duplicate submits and preserves errors for retry", async () => {
      for (const failure of [false, true]) {
        const states = [false, false, "", "", "", "", false, [], "", "", "overview", false, "", "", false];
        const refs = [], requests = [];
        let index = 0, refIndex = 0, reloads = 0, finishRequest;
        const data = { ...live, lead, notes: [], activities: [], emails: [] };
        const Component = load("src\\app\\leads\\[id]\\page.tsx", {
          react: { ...React, useEffect() {},
            useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
            useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
          },
          "@/lib/crm-data": { ...crm, apiRequest: async (url, options) => {
            requests.push({ url, ...options });
            await new Promise(resolve => { finishRequest = resolve; });
            if (failure) throw new Error("Database unavailable. Retry later.");
          } },
          "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, error: "", loading: false, reload: async () => { reloads++; }, setError() {} }) },
        }).default;
        const render = () => { index = 0; refIndex = 0; return elements(Component()); };
        render().find(node => node.type === "button" && node.props.children?.includes("Schedule a call")).props.onClick();
        assert.equal(states[11], true);
        const submit = () => render().find(node => node.type === "dialog").props.children.props.onSubmit({ preventDefault() {} });
        submit();
        assert.equal(requests.length, 0);
        assert.match(states[13], /future date/);
        const local = "2099-12-01T10:00";
        render().find(node => node.type === "input" && node.props.type === "datetime-local" && node.props.required).props.onChange({ target: { value: local } });
        submit(); submit();
        assert.equal(requests.length, 1);
        assert.equal(states[14], true);
        assert.deepEqual(requests[0].body, { action: "schedule_call", scheduledAt: new Date(local).toISOString() });
        finishRequest();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(states[14], false);
        assert.equal(states[11], failure);
        assert.equal(reloads, failure ? 0 : 1);
        if (failure) { assert.match(states[13], /Database unavailable/); assert.equal(states[12], local); }
        else { assert.match(states[5], /Call scheduled for/); assert.equal(states[12], ""); }
      }
    });
    assert.doesNotMatch(html, /href="tel:/);
    if (readOnly) assert.doesNotMatch(html, /Click to call|Schedule a call/);
    else assert.match(html, /disabled="" title="Add a valid phone number/);
  }
});

test("preloaded lead timestamp columns hydrate consistently before switching to local time", () => {
  const states = [], refs = [];
  let stateIndex = 0, refIndex = 0, hydrate;
  const value = "2026-10-22T23:42:20Z";
  const options = { dateStyle: "medium", timeStyle: "short" };
  const utc = new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" });
  const local = new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "Asia/Kolkata" });
  const data = { ...live, columns: ["createdAt", "name"], leads: [{ ...lead, createdAt: value }] };
  const Component = load("src\\components\\leads-workspace.tsx", {
    react: {
      ...React, useMemo: factory => factory(), useLayoutEffect() {},
      useEffect(effect, dependencies) { if (dependencies.length === 0) hydrate = effect; },
      useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
      useState(initial) { const key = stateIndex++; if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial; return [states[key], value => { states[key] = typeof value === "function" ? value(states[key]) : value; }]; },
    },
    "@/components/lead-filter-state": { useLeadFilterState: () => null, useLeadNavigation: () => null },
    "@/lib/crm-data": { ...crm, formatDateTime: (value, formatter = local) => value ? formatter.format(new Date(value)) : "" },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) },
  }).default;
  const render = () => { stateIndex = 0; refIndex = 0; return elements(Component()); };
  assert.ok(render().some(node => node.type === "td" && node.props.title === utc.format(new Date(value))));
  hydrate();
  assert.ok(render().some(node => node.type === "td" && node.props.title === local.format(new Date(value))));
});

test("leads table formats timestamp columns as readable dates and times, including the linked first column", async () => {
  const timestamp = "2026-10-22T12:42:20.169251+00:00";
  const formatDateTime = value => value ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "";
  for (const columns of [["name", "createdAt", "modifiedAt", "lastVisitAt"], ["createdAt", "modifiedAt", "name", "lastVisitAt"]]) {
    const data = { ...live, columns, leads: [{ ...lead, createdAt: timestamp, modifiedAt: timestamp, lastVisitAt: undefined }] };
    const html = await renderPage("src\\app\\leads\\page.tsx", {
      overrides: {
        "@/lib/crm-data": { ...crm, formatDateTime },
        "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) },
      },
    });
    assert.ok(html.includes(formatDateTime(timestamp)));
    assert.doesNotMatch(html, /2026-10-22T12:42:20|169251|\+00:00/);
    assert.match(html, /<td title="—">—<\/td>/);
    if (columns[0] === "createdAt") assert.ok(html.includes(`href="/leads/${lead.id}">${formatDateTime(timestamp)}</a>`));
  }
});

test("lead email composer displays the connected sender alongside existing email history", async () => {
  const data = { ...live, user: { ...user, email: "counselor@gmail.com" }, lead, notes: [], activities: [], mailbox: { email: "counselor@gmail.com" }, emails: [{ id: "email-1", subject: "Course details", body: "Your course information", from_email: "counselor@gmail.com", to_email: lead.email, status: "sent", direction: "outbound", created_at: lead.createdAt }] };
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    states: [false, false, "", "", "", "", false, [], "", "", "email"],
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
  });
  assert.match(html, /counselor@gmail.com/);
  for (const label of ["Email timeline", "Messages sent to this lead and replies from them", "Sync Gmail to check for new replies.", "Accepted by provider", "Your course information"]) assert.ok(html.includes(label), label);
  assert.match(html, /Your Google Workspace mailbox is connected/);
  assert.doesNotMatch(html, /Overview timeline|Notes timeline|Sent through your configured SMTP/);
});

test("accepted email releases the composer before timeline refresh and preserves success if refresh fails", async () => {
  const updates = [], states = [false, false, "", "Message", "Subject", "", false, false, "", "", "email"];
  let stateIndex = 0, rejectRefresh, sent = 0, error = "";
  const Composer = () => null;
  const Component = load("src\\app\\leads\\[id]\\page.tsx", {
    react: { ...hookStates([]), useState(initial) {
      const key = stateIndex++;
      return [key < states.length ? states[key] : typeof initial === "function" ? initial() : initial, value => updates.push({ key, value })];
    } },
    "@/components/lead-email-composer": { LeadEmailComposer: Composer },
    "@/lib/crm-data": { ...crm, apiRequest: async () => { sent++; return { ok: true }; } },
    "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({
      data: { ...live, lead, notes: [], activities: [], emails: [], mailbox: { email: user.email } },
      loading: false, error: "", setError: value => { error = value; },
      reload: () => new Promise((resolve, reject) => { rejectRefresh = reject; }),
    }) },
  }).default;
  const composer = elements(Component()).find(node => node.type === Composer);
  let finished = false;
  const send = composer.props.onSend(true).then(() => { finished = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent, 1);
  assert.equal(finished, true, "provider acceptance, not timeline reload, completes Send");
  assert.ok(updates.some(update => update.key === 5 && update.value.includes("Gmail accepted")));
  rejectRefresh(new Error("Database unavailable"));
  await send;
  await new Promise(resolve => setImmediate(resolve));
  assert.match(error, /Email sent.*Do not resend.*Database unavailable/);
});

test("lead email composer shows login address and blocks unconnected or mismatched mailboxes", async () => {
  for (const mailbox of [null, { email: "other-counselor@dmhca.in" }]) {
    const data = { ...live, user: { ...user, email: "guneswari@dmhca.in" }, lead, notes: [], activities: [], emails: [], mailbox };
    const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
      states: [false, false, "", "Hello", "Course details", "", false, [], "", "", "email"],
      overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
    });
    assert.match(html, /<span>From<\/span><span>guneswari@dmhca.in<\/span>/);
    assert.match(html, /CRM sign-in alone does not grant mailbox access/);
    assert.match(html, /class="gmail-send-button" disabled=""/);
    assert.match(html, mailbox ? /does not match your login/ : /Connect Gmail using guneswari@dmhca.in/);
  }
});
test("lead viewers see owner labels, not editable fields or compose actions", async () => {
  const data = { ...live, user: { ...user, permissions: ["leads.view"] }, lead, notes: [], activities: [], emails: [], mailbox: null };
  const html = await renderPage("src\\app\\leads\\[id]\\page.tsx", {
    overrides: { "@/lib/live-leads-client": { ...liveMock, useLiveLeadData: () => ({ data, loading: false, error: "", reload() {}, setError() {} }) } },
  });

  test("inline text editing saves on blur, validates input, retains failures and retries", async () => {
    const states = [], refs = [];
    let index = 0, refIndex = 0, fail = false;
    const saved = [];
    const { LeadInlineField } = load("src\\components\\lead-inline-field.tsx", {
      react: { ...React, useEffect() {},
        useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); },
        useState(initial) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], value => { states[key] = value; }]; },
      },
    });
    const render = () => { index = 0; refIndex = 0; return elements(LeadInlineField({ label: "Email", value: "old@example.com", type: "email", onSave: async value => { saved.push(value); if (fail) throw new Error("Database offline"); } })); };
    const input = () => render().find(node => node.type === "input");
    const settle = () => new Promise(resolve => setImmediate(resolve));
    input().props.onChange({ target: { value: "new@example.com" } });
    assert.equal(saved.length, 0);
    input().props.onBlur({ currentTarget: { reportValidity: () => false, validationMessage: "Invalid email" } });
    assert.equal(saved.length, 0);
    assert.ok(render().some(node => node.props?.role === "alert"));
    fail = true;
    input().props.onBlur({ currentTarget: { reportValidity: () => true } });
    await settle();
    assert.equal(input().props.value, "new@example.com");
    assert.ok(render().some(node => node.props?.role === "alert"));
    fail = false;
    render().find(node => node.type === "button" && node.props.children === "Retry").props.onClick();
    await settle();
    assert.deepEqual(saved, ["new@example.com", "new@example.com"]);
    assert.ok(render().some(node => node.props?.role === "status" && node.props.children === "Saved"));
    input().props.onChange({ target: { value: "discard@example.com" } });
    input().props.onKeyDown({ key: "Escape" });
    assert.equal(input().props.value, "old@example.com");
  });

  test("inline dropdowns save immediately on selection", async () => {
    let selected;
    const refs = [];
    let refIndex = 0;
    const { LeadInlineField } = load("src\\components\\lead-inline-field.tsx", {
      react: { ...hookStates([]), useRef(initial) { const key = refIndex++; return refs[key] ?? (refs[key] = { current: initial }); } },
    });
    const nodes = elements(LeadInlineField({ label: "Stage", value: "new", options: [{ value: "new", label: "New" }, { value: "warm", label: "Warm" }], onSave: async value => { selected = value; } }));
    nodes.find(node => node.props?.ariaLabel === "Stage").props.onChange("warm");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(selected, "warm");
  });
  assert.match(html, /Read only/);
  assert.match(html, /Admissions Administrator/);
  const content = html.slice(html.indexOf('<main id="workspace-content"'));
  assert.doesNotMatch(content, /<input|Autosave enabled|Edit lead|Save lead/);
});

test("ordinary admins can view device history but cannot see revocation controls", async () => {
  const admin = { ...user, profile: { ...profile, role: "admin" } };
  const adminServer = { requireUser: async () => ({ user: admin, supabase: { from: () => query([session]) } }) };
  const html = await renderPage("src\\app\\admin\\login-activity\\page.tsx", { shellUser: admin, overrides: { "@/lib/server/auth": adminServer } });
  assert.match(html, /Windows computer/);
  assert.doesNotMatch(html, /Sign out device|<th>Actions/);
});

test("dashboard does not display or query device sessions", async () => {
  for (const role of ["admin", "super_admin"]) {
    const dashboardUser = { ...user, profile: { ...profile, role } };
    const html = await renderPage("src\\app\\page.tsx", {
      shellUser: dashboardUser,
      overrides: { "@/lib/server/auth": { requireUser: async () => ({
        user: dashboardUser,
        supabase: { from() { assert.fail("Dashboard must not query device sessions"); } },
      }) } },
    });
    assert.doesNotMatch(html, /Active devices and last used|View active devices|No active device sessions|Windows computer/);
    assert.match(html, /Leads by course/);
  }
});

test("signed-out and expired sessions disappear from Login activity and active count", async () => {
  const rows = [
    session,
    { ...session, session_id: "ended", email: "signed-out@example.com", signed_out_at: "2026-10-21T10:00:00Z" },
    { ...session, session_id: "expired", email: "expired@example.com", expires_at: "2020-01-01T00:00:00Z" },
  ];
  const activeServer = { requireUser: async () => ({ user, supabase: { from: () => query(rows) } }) };
  const html = await renderPage("src\\app\\admin\\login-activity\\page.tsx", { overrides: { "@/lib/server/auth": activeServer } });
  assert.match(html, /admin@example.com/);
  assert.doesNotMatch(html, /signed-out@example.com|expired@example.com/);
  assert.match(html, /1 active sessions/);
  assert.match(html, /India Standard Time \(IST, UTC\+05:30\)/);
  assert.match(html, /21 Oct 2026, 2:30:00 pm IST/);
  assert.match(html, /21 Oct 2026, 3:00:00 pm IST/);
  assert.match(html, /dateTime="2026-10-21T09:00:00Z"/i);
});
