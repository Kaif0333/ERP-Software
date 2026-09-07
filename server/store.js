/* ══════════════════════════════════════════════════════════════
   store.js — the data layer.

   One asynchronous API over two drivers:

     sqlite    node:sqlite, no install, no server. Used for the local
               demonstration and for the test suite.
     postgres  node-postgres with a connection pool, WAL durability and
               real concurrency. Used in deployment.

   Queries are written once with `?` placeholders and translated for
   PostgreSQL, so there is a single set of application SQL. Only the
   schema differs by dialect, and that lives in migrations below.

   Two guarantees are enforced by the database rather than by code:
     · audit_log is append-only — UPDATE and DELETE are refused
     · (egs_id, icv) is unique — a ZATCA invoice counter can never be
       reused or reset within an e-invoicing unit
   ══════════════════════════════════════════════════════════════ */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DRIVER = (process.env.DB_DRIVER || 'sqlite').toLowerCase();
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SQLITE_FILE = path.join(DATA_DIR, 'ritco.db');

/* ─────────────────────────── dialect DDL ─────────────────────────── */

const COMMON_TABLES = dialect => {
  const PK = dialect === 'pg' ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY';
  const NUM = dialect === 'pg' ? 'NUMERIC(18,2)' : 'REAL';
  const INT = 'INTEGER';
  return `
CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, name_ar TEXT, city TEXT,
  ownership ${NUM} NOT NULL DEFAULT 1, cr TEXT, vat TEXT);

CREATE TABLE IF NOT EXISTS users (
  id ${PK}, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, name_ar TEXT,
  role TEXT NOT NULL, pw_hash TEXT NOT NULL, pw_salt TEXT NOT NULL,
  entity_id TEXT REFERENCES entities(id), title TEXT,
  failed_logins ${INT} NOT NULL DEFAULT 0, locked_until TEXT);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id ${INT} NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, ip TEXT);

CREATE TABLE IF NOT EXISTS egs_units (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, entity_id TEXT REFERENCES entities(id),
  kind TEXT, icv ${INT} NOT NULL DEFAULT 0, pih TEXT NOT NULL,
  csid_serial TEXT, csid_expiry TEXT);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, name_ar TEXT, cr TEXT, vat TEXT,
  address TEXT, credit_limit ${NUM} DEFAULT 0, terms TEXT,
  entity_id TEXT REFERENCES entities(id), on_hold ${INT} DEFAULT 0);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY, number TEXT NOT NULL, doc_type TEXT NOT NULL,
  entity_id TEXT REFERENCES entities(id), customer_id TEXT REFERENCES customers(id),
  egs_id TEXT REFERENCES egs_units(id),
  issue_date TEXT, supply_date TEXT, due_date TEXT, currency TEXT DEFAULT 'SAR',
  vat_rate ${NUM} NOT NULL DEFAULT 15,
  net ${NUM} NOT NULL DEFAULT 0, vat ${NUM} NOT NULL DEFAULT 0, total ${NUM} NOT NULL DEFAULT 0,
  uuid TEXT, icv ${INT}, pih TEXT, inv_hash TEXT,
  status TEXT NOT NULL DEFAULT 'draft', cleared_at TEXT,
  created_by ${INT} REFERENCES users(id), created_at TEXT);

CREATE TABLE IF NOT EXISTS invoice_lines (
  id ${PK}, invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  line_no ${INT}, description TEXT, description_ar TEXT,
  qty ${NUM}, uom TEXT, unit_price ${NUM}, net ${NUM}, vat ${NUM}, total ${NUM});

CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, name_ar TEXT, dept TEXT,
  saudi ${INT} NOT NULL DEFAULT 0, id_number TEXT,
  basic ${NUM} NOT NULL, housing ${NUM}, transport ${NUM}, other ${NUM} DEFAULT 0,
  loan ${NUM} DEFAULT 0, iban TEXT, bank TEXT, join_date TEXT,
  entity_id TEXT REFERENCES entities(id), status TEXT DEFAULT 'active');

CREATE TABLE IF NOT EXISTS payroll_runs (
  id TEXT PRIMARY KEY, period TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft',
  gross ${NUM}, gosi_ee ${NUM}, gosi_er ${NUM}, net ${NUM}, cost ${NUM}, headcount ${INT},
  sif_name TEXT, run_by ${INT} REFERENCES users(id), run_at TEXT);

CREATE TABLE IF NOT EXISTS payslips (
  id ${PK}, run_id TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
  employee_id TEXT REFERENCES employees(id),
  gross ${NUM}, gosi_ee ${NUM}, gosi_er ${NUM}, deductions ${NUM}, net ${NUM}, cost ${NUM});

CREATE TABLE IF NOT EXISTS gl_accounts (
  code TEXT PRIMARY KEY, name TEXT NOT NULL, name_ar TEXT, type TEXT NOT NULL, normal TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS journals (
  id TEXT PRIMARY KEY, ref TEXT NOT NULL, period TEXT, memo TEXT,
  source TEXT, posted_at TEXT, posted_by ${INT} REFERENCES users(id));

CREATE TABLE IF NOT EXISTS journal_lines (
  id ${PK}, journal_id TEXT NOT NULL REFERENCES journals(id) ON DELETE CASCADE,
  account TEXT NOT NULL REFERENCES gl_accounts(code),
  entity_id TEXT REFERENCES entities(id),
  debit ${NUM} NOT NULL DEFAULT 0, credit ${NUM} NOT NULL DEFAULT 0, memo TEXT);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY, doc_type TEXT NOT NULL, title TEXT, amount ${NUM},
  state TEXT NOT NULL, entity_id TEXT REFERENCES entities(id), cost_centre TEXT,
  customer_id TEXT REFERENCES customers(id),
  created_by ${INT} REFERENCES users(id), approved_by ${INT} REFERENCES users(id),
  created_at TEXT, meta TEXT);

CREATE TABLE IF NOT EXISTS budgets (
  id ${PK}, cost_centre TEXT NOT NULL, period TEXT NOT NULL,
  budget ${NUM} NOT NULL, committed ${NUM} NOT NULL DEFAULT 0, actual ${NUM} NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS audit_log (
  id ${PK}, ts TEXT NOT NULL, user_id ${INT}, username TEXT, ip TEXT,
  module TEXT, action TEXT, ref TEXT, before_val TEXT, after_val TEXT);

CREATE TABLE IF NOT EXISTS screens (
  id TEXT PRIMARY KEY, mod TEXT, ord ${INT}, spec TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS periods (
  id ${PK}, entity_id TEXT NOT NULL, period TEXT NOT NULL, status TEXT NOT NULL,
  closed_by ${INT}, closed_at TEXT);

CREATE TABLE IF NOT EXISTS dunning_runs (
  id ${PK}, period TEXT NOT NULL, letters ${INT} NOT NULL, customers ${INT} NOT NULL,
  amount ${NUM} NOT NULL, holds ${INT} NOT NULL, legal ${INT} NOT NULL,
  run_by ${INT}, run_at TEXT);

CREATE TABLE IF NOT EXISTS stock_counts (
  id ${PK}, period TEXT NOT NULL, lines_counted ${INT} NOT NULL, lines_variance ${INT} NOT NULL,
  variance ${NUM} NOT NULL, posted_by ${INT}, posted_at TEXT);

CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);

CREATE INDEX IF NOT EXISTS ix_audit_ts ON audit_log(id DESC);
CREATE INDEX IF NOT EXISTS ix_lines_inv ON invoice_lines(invoice_id);
CREATE INDEX IF NOT EXISTS ix_jl_journal ON journal_lines(journal_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_invoice_chain ON invoices(egs_id, icv);
`;
};

const SQLITE_GUARDS = `
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
`;

const PG_GUARDS = `
CREATE OR REPLACE FUNCTION audit_immutable() RETURNS trigger AS $fn$
BEGIN RAISE EXCEPTION 'audit_log is append-only'; END;
$fn$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS audit_no_update ON audit_log;
DROP TRIGGER IF EXISTS audit_no_delete ON audit_log;
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_immutable();
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_immutable();
`;

/* ─────────────────────────── drivers ─────────────────────────── */

/** Translate `?` placeholders to $1..$n for PostgreSQL. */
function toPg(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => '$' + (++i));
}

function sqliteDriver() {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(SQLITE_FILE);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  return {
    name: 'sqlite',
    location: SQLITE_FILE,
    async exec(sql) { db.exec(sql); },
    async query(sql, params = []) { return db.prepare(sql).all(...params); },
    async get(sql, params = []) { return db.prepare(sql).get(...params) || null; },
    async run(sql, params = []) { return db.prepare(sql).run(...params); },
    async tx(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const r = await fn(this); db.exec('COMMIT'); return r; }
      catch (e) { try { db.exec('ROLLBACK'); } catch { } throw e; }
    },
    async close() { try { db.close(); } catch { } },
  };
}

function postgresDriver() {
  const { Pool } = require('pg');
  /* Managed providers inject the connection under different names, and every
     one of them refuses a plaintext connection. Anything that is not
     localhost therefore gets TLS unless PGSSL is explicitly turned off. */
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL ||
    process.env.POSTGRES_URL_NON_POOLING || '';
  const host = process.env.PGHOST || '';
  const isLocal = /^(localhost|127\.0\.0\.1|::1|db)$/.test(host) ||
    /@(localhost|127\.0\.0\.1|\[::1\]|db)[:/]/.test(url);
  const wantSsl = process.env.PGSSL === 'require' ||
    (process.env.PGSSL !== 'disable' && (url ? !isLocal : !isLocal && !!host));

  const pool = new Pool({
    connectionString: url || undefined,
    host: url ? undefined : (host || undefined),
    port: url ? undefined : Number(process.env.PGPORT || 5432),
    user: url ? undefined : process.env.PGUSER,
    password: url ? undefined : process.env.PGPASSWORD,
    database: url ? undefined : process.env.PGDATABASE,
    ssl: wantSsl ? { rejectUnauthorized: false } : false,
    /* a serverless instance handles one request at a time, so a wide pool
       only burns the provider's connection allowance */
    max: Number(process.env.PG_POOL_MAX || (process.env.VERCEL ? 1 : 10)),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 8_000,
  });
  const wrap = client => ({
    name: 'postgres',
    async exec(sql) { await client.query(sql); },
    async query(sql, params = []) { return (await client.query(toPg(sql), params)).rows; },
    async get(sql, params = []) { return (await client.query(toPg(sql), params)).rows[0] || null; },
    async run(sql, params = []) { const r = await client.query(toPg(sql), params); return { changes: r.rowCount }; },
    async tx(fn) { return fn(this); },     /* already inside one */
  });
  return {
    name: 'postgres',
    location: (function () {
      if (!url) return (process.env.PGHOST || 'localhost') + '/' + (process.env.PGDATABASE || 'ritco');
      try { const u = new URL(url); return u.hostname + u.pathname; } catch (e) { return 'postgres'; }
    })(),
    async exec(sql) { await pool.query(sql); },
    async query(sql, params = []) { return (await pool.query(toPg(sql), params)).rows; },
    async get(sql, params = []) { return (await pool.query(toPg(sql), params)).rows[0] || null; },
    async run(sql, params = []) { const r = await pool.query(toPg(sql), params); return { changes: r.rowCount }; },
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await fn(wrap(client));
        await client.query('COMMIT');
        return r;
      } catch (e) {
        try { await client.query('ROLLBACK'); } catch { }
        throw e;
      } finally { client.release(); }
    },
    async close() { await pool.end(); },
  };
}

const store = DRIVER === 'postgres' ? postgresDriver() : sqliteDriver();

/* ─────────────────────────── helpers ─────────────────────────── */

const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const newSalt = () => crypto.randomBytes(16).toString('hex');
const nextPih = (prev, icv) => crypto.createHash('sha256').update(String(prev) + ':' + icv).digest('base64');

/** Numeric columns come back as strings from PostgreSQL NUMERIC. */
function num(v) { return v === null || v === undefined ? v : Number(v); }
function numify(row, keys) {
  if (!row) return row;
  keys.forEach(k => { if (row[k] !== undefined) row[k] = num(row[k]); });
  return row;
}

/* ─────────────────────────── migrate + seed ─────────────────────────── */

async function migrate() {
  const dialect = store.name === 'postgres' ? 'pg' : 'sqlite';
  await store.exec(COMMON_TABLES(dialect));
  await store.exec(dialect === 'pg' ? PG_GUARDS : SQLITE_GUARDS);
  await store.run('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v',
    ['schema_version', '1']);
}

async function isSeeded() {
  const r = await store.get('SELECT v FROM meta WHERE k = ?', ['seeded']);
  return !!r;
}

const USERS = [
  ['falotaibi', 'Faisal Al-Otaibi', 'فيصل العتيبي', 'controller', 'E01', 'Group Financial Controller'],
  ['nalharbi', 'Nasser Al-Harbi', 'ناصر الحربي', 'buyer', 'E01', 'Procurement Officer'],
  ['salqahtani', 'Sara Al-Qahtani', 'سارة القحطاني', 'sales', 'E02', 'Sales Manager'],
  ['maldosari', 'Maha Al-Dosari', 'مها الدوسري', 'auditor', 'E01', 'Internal Auditor'],
  ['acfo', 'Abdullah Al-Rashid', 'عبدالله الراشد', 'cfo', 'E01', 'Chief Financial Officer'],
  ['noufh', 'Nouf Al-Harbi', 'نوف الحربي', 'accountant', 'E01', 'Financial Accountant'],
];

/* A fingerprint of the demonstration password, used only to notice that it has
   changed. It is a digest of the value with a fixed label, never the value. */
function pwFingerprint(pw) {
  return crypto.createHash('sha256').update('ritco-demo-password:' + pw).digest('hex').slice(0, 32);
}

/**
 * Bring every user's password into line with DEMO_PASSWORD.
 * Returns the number of users rewritten — zero on the common path.
 */
async function syncPassword() {
  const pw = process.env.DEMO_PASSWORD || 'demo1234';
  const want = pwFingerprint(pw);
  const row = await store.get('SELECT v FROM meta WHERE k = ?', ['pw_fingerprint']);
  if (row && row.v === want) return 0;

  const users = await store.query('SELECT id, pw_salt FROM users', []);
  await store.tx(async t => {
    for (const u of users) {
      await t.run('UPDATE users SET pw_hash = ? WHERE id = ?', [hash(pw, u.pw_salt), u.id]);
    }
    /* every existing session was issued against the old password */
    await t.run('DELETE FROM sessions', []);
    if (row) await t.run('UPDATE meta SET v = ? WHERE k = ?', [want, 'pw_fingerprint']);
    else await t.run('INSERT INTO meta(k,v) VALUES(?,?)', ['pw_fingerprint', want]);
  });
  return users.length;
}

async function seed() {
  if (await isSeeded()) return false;
  const now = new Date().toISOString();
  const ZERO = 'NWZlZTQ0MmE5YjE3Y2QzYTgwZTAxOTdmZDQ4YzQxY2Q=';
  const pw = process.env.DEMO_PASSWORD || 'demo1234';

  await store.tx(async t => {
    const ins = (sql, rows) => rows.reduce((p, r) => p.then(() => t.run(sql, r)), Promise.resolve());

    await ins('INSERT INTO entities(id,name,name_ar,city,ownership,cr,vat) VALUES(?,?,?,?,?,?,?)', [
      ['E01', 'RITCO Industrial Co.', 'شركة روابي الصناعية', 'Riyadh', 1, '1010234567', '300123456700003'],
      ['E02', 'RITCO Trading Co.', 'شركة روابي التجارية', 'Jeddah', 1, '4030112233', '300123456700003'],
      ['E03', 'RITCO Facilities Management LLC', 'شركة روابي لإدارة المرافق', 'Dammam', 0.75, '2050998877', '300123456700003'],
    ]);

    await ins('INSERT INTO users(username,name,name_ar,role,pw_hash,pw_salt,entity_id,title) VALUES(?,?,?,?,?,?,?,?)',
      USERS.map(([un, n, ar, role, e, title]) => {
        const salt = newSalt();
        return [un, n, ar, role, hash(pw, salt), salt, e, title];
      }));

    await ins('INSERT INTO egs_units(id,name,entity_id,kind,icv,pih,csid_serial,csid_expiry) VALUES(?,?,?,?,?,?,?,?)', [
      ['EGS-RUH-BO1', 'Riyadh back office', 'E01', 'back-office', 48211, ZERO, 'RUH-BO1-2024-0117', '2027-04-18'],
      ['EGS-JED-BO1', 'Jeddah back office', 'E02', 'back-office', 20144, ZERO, 'JED-BO1-2024-0221', '2027-05-02'],
      ['EGS-DMM-BO1', 'Dammam back office', 'E03', 'back-office', 8102, ZERO, 'DMM-BO1-2024-0308', '2027-06-11'],
      ['EGS-RUH-POS3', 'Riyadh showroom POS 3', 'E01', 'pos', 61338, ZERO, 'RUH-P3-2024-0412', '2027-04-18'],
    ]);

    await ins('INSERT INTO customers(id,name,name_ar,cr,vat,address,credit_limit,terms,entity_id) VALUES(?,?,?,?,?,?,?,?,?)', [
      ['CUS-0142', 'Al Nahdah Contracting Est.', 'مؤسسة النهضة للمقاولات', '1010556677', '300456789100003',
        '6120 Al Takhassusi Street, Al Rahmaniyah, Riyadh 12341', 2500000, 'Net 60', 'E01'],
      ['CUS-0088', 'Nesmah Contracting & Utilities Co.', 'شركة نسمة للمقاولات والمرافق', '1010556742', '300884215600003',
        'Building 3388, Prince Turki Road, Al Khobar 34426', 8000000, 'Net 45', 'E01'],
      ['CUS-0211', 'Saudi Modern Foods Co.', 'شركة الأغذية السعودية الحديثة', '4030667788', '300221144500003',
        '2210 Madinah Road, Al Rawdah, Jeddah 23434', 5000000, 'Net 30', 'E02'],
      ['CUS-0305', 'Bin Zahir Contracting Co.', 'شركة بن زاهر للمقاولات', '1010889900', '300771122300003',
        '4471 Al Amir Sultan Street, Jeddah 23325', 3500000, 'Net 60', 'E02'],
    ]);

    await ins(`INSERT INTO employees(id,name,name_ar,dept,saudi,id_number,basic,housing,transport,other,loan,iban,bank,join_date,entity_id)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
      ['EMP-0114', 'Faisal Al-Otaibi', 'فيصل العتيبي', 'Finance', 1, '1043928471', 28000, 7000, 2800, 0, 0, 'SA0380000000608010167519', 'Al Rajhi Bank', '2016-03-01', 'E01'],
      ['EMP-0227', 'Nasser Al-Harbi', 'ناصر الحربي', 'Procurement', 1, '1078234109', 19500, 4875, 1950, 0, 1500, 'SA4420000001234567891234', 'Riyad Bank', '2018-09-15', 'E01'],
      ['EMP-0388', 'Rajesh Menon', 'راجيش مينون', 'Engineering', 0, '2384019776', 16800, 4200, 1680, 0, 0, 'SA0380000000608011234567', 'Al Rajhi Bank', '2019-01-20', 'E01'],
      ['EMP-0451', 'Sara Al-Qahtani', 'سارة القحطاني', 'Human Capital', 1, '1099887766', 17200, 4300, 1720, 0, 0, 'SA1010000012345678901234', 'SNB', '2020-06-01', 'E01'],
      ['EMP-0592', 'Mohammed Idris', 'محمد إدريس', 'Operations', 0, '2299887711', 9400, 2350, 940, 0, 800, 'SA4420000009876543210987', 'Riyad Bank', '2021-02-14', 'E02'],
      ['EMP-0673', 'Abdulrahman Al-Zahrani', 'عبدالرحمن الزهراني', 'Sales', 1, '1055443322', 22400, 5600, 2240, 0, 0, 'SA0380000000608019988776', 'Al Rajhi Bank', '2017-11-05', 'E02'],
      ['EMP-0741', 'Imran Sheikh', 'عمران شيخ', 'Logistics', 0, '2377665544', 7600, 1900, 760, 0, 0, 'SA1010000098765432109876', 'SNB', '2022-04-18', 'E02'],
      ['EMP-0826', 'Khalid Al-Dossari', 'خالد الدوسري', 'Plant', 1, '1066778899', 13800, 3450, 1380, 0, 2200, 'SA4420000005555666677778', 'Riyad Bank', '2015-08-23', 'E01'],
      ['EMP-0918', 'Joseph Fernandes', 'جوزيف فرنانديز', 'Maintenance', 0, '2311223344', 8900, 2225, 890, 0, 0, 'SA0380000000608013334445', 'Al Rajhi Bank', '2020-10-11', 'E03'],
      ['EMP-1044', 'Norah Al-Shammari', 'نورة الشمري', 'Compliance', 1, '1088990011', 20100, 5025, 2010, 0, 0, 'SA1010000011112222333344', 'SNB', '2021-07-04', 'E01'],
    ]);

    await ins('INSERT INTO gl_accounts(code,name,name_ar,type,normal) VALUES(?,?,?,?,?)', [
      ['1010-100', 'Cash at bank — Al Rajhi', 'النقد لدى البنك — الراجحي', 'asset', 'D'],
      ['1210-100', 'Trade receivables', 'ذمم مدينة تجارية', 'asset', 'D'],
      ['1310-100', 'Inventory', 'المخزون', 'asset', 'D'],
      ['1510-100', 'Property, plant and equipment — cost', 'الممتلكات والآلات والمعدات', 'asset', 'D'],
      ['1510-900', 'Accumulated depreciation', 'مجمع الإهلاك', 'asset', 'C'],
      ['2110-100', 'Trade payables', 'ذمم دائنة تجارية', 'liability', 'C'],
      ['2130-100', 'VAT output payable', 'ضريبة القيمة المضافة المستحقة', 'liability', 'C'],
      ['2140-100', 'GOSI payable', 'التأمينات الاجتماعية المستحقة', 'liability', 'C'],
      ['2410-100', 'End-of-service benefits provision', 'مخصص نهاية الخدمة', 'liability', 'C'],
      ['3010-100', 'Share capital', 'رأس المال', 'equity', 'C'],
      ['4010-100', 'Revenue', 'الإيرادات', 'income', 'C'],
      ['5010-100', 'Cost of sales', 'تكلفة المبيعات', 'expense', 'D'],
      ['5200-100', 'Payroll expense', 'مصروف الرواتب', 'expense', 'D'],
      ['5300-100', 'Allocated overhead', 'التكاليف الموزعة', 'expense', 'D'],
      ['5210-300', 'Professional fees', 'أتعاب مهنية', 'expense', 'D'],
      ['5310-200', 'Subcontractor costs', 'تكاليف مقاولي الباطن', 'expense', 'D'],
      ['5420-100', 'Utilities — electricity and water', 'المرافق — الكهرباء والمياه', 'expense', 'D'],
      ['2210-100', 'Accrued expenses', 'مصروفات مستحقة', 'liability', 'C'],
      ['2150-100', 'Employee deductions payable', 'استقطاعات الموظفين المستحقة', 'liability', 'C'],
    ]);

    await ins('INSERT INTO budgets(cost_centre,period,budget,committed,actual) VALUES(?,?,?,?,?)', [
      ['CC-2200', '2025-11', 4200000, 2960000, 0],
      ['CC-1100', '2025-11', 8600000, 5140000, 0],
    ]);

    await ins(`INSERT INTO documents(id,doc_type,title,amount,state,entity_id,cost_centre,customer_id,created_by,created_at,meta)
               VALUES(?,?,?,?,?,?,?,?,?,?,?)`, [
      /* raised by the controller, so a controller approving it demonstrates the
         segregation-of-duties control rather than a role refusal */
      ['PR-2025-0412', 'PR', 'CNC tooling replacement — Riyadh plant', 486500, 'pending', 'E01', 'CC-2200', null,
        1, now, JSON.stringify({ requester: 'Faisal Al-Otaibi', lines: 4 })],
      ['SO-2025-1188', 'SO', 'Al Nahdah Contracting — structural steel', 3120000, 'credit-hold', 'E01', null, 'CUS-0142',
        3, now, JSON.stringify({ terms: 'Net 60' })],
    ]);

    /* period status: P11 open everywhere, and E03 October still open because
       of the unresolved supplier dispute reported on the close cockpit */
    const PERIODS = [
      ['E01', '2025-P09', 'closed'], ['E01', '2025-P10', 'closed'], ['E01', '2025-P11', 'open'],
      ['E02', '2025-P09', 'closed'], ['E02', '2025-P10', 'closed'], ['E02', '2025-P11', 'open'],
      ['E03', '2025-P09', 'closed'], ['E03', '2025-P10', 'open'], ['E03', '2025-P11', 'open'],
    ];
    await ins('INSERT INTO periods(entity_id,period,status,closed_by,closed_at) VALUES(?,?,?,?,?)',
      PERIODS.map(r => [r[0], r[1], r[2], null, null]));

    await t.run('INSERT INTO meta(k,v) VALUES(?,?)', ['pw_fingerprint', pwFingerprint(pw)]);
    await t.run('INSERT INTO meta(k,v) VALUES(?,?)', ['seeded', now]);
    await t.run('INSERT INTO meta(k,v) VALUES(?,?)', ['period', 'Nov 2025']);
  });
  return true;
}

/** Load the presentation layer and rebuild invoices from it. */
/**
 * Insert many rows in one statement. Splits into chunks so the parameter
 * count stays well inside what either driver will accept.
 *
 *   t        an open transaction
 *   table    'screens(id,mod,ord,spec)'
 *   cols     number of columns per row
 *   rows     array of parameter arrays
 */
async function insertMany(t, table, cols, rows) {
  if (!rows.length) return;
  const perStatement = Math.max(1, Math.floor(800 / cols));
  const tuple = '(' + new Array(cols).fill('?').join(',') + ')';
  for (let i = 0; i < rows.length; i += perStatement) {
    const chunk = rows.slice(i, i + perStatement);
    const sql = 'INSERT INTO ' + table + ' VALUES ' + new Array(chunk.length).fill(tuple).join(',');
    const params = [];
    for (const r of chunk) for (const v of r) params.push(v);
    await t.run(sql, params);
  }
}

async function loadScreens(specs) {
  if (!specs || !specs.length) return 0;
  await store.tx(async t => {
    await t.run('DELETE FROM invoice_lines', []);
    await t.run('DELETE FROM invoices', []);
    await t.run('DELETE FROM screens', []);
    await insertMany(t, 'screens(id,mod,ord,spec)', 4,
      specs.map((s, i) => [s.id, s.mod || '', i, JSON.stringify(s)]));
    const custRows = await t.query('SELECT id, vat FROM customers', []);
    const byVat = {}; custRows.forEach(r => { byVat[r.vat] = r.id; });
    const egsFor = { E01: 'EGS-RUH-BO1', E02: 'EGS-JED-BO1', E03: 'EGS-DMM-BO1' };
    const lineRows = [];

    for (const s of specs) {
      const blocks = s.blocks || [];
      for (let bi = 0; bi < blocks.length; bi++) {
        const b = blocks[bi];
        if (b.type !== 'invoice' || !b.invoice) continue;
        const v = b.invoice;
        const id = s.id + ':' + bi;
        const ent = /Trading|Jeddah/i.test(v.sellerName || '') ? 'E02' : 'E01';
        await t.run(`INSERT INTO invoices
          (id,number,doc_type,entity_id,customer_id,egs_id,issue_date,supply_date,due_date,currency,vat_rate,net,vat,total,uuid,icv,pih,inv_hash,status,cleared_at,created_by,created_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [id, v.invoiceNumber || id, v.docType || 'Tax Invoice', ent,
            byVat[v.buyerVat] || null, egsFor[ent],
            v.issueDate || '2025-11-27', v.supplyDate || null, v.dueDate || null,
            v.currency || 'SAR', 15, v.net || 0, v.vatAmount || 0, v.total || 0,
            v.uuid || null, null, v.pih || null, v.invoiceHash || null,
            'signed', null, 1, new Date().toISOString()]);
        (v.lines || []).forEach((l, li) => {
          lineRows.push([id, li + 1, l.desc || '', l.descAr || '', Number(l.qty) || 0, l.uom || '',
            Number(l.unit) || 0, Number(l.net) || 0, Number(l.vat) || 0, Number(l.total) || 0]);
        });
      }
    }

    await insertMany(t,
      'invoice_lines(invoice_id,line_no,description,description_ar,qty,uom,unit_price,net,vat,total)',
      10, lineRows);
  });
  return specs.length;
}

module.exports = {
  store, migrate, seed, syncPassword, loadScreens, isSeeded,
  hash, newSalt, nextPih, num, numify,
  DRIVER: store.name, LOCATION: store.location, USERS,
};
