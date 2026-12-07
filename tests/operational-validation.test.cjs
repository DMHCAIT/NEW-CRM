const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const source = readFileSync(join(__dirname, "..", "src", "lib", "server", "operational-validation.ts"), "utf8");
const billing = {};
vm.runInNewContext(ts.transpileModule(readFileSync(join(__dirname, "..", "src", "lib", "billing.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
}).outputText, { exports: billing, require });
const api = {};
vm.runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
}).outputText, { exports: api, require: name => name === "@/lib/billing" ? billing : require(name), Date, Number });
const invoice = {
  lead_id: "8c5b3271-8bdc-4ccc-9d40-8c741505bb98", description: "Consultation",
  quantity: "2", unit_price: "100.25", tax_amount: "10", discount_percent: "0", due_date: "2026-11-01",
};

test("invoice validates actual amounts, dates and mandatory discount reason", () => {
  const valid = api.invoiceInput.parse(invoice);
  assert.equal(api.invoiceTotals(valid).total, 210.5);
  assert.equal(api.invoiceInput.safeParse({ ...invoice, discount_percent: 101, discount_reason: "too much" }).success, false);
  assert.equal(api.invoiceInput.safeParse({ ...invoice, discount_percent: 10 }).success, false);
  assert.equal(api.invoiceInput.safeParse({ ...invoice, quantity: -1 }).success, false);
  assert.equal(api.invoiceInput.safeParse({ ...invoice, unit_price: "Infinity" }).success, false);
  assert.equal(api.invoiceInput.safeParse({ ...invoice, unit_price: "10.001" }).success, false);
  assert.equal(api.invoiceInput.safeParse({ ...invoice, quantity: "1.001" }).success, false);
  assert.equal(api.invoiceInput.safeParse({ ...invoice, quantity: 10000, unit_price: 99999999 }).success, false);
  assert.equal(api.invoiceInput.safeParse({ ...invoice, due_date: "2026-02-31" }).success, false);
  const discounted = api.invoiceInput.parse({ ...invoice, discount_percent: 10, discount_reason: "Approved promotion" });
  assert.equal(api.invoiceTotals(discounted).total, 190.45);
  assert.equal(api.invoiceInput.safeParse({ ...invoice, payment_type: "installments", course_total: 100 }).success, false);
  assert.equal(api.invoiceInput.safeParse({ ...invoice, payment_type: "invalid" }).success, false);
  assert.equal(api.invoiceInput.safeParse({ ...invoice, payment_type: "emi", discount_reason: "not a discount" }).success, false);
});

test("multi-course invoices require distinct valid course IDs", () => {
  const first = "8c5b3271-8bdc-4ccc-9d40-8c741505bb98";
  const second = "8c5b3271-8bdc-4ccc-9d40-8c741505bb99";
  const combined = { ...invoice, course_ids: [first, second], company_code: "DMHCA", billing_address: "Address" };
  assert.equal(api.invoiceInput.safeParse(combined).success, true);
  assert.equal(api.invoiceInput.safeParse({ ...combined, course_ids: [first, first] }).success, false);
  assert.equal(api.invoiceInput.safeParse({ ...combined, course_ids: [first] }).success, false);
  assert.equal(api.invoiceInput.safeParse({ ...combined, course_ids: [first, "invalid"] }).success, false);
});

test("meeting requires a real supported provider and a future time", () => {
  const meeting = { title: "Consultation", duration_min: "30", provider: "internal", attendee_ids: ["8c5b3271-8bdc-4ccc-9d40-8c741505bb98"], start_at: new Date(Date.now() + 3600000).toISOString() };
  assert.equal(api.meetingInput.safeParse(meeting).success, true);
  assert.equal(api.meetingInput.safeParse({ ...meeting, lead_id: "8c5b3271-8bdc-4ccc-9d40-8c741505bb98" }).success, false);
  assert.equal(api.meetingInput.safeParse({ ...meeting, provider: "zoom", duration_min: 40 }).success, true);
  assert.equal(api.meetingInput.safeParse({ ...meeting, provider: "zoom", duration_min: 41 }).success, false);
  for (const change of [{ provider: "demo" }, { duration_min: 0 }, { duration_min: 600 }, { start_at: "2020-01-01T00:00:00Z" }]) {
    assert.equal(api.meetingInput.safeParse({ ...meeting, ...change }).success, false);
  }
});

test("oversized meeting attendee arrays are rejected without validating every element", () => {
  const meeting = { title: "Consultation", duration_min: 30, provider: "internal", start_at: new Date(Date.now() + 3600000).toISOString() };
  const result = api.meetingInput.safeParse({ ...meeting, attendee_ids: Array(100000).fill("invalid") });
  assert.equal(result.success, false);
  assert.equal(result.error.issues.length, 1);
  assert.equal(result.error.issues[0].code, "too_big");
  assert.equal(result.error.issues[0].maximum, 200);
});

test("automation rejects unimplemented triggers and actions", () => {
  const rule = { name: "Reminder", trigger: "manual", action: "notify_me", days: 1, is_active: false };
  assert.equal(api.automationInput.safeParse(rule).success, true);
  for (const change of [{ trigger: "lead_created" }, { action: "send_email" }, { action: "round_robin" }, { days: -1 }]) {
    assert.equal(api.automationInput.safeParse({ ...rule, ...change }).success, false);
  }
});
