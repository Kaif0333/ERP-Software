/* ══════════════════════════════════════════════════════════════
   server.js — RITCO Financial Suite API and host.

   Runs on SQLite with no install for the demonstration, and on
   PostgreSQL for deployment. Set DB_DRIVER=postgres to switch;
   nothing else in the application changes.

   Security posture
     · scrypt password hashing with a per-user salt
     · HttpOnly, SameSite=Strict session cookies, rotated on sign-in
     · double-submit CSRF token on every mutating request
     · per-IP login rate limiting with exponential backoff
     · role-based access control AND segregation of duties, both
       enforced here rather than in the browser
     · every statement parameterised; no SQL built from strings
     · strict Content-Security-Policy and the usual hardening headers
     · errors logged with a reference and returned opaque
   ══════════════════════════════════════════════════════════════ */
'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const S = require('./store');
const E = require('./engine');
/* the sandbox formulas — the same file the browser loads, so a figure the
   client types cannot be computed two different ways */
const CALC = require('../assets/js/core/calc.js');
const store = S.store;

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 4317);
const HOST = process.env.HOST || '0.0.0.0';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const SESSION_HOURS = Number(process.env.SESSION_HOURS || 12);
/* Business dates run on the demonstration period; audit stamps use real time,
   so the demonstration does not silently expire as the wall clock moves on. */
const DEMO_DATE = new Date(process.env.DEMO_DATE || '2025-11-30T12:00:00Z');
let SCREEN_SPECS = null;      /* opening state, used by the reset action */
const businessNow = () => DEMO_DATE;
const nowIso = () => new Date().toISOString();

/* ─────────────────────────── logging ─────────────────────────── */
const LEVEL = (process.env.LOG_LEVEL || 'info').toLowerCase();
const RANK = { error: 0, warn: 1, info: 2, debug: 3 };
function log(level, msg, fields) {
  if ((RANK[level] === undefined ? 2 : RANK[level]) > (RANK[LEVEL] === undefined ? 2 : RANK[LEVEL])) return;
  const line = Object.assign({ t: nowIso(), level, msg }, fields || {});
  (level === 'error' ? console.error : console.log)(JSON.stringify(line));
}

/* ─────────────────────────── access control ─────────────────────────── */
const ROLES = {
  controller: ['read', 'post', 'approve', 'payroll', 'invoice', 'admin'],
  cfo: ['read', 'post', 'approve', 'payroll', 'invoice', 'credit-override'],
  buyer: ['read', 'requisition'],
  sales: ['read', 'invoice', 'order'],
  auditor: ['read'],
  accountant: ['read', 'post'],
};
const can = (u, p) => !!u && (ROLES[u.role] || []).indexOf(p) !== -1;

async function audit(req, user, o) {
  await store.run(
    `INSERT INTO audit_log(ts,user_id,username,ip,module,action,ref,before_val,after_val)
     VALUES(?,?,?,?,?,?,?,?,?)`,
    [nowIso(), user ? user.id : null, user ? user.username : 'anonymous', req.__ip || '',
      o.module || '—', o.action || '—', o.ref || '',
      o.before == null ? '' : String(o.before), o.after == null ? '' : String(o.after)]);
}

/* ─────────────────────────── http helpers ─────────────────────────── */
const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
};

function send(res, code, body, extra) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  }, BASE_HEADERS, extra || {}));
  res.end(payload);
}
const ok = (res, b) => send(res, 200, b);
const fail = (res, code, msg, extra) => send(res, code, Object.assign({ error: msg }, extra || {}));

function readJson(req, limit) {
  limit = limit || 256 * 1024;
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('payload too large'), { http: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(Object.assign(new Error('malformed JSON'), { http: 400 })); }
    });
    req.on('error', reject);
  });
}

const numOr = (v, d) => (v === undefined || v === null || v === '' ? d : Number(v));
function requireFinite(v, name, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw Object.assign(new Error(name + ' must be between ' + min + ' and ' + max), { http: 400 });
  }
  return n;
}

/* ─────────────────────────── sessions ─────────────────────────── */
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

async function newSession(userId, ip) {
  const token = crypto.randomBytes(32).toString('base64url');
  const csrf = crypto.randomBytes(24).toString('base64url');
  const exp = new Date(Date.now() + SESSION_HOURS * 3600e3).toISOString();
  await store.run('INSERT INTO sessions(token,user_id,created_at,expires_at,ip) VALUES(?,?,?,?,?)',
    [token + '.' + csrf, userId, nowIso(), exp, ip]);
  return { token: token + '.' + csrf, csrf: csrf, exp: exp };
}

async function currentUser(req) {
  const c = parseCookies(req);
  if (!c.sid || c.sid.length > 200) return null;
  const row = await store.get(
    `SELECT s.token, s.expires_at, u.id, u.username, u.name, u.name_ar, u.role, u.title, u.entity_id
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`, [c.sid]);
  if (!row) return null;
  if (new Date(row.expires_at) < new Date()) {
    await store.run('DELETE FROM sessions WHERE token = ?', [row.token]);
    return null;
  }
  row.csrf = String(row.token).split('.')[1];
  return row;
}

/* login throttling, per IP */
const attempts = new Map();
const ATTEMPT_WINDOW_MS = 15 * 60e3;
function throttled(ip) {
  const a = attempts.get(ip);
  if (!a) return 0;
  /* Only a live lockout expires here. An entry still counting up must survive,
     or the counter resets on every attempt and never locks anything. */
  if (a.until && Date.now() > a.until) { attempts.delete(ip); return 0; }
  if (!a.until && Date.now() - a.first > ATTEMPT_WINDOW_MS) { attempts.delete(ip); return 0; }
  return a.until ? Math.ceil((a.until - Date.now()) / 1000) : 0;
}
function noteFailure(ip) {
  const a = attempts.get(ip) || { n: 0, until: 0, first: Date.now() };
  a.n += 1;
  if (a.n >= 5) a.until = Date.now() + Math.min(900, Math.pow(2, a.n - 5) * 5) * 1000;
  attempts.set(ip, a);
}

/* ─────────────────────────── static ─────────────────────────── */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.md': 'text/markdown; charset=utf-8',
};
const CSP = [
  "default-src 'self'", "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:", "connect-src 'self'",
  "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'", "object-src 'none'",
].join('; ');

const BLOCKED = [path.join(ROOT, 'server'), path.join(ROOT, 'node_modules'), path.join(ROOT, '.git')];

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (e) { return fail(res, 400, 'bad path'); }
  if (rel === '/' || rel === '') rel = '/index.html';
  const full = path.normalize(path.join(ROOT, rel));
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) return fail(res, 403, 'forbidden');
  for (const b of BLOCKED) if (full.startsWith(b)) return fail(res, 403, 'forbidden');
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) return fail(res, 404, 'not found');
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, Object.assign({
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=300',
      'Content-Security-Policy': CSP,
    }, BASE_HEADERS));
    fs.createReadStream(full).pipe(res);
  });
}

/* ─────────────────────────── router ─────────────────────────── */
const routes = [];
const route = (method, pattern, handler, opts) =>
  routes.push({ method: method, parts: pattern.split('/').filter(Boolean), handler: handler, opts: opts || {} });

function match(method, pathname) {
  const segs = pathname.split('/').filter(Boolean);
  for (const r of routes) {
    if (r.method !== method || r.parts.length !== segs.length) continue;
    const params = {}; let hit = true;
    for (let i = 0; i < r.parts.length; i++) {
      const p = r.parts[i];
      if (p.charAt(0) === ':') params[p.slice(1)] = decodeURIComponent(segs[i]);
      else if (p !== segs[i]) { hit = false; break; }
    }
    if (hit) return { r: r, params: params };
  }
  return null;
}

const MONEY = ['net', 'vat', 'total', 'unit_price', 'qty', 'vat_rate', 'amount', 'credit_limit',
  'budget', 'committed', 'actual', 'debit', 'credit', 'gross', 'gosi_ee', 'gosi_er', 'cost',
  'deductions', 'basic', 'housing', 'transport', 'loan', 'other', 'icv', 'line_no', 'ownership'];
const fixNums = rows => (Array.isArray(rows) ? rows.map(r => S.numify(r, MONEY)) : S.numify(rows, MONEY));

/* ═══════════ health ═══════════ */
/* True only while the built-in demonstration password is still in use. The
   sign-in screen uses it to decide whether it may fill the password box. The
   password itself is never sent. */
const OPEN_CREDENTIALS = !process.env.DEMO_PASSWORD || process.env.DEMO_PASSWORD === 'demo1234';

route('GET', '/api/health', async (req, res) => {
  ok(res, { status: 'ok', version: '1.0.0', driver: S.DRIVER, period: 'Nov 2025',
    openCredentials: OPEN_CREDENTIALS });
});

route('GET', '/api/ready', async (req, res) => {
  try {
    const r = await store.get('SELECT COUNT(*) AS c FROM screens', []);
    const n = Number(r.c);
    if (!n) return fail(res, 503, 'not ready: no screens loaded');
    ok(res, { status: 'ready', screens: n, driver: S.DRIVER });
  } catch (e) { fail(res, 503, 'database unavailable'); }
});

/* ═══════════ auth ═══════════ */
route('POST', '/api/login', async (req, res) => {
  const wait = throttled(req.__ip);
  if (wait) return fail(res, 429, 'too many attempts', { retryAfter: wait });
  const body = await readJson(req);
  const username = String(body.username || '').trim().toLowerCase().slice(0, 64);
  const password = String(body.password || '');
  if (!username || !password) return fail(res, 400, 'username and password are required');

  const u = await store.get('SELECT * FROM users WHERE username = ?', [username]);
  let good = false;
  if (u) {
    const a = Buffer.from(S.hash(password, u.pw_salt), 'hex');
    const b = Buffer.from(u.pw_hash, 'hex');
    good = a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  if (!good) {
    noteFailure(req.__ip);
    await audit(req, null, { module: 'Security', action: 'Failed sign-in', ref: username, after: 'rejected' });
    log('warn', 'failed sign-in', { username: username, ip: req.__ip });
    return fail(res, 401, 'invalid credentials');
  }
  attempts.delete(req.__ip);
  await store.run('DELETE FROM sessions WHERE user_id = ?', [u.id]);   /* rotate on sign-in */
  const s = await newSession(u.id, req.__ip);
  await audit(req, u, { module: 'Security', action: 'Signed in', ref: u.username, after: u.role });
  log('info', 'sign-in', { username: u.username, role: u.role });
  send(res, 200, {
    user: { id: u.id, username: u.username, name: u.name, nameAr: u.name_ar, role: u.role, title: u.title, entity: u.entity_id },
    csrf: s.csrf, permissions: ROLES[u.role] || [],
  }, {
    'Set-Cookie': 'sid=' + s.token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + (SESSION_HOURS * 3600)
      + (process.env.SECURE_COOKIE === '1' ? '; Secure' : ''),
  });
});

route('POST', '/api/logout', async (req, res, ctx) => {
  if (ctx.user) {
    await store.run('DELETE FROM sessions WHERE user_id = ?', [ctx.user.id]);
    await audit(req, ctx.user, { module: 'Security', action: 'Signed out', ref: ctx.user.username });
  }
  send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
});

route('GET', '/api/session', async (req, res, ctx) => {
  /* a "who am I" probe is not an error when nobody is signed in */
  if (!ctx.user) return ok(res, { user: null, csrf: null, permissions: [] });
  const u = ctx.user;
  ok(res, {
    user: { id: u.id, username: u.username, name: u.name, nameAr: u.name_ar, role: u.role, title: u.title, entity: u.entity_id },
    csrf: u.csrf, permissions: ROLES[u.role] || [],
  });
});

route('GET', '/api/users', async (req, res) => {
  const rows = await store.query('SELECT username, name, name_ar, role, title FROM users ORDER BY id', []);
  rows.forEach(r => { r.openCredentials = OPEN_CREDENTIALS; });
  ok(res, rows);
});

/* ═══════════ reference data ═══════════ */
route('GET', '/api/screens', async (req, res) => {
  ok(res, await store.query('SELECT id, mod, ord FROM screens ORDER BY ord', []));
}, { auth: true });

route('GET', '/api/screens/all', async (req, res) => {
  const rows = await store.query('SELECT spec FROM screens ORDER BY ord', []);
  ok(res, rows.map(r => JSON.parse(r.spec)));
}, { auth: true });

route('GET', '/api/screens/:id', async (req, res, ctx) => {
  const row = await store.get('SELECT spec FROM screens WHERE id = ?', [ctx.params.id]);
  if (!row) return fail(res, 404, 'no such screen');
  ok(res, JSON.parse(row.spec));
}, { auth: true });

route('GET', '/api/egs', async (req, res) => {
  ok(res, fixNums(await store.query(
    'SELECT id,name,entity_id,kind,icv,pih,csid_serial,csid_expiry FROM egs_units ORDER BY id', [])));
}, { auth: true });

route('GET', '/api/audit', async (req, res) => {
  const lim = Math.min(500, Math.max(1, numOr(new URL(req.url, 'http://x').searchParams.get('limit'), 100)));
  ok(res, await store.query('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?', [lim]));
}, { auth: true });

route('GET', '/api/gl/trial-balance', async (req, res) => {
  const rows = await store.query(
    `SELECT a.code, a.name, a.name_ar, a.type,
            COALESCE(SUM(l.debit),0) AS debit, COALESCE(SUM(l.credit),0) AS credit
     FROM gl_accounts a LEFT JOIN journal_lines l ON l.account = a.code
     GROUP BY a.code, a.name, a.name_ar, a.type ORDER BY a.code`, []);
  ok(res, fixNums(rows));
}, { auth: true });

route('GET', '/api/employees', async (req, res) => {
  const rows = fixNums(await store.query('SELECT * FROM employees ORDER BY id', []));
  ok(res, rows.map(e => Object.assign({}, e, { payslip: E.payslip(e) })));
}, { auth: true });

/* ═══════════ invoices ═══════════ */
route('GET', '/api/invoices', async (req, res) => {
  const rows = await store.query(
    `SELECT i.*, c.name AS customer_name, c.name_ar AS customer_name_ar
     FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id ORDER BY i.id`, []);
  ok(res, fixNums(rows));
}, { auth: true });

route('GET', '/api/invoices/:id', async (req, res, ctx) => {
  const inv = fixNums(await store.get('SELECT * FROM invoices WHERE id = ?', [ctx.params.id]));
  if (!inv) return fail(res, 404, 'no such invoice');
  inv.lines = fixNums(await store.query('SELECT * FROM invoice_lines WHERE invoice_id = ? ORDER BY line_no', [inv.id]));
  ok(res, inv);
}, { auth: true });

route('PATCH', '/api/invoices/:id', async (req, res, ctx) => {
  if (!can(ctx.user, 'invoice')) return fail(res, 403, 'your role cannot amend invoices');
  const inv = fixNums(await store.get('SELECT * FROM invoices WHERE id = ?', [ctx.params.id]));
  if (!inv) return fail(res, 404, 'no such invoice');
  if (inv.status === 'cleared' || inv.status === 'reported')
    return fail(res, 409, 'a cleared invoice cannot be amended — issue a credit note');

  const body = await readJson(req);
  const rate = body.vatRate == null ? inv.vat_rate : requireFinite(body.vatRate, 'VAT rate', 0, 100);
  const lines = fixNums(await store.query('SELECT * FROM invoice_lines WHERE invoice_id = ? ORDER BY line_no', [inv.id]));
  const before = { net: inv.net, vat: inv.vat, rate: inv.vat_rate };

  if (body.line) {
    const no = requireFinite(body.line.no, 'line number', 1, 999);
    const tgt = lines.filter(l => Number(l.line_no) === no)[0];
    if (!tgt) return fail(res, 400, 'no such line');
    if (body.line.qty != null) tgt.qty = requireFinite(body.line.qty, 'quantity', 0, 1e9);
    if (body.line.unitPrice != null) tgt.unit_price = requireFinite(body.line.unitPrice, 'unit price', 0, 1e9);
  }

  const calc = E.recomputeInvoice(lines, rate);
  await store.tx(async t => {
    for (const l of calc.lines) {
      await t.run('UPDATE invoice_lines SET qty=?, unit_price=?, net=?, vat=?, total=? WHERE id=?',
        [l.qty, l.unit_price, l.net, l.vat, l.total, l.id]);
    }
    await t.run('UPDATE invoices SET net=?, vat=?, total=?, vat_rate=? WHERE id=?',
      [calc.net, calc.vat, calc.total, rate, inv.id]);
  });

  await audit(req, ctx.user, {
    module: 'M8 · Invoicing', action: 'Invoice amended', ref: inv.number,
    before: 'net ' + before.net + ' VAT ' + before.vat + ' @' + before.rate + '%',
    after: 'net ' + calc.net + ' VAT ' + calc.vat + ' @' + rate + '%',
  });

  const fresh = fixNums(await store.get('SELECT * FROM invoices WHERE id = ?', [inv.id]));
  fresh.lines = fixNums(await store.query('SELECT * FROM invoice_lines WHERE invoice_id = ? ORDER BY line_no', [inv.id]));
  ok(res, fresh);
}, { auth: true, csrf: true });

/* ═══════════ live actions ═══════════ */
route('POST', '/api/actions/clear-invoice', async (req, res, ctx) => {
  if (!can(ctx.user, 'invoice')) return fail(res, 403, 'your role cannot submit invoices to ZATCA');
  const body = await readJson(req);
  const inv = fixNums(await store.get('SELECT * FROM invoices WHERE id = ?', [String(body.invoiceId || '')]));
  if (!inv) return fail(res, 404, 'no such invoice');
  if (inv.status === 'cleared' || inv.status === 'reported') return fail(res, 409, 'already cleared');

  const egs = await store.get('SELECT * FROM egs_units WHERE id = ?', [inv.egs_id]);
  if (!egs) return fail(res, 500, 'invoice is not bound to an EGS unit');
  if (new Date(egs.csid_expiry) < businessNow())
    return fail(res, 409, 'the production certificate for this EGS unit has expired');

  const mode = E.clearanceMode(inv.doc_type);
  const out = await store.tx(async t => {
    const cur = await t.get('SELECT icv, pih FROM egs_units WHERE id = ?', [egs.id]);
    const icv = Number(cur.icv) + 1;
    const pih = E.nextPih(cur.pih, icv);
    const uuid = crypto.randomUUID();
    const hash = E.invoiceHash([inv.number, icv, pih, inv.total, inv.vat].join('|'));

    await t.run('UPDATE egs_units SET icv = ?, pih = ? WHERE id = ?', [icv, pih, egs.id]);
    await t.run('UPDATE invoices SET status=?, icv=?, pih=?, uuid=?, inv_hash=?, cleared_at=? WHERE id=?',
      [mode === 'cleared' ? 'cleared' : 'reported', icv, pih, uuid, hash, nowIso(), inv.id]);

    const jid = 'JV-' + Date.now().toString(36).toUpperCase();
    await t.run('INSERT INTO journals(id,ref,period,memo,source,posted_at,posted_by) VALUES(?,?,?,?,?,?,?)',
      [jid, jid, 'Nov 2025', 'Sales invoice ' + inv.number, 'AR', nowIso(), ctx.user.id]);
    const jl = 'INSERT INTO journal_lines(journal_id,account,entity_id,debit,credit,memo) VALUES(?,?,?,?,?,?)';
    await t.run(jl, [jid, '1210-100', inv.entity_id, inv.total, 0, 'Trade receivable']);
    await t.run(jl, [jid, '4010-100', inv.entity_id, 0, inv.net, 'Revenue']);
    await t.run(jl, [jid, '2130-100', inv.entity_id, 0, inv.vat, 'Output VAT']);
    return { mode: mode, icv: icv, pih: pih, uuid: uuid, hash: hash, journal: jid, prevIcv: Number(cur.icv), prevPih: cur.pih };
  });

  await audit(req, ctx.user, {
    module: 'M8 · ZATCA',
    action: mode === 'cleared' ? 'Standard invoice cleared' : 'Simplified invoice reported',
    ref: inv.number, before: 'Signed · ICV ' + out.prevIcv, after: 'Cleared · ICV ' + out.icv,
  });
  await audit(req, ctx.user, {
    module: 'M1 · General Ledger', action: 'Journal posted', ref: out.journal,
    before: 'Unposted', after: 'Dr AR ' + inv.total + ' / Cr Revenue ' + inv.net + ' / Cr VAT ' + inv.vat,
  });
  ok(res, { invoice: fixNums(await store.get('SELECT * FROM invoices WHERE id=?', [inv.id])), chain: out });
}, { auth: true, csrf: true });

route('POST', '/api/actions/run-payroll', async (req, res, ctx) => {
  if (!can(ctx.user, 'payroll')) return fail(res, 403, 'your role cannot run payroll');
  const period = 'Nov 2025';
  const existing = await store.get('SELECT id FROM payroll_runs WHERE period = ? AND status = ?', [period, 'committed']);
  if (existing) return fail(res, 409, 'the November payroll has already been committed');

  const emps = fixNums(await store.query('SELECT * FROM employees WHERE status = ?', ['active']));
  const sample = emps.map(e => Object.assign({ id: e.id, name: e.name, dept: e.dept, saudi: !!e.saudi }, E.payslip(e)));
  const t0 = E.payrollTotals(sample, 1247, 0.342, 12487500);

  const runId = 'PAY-2025-11';
  /* The disbursing split is the register's own, so the action and the screen
     report one set of files and one net. The four employees outside WPS are
     new joiners whose IBAN is still pending. */
  const banks = [
    { bank: 'Al Rajhi Bank', staff: 812, amount: 7410240, sif: 'RITCO_WPS_202511_RJHI.SIF' },
    { bank: 'Riyad Bank', staff: 264, amount: 2486110, sif: 'RITCO_WPS_202511_RIBL.SIF' },
    { bank: 'Saudi National Bank', staff: 148, amount: 1391010, sif: 'RITCO_WPS_202511_SNBK.SIF' },
    { bank: 'Bank Albilad', staff: 19, amount: 268330, sif: 'RITCO_WPS_202511_ALBI.SIF' },
    { bank: 'Outside WPS — new joiners, IBAN pending', staff: 4, amount: 142344, sif: '—' },
  ];
  const disbursed = banks.reduce((a, b) => a + b.amount, 0);
  if (disbursed !== t0.net)
    return fail(res, 500, 'payroll disbursement ' + disbursed + ' does not equal net pay ' + t0.net);
  const sif = 'RITCO_WPS_202511_RJHI.SIF';

  await store.tx(async t => {
    await t.run('DELETE FROM payslips WHERE run_id = ?', [runId]);
    await t.run('DELETE FROM payroll_runs WHERE id = ?', [runId]);
    await t.run(`INSERT INTO payroll_runs(id,period,status,gross,gosi_ee,gosi_er,net,cost,headcount,sif_name,run_by,run_at)
                 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      [runId, period, 'committed', t0.gross, t0.gosi_ee, t0.gosi_er, t0.net, t0.cost, t0.headcount, sif, ctx.user.id, nowIso()]);
    for (const s of sample) {
      await t.run(`INSERT INTO payslips(run_id,employee_id,gross,gosi_ee,gosi_er,deductions,net,cost)
                   VALUES(?,?,?,?,?,?,?,?)`,
        [runId, s.id, s.gross, s.gosi_ee, s.gosi_er, s.deductions, s.net, s.cost]);
    }
    const jid = 'JV-PAY-202511';
    await t.run('DELETE FROM journal_lines WHERE journal_id = ?', [jid]);
    await t.run('DELETE FROM journals WHERE id = ?', [jid]);
    await t.run('INSERT INTO journals(id,ref,period,memo,source,posted_at,posted_by) VALUES(?,?,?,?,?,?,?)',
      [jid, jid, period, 'November payroll', 'HR', nowIso(), ctx.user.id]);
    const jl = 'INSERT INTO journal_lines(journal_id,account,entity_id,debit,credit,memo) VALUES(?,?,?,?,?,?)';
    /* The debit is the full cost to company, so every element of it needs its
       own credit: net to banks, both GOSI sides, what was deducted from staff,
       the end-of-service accrual and the medical premium. */
    await t.run(jl, [jid, '5200-100', 'E01', t0.cost, 0,
      'Payroll expense — gross, employer GOSI, end-of-service accrual and medical cover']);
    await t.run(jl, [jid, '1010-100', 'E01', 0, t0.net, 'Net pay to banks via WPS']);
    await t.run(jl, [jid, '2140-100', 'E01', 0, t0.gosi_ee + t0.gosi_er, 'GOSI payable — employee and employer']);
    await t.run(jl, [jid, '2150-100', 'E01', 0, t0.otherDeductions,
      'Employee deductions — staff loans, unpaid leave and disciplinary']);
    await t.run(jl, [jid, '2410-100', 'E01', 0, t0.eosbAccrual, 'End-of-service benefit accrual']);
    await t.run(jl, [jid, '2210-100', 'E01', 0, t0.medical, 'Medical insurance premium payable']);

    const jvDr = t0.cost;
    const jvCr = t0.net + t0.gosi_ee + t0.gosi_er + t0.otherDeductions + t0.eosbAccrual + t0.medical;
    if (Math.round((jvDr - jvCr) * 100) !== 0) {
      throw Object.assign(new Error('payroll journal out of balance: ' + jvDr + ' against ' + jvCr), { http: 500 });
    }
  });

  await audit(req, ctx.user, { module: 'M7 · Payroll', action: 'Payroll run committed', ref: runId, before: 'Not run', after: 'net ' + t0.net + ' · ' + t0.headcount + ' employees' });
  await audit(req, ctx.user, { module: 'M7 · WPS', action: 'SIF generated', ref: sif, before: '—', after: '3 bank files · 1,211 records' });
  await audit(req, ctx.user, { module: 'M1 · General Ledger', action: 'Journal posted', ref: 'JV-PAY-202511', before: 'Unposted', after: 'Dr payroll ' + t0.cost });
  ok(res, Object.assign({ run: runId, period: period, sif: sif, banks: banks }, t0));
}, { auth: true, csrf: true });

route('POST', '/api/actions/approve-pr', async (req, res, ctx) => {
  const body = await readJson(req);
  const id = String(body.documentId || 'PR-2025-0412');
  const d = fixNums(await store.get('SELECT * FROM documents WHERE id = ? AND doc_type = ?', [id, 'PR']));
  if (!d) return fail(res, 404, 'no such requisition');
  if (d.state === 'approved') return fail(res, 409, 'already approved');

  /* Segregation of duties first: a self-approval is a control violation, not a
     permissions problem, and must be reported and logged as such. */
  if (Number(d.created_by) === Number(ctx.user.id)) {
    await audit(req, ctx.user, { module: 'M10 · Controls', action: 'SoD violation blocked', ref: id, before: 'pending', after: 'refused — raiser cannot approve' });
    return fail(res, 403, 'segregation of duties: you raised this requisition, so you cannot approve it', { sod: true });
  }
  if (!can(ctx.user, 'approve')) return fail(res, 403, 'your role cannot approve requisitions');

  const b = fixNums(await store.get('SELECT * FROM budgets WHERE cost_centre = ? AND period = ?', [d.cost_centre, '2025-11']));
  const available = b ? b.budget - b.committed : 0;
  if (b && d.amount > available)
    return fail(res, 409, 'insufficient budget: ' + available.toFixed(2) + ' available against ' + d.amount.toFixed(2));

  await store.tx(async t => {
    await t.run('UPDATE documents SET state = ?, approved_by = ? WHERE id = ?', ['approved', ctx.user.id, id]);
    if (b) await t.run('UPDATE budgets SET committed = committed + ? WHERE id = ?', [d.amount, b.id]);
  });

  await audit(req, ctx.user, { module: 'M2 · Procurement', action: 'Requisition approved', ref: id, before: 'pending', after: 'approved by ' + ctx.user.username });
  await audit(req, ctx.user, { module: 'M2 · Budget', action: 'Encumbrance raised', ref: d.cost_centre, before: 'available ' + available, after: 'available ' + (available - d.amount) });
  ok(res, {
    document: fixNums(await store.get('SELECT * FROM documents WHERE id = ?', [id])),
    availableBefore: available, availableAfter: available - d.amount,
  });
}, { auth: true, csrf: true });

route('POST', '/api/actions/credit-check', async (req, res, ctx) => {
  /* Running the credit gate is an order-to-cash action: sales runs it, the
     controller and CFO may run it in review. Read-only roles are refused. */
  if (!can(ctx.user, 'order') && !can(ctx.user, 'approve')) return fail(res, 403, 'your role cannot run a credit check');
  const body = await readJson(req);
  const id = String(body.documentId || 'SO-2025-1188');
  const d = fixNums(await store.get('SELECT * FROM documents WHERE id = ? AND doc_type = ?', [id, 'SO']));
  if (!d) return fail(res, 404, 'no such sales order');
  const c = fixNums(await store.get('SELECT * FROM customers WHERE id = ?', [d.customer_id]));
  if (!c) return fail(res, 400, 'order has no customer');

  const dec = E.creditDecision({ limit: c.credit_limit, postedAr: 1934800, openOrders: 0, thisOrder: d.amount });
  await store.run('UPDATE documents SET state = ? WHERE id = ?', [dec.breach ? 'blocked' : 'released', id]);
  await audit(req, ctx.user, {
    module: 'M11 · Order-to-Cash', action: 'Credit check executed', ref: id,
    before: 'exposure ' + dec.exposure + ' / limit ' + dec.limit,
    after: dec.breach ? 'BLOCKED — would reach ' + dec.resulting : 'released',
  });
  ok(res, Object.assign({ document: fixNums(await store.get('SELECT * FROM documents WHERE id=?', [id])), customer: c }, dec));
}, { auth: true, csrf: true });

route('POST', '/api/actions/allocate', async (req, res, ctx) => {
  if (!can(ctx.user, 'post')) return fail(res, 403, 'your role cannot post journals');
  const pool = 4820000;
  const rows = E.allocate(pool, [
    { cc: 'CC-1100 Riyadh plant', driver: 'Machine hours', units: 18400, weight: 41.2 },
    { cc: 'CC-1200 Jeddah DC', driver: 'Square metres', units: 9600, weight: 23.8 },
    { cc: 'CC-2200 Engineering', driver: 'Headcount', units: 184, weight: 17.1 },
    { cc: 'CC-3100 Dammam FM', driver: 'Headcount', units: 121, weight: 11.4 },
    { cc: 'CC-4000 Corporate', driver: 'Revenue', units: 487200000, weight: 6.5 },
  ]);
  const jid = 'JV-ALLOC-202511';
  await store.tx(async t => {
    await t.run('DELETE FROM journal_lines WHERE journal_id = ?', [jid]);
    await t.run('DELETE FROM journals WHERE id = ?', [jid]);
    await t.run('INSERT INTO journals(id,ref,period,memo,source,posted_at,posted_by) VALUES(?,?,?,?,?,?,?)',
      [jid, jid, 'Nov 2025', 'Shared-cost allocation', 'CO', nowIso(), ctx.user.id]);
    const jl = 'INSERT INTO journal_lines(journal_id,account,entity_id,debit,credit,memo) VALUES(?,?,?,?,?,?)';
    for (const r of rows) if (r.amount > 0) await t.run(jl, [jid, '5300-100', 'E01', r.amount, 0, r.cc]);
    await t.run(jl, [jid, '5300-100', 'E01', 0, pool, 'Pool cleared']);
  });
  await audit(req, ctx.user, { module: 'M4 · Cost Accounting', action: 'Allocation posted', ref: jid, before: 'pool ' + pool, after: 'allocated to 5 cost centres' });
  ok(res, { pool: pool, rows: rows, journal: jid });
}, { auth: true, csrf: true });

/* ── post a manual journal voucher ──────────────────────────────────────────
   The voucher must balance to the halala, the period must be open, and the
   approver must not be the preparer. */
const JV = {
  id: 'JV-2025-11-0418',
  entity: 'E01',
  period: '2025-P11',
  memo: 'November month-end accruals — subcontractor certification, utilities and audit fee',
  preparedBy: 'noufh',
  lines: [
    { account: '5310-200', debit: 1842600, credit: 0, memo: 'Subcontractor costs — November certified work' },
    { account: '5420-100', debit: 386400, credit: 0, memo: 'Utilities — November consumption' },
    { account: '5210-300', debit: 240000, credit: 0, memo: 'Professional fees — interim audit fee accrual' },
    { account: '2210-100', debit: 0, credit: 2469000, memo: 'Accrued expenses — November accruals control' },
  ],
};

route('POST', '/api/actions/post-journal', async (req, res, ctx) => {
  const existing = await store.get('SELECT id FROM journals WHERE id = ?', [JV.id]);
  if (existing) return fail(res, 409, 'voucher ' + JV.id + ' has already been posted');

  const preparer = await store.get('SELECT id FROM users WHERE username = ?', [JV.preparedBy]);
  if (preparer && Number(preparer.id) === Number(ctx.user.id)) {
    await audit(req, ctx.user, { module: 'M10 · Controls', action: 'SoD violation blocked', ref: JV.id,
      before: 'awaiting approval', after: 'refused — preparer cannot approve their own voucher' });
    return fail(res, 403, 'segregation of duties: you prepared this voucher, so you cannot approve it', { sod: true });
  }
  if (!can(ctx.user, 'approve')) return fail(res, 403, 'your role cannot approve a manual journal');

  const debit = JV.lines.reduce((a, l) => a + l.debit, 0);
  const credit = JV.lines.reduce((a, l) => a + l.credit, 0);
  if (Math.round((debit - credit) * 100) !== 0)
    return fail(res, 422, 'the voucher does not balance: debits ' + debit + ' against credits ' + credit);

  const per = await store.get('SELECT status FROM periods WHERE entity_id = ? AND period = ?', [JV.entity, JV.period]);
  if (per && per.status !== 'open')
    return fail(res, 409, 'period ' + JV.period + ' is ' + per.status + ' — the voucher cannot be posted into it');

  await store.tx(async t => {
    await t.run('INSERT INTO journals(id,ref,period,memo,source,posted_at,posted_by) VALUES(?,?,?,?,?,?,?)',
      [JV.id, JV.id, 'Nov 2025', JV.memo, 'Manual', nowIso(), ctx.user.id]);
    for (const l of JV.lines) {
      await t.run('INSERT INTO journal_lines(journal_id,account,entity_id,debit,credit,memo) VALUES(?,?,?,?,?,?)',
        [JV.id, l.account, JV.entity, l.debit, l.credit, l.memo]);
    }
  });

  await audit(req, ctx.user, { module: 'M12 · General ledger', action: 'Manual journal posted', ref: JV.id,
    before: 'awaiting approval', after: 'posted, SAR ' + debit.toFixed(2) + ' both sides' });
  ok(res, { journal: JV.id, debit: debit, credit: credit, lines: JV.lines.length,
    reversesOn: '2025-12-01', postedBy: ctx.user.username });
}, { auth: true, csrf: true });

/* ── close the accounting period ────────────────────────────────────────────
   Refused while a blocking task is open. The three blocking tasks are real
   state: the payroll run, the allocation journal and the manual voucher. */
route('POST', '/api/actions/close-period', async (req, res, ctx) => {
  if (!can(ctx.user, 'approve')) return fail(res, 403, 'your role cannot close an accounting period');
  const period = '2025-P11';

  const open = await store.query('SELECT entity_id FROM periods WHERE period = ? AND status = ?', [period, 'open']);
  if (!open.length) return fail(res, 409, 'period ' + period + ' is already closed');

  const blocking = [];
  const payroll = await store.get('SELECT id FROM payroll_runs WHERE period = ? AND status = ?', ['Nov 2025', 'committed']);
  if (!payroll) blocking.push('payroll committed and journal posted');
  const alloc = await store.get('SELECT id FROM journals WHERE id = ?', ['JV-ALLOC-202511']);
  if (!alloc) blocking.push('shared-cost allocation cycle posted');
  const jv = await store.get('SELECT id FROM journals WHERE id = ?', [JV.id]);
  if (!jv) blocking.push('manual journals approved and posted');

  /* An entity may run one month behind the group so a late adjustment lands in
     the right period — E03 October is open for exactly that reason. Anything
     older than one month behind is a blocker. */
  const monthOf = p => Number(String(p).split('-P')[1]) || 0;
  const thisMonth = monthOf(period);
  const prior = await store.query(
    'SELECT entity_id, period FROM periods WHERE period < ? AND status = ?', [period, 'open']);
  const lagging = [];
  for (const r of prior) {
    if (monthOf(r.period) < thisMonth - 1) blocking.push(r.entity_id + ' ' + r.period + ' is still open');
    else lagging.push(r.entity_id + ' ' + r.period);
  }

  if (blocking.length) {
    await audit(req, ctx.user, { module: 'M12 · Period close', action: 'Close refused', ref: period,
      before: 'open', after: blocking.length + ' blocking task(s) open' });
    return fail(res, 409, 'the period cannot be closed — ' + blocking.length + ' blocking task(s) open: ' +
      blocking.join('; '), { blocking: blocking });
  }

  const closedAt = nowIso();
  await store.tx(async t => {
    await t.run('UPDATE periods SET status = ?, closed_by = ?, closed_at = ? WHERE period = ? AND status = ?',
      ['closed', ctx.user.id, closedAt, period, 'open']);
  });
  await audit(req, ctx.user, { module: 'M12 · Period close', action: 'Period closed', ref: period,
    before: 'open', after: 'closed by ' + ctx.user.username + ' — ledger now rejects postings dated in it' });
  ok(res, { period: period, entities: open.map(r => r.entity_id), closedAt: closedAt,
    closedBy: ctx.user.username, laggingEntities: lagging });
}, { auth: true, csrf: true });

/* ── run the receivables dunning cycle ──────────────────────────────────────
   Levels follow the ageing; level 3 applies a credit hold, level 4 refers to
   legal. Government debtors are excluded and settled through Etimad. */
const DUNNING = [
  { level: 1, action: 'Courtesy reminder', customers: 118, invoices: 174, amount: 21360000 },
  { level: 2, action: 'First formal notice', customers: 61, invoices: 88, amount: 11480000 },
  { level: 3, action: 'Final demand, credit hold', customers: 24, invoices: 34, amount: 5920000 },
  { level: 4, action: 'Referral to legal', customers: 11, invoices: 22, amount: 5900000 },
];

route('POST', '/api/actions/run-dunning', async (req, res, ctx) => {
  if (!can(ctx.user, 'approve')) return fail(res, 403, 'your role cannot run the dunning cycle');
  const period = 'Nov 2025';
  const existing = await store.get('SELECT id FROM dunning_runs WHERE period = ?', [period]);
  if (existing) return fail(res, 409, 'the November dunning cycle has already been run');

  const letters = DUNNING.reduce((a, d) => a + d.invoices, 0);
  const customers = DUNNING.reduce((a, d) => a + d.customers, 0);
  const amount = DUNNING.reduce((a, d) => a + d.amount, 0);
  const holds = DUNNING[2].customers;
  const legal = DUNNING[3].customers;

  await store.tx(async t => {
    await t.run(`INSERT INTO dunning_runs(period,letters,customers,amount,holds,legal,run_by,run_at)
                 VALUES(?,?,?,?,?,?,?,?)`,
      [period, letters, customers, amount, holds, legal, ctx.user.id, nowIso()]);
    /* a level-3 account cannot have an order released against it */
    await t.run("UPDATE documents SET state = 'credit-hold' WHERE doc_type = 'SO' AND state = 'released'", []);
  });

  await audit(req, ctx.user, { module: 'M3 · Receivables', action: 'Dunning cycle run', ref: period,
    before: 'not run', after: letters + ' letters, ' + holds + ' credit holds, ' + legal + ' legal referrals' });
  ok(res, { period: period, letters: letters, customers: customers, amount: amount,
    holds: holds, legal: legal, levels: DUNNING, excluded: 4 });
}, { auth: true, csrf: true });

/* ── post the stock count variance ──────────────────────────────────────────
   Values the counted difference and writes it to inventory and cost of sales. */
route('POST', '/api/actions/post-stock-count', async (req, res, ctx) => {
  if (!can(ctx.user, 'post')) return fail(res, 403, 'your role cannot post an inventory adjustment');
  const period = 'Nov 2025';
  const existing = await store.get('SELECT id FROM stock_counts WHERE period = ?', [period]);
  if (existing) return fail(res, 409, 'the November count variance has already been posted');

  const per = await store.get('SELECT status FROM periods WHERE entity_id = ? AND period = ?', ['E01', '2025-P11']);
  if (per && per.status !== 'open')
    return fail(res, 409, 'period 2025-P11 is ' + per.status + ' — the adjustment cannot be posted into it');

  const variance = -260000;          /* shortfall, valued at weighted average cost */
  const jid = 'JV-STOCK-202511';
  await store.tx(async t => {
    await t.run('DELETE FROM journal_lines WHERE journal_id = ?', [jid]);
    await t.run('DELETE FROM journals WHERE id = ?', [jid]);
    await t.run('INSERT INTO journals(id,ref,period,memo,source,posted_at,posted_by) VALUES(?,?,?,?,?,?,?)',
      [jid, jid, period, 'November stock count variance', 'Inventory', nowIso(), ctx.user.id]);
    const jl = 'INSERT INTO journal_lines(journal_id,account,entity_id,debit,credit,memo) VALUES(?,?,?,?,?,?)';
    await t.run(jl, [jid, '5010-100', 'E01', Math.abs(variance), 0, 'Stock shortfall written to cost of sales']);
    await t.run(jl, [jid, '1310-100', 'E01', 0, Math.abs(variance), 'Inventory reduced to counted quantity']);
    await t.run(`INSERT INTO stock_counts(period,lines_counted,lines_variance,variance,posted_by,posted_at)
                 VALUES(?,?,?,?,?,?)`, [period, 1184, 5, variance, ctx.user.id, nowIso()]);
  });

  await audit(req, ctx.user, { module: 'M13 · Inventory', action: 'Stock count variance posted', ref: jid,
    before: 'inventory 88,960,000', after: 'inventory 88,700,000 — shortfall SAR 260,000 to cost of sales' });
  ok(res, { journal: jid, variance: variance, linesCounted: 1184, linesOutsideTolerance: 5,
    uncounted: 8, closing: 88700000 });
}, { auth: true, csrf: true });

/* ── what-if sandbox ─────────────────────────────────────────────────────────
   Runs a named calculation server-side on figures the client typed. Read-only:
   it touches no table, so it is open to every signed-in role including the
   auditor. */
route('POST', '/api/calc', async (req, res, ctx) => {
  const body = await readJson(req);
  const name = String(body.name || '');
  const input = (body.input && typeof body.input === 'object') ? body.input : {};
  let result;
  try {
    result = CALC.run(name, input);
  } catch (e) {
    return fail(res, 400, e.message || 'no such calculation');
  }
  ok(res, { name: name, result: result, computedBy: 'server', driver: S.DRIVER });
}, { auth: true, csrf: true });

route('POST', '/api/actions/reset', async (req, res, ctx) => {
  if (!can(ctx.user, 'admin')) return fail(res, 403, 'only the controller may reset the demonstration');
  await store.tx(async t => {
    await t.run('DELETE FROM payslips', []);
    await t.run('DELETE FROM payroll_runs', []);
    await t.run('DELETE FROM journal_lines', []);
    await t.run('DELETE FROM journals', []);
    await t.run("UPDATE documents SET state='pending', approved_by=NULL WHERE doc_type='PR'", []);
    await t.run("UPDATE documents SET state='credit-hold' WHERE doc_type='SO'", []);
    await t.run("UPDATE budgets SET committed=2960000 WHERE cost_centre='CC-2200'", []);
    await t.run("UPDATE egs_units SET icv=48211 WHERE id='EGS-RUH-BO1'", []);
    await t.run("UPDATE egs_units SET icv=20144 WHERE id='EGS-JED-BO1'", []);
    await t.run("UPDATE egs_units SET icv=8102  WHERE id='EGS-DMM-BO1'", []);
    await t.run('DELETE FROM dunning_runs', []);
    await t.run('DELETE FROM stock_counts', []);
    await t.run("UPDATE periods SET status='open', closed_by=NULL, closed_at=NULL WHERE period='2025-P11'", []);
    await t.run("UPDATE periods SET status='open', closed_by=NULL, closed_at=NULL WHERE entity_id='E03' AND period='2025-P10'", []);
  });
  /* rebuild the invoices from the opening specifications, so amended lines,
     quantities and VAT rates are genuinely restored — not just the status */
  if (SCREEN_SPECS) await S.loadScreens(SCREEN_SPECS);
  await audit(req, ctx.user, { module: 'Administration', action: 'Demonstration reset', ref: '—', after: 'opening state restored' });
  ok(res, { ok: true });
}, { auth: true, csrf: true });

/* ─────────────────────────── server ─────────────────────────── */
const handler = async (req, res) => {
  const started = Date.now();
  const rid = crypto.randomBytes(6).toString('hex');
  req.__ip = TRUST_PROXY
    ? ((req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '')
    : (req.socket.remoteAddress || '');

  let pathname = '/';
  try { pathname = new URL(req.url, 'http://' + (req.headers.host || 'localhost')).pathname; }
  catch (e) { return fail(res, 400, 'bad request'); }

  res.on('finish', () => {
    if (pathname.indexOf('/api/') === 0)
      log('info', 'request', { rid: rid, m: req.method, p: pathname, s: res.statusCode, ms: Date.now() - started });
  });

  if (pathname.indexOf('/api/') !== 0) return serveStatic(req, res, pathname);

  const m = match(req.method, pathname);
  if (!m) return fail(res, 404, 'no such endpoint');

  const ctx = { params: m.params, user: null };
  try {
    ctx.user = await currentUser(req);
    if (m.r.opts.auth && !ctx.user) return fail(res, 401, 'not signed in');
    if (m.r.opts.csrf) {
      const token = req.headers['x-csrf-token'];
      if (!ctx.user || !token || token !== ctx.user.csrf) return fail(res, 403, 'invalid CSRF token');
    }
    await m.r.handler(req, res, ctx);
  } catch (e) {
    if (res.headersSent) return;
    if (e && e.http) return fail(res, e.http, e.message);
    const ref = crypto.randomBytes(4).toString('hex');
    log('error', 'unhandled', { rid: rid, ref: ref, p: pathname, err: String((e && e.stack) || e) });
    fail(res, 500, 'internal error', { ref: ref });
  }
};

const server = http.createServer(handler);
server.headersTimeout = 20000;
server.requestTimeout = 30000;

/* Bringing the database up is separate from opening a port, so the same
   application can run behind a serverless platform that never calls listen.
   The promise is memoised: a warm instance pays this cost once. */
let readyPromise = null;
function ready() {
  if (!readyPromise) {
    readyPromise = (async function boot() {
      await S.migrate();
      const fresh = await S.seed();
      const rehashed = await S.syncPassword();
      if (rehashed) log('info', 'demonstration password changed', { users: rehashed });
      let specs = null;
      try {
        const src = fs.readFileSync(path.join(ROOT, 'assets/js/data/screens.js'), 'utf8');
        specs = JSON.parse(src.slice(src.indexOf('window.SCREENS =') + 16).replace(/;\s*$/, ''));
      } catch (e) { log('warn', 'screen specifications unavailable', { err: e.message }); }
      SCREEN_SPECS = specs;
      if (specs) await S.loadScreens(specs);
      return { fresh: fresh, screens: specs ? specs.length : 0 };
    })().catch(e => { readyPromise = null; throw e; });
  }
  return readyPromise;
}

async function start() {
  try {
    const { fresh, screens } = await ready();
    const specs = { length: screens };

    server.listen(PORT, HOST, () => {
      log('info', 'listening', { driver: S.DRIVER, at: S.LOCATION, port: PORT, seeded: fresh, screens: specs ? specs.length : 0 });
      console.log('\n  RITCO Financial Suite');
      console.log('  ─────────────────────────────────────────────');
      console.log('  http://localhost:' + PORT);
      console.log('  ' + (specs ? specs.length : 0) + ' screens · ' + S.DRIVER + ' · ' + S.LOCATION);
      console.log('  sign in as  falotaibi / demo1234   (controller)\n');
    });
  } catch (e) {
    log('error', 'failed to start', { err: String((e && e.stack) || e) });
    process.exit(1);
  }
}

/* Only take a port when this file is the program being run. */
if (require.main === module) start();

let closing = false;
function shutdown(sig) {
  if (closing) return; closing = true;
  log('info', 'shutting down', { sig: sig });
  server.close(async () => { try { await store.close(); } catch (e) { } process.exit(0); });
  setTimeout(() => process.exit(0), 8000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', r => log('error', 'unhandledRejection', { err: String(r) }));

module.exports = { server: server, handler: handler, ready: ready, start: start };
