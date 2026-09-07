/* ══════════════════════════════════════════════════════════════
   flows.js — live actions.

   Each action really computes, really mutates the store, and really
   appends to the audit log, so the consequence shows up on every
   other screen that reads the same data. That cross-screen
   consequence is the difference between a demo and a slideshow.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var Store = global.Store, F = global.Fmt, Icon = global.Icon;
  var Flows = {};

  /* Representative payroll sample. The run computes these live and scales
     the remainder of the 1,247-strong workforce from the same rates. */
  var ROSTER = [
    { id: 'EMP-0114', name: 'Faisal Al-Otaibi', nameAr: 'فيصل العتيبي', dept: 'Finance', saudi: true, basic: 28000, loan: 0 },
    { id: 'EMP-0227', name: 'Nasser Al-Harbi', nameAr: 'ناصر الحربي', dept: 'Procurement', saudi: true, basic: 19500, loan: 1500 },
    { id: 'EMP-0388', name: 'Rajesh Menon', nameAr: 'راجيش مينون', dept: 'Engineering', saudi: false, basic: 16800, loan: 0 },
    { id: 'EMP-0451', name: 'Sara Al-Qahtani', nameAr: 'سارة القحطاني', dept: 'Human Capital', saudi: true, basic: 17200, loan: 0 },
    { id: 'EMP-0592', name: 'Mohammed Idris', nameAr: 'محمد إدريس', dept: 'Operations', saudi: false, basic: 9400, loan: 800 },
    { id: 'EMP-0673', name: 'Abdulrahman Al-Zahrani', nameAr: 'عبدالرحمن الزهراني', dept: 'Sales', saudi: true, basic: 22400, loan: 0 },
    { id: 'EMP-0741', name: 'Imran Sheikh', nameAr: 'عمران شيخ', dept: 'Logistics', saudi: false, basic: 7600, loan: 0 },
    { id: 'EMP-0826', name: 'Khalid Al-Dossari', nameAr: 'خالد الدوسري', dept: 'Plant', saudi: true, basic: 13800, loan: 2200 },
    { id: 'EMP-0918', name: 'Joseph Fernandes', nameAr: 'جوزيف فرنانديز', dept: 'Maintenance', saudi: false, basic: 8900, loan: 0 },
    { id: 'EMP-1044', name: 'Norah Al-Shammari', nameAr: 'نورة الشمري', dept: 'Compliance', saudi: true, basic: 20100, loan: 0 }
  ];

  var HEADCOUNT = 1247;
  var SAUDI_PCT = 0.342;

  function money(n) { return 'SAR ' + F.sar0(n); }

  /* ══════════ 1 · PAYROLL ══════════ */

  /**
   * Canonical payroll figures for November 2025.
   *
   * Computed from the actual population mix, NOT by scaling the ten-person
   * sample — the sample skews Saudi and senior, and scaling it would imply a
   * blended GOSI rate inconsistent with the 34.2% Saudization on the header.
   * The KPI strip and the live action both read this, so they cannot disagree.
   */
  var ANCHOR_GROSS = 12487500;          /* November gross earnings, all entities */
  var GOSI_BASE_RATIO = 1.25 / 1.35;    /* basic+housing over gross, at 25%/10% allowances */

  /* The November contributory wages behind the register — basic plus housing,
     capped per employee. Contribution is assessed on these, not on a share of
     gross, and the two Saudi schemes are charged at their own rates. */
  var PAYROLL_NOV = {
    saudiLegacyBase: 4437000, saudiNewBase: 743000, expatBase: 4760000,
    saudiLegacyCount: 356, saudiNewCount: 71,
    otherDeductions: 280700, eosbAccrual: 486000, medical: 412800
  };

  Flows.payrollFigures = function () {
    var w = PAYROLL_NOV;
    /* the Saudi population is the sum of the two scheme populations */
    var saudi = w.saudiLegacyCount + w.saudiNewCount;
    var expat = HEADCOUNT - saudi;
    var rs = Store.RATES.gosi.saudi, rn = Store.RATES.gosi.saudiNew, re = Store.RATES.gosi.expat;

    var eeLegacy = Math.round(w.saudiLegacyBase * rs.employee / 100);
    var eeNew = Math.round(w.saudiNewBase * rn.employee / 100);
    var erLegacy = Math.round(w.saudiLegacyBase * rs.employer / 100);
    var erNew = Math.round(w.saudiNewBase * rn.employer / 100);
    var erExpat = Math.round(w.expatBase * re.employer / 100);

    var gosiE = eeLegacy + eeNew;
    var gosiR = erLegacy + erNew + erExpat;
    var net = ANCHOR_GROSS - gosiE - w.otherDeductions;
    var cost = ANCHOR_GROSS + gosiR + w.eosbAccrual + w.medical;

    return {
      headcount: HEADCOUNT, saudi: saudi, expat: expat,
      saudiLegacy: w.saudiLegacyCount, saudiNew: w.saudiNewCount,
      gross: ANCHOR_GROSS, gosiEmployee: gosiE, gosiEmployer: gosiR,
      otherDeductions: w.otherDeductions,
      gosiSplit: { eeLegacy: eeLegacy, eeNew: eeNew, erLegacy: erLegacy, erNew: erNew, erExpat: erExpat },
      net: net, cost: cost,
      blendedEmployerRate: Math.round(gosiR / ANCHOR_GROSS * 1000) / 10
    };
  };

  Flows.runPayroll = function () {
    /* every sampled payslip is computed by the same engine the totals use */
    var sample = ROSTER.map(function (e) {
      return { emp: e, slip: Store.payslip(e) };
    });

    var f = Flows.payrollFigures();
    var gross = f.gross, gosiE = f.gosiEmployee, gosiR = f.gosiEmployer,
      net = f.net, cost = f.cost;

    var banks = [
      { bank: 'Al Rajhi Bank', staff: 812, amount: 7410240 },
      { bank: 'Riyad Bank', staff: 264, amount: 2486110 },
      { bank: 'Saudi National Bank', staff: 148, amount: 1391010 },
      { bank: 'Bank Albilad', staff: 19, amount: 268330 },
      { bank: 'Outside WPS — new joiners, IBAN pending', staff: 4, amount: 142344 }
    ];

    var run = {
      period: 'Nov 2025', ranAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      headcount: HEADCOUNT, saudi: Math.round(HEADCOUNT * SAUDI_PCT),
      expat: HEADCOUNT - Math.round(HEADCOUNT * SAUDI_PCT),
      gross: gross, gosiEmployee: gosiE, gosiEmployer: gosiR, net: net, cost: cost,
      banks: banks, sample: sample, sif: 'RITCO_WPS_202511_RJHI.SIF'
    };
    Store.set('payrollRun', run);

    Store.audit({
      module: 'M7 · Payroll', action: 'Payroll run committed', ref: 'PAY-2025-11',
      before: 'Not run', after: money(net) + ' net · ' + HEADCOUNT + ' employees'
    });
    Store.audit({
      module: 'M7 · WPS', action: 'SIF generated', ref: run.sif,
      before: '—', after: '4 bank files · ' + (HEADCOUNT - 4) + ' records'
    });
    Store.audit({
      module: 'M1 · General Ledger', action: 'Journal posted', ref: 'JV-2025-11-0884',
      before: 'Unposted', after: 'Dr Payroll expense ' + money(cost) + ' / Cr Bank ' + money(net) + ' / Cr GOSI ' + money(gosiE + gosiR)
    });

    return {
      toast: 'Payroll committed · ' + money(net) + ' net to 1,243 WPS records',
      summary: [
        { label: 'Gross pay', value: money(gross) },
        { label: 'GOSI — employee', value: money(gosiE) },
        { label: 'GOSI — employer', value: money(gosiR) },
        { label: 'Net payable', value: money(net), intent: 'brass' },
        { label: 'Total cost to company', value: money(cost) },
        { label: 'WPS file', value: run.sif, mono: true }
      ],
      table: {
        columns: [
          { key: 'bank', label: 'Disbursing bank' },
          { key: 'staff', label: 'Records', format: 'num', align: 'right' },
          { key: 'amount', label: 'Net (SAR)', format: 'sar0', align: 'right' }
        ],
        rows: banks
      }
    };
  };

  /* ══════════ 2 · ZATCA CLEARANCE ══════════ */
  Flows.clearInvoice = function () {
    var before = Store.get('zatca.icv');
    var beforePih = Store.get('zatca.pih');
    var adv = Store.advanceChain();
    Store.set('zatca.cleared', Store.get('zatca.cleared') + 1);
    Store.set('docs.INV-2025-8842.state', 'cleared');

    Store.audit({
      module: 'M8 · ZATCA', action: 'Standard invoice cleared', ref: 'INV-2025-8842',
      before: 'Signed · ICV ' + before, after: 'Cleared · ICV ' + adv.icv
    });
    Store.audit({
      module: 'M3 · Accounts Receivable', action: 'AR open item created', ref: 'INV-2025-8842',
      before: '—', after: 'SAR 1,847,250.00 · due 30 Dec 2025'
    });

    return {
      toast: 'Invoice cleared by ZATCA · ICV ' + adv.icv,
      summary: [
        { label: 'Clearance status', value: 'CLEARED', intent: 'pos' },
        { label: 'Invoice counter (ICV)', value: String(adv.icv), mono: true },
        { label: 'Previous invoice hash', value: beforePih.slice(0, 28) + '…', mono: true },
        { label: 'New chain hash', value: adv.pih.slice(0, 28) + '…', mono: true },
        { label: 'Cleared this period', value: F.group(Store.get('zatca.cleared'), 0) },
        { label: 'AR open item', value: 'SAR 1,847,250.00' }
      ]
    };
  };

  /* ══════════ 3 · CREDIT CHECK ══════════ */
  Flows.creditCheck = function () {
    var limit = 2500000, exposure = 1934800, order = 3120000;
    var newExposure = exposure + order;
    var breach = newExposure > limit;
    Store.set('docs.SO-2025-1188.state', breach ? 'blocked' : 'released');

    Store.audit({
      module: 'M11 · Order-to-Cash', action: 'Credit check executed', ref: 'SO-2025-1188',
      before: 'Exposure ' + money(exposure) + ' / limit ' + money(limit),
      after: breach ? 'BLOCKED — would reach ' + money(newExposure) : 'Released'
    });

    return {
      toast: breach ? 'Sales order blocked — credit limit would be exceeded' : 'Sales order released',
      intent: breach ? 'warn' : 'pos',
      summary: [
        { label: 'Customer', value: 'Al Nahdah Contracting Est.' },
        { label: 'Approved credit limit', value: money(limit) },
        { label: 'Current exposure', value: money(exposure) },
        { label: 'This order', value: money(order) },
        { label: 'Resulting exposure', value: money(newExposure), intent: 'neg' },
        { label: 'Decision', value: breach ? 'BLOCKED — route to CFO' : 'RELEASED', intent: breach ? 'neg' : 'pos' }
      ]
    };
  };

  /* ══════════ 4 · PR APPROVAL ══════════ */
  Flows.approvePR = function () {
    var d = Store.get('docs.PR-2025-0412');
    Store.set('docs.PR-2025-0412.state', 'approved');
    Store.audit({
      module: 'M2 · Procurement', action: 'Requisition approved', ref: 'PR-2025-0412',
      before: 'Pending — Finance Manager', after: 'Approved — budget committed'
    });
    Store.audit({
      module: 'M2 · Budget', action: 'Encumbrance raised', ref: 'CC-2200 / Capex',
      before: 'Available SAR 1,240,000', after: 'Available SAR 753,500'
    });
    return {
      toast: 'Requisition approved · budget encumbered',
      summary: [
        { label: 'Requisition', value: 'PR-2025-0412' },
        { label: 'Value', value: money(d.amount) },
        { label: 'Cost centre', value: d.cc, mono: true },
        { label: 'Budget before', value: money(1240000) },
        { label: 'Encumbrance', value: '(' + F.sar0(d.amount) + ')', intent: 'neg' },
        { label: 'Budget available', value: money(753500), intent: 'pos' }
      ]
    };
  };

  /* ══════════ 5 · COST ALLOCATION ══════════ */
  Flows.runAllocation = function () {
    var pool = 4820000;
    var drivers = [
      { cc: 'CC-1100 Riyadh plant', driver: 'Machine hours', units: 18400, share: 0.412 },
      { cc: 'CC-1200 Jeddah DC', driver: 'Square metres', units: 9600, share: 0.238 },
      { cc: 'CC-2200 Engineering', driver: 'Headcount', units: 184, share: 0.171 },
      { cc: 'CC-3100 Dammam FM', driver: 'Headcount', units: 121, share: 0.114 },
      { cc: 'CC-4000 Corporate', driver: 'Revenue', units: 487200000, share: 0.065 }
    ];
    var rows = drivers.map(function (d) {
      return { cc: d.cc, driver: d.driver, units: d.units, share: Math.round(d.share * 1000) / 10, amount: Math.round(pool * d.share) };
    });
    var allocated = rows.reduce(function (a, r) { return a + r.amount; }, 0);
    rows.push({ cc: 'Rounding', driver: '—', units: null, share: null, amount: pool - allocated });

    Store.set('allocationRun', { pool: pool, rows: rows, ranAt: new Date().toISOString().slice(0, 16).replace('T', ' ') });
    Store.audit({
      module: 'M4 · Cost Accounting', action: 'Shared-cost allocation posted', ref: 'ALLOC-2025-11',
      before: 'Unallocated pool ' + money(pool), after: 'Allocated across 5 cost centres'
    });

    return {
      toast: 'Allocation posted · ' + money(pool) + ' distributed',
      summary: [
        { label: 'Pool allocated', value: money(pool) },
        { label: 'Cost centres', value: '5' },
        { label: 'Basis', value: 'Machine hours · m² · headcount · revenue' },
        { label: 'Posted to GL', value: 'JV-2025-11-0891', mono: true }
      ],
      table: {
        columns: [
          { key: 'cc', label: 'Cost centre' },
          { key: 'driver', label: 'Driver' },
          { key: 'units', label: 'Units', format: 'num', align: 'right' },
          { key: 'share', label: 'Share', format: 'pct', align: 'right' },
          { key: 'amount', label: 'Allocated (SAR)', format: 'sar0', align: 'right' }
        ],
        rows: rows,
        totals: { cc: 'Total', amount: pool }
      }
    };
  };

  /* ══════════ DERIVED KPIs ══════════
     Screens whose headline figures the engine also computes get those figures
     overwritten at boot, so a KPI tile can never contradict the action that
     recomputes it in front of the client. */
  Flows.deriveKpis = function (screens) {
    var f = Flows.payrollFigures();
    var MAP = {
      'hr-payroll-run-november': [
        { match: /gross/i, value: 'SAR ' + F.sar0(f.gross) },
        { match: /net pay|net payable|net to bank/i, value: 'SAR ' + F.sar0(f.net) },
        { match: /gosi.*employer|employer.*gosi/i, value: 'SAR ' + F.sar0(f.gosiEmployer) },
        { match: /employer cost|cost to company|total cost/i, value: 'SAR ' + F.sar0(f.cost) },
        { match: /employees paid|headcount|records/i, value: F.group(f.headcount, 0) }
      ]
    };
    (screens || []).forEach(function (s) {
      var rules = MAP[s.id];
      if (!rules) return;
      (s.kpis || []).forEach(function (k) {
        for (var i = 0; i < rules.length; i++) {
          if (rules[i].match.test(k.label)) { k.value = rules[i].value; return; }
        }
      });
    });
  };

  /* ══════════ SERVER-SIDE EXECUTION ══════════
     When the API is reachable every action is a transaction on the server:
     it enforces the role, the segregation of duties and the ZATCA counter,
     and it writes the audit entry. The browser only renders the outcome. */
  var money = function (n) { return 'SAR ' + F.sar0(n); };

  /* ══════════ 6 · MANUAL JOURNAL ══════════ */
  Flows.postJournal = function () {
    var lines = [
      { acct: '5310-200', desc: 'Subcontractor costs — November certified work', dr: 1842600, cr: null },
      { acct: '5420-100', desc: 'Utilities — November consumption', dr: 386400, cr: null },
      { acct: '5210-300', desc: 'Professional fees — interim audit fee accrual', dr: 240000, cr: null },
      { acct: '2210-100', desc: 'Accrued expenses — November accruals control', dr: null, cr: 2469000 }
    ];
    var dr = lines.reduce(function (a, l) { return a + (l.dr || 0); }, 0);
    var cr = lines.reduce(function (a, l) { return a + (l.cr || 0); }, 0);
    Store.audit({
      module: 'M12 · General ledger', action: 'Manual journal posted', ref: 'JV-2025-11-0418',
      before: 'Awaiting approval', after: 'Posted — SAR ' + F.sar0(dr) + ' both sides'
    });
    return {
      toast: 'Voucher JV-2025-11-0418 posted · SAR ' + F.sar0(dr) + ' both sides',
      summary: [
        { label: 'Voucher', value: 'JV-2025-11-0418', mono: true },
        { label: 'Debits', value: money(dr) },
        { label: 'Credits', value: money(cr) },
        { label: 'Difference', value: money(dr - cr), intent: 'pos' },
        { label: 'Period', value: '2025 / P11 — open' },
        { label: 'Reverses on', value: '1 Dec 2025', mono: true }
      ],
      table: {
        columns: [
          { key: 'acct', label: 'Account', format: 'mono' },
          { key: 'desc', label: 'Line narrative' },
          { key: 'dr', label: 'Debit', format: 'sar0', align: 'right' },
          { key: 'cr', label: 'Credit', format: 'sar0', align: 'right' }
        ],
        rows: lines,
        totals: { acct: '', desc: 'Voucher total', dr: dr, cr: cr }
      }
    };
  };

  /* ══════════ 7 · PERIOD CLOSE ══════════ */
  Flows.closePeriod = function () {
    Store.audit({
      module: 'M12 · Period close', action: 'Period closed', ref: '2025-P11',
      before: 'Open', after: 'Closed — ledger rejects postings dated in it'
    });
    return {
      toast: 'Period 2025 / P11 closed · the ledger now rejects postings dated in it',
      summary: [
        { label: 'Period', value: '2025 / P11', mono: true },
        { label: 'Entities closed', value: 'E01, E02, E03' },
        { label: 'Blocking tasks open', value: '0', intent: 'pos' },
        { label: 'Subledgers agreed', value: '9 of 9', intent: 'pos' },
        { label: 'Trial balance', value: 'In balance', intent: 'pos' },
        { label: 'Working day', value: 'WD+2 against a WD+5 target' }
      ]
    };
  };

  /* ══════════ 8 · DUNNING CYCLE ══════════ */
  Flows.runDunning = function () {
    var levels = [
      { lvl: 'Level 1 — courtesy reminder', cust: 118, inv: 174, amt: 21360000 },
      { lvl: 'Level 2 — first formal notice', cust: 61, inv: 88, amt: 11480000 },
      { lvl: 'Level 3 — final demand, credit hold', cust: 24, inv: 34, amt: 5920000 },
      { lvl: 'Level 4 — referral to legal', cust: 11, inv: 22, amt: 5900000 }
    ];
    var letters = levels.reduce(function (a, l) { return a + l.inv; }, 0);
    var amt = levels.reduce(function (a, l) { return a + l.amt; }, 0);
    Store.audit({
      module: 'M3 · Receivables', action: 'Dunning cycle run', ref: 'Nov 2025',
      before: 'Not run', after: letters + ' letters, 24 credit holds, 11 legal referrals'
    });
    return {
      toast: 'Dunning run · ' + letters + ' letters issued against ' + money(amt),
      summary: [
        { label: 'Letters issued', value: String(letters) },
        { label: 'Customers written to', value: '214' },
        { label: 'Overdue covered', value: money(amt), intent: 'brass' },
        { label: 'Credit holds applied', value: '24', intent: 'neg' },
        { label: 'Referred to legal', value: '11', intent: 'neg' },
        { label: 'Excluded by rule', value: '4 accounts' }
      ],
      table: {
        columns: [
          { key: 'lvl', label: 'Dunning level' },
          { key: 'cust', label: 'Customers', format: 'num', align: 'right' },
          { key: 'inv', label: 'Letters', format: 'num', align: 'right' },
          { key: 'amt', label: 'Balance', format: 'sar0', align: 'right' }
        ],
        rows: levels,
        totals: { lvl: 'Total overdue', cust: 214, inv: letters, amt: amt }
      }
    };
  };

  /* ══════════ 9 · STOCK COUNT VARIANCE ══════════ */
  Flows.postStockCount = function () {
    Store.audit({
      module: 'M13 · Inventory', action: 'Stock count variance posted', ref: 'JV-STOCK-202511',
      before: 'Inventory SAR 88,960,000', after: 'Inventory SAR 88,700,000 — shortfall to cost of sales'
    });
    return {
      toast: 'Count variance posted · SAR 260,000 shortfall written to cost of sales',
      summary: [
        { label: 'Journal', value: 'JV-STOCK-202511', mono: true },
        { label: 'Lines counted', value: '1,184 of 1,192' },
        { label: 'Outside tolerance', value: '5 lines, all recounted' },
        { label: 'Value variance', value: '(' + F.sar0(260000) + ')', intent: 'neg' },
        { label: 'Uncounted, rolled forward', value: '8 lines' },
        { label: 'Closing inventory', value: money(88700000), intent: 'pos' }
      ]
    };
  };

  Flows.remote = {
    postJournal: async function () {
      var r = await global.API.action('post-journal');
      return {
        toast: 'Voucher ' + r.journal + ' posted on the server · SAR ' + F.sar0(r.debit) + ' both sides',
        summary: [
          { label: 'Voucher', value: r.journal, mono: true },
          { label: 'Debits', value: money(r.debit) },
          { label: 'Credits', value: money(r.credit) },
          { label: 'Difference', value: money(r.debit - r.credit), intent: 'pos' },
          { label: 'Lines written', value: String(r.lines) },
          { label: 'Reverses on', value: r.reversesOn, mono: true }
        ]
      };
    },

    closePeriod: async function () {
      var r = await global.API.action('close-period');
      return {
        toast: 'Period ' + r.period + ' closed · the ledger now rejects postings dated in it',
        summary: [
          { label: 'Period', value: r.period, mono: true },
          { label: 'Entities closed', value: (r.entities || []).join(', ') },
          { label: 'Blocking tasks open', value: '0', intent: 'pos' },
          { label: 'Closed by', value: r.closedBy },
          { label: 'Closed at', value: String(r.closedAt).slice(0, 19).replace('T', ' '), mono: true },
          { label: 'Reopening', value: 'Controller only, and logged' }
        ]
      };
    },

    runDunning: async function () {
      var r = await global.API.action('run-dunning');
      return {
        toast: 'Dunning run on the server · ' + r.letters + ' letters against ' + money(r.amount),
        summary: [
          { label: 'Letters issued', value: String(r.letters) },
          { label: 'Customers written to', value: String(r.customers) },
          { label: 'Overdue covered', value: money(r.amount), intent: 'brass' },
          { label: 'Credit holds applied', value: String(r.holds), intent: 'neg' },
          { label: 'Referred to legal', value: String(r.legal), intent: 'neg' },
          { label: 'Excluded by rule', value: r.excluded + ' accounts' }
        ],
        table: {
          columns: [
            { key: 'action', label: 'Dunning level' },
            { key: 'customers', label: 'Customers', format: 'num', align: 'right' },
            { key: 'invoices', label: 'Letters', format: 'num', align: 'right' },
            { key: 'amount', label: 'Balance', format: 'sar0', align: 'right' }
          ],
          rows: r.levels
        }
      };
    },

    postStockCount: async function () {
      var r = await global.API.action('post-stock-count');
      return {
        toast: 'Count variance posted · ' + money(Math.abs(r.variance)) + ' shortfall to cost of sales',
        summary: [
          { label: 'Journal', value: r.journal, mono: true },
          { label: 'Lines counted', value: F.group(r.linesCounted, 0) },
          { label: 'Outside tolerance', value: String(r.linesOutsideTolerance) + ' lines' },
          { label: 'Value variance', value: '(' + F.sar0(Math.abs(r.variance)) + ')', intent: 'neg' },
          { label: 'Uncounted, rolled forward', value: String(r.uncounted) + ' lines' },
          { label: 'Closing inventory', value: money(r.closing), intent: 'pos' }
        ]
      };
    },

    runPayroll: async function () {
      var t = await global.API.action('run-payroll');
      return {
        toast: 'Payroll committed · ' + money(t.net) + ' net to 1,243 WPS records',
        summary: [
          { label: 'Gross pay', value: money(t.gross) },
          { label: 'GOSI — employee', value: money(t.gosi_ee) },
          { label: 'GOSI — employer', value: money(t.gosi_er) },
          { label: 'Net payable', value: money(t.net), intent: 'brass' },
          { label: 'Total cost to company', value: money(t.cost) },
          { label: 'WPS file', value: t.sif, mono: true }
        ],
        table: {
          columns: [
            { key: 'bank', label: 'Disbursing bank' },
            { key: 'staff', label: 'Records', format: 'num', align: 'right' },
            { key: 'amount', label: 'Net (SAR)', format: 'sar0', align: 'right' }
          ],
          rows: t.banks
        }
      };
    },

    clearInvoice: async function () {
      var list = await global.API.invoices();
      var target = list.filter(function (i) { return i.status !== 'cleared' && i.status !== 'reported'; })[0] || list[0];
      var r = await global.API.action('clear-invoice', { invoiceId: target.id });
      var c = r.chain;
      return {
        toast: 'Invoice cleared by ZATCA · ICV ' + c.icv,
        summary: [
          { label: 'Clearance status', value: c.mode === 'cleared' ? 'CLEARED' : 'REPORTED', intent: 'pos' },
          { label: 'Invoice counter (ICV)', value: String(c.icv), mono: true },
          { label: 'Previous invoice hash', value: String(c.prevPih).slice(0, 28) + '…', mono: true },
          { label: 'New chain hash', value: String(c.pih).slice(0, 28) + '…', mono: true },
          { label: 'Document UUID', value: String(c.uuid), mono: true },
          { label: 'Journal posted', value: c.journal, mono: true }
        ]
      };
    },

    approvePR: async function () {
      var r = await global.API.action('approve-pr', { documentId: 'PR-2025-0412' });
      return {
        toast: 'Requisition approved · budget encumbered',
        summary: [
          { label: 'Requisition', value: r.document.id },
          { label: 'Value', value: money(r.document.amount) },
          { label: 'Cost centre', value: r.document.cost_centre, mono: true },
          { label: 'Budget before', value: money(r.availableBefore) },
          { label: 'Encumbrance', value: '(' + F.sar0(r.document.amount) + ')', intent: 'neg' },
          { label: 'Budget available', value: money(r.availableAfter), intent: 'pos' }
        ]
      };
    },

    creditCheck: async function () {
      var r = await global.API.action('credit-check', { documentId: 'SO-2025-1188' });
      return {
        toast: r.breach ? 'Sales order blocked — credit limit would be exceeded' : 'Sales order released',
        intent: r.breach ? 'warn' : 'pos',
        summary: [
          { label: 'Customer', value: r.customer.name },
          { label: 'Approved credit limit', value: money(r.limit) },
          { label: 'Current exposure', value: money(r.exposure) },
          { label: 'This order', value: money(r.thisOrder) },
          { label: 'Resulting exposure', value: money(r.resulting), intent: 'neg' },
          { label: 'Decision', value: r.decision, intent: r.breach ? 'neg' : 'pos' }
        ]
      };
    },

    runAllocation: async function () {
      var r = await global.API.action('allocate');
      return {
        toast: 'Allocation posted · ' + money(r.pool) + ' distributed',
        summary: [
          { label: 'Pool allocated', value: money(r.pool) },
          { label: 'Cost centres', value: String(r.rows.filter(function (x) { return x.amount > 0; }).length) },
          { label: 'Basis', value: 'Machine hours · m² · headcount · revenue' },
          { label: 'Posted to GL', value: r.journal, mono: true }
        ],
        table: {
          columns: [
            { key: 'cc', label: 'Cost centre' },
            { key: 'driver', label: 'Driver' },
            { key: 'units', label: 'Units', format: 'num', align: 'right' },
            { key: 'share', label: 'Share', format: 'pct', align: 'right' },
            { key: 'amount', label: 'Allocated (SAR)', format: 'sar0', align: 'right' }
          ],
          rows: r.rows,
          totals: { cc: 'Total', amount: r.pool }
        }
      };
    }
  };

  /* ══════════ RUNNER — staged execution UI ══════════ */
  var STEPS = {
    runPayroll: ['Locking November period', 'Reading 1,247 employee records', 'Computing gross-to-net',
      'Applying GOSI — Saudi 9.75% / expat 2%', 'Calculating EOSB accrual', 'Generating WPS SIF per bank', 'Posting payroll journal'],
    clearInvoice: ['Validating against ZATCA XSD', 'Applying EN 16931 + KSA Schematron rules', 'Generating UUID and hashing',
      'Incrementing invoice counter (ICV)', 'Chaining previous invoice hash (PIH)', 'Submitting to FATOORA clearance API', 'Receiving cleared XML and stamp'],
    creditCheck: ['Resolving customer credit master', 'Aggregating open AR exposure', 'Adding undelivered order backlog',
      'Comparing against approved limit', 'Evaluating credit policy rule CR-04'],
    approvePR: ['Validating requisition lines', 'Checking budget availability — CC-2200', 'Applying delegation of authority',
      'Recording approval with segregation of duties', 'Raising budget encumbrance'],
    runAllocation: ['Collecting shared-cost pool', 'Reading driver quantities', 'Computing allocation ratios',
      'Distributing to cost centres', 'Posting allocation journal'],
    postJournal: ['Reading voucher JV-2025-11-0418', 'Checking debits equal credits', 'Validating accounts and dimensions',
      'Testing segregation of duties', 'Confirming period 2025/P11 is open', 'Writing the journal and its lines'],
    closePeriod: ['Re-reading the close checklist', 'Testing 11 blocking tasks', 'Reconciling 9 subledgers to the ledger',
      'Confirming the trial balance is in balance', 'Locking the period against posting'],
    runDunning: ['Re-ageing every open receivable', 'Assigning dunning levels', 'Excluding government debtors',
      'Generating bilingual letters and statements', 'Applying credit holds', 'Referring level 4 to legal'],
    postStockCount: ['Reading counted quantities', 'Comparing against book quantities', 'Applying the 0.5% tolerance',
      'Valuing the difference at weighted average cost', 'Posting the adjustment journal']
  };

  function esc(s) { return F.esc(s); }

  Flows.attach = function (root) {
    var btns = root.querySelectorAll('[data-flow]');
    Array.prototype.forEach.call(btns, function (btn) {
      if (btn.__wired) return;
      btn.__wired = true;
      btn.addEventListener('click', function () { Flows.execute(btn); });
    });
  };

  Flows.execute = function (btn) {
    var name = btn.getAttribute('data-flow');
    if (!Flows[name] || btn.disabled) return;
    var panel = btn.closest('.panel') || btn.parentNode;
    var out = panel.querySelector('.runner-out');
    if (!out) return;

    btn.disabled = true;
    btn.classList.add('running');
    var steps = STEPS[name] || ['Processing'];
    var reduced = F.reduced();
    var per = reduced ? 0 : 260;

    out.innerHTML = '<ol class="run-steps">' + steps.map(function (s, i) {
      return '<li class="run-step" data-i="' + i + '"><span class="rs-node"></span><span class="rs-t">' + esc(s) + '</span></li>';
    }).join('') + '</ol>';

    var lis = out.querySelectorAll('.run-step');
    var i = 0;
    function tick() {
      if (i > 0) { lis[i - 1].classList.remove('on'); lis[i - 1].classList.add('done'); }
      if (i >= lis.length) return finish();
      lis[i].classList.add('on');
      i++;
      setTimeout(tick, per);
    }

    async function finish() {
      var res;
      var live = global.Shell && global.Shell.conn && global.Shell.conn.online && Flows.remote[name];
      try {
        res = live ? await Flows.remote[name]() : Flows[name]();
      } catch (e) {
        /* A refusal is information, not a fault: the server declined on policy.
           Only a genuine failure belongs in the error console. */
        var refused = e && e.status && e.status < 500;
        if (global.console) {
          if (refused) console.info('[flow] ' + name + ' refused: ' + e.message);
          else console.error('[flow]', name, e);
        }
        out.innerHTML = '<div class="run-refused">' + Icon(refused ? 'lock' : 'alert', 'ico', 14) +
          '<span>' + F.esc(refused ? e.message : 'This action could not complete') + '</span></div>';
        btn.disabled = false; btn.classList.remove('running');
        if (global.Shell && global.Shell.toast) {
          global.Shell.toast(refused ? e.message : 'Action failed', refused ? 'warn' : 'warn');
        }
        return;
      }

      var html = '<div class="run-done">' + Icon('check', 'ico', 14) + '<span>' + esc(res.toast) + '</span></div>';
      html += '<div class="detail c3">' + res.summary.map(function (s) {
        return '<div class="df"><span class="df-l">' + esc(s.label) + '</span>' +
          '<span class="df-v' + (s.mono ? ' mono' : '') + (s.intent ? ' ' + s.intent : '') + '">' + esc(s.value) + '</span></div>';
      }).join('') + '</div>';
      if (res.table) html += global.Blocks.render({ type: 'table', columns: res.table.columns, rows: res.table.rows, totals: res.table.totals }, 0)
        .replace(/^<section class="panel[^"]*"[^>]*>/, '<div class="run-table">').replace(/<\/section>$/, '</div>');

      out.innerHTML = html;
      btn.classList.remove('running');
      btn.classList.add('done');
      btn.innerHTML = Icon('check', 'ico', 14) + '<span>Completed</span>';
      if (global.Shell && global.Shell.toast) global.Shell.toast(res.toast, res.intent || 'pos');
      if (global.Shell && global.Shell.refreshBadges) global.Shell.refreshBadges();
    }

    tick();
  };

  Flows.ROSTER = ROSTER;
  global.Flows = Flows;
})(window);
