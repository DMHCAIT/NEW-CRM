const { test } = require("node:test");
const assert = require("node:assert/strict");
const { migrationBody, pendingMigrations, databaseOptions, missingSchemaColumns } = require("../scripts/database.cjs");
const { PGlite } = require("@electric-sql/pglite");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { readFileSync } = require("node:fs");

test("migration wrapper removes only outer transactions and preserves function bodies", () => {
  const body = "create function example() returns void language plpgsql as $$ begin return; end; $$;";
  assert.equal(migrationBody(`begin;\n${body}\ncommit;\n`), body);
  assert.equal(migrationBody(body), body);
});

test("migration planning skips recorded files and rejects modified or out-of-order history", () => {
  const files = [{ filename: "001.sql", sha256: "a" }, { filename: "002.sql", sha256: "b" }];
  assert.equal(pendingMigrations(files, []).length, 2);
  assert.deepEqual(pendingMigrations(files, [{ filename: "001.sql", sha256: "a" }]), [files[1]]);
  assert.deepEqual(pendingMigrations(files, files), []);
  assert.throws(() => pendingMigrations(files, [{ filename: "001.sql", sha256: "changed" }]), /differs/);
  assert.throws(() => pendingMigrations(files, [{ filename: "missing.sql", sha256: "a" }]), /differs/);
  assert.throws(() => pendingMigrations(files, [{ filename: "002.sql", sha256: "b" }]), /out of order/);
});

test("database connections require verified TLS except explicitly disabled loopback servers", () => {
  const options = databaseOptions({
    DATABASE_URL: "postgresql://test:password@db.example.com:5432/postgres?sslmode=disable",
  });
  assert.equal(options.ssl.rejectUnauthorized, true);
  assert.ok(options.ssl.ca.includes("BEGIN CERTIFICATE"));
  assert.equal(new URL(options.connectionString).searchParams.has("sslmode"), false);
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    assert.equal(databaseOptions({ DATABASE_URL: `postgresql://test:password@${host}:5432/postgres`, DATABASE_SSL_MODE: "disable" }).ssl, false);
  }
  assert.throws(() => databaseOptions({ DATABASE_URL: "postgresql://test:password@db.example.com/postgres", DATABASE_SSL_MODE: "disable" }), /only for a local loopback/);
  assert.throws(() => databaseOptions({ DATABASE_URL: "postgresql://localhost/postgres?host=db.example.com", DATABASE_SSL_MODE: "disable" }), /not in query parameters/);
  assert.throws(() => databaseOptions({ DATABASE_URL: "not-a-url" }), /valid PostgreSQL URL/);
  assert.throws(() => databaseOptions({}), /live server environment/);
  assert.throws(() => databaseOptions({ DATABASE_URL: "postgresql://localhost/postgres", DATABASE_CA_CERT_PATH: "missing-test-certificate.crt" }), /CA certificate could not be read/);
});

test("live migrations do not load a developer's local database configuration", () => {
  const env = { ...process.env };
  delete env.DATABASE_URL;
  const result = spawnSync(process.execPath, [path.join(__dirname, "..", "scripts", "database.cjs"), "check", "--live"], { env, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /DATABASE_URL is required/);
  assert.doesNotMatch(result.stdout, /Database connection:/);
});

test("schema inspection detects billing and mailbox columns missing from an older database", async t => {
  const db = new PGlite({ extensions: { pg_trgm: require("@electric-sql/pglite/contrib/pg_trgm").pg_trgm } });
  t.after(() => db.close());
  await db.exec("create table public.leads(id uuid); create table public.gmail_connections(user_id uuid);");
  let missing = await missingSchemaColumns(db);
  assert.ok(missing.includes("leads.billing_address"));
  assert.ok(missing.includes("gmail_connections.auth_mode"));
  await db.exec("alter table public.leads add column billing_address text; alter table public.gmail_connections add column auth_mode text;");
  missing = await missingSchemaColumns(db);
  assert.ok(!missing.includes("leads.billing_address"));
  assert.ok(!missing.includes("gmail_connections.auth_mode"));
  assert.ok(missing.includes("invoices.course_id"), "a partial schema update must not pass readiness checks");
  for (const column of ["invoice_date", "scheduled_for", "plan_request_id", "delivery_error", "delivery_attempted_at"])
    assert.ok(missing.includes(`invoices.${column}`), "the installment editor must not deploy against an older billing schema");
});

test("invoice numbering preserves existing invoices and assigns sequential numbers on insert", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create table public.invoices (id integer primary key, invoice_no text not null unique);
    insert into public.invoices values (1, 'INV-20261210-98F331965443'), (2, 'NDMHC/26-27/59');
  `);
  const migration = readFileSync(path.join(__dirname, "..", "supabase", "migrations", "202612100001_invoice_number_sequence.sql"), "utf8");
  await db.exec(migration);
  await db.exec("insert into public.invoices values (3, 'generated-elsewhere'), (4, 'generated-elsewhere');");
  const { rows } = await db.query("select id, invoice_no from public.invoices order by id");
  assert.deepEqual(rows.map(row => row.invoice_no), [
    "INV-20261210-98F331965443", "NDMHC/26-27/59", "NDMHC/26-27/60", "NDMHC/26-27/61",
  ]);
  await db.exec("begin; insert into public.invoices values (5, 'temporary'); rollback;");
  await db.exec("insert into public.invoices values (6, 'next');");
  assert.equal((await db.query("select invoice_no from public.invoices where id = 6")).rows[0].invoice_no, "NDMHC/26-27/62");
});

test("invoice numbering resumes after a higher existing number in the same series", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create table public.invoices (id integer primary key, invoice_no text not null unique);
    insert into public.invoices values (1, 'NDMHC/26-27/73'), (2, 'NDMHC/25-26/999');
  `);
  const migration = readFileSync(path.join(__dirname, "..", "supabase", "migrations", "202612100001_invoice_number_sequence.sql"), "utf8");
  await db.exec(migration);
  assert.equal((await db.query("insert into public.invoices values (3, 'unused') returning invoice_no")).rows[0].invoice_no, "NDMHC/26-27/74");
});
