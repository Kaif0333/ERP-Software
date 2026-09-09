# RITCO Financial Suite — client demonstration

A working prototype of the ERP: the ten modules in your client's specification,
**Module 11 CRM & Order-to-Cash** which was missing from it, and four more that
any finance system needs and the specification did not ask for — **General
Ledger & Close**, **Inventory & Warehouse**, **Master Data & Workflow**, and the
budgeting, Zakat and government-portal screens inside the existing modules.

**63 screens · 15 modules · 9 live actions · 8 calculators you drive yourself · a real database behind all of it.**

**Live:** <https://erp-software-private.vercel.app>

---

## Two ways to run it

### 1. From the file system — nothing can go wrong in the room

Double-click **`index.html`**. No install, no server, no build, no internet. It
runs in Chrome, Edge or Firefox against the bundled dataset, and every
calculation happens in the browser.

### 2. With the server — what you show a technical buyer

```bash
npm start                 # SQLite, no other software needed
```

Then open <http://localhost:4317>. The interface signs in, reads its screens from
the database, and every action becomes a server-side transaction. The top bar
tells you which mode you are in — **Live · sqlite** or **Local dataset** — and it
never claims a browser calculation was a server one.

**Sign-in identities** (all password `demo1234`):

| Username | Person | Role | What it demonstrates |
|---|---|---|---|
| `falotaibi` | Faisal Al-Otaibi | Group Financial Controller | The main account — can approve, post, run payroll |
| `noufh` | Nouf Al-Harbi | Financial Accountant | Prepares the journal she is then refused permission to approve |
| `nalharbi` | Nasser Al-Harbi | Procurement Officer | Raises requisitions, cannot approve them |
| `salqahtani` | Sara Al-Qahtani | Sales Manager | Order-to-cash; cannot override a credit limit |
| `maldosari` | Maha Al-Dosari | Internal Auditor | Read-only — every write is refused |
| `acfo` | Abdullah Al-Rashid | Chief Financial Officer | The only role that can override a credit limit |

Sign in as the auditor and press any live action: the refusal is real, comes from
the server, and is written to the audit log.

### PostgreSQL and Docker

```bash
docker compose up --build -d      # PostgreSQL 17 + the app, one command
```

The seed runs only against an empty database, so if you have started an earlier
build, clear the volume first or the new demonstration data will not appear:

```bash
docker compose down -v && docker compose up --build -d
```

Or point the app at an existing PostgreSQL:

```bash
npm run start:pg                  # DB_DRIVER=postgres, PG* environment variables
```

The same schema, the same guarantees and the same 48 API checks pass on both
drivers. The container runs as an unprivileged user and has a health check on
`/api/ready`.

**Before each client, use the reset action** (controller only) — it restores the
opening state, including invoice lines you amended and periods you closed.

---

## The twenty-six-beat walkthrough

Press **Guided walkthrough** in the top bar. It drives the navigation — one point
per screen, arrow keys or Next to advance, Escape to leave. Break out to answer a
question and resume where you were.

The beats marked **LIVE** are the ones that sell it. Let the client press the
button.

| # | Screen | The point it proves |
|---|---|---|
| 1 | Group overview | Every figure is posted from a module, not typed |
| 2 | **What-if sandbox** | Hand them the keyboard — eight calculators, their numbers |
| 3 | Profit or loss | Expense by function; Zakat and income tax split 82/18 |
| 4 | Financial position | It balances — 612,400,000 both sides, both years |
| 5 | Trial balance | Debits = credits; the movement column nets to nil |
| 6 | Changes in equity | Closes at 343,500,000 — the balance sheet figure |
| 7 | **Journal voucher — LIVE** | Must balance, period must be open, preparer cannot approve |
| 8 | **Period close — LIVE** | Refuses and names what is outstanding |
| 9 | Intercompany & consolidation | Three ledgers to one set of accounts |
| 10 | ZATCA tax invoice | UUID, ICV, hash chain, QR TLV, Arabic per Article 53(5) |
| 11 | **ZATCA console — LIVE** | Clear an invoice; counter and hash chain advance |
| 12 | VAT & WHT workbench | The return is assembled from cleared documents |
| 13 | Zakat & income tax | 2.5776%, the floor and ceiling tested, ties to the P&L |
| 14 | Government portals | Eight platforms, what is filed and when it is due |
| 15 | **Payroll — LIVE** | Two GOSI schemes; WPS file per disbursing bank |
| 16 | **Requisition — LIVE** | Approval commits budget through an encumbrance |
| 17 | Budget & forecast | The budget is the control the requisition just tested |
| 18 | **Stock count — LIVE** | Variance posts; inventory closes at 88,700,000 |
| 19 | **Cost allocation — LIVE** | Drivers redistribute the pool and post to the ledger |
| 20 | IFRS 16 schedule | Interest and principal computed period by period |
| 21 | CRM pipeline | The sell side the base specification was missing |
| 22 | Customer 360 | One customer record shared by finance and sales |
| 23 | **Order-to-cash — LIVE** | The credit gate blocks the order, it does not warn |
| 24 | Approvals inbox | Everything waiting on one person, across six modules |
| 25 | Master data governance | The vendor bank change, and the controls around it |
| 26 | Audit trail | Everything they just did is in the immutable log |

---

## The nine live actions

Each one is a real transaction. Against the server it runs in a database
transaction, writes an audit row, and refuses on policy where it should.

| Action | Where | What it does, and what it refuses |
|---|---|---|
| Run payroll | HR payroll run | Gross-to-net across 1,247 employees, both GOSI schemes, WPS file per bank, journal posted. Refuses a second run. |
| Clear an invoice | ZATCA console | Advances the invoice counter and the previous-invoice hash, submits for clearance. |
| Approve a requisition | Requisition detail | Checks the budget, raises the encumbrance. **Refuses if you raised it** — reported as a control violation, not a permissions error. |
| Credit check | Order-to-cash | Aggregates exposure against the limit and **blocks the release**. Only the CFO can override. |
| Cost allocation | Cost centre allocation | Distributes the pool on real drivers and posts the journal. |
| Post a journal | Journal voucher | Must balance to the halala, the period must be open, and the preparer cannot approve their own voucher. |
| Close the period | Period close | **Refuses while a blocking task is open** and names each one. Locks the ledger when it succeeds. |
| Run dunning | Dunning & statements | Assigns levels, applies credit holds, refers to legal, excludes government debtors. |
| Post the stock count | Goods movements | Values the counted difference and writes it to cost of sales. |

---

## Putting your own numbers in

**Overview → What-if sandbox** is the screen to hand the client the keyboard on.
Eight calculators, thirty-seven inputs, every result recomputing as they type:

| Calculator | What they can prove to themselves |
|---|---|
| Gross-to-net | Raise the basic past SAR 40,000 and the contributory wage stops at the ceiling while gross keeps climbing. Switch the GOSI scheme and the 2025 reform costs half a point each side. |
| End-of-service | Set resignation and drag the service past two, five and ten years — the entitlement steps 0, a third, two thirds, full. |
| VAT on a line | Standard, reduced, zero-rated export. |
| Zakat | Switch the year from Gregorian to Hijri and the rate drops from 2.5776% to 2.5%. |
| IFRS 16 lease | Set the discount rate to zero and the present value equals the payments exactly. |
| Depreciation | Straight line against the ZATCA reducing-balance pool — the gap is the deferred tax. |
| Credit exposure | Lower the limit until the decision flips from RELEASED to BLOCKED. |
| Withholding tax | Category rates, and treaty relief where a certificate is held. |

The formulas live in **one file that both sides load** — the browser as
`window.Calc`, the server with `require`. There is no second implementation to
drift. When the API is connected each calculator also sends the inputs to the
server and the panel reports **"the server computed the same figures"**; if the
two ever disagreed it would say so rather than hide it.

Beyond the sandbox, invoice **quantity, unit price and VAT rate** are editable
directly on the three invoice screens, and the change flows through the line, the
totals and the QR payload.

---

## What is genuinely live

Figures are **computed, not hardcoded**. Change an input and the output moves.

- **VAT** calculates at 15% on every line of every invoice
- **GOSI** applies two schemes: Saudi nationals registered before 3 July 2024 at
  9.75% / 11.75%, those registered on or after it at 10.25% / 12.25% for this
  run, rising half a point a year to 2028; expatriates carry employer
  occupational-hazard cover at 2% only. Assessed on basic plus housing, capped at
  SAR 45,000.
- **Zakat** at 2.5776% — 2.5% grossed up by 365/354 because the year is Gregorian
- **EOSB** accrues on the Labour Law service bands
- **The ZATCA chain** advances — clear an invoice and the counter increments and
  the previous-invoice hash re-derives
- **Cross-screen consequence** — run the payroll, then open the audit trail and
  the entry is there; the journal is posted and the trial balance still balances

Against the server, state is in the database and survives a browser refresh, a
sign-out, and a restart. Offline, it persists to the browser.

**Everything is interactive.**
- **Change values.** Click a quantity or unit price on any invoice and type a new
  number. The line, the VAT, the total and the QR payload all recompute — on the
  server when it is connected, and the toast says so.
- **What-if the VAT rate.** 15% / 5% / 0% (zero-rated export); everything follows.
- **Sort** any column, **filter** any long table, **click any row** to drill in.
- **Export CSV** downloads the screen as a real UTF-8 file that opens in Excel
  with the Arabic intact.
- **Print** produces a clean paginated document, or save as PDF.
- `Ctrl+K` searches all 63 screens, including the contents of their tables.

---

## The modules

| | Module | Screens |
|---|---|---|
| — | Group Overview | 1 |
| M1 | Financial Statements — P&L, position, cash flows, **changes in equity**, trial balance | 6 |
| M12 | **General Ledger & Close** — journal voucher, chart of accounts, period close, intercompany & consolidation | 4 |
| M9 | Management Reporting — executive KPIs, dimensional, reporting pack, **budget & forecast** | 4 |
| M3 | Treasury & Working Capital — liquidity, bank reconciliation, AR, AP, **dunning & statements** | 5 |
| M2 | Procurement — pipeline, requisition, RFQ, 3-way match, local content | 5 |
| M13 | **Inventory & Warehouse** — stock valuation, goods movements & count | 2 |
| M4 | Cost Accounting — variance, allocation, job costing | 3 |
| M5 | Fixed Assets & Leases — register, depreciation, movement, IFRS 16 ×2 | 5 |
| M6 | Project Accounting — portfolio, detail, WIP capitalisation | 3 |
| M11 | CRM & Order-to-Cash — cockpit, pipeline, opportunity, customer 360, CPQ, order-to-invoice, campaigns, service | 8 |
| M7 | HR & Payroll — workforce, master, payroll run, WPS & GOSI, EOSB | 5 |
| M8 | KSA Statutory Compliance — ZATCA console, tax invoice, VAT & WHT, **Zakat & income tax**, **government portals** | 5 |
| M10 | Audit, Security & Controls — audit trail, SoD matrix, access governance | 3 |
| M14 | **Master Data & Workflow** — approvals inbox, master data governance, source documents | 3 |

---

## What the server actually enforces

- **Passwords** hashed with scrypt; the session cookie is HttpOnly, SameSite
  strict, and paired with a double-submit CSRF token
- **Login throttling** per IP, with backoff
- **Role permissions** — six roles, and the auditor genuinely cannot write
- **Segregation of duties evaluated before the role check**, so a self-approval
  is reported and logged as a control violation rather than a missing privilege
- **An append-only audit log** — a database trigger rejects UPDATE and DELETE on
  it, on both SQLite and PostgreSQL
- **The ZATCA counter is unique per device** — a partial unique index on
  `(egs_id, icv)` makes a duplicated invoice counter impossible, not merely
  unlikely
- **Every journal balances or the transaction rolls back**

---

## What was verified before delivery

Every check is automated and was re-run against the final build.

| Check | Result |
|---|---|
| Table totals foot — 187 numeric columns | pass |
| Invoice arithmetic, VAT at exactly 15% | pass, 3 invoices |
| Balance sheet balances, P&L and equity chains foot | pass, 18 statements |
| Cross-module consistency — 21 tracked concepts | pass, no contradictions |
| QR codes decoded back to the exact printed TLV payload | pass, 3 of 3 |
| All 63 screens render, no console errors, no repeated headings, nothing overflows | pass |
| Every screen scrolls to the bottom under a real mouse wheel | pass |
| ~900 sort clicks, every filter box, every drill-down row | pass |
| Editing a value recomputes the invoice, totals and QR payload | pass |
| API — 48 checks including every refusal | pass on SQLite **and** PostgreSQL |
| The nine live actions, their refusals, and their audit rows | pass |
| Full stack in a real browser: sign in, edit, act, export, sign out | pass |
| All 26 walkthrough beats land on a populated screen | pass |
| Light and dark theme, contrast 16.9:1 | pass |
| No horizontal overflow at 1280 / 1024 / 768 px | pass |
| Docker Compose stack healthy, non-root, on PostgreSQL | pass |

The dataset is internally consistent: the trial balance balances, the subledgers
agree to it, the asset register and lease schedules tie to the balance sheet,
depreciation reconciles EBITDA to operating profit, the consolidation bridge
lands on the reported revenue and profit, the equity statement closes on the
balance sheet figure, and the Zakat computation lands on the charge in the income
statement.

---

## Deploying it

### Already deployed — with its database

<https://erp-software-ksa.vercel.app> runs against managed PostgreSQL, so the
live site is the real thing: sign-in, six roles, segregation of duties enforced
by the server, and the audit log. The top bar reads **Live · postgres**.

The demonstration password is **not** the built-in one and is not in this
repository. It is set as `DEMO_PASSWORD` in the Vercel project; change it there
and redeploy, and every user's password changes with it. The sign-in screen
still lists the identities but no longer fills the password in, because on a
public URL that would hand control to anyone who opened the link.

Before a client, sign in as the controller and use the reset action — it
restores the opening state including amended invoices and closed periods.

### Previously



<https://erp-software-ksa.vercel.app> — pushed to Vercel and connected to
this repository, so every push to `main` redeploys. It runs in static mode:
all 63 screens, all nine live actions and the sandbox work, and the badge reads
**Local dataset** because no database is attached yet.

**To switch the backend on**, set one environment variable in the Vercel project
and redeploy:

```
DATABASE_URL = postgres://user:password@host:5432/database
```

Any managed PostgreSQL works — Neon, Supabase, Railway, Render, RDS. TLS is
enabled automatically for anything that is not localhost. On the first request
the server migrates the schema, seeds the demonstration data and starts serving
sign-in, the permission and segregation-of-duties refusals, and the audit log.
Until then `/api/*` answers 503 with an explanation and the interface falls back
to the bundled dataset rather than appearing broken.

Use a database created for this demonstration. The schema is seeded on an empty
database and is not something to point at a system that holds anything else.

### The quickest — a static site, no server

The demonstration runs completely from static files: all 63 screens, all nine
live actions and the sandbox execute in the browser against the bundled dataset.
Verified against a plain file server with no API at all.

Connect this repository to **Netlify**, **Cloudflare Pages** or **Vercel** with:

| Setting | Value |
|---|---|
| Build command | *(leave empty)* |
| Output / publish directory | `.` |

Nothing else. Routing is hash-based, so no rewrite rules are needed. **GitHub
Pages** works too, but Pages on a private repository requires a paid plan — the
three hosts above serve private repositories on their free tiers.

What you give up: server-side sign-in, the database, and the server enforcing
the permission and segregation-of-duties refusals. The interface says
**Local dataset** in that mode and never claims otherwise.

### The full stack — server, database, sign-in

**Render** reads `render.yaml` in this repository:

*New → Blueprint → select this repo.* It builds the Dockerfile, runs the app
unprivileged and health checks `/api/ready`. It defaults to SQLite, which needs
no other service and reseeds on every deploy, so the demonstration looks
identical each time. Uncomment the database block in `render.yaml` to switch to
PostgreSQL.

**Railway**, **Fly.io** and any other Docker host work the same way — the image
listens on `$PORT` and needs no arguments.

Set `DEMO_PASSWORD` in the host's dashboard rather than shipping the default,
and leave `TRUST_PROXY=1` so login throttling sees the real client address.

---

## Be straight about these if asked

- **This is a demonstration, not the finished system.** The workflows are real
  but narrow: one requisition, one voucher, one payroll period.
- **The entity selector** relabels the reporting scope; it does not
  re-consolidate the figures on the fly.
- **The Arabic interface toggle** is a placeholder. Arabic *content* is
  throughout — names, invoice lines, statement labels — but the full RTL
  interface is specified, not built here.
- **The government portals are modelled, not connected.** No live call is made to
  ZATCA, GOSI, Qiwa, Muqeem, Mudad, Etimad or Qawaem.
- Every regulatory statement needs confirming with the client's Saudi tax and
  legal counsel before it goes into a contract.

---

## What is in the folder

```
index.html              open this, or serve it
server/
  server.js             API and static host — zero dependencies beyond pg
  store.js              schema, seed and the data layer for both databases
  engine.js             VAT, payroll, GOSI, EOSB, ZATCA hashing, credit, allocation
assets/css/             base tokens · shell · block renderers
assets/js/core/         format · icons · charts · store · blocks · qr
                        calc (shared formulas) · calcui (the sandbox)
                        api · flows (live actions) · interact · tables · tour · shell
assets/js/data/         screens.js — all 63 screen definitions
Dockerfile              multi-stage, non-root, health-checked
docker-compose.yml      PostgreSQL 17 + the app
```

No frameworks and no charting library. Charts are hand-drawn SVG rendered at
their measured pixel width, so axis type is never scaled down. The QR encoder is
a full ISO/IEC 18004 implementation — the codes on the invoices are genuine and
scan with any phone. The splash is a guilloché engraving, the interference
pattern used on banknotes and share certificates, drawn on canvas with real 3D
rotation.
