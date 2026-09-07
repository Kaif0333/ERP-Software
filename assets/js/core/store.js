/* ══════════════════════════════════════════════════════════════
   store.js — the demo's data layer.

   Shaped like the real schema would be: entities, documents,
   postings, employees. Derived values are COMPUTED here, never
   hardcoded, so a live action changes every screen that reads them.
   Persists to localStorage so state survives a refresh mid-meeting.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var KEY = 'ritco.demo.v1';
  var S = {};
  var listeners = [];

  /* ---------- organisation ---------- */
  var ORG = {
    name: 'Rawabi Industrial & Trading Company',
    nameAr: 'شركة روابي الصناعية والتجارية',
    shortName: 'RITCO',
    cr: '1010234567',
    vat: '300123456700003',
    unn: '7001234567',
    address: '8452 Al Olaya Street, Al Muruj District, Riyadh 12283',
    addressAr: '٨٤٥٢ شارع العليا، حي المروج، الرياض ١٢٢٨٣',
    shortAddr: 'RIYA8452',
    iban: 'SA03 8000 0000 6080 1016 7519',
    entities: [
      { id: 'GRP', name: 'Group consolidated', meta: '3 entities · SAR', share: 1 },
      { id: 'E01', name: 'RITCO Industrial Co.', meta: 'Riyadh · 100%', share: 0.548 },
      { id: 'E02', name: 'RITCO Trading Co.', meta: 'Jeddah · 100%', share: 0.331 },
      { id: 'E03', name: 'RITCO Facilities Management', meta: 'Dammam · 75%', share: 0.121 }
    ],
    period: 'Nov 2025',
    asOf: '2025-11-30',
    fy: 'FY 2025'
  };

  /* ---------- statutory rates (effective-dated in the real build) ---------- */
  var RATES = {
    vatStandard: 15,
    gosi: {
      saudi: { employee: 9.75, employer: 11.75, note: 'Pension 9% + SANED 0.75% employee; 9% + 0.75% + 2% OH employer' },
      /* First registered on or after 3 July 2024: rates rise half a point a
         year from 1 July 2025 — these are the November 2025 rates. */
      saudiNew: { employee: 10.25, employer: 12.25, note: 'New scheme — registered from 3 Jul 2024' },
      expat: { employee: 0, employer: 2, note: 'Occupational hazards only' },
      ceiling: 45000
    },
    wht: { services: 5, royalties: 15, management: 20, dividends: 5 },
    zakatBase: 82,
    taxShare: 18,
    retention: 5
  };

  /* ---------- seed ---------- */
  function seed() {
    return {
      version: 1,
      entity: 'GRP',
      theme: 'dark',
      lang: 'en',
      /* ZATCA invoice chain — ICV and PIH actually advance */
      zatca: {
        icv: 48211,
        pih: 'NWZlZTQ0MmE5YjE3Y2QzYTgwZTAxOTdmZDQ4YzQxY2Q=',
        cleared: 41882,
        reported: 6329,
        rejected: 14,
        pending: 3,
        csidExpiry: '2026-04-18'
      },
      /* documents that live actions move through states */
      docs: {
        'PR-2025-0412': { type: 'PR', state: 'pending', title: 'CNC tooling replacement — Riyadh plant', amount: 486500, owner: 'Nasser Al-Harbi', cc: 'CC-2200' },
        'SO-2025-1188': { type: 'SO', state: 'credit-hold', title: 'Al Nahdah Contracting — structural steel', amount: 3120000, customer: 'CUS-0142' },
        'INV-2025-8842': { type: 'INV', state: 'signed', title: 'Saudi Modern Foods — Q4 supply', amount: 1847250 }
      },
      payrollRun: null,      /* set by the live payroll action */
      allocationRun: null,   /* set by the live cost allocation action */
      audit: [],             /* live actions append here */
      approvals: {}
    };
  }

  /* ---------- persistence ---------- */
  function load() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(KEY);
      if (!raw) return seed();
      var d = JSON.parse(raw);
      if (!d || d.version !== 1) return seed();
      return d;
    } catch (e) { return seed(); }
  }

  function save() {
    try { global.localStorage && global.localStorage.setItem(KEY, JSON.stringify(S.state)); }
    catch (e) { /* private mode — the demo still works, it just won't persist */ }
  }

  S.state = load();
  S.ORG = ORG;
  S.RATES = RATES;

  S.reset = function () {
    S.state = seed();
    save();
    emit('reset');
  };

  S.set = function (path, value) {
    var parts = path.split('.'), o = S.state;
    for (var i = 0; i < parts.length - 1; i++) {
      if (o[parts[i]] === undefined || o[parts[i]] === null) o[parts[i]] = {};
      o = o[parts[i]];
    }
    o[parts[parts.length - 1]] = value;
    save();
    emit('set:' + path);
    return value;
  };

  S.get = function (path, dflt) {
    var parts = path.split('.'), o = S.state;
    for (var i = 0; i < parts.length; i++) {
      if (o === null || o === undefined) return dflt;
      o = o[parts[i]];
    }
    return o === undefined ? dflt : o;
  };

  /* ---------- events ---------- */
  function emit(what) { listeners.forEach(function (fn) { try { fn(what); } catch (e) { } }); }
  S.on = function (fn) { listeners.push(fn); };

  /* ---------- audit log ---------- */
  S.audit = function (entry) {
    var now = new Date();
    S.state.audit.unshift({
      ts: now.toISOString().slice(0, 19).replace('T', ' '),
      user: entry.user || 'F.AlOtaibi',
      ip: entry.ip || '10.40.12.86',
      module: entry.module || '—',
      action: entry.action || '—',
      ref: entry.ref || '',
      before: entry.before === undefined ? '' : String(entry.before),
      after: entry.after === undefined ? '' : String(entry.after)
    });
    if (S.state.audit.length > 400) S.state.audit.length = 400;
    save();
  };

  /* ══════════ COMPUTED FINANCE — real arithmetic, not literals ══════════ */

  /** VAT on a net amount. */
  S.vat = function (net, rate) {
    var r = rate === undefined ? RATES.vatStandard : rate;
    return Math.round(net * r) / 100;
  };

  /** Gross-to-net for one employee, GOSI split by nationality. */
  S.payslip = function (emp) {
    var basic = emp.basic || 0,
      housing = emp.housing !== undefined ? emp.housing : Math.round(basic * 0.25),
      transport = emp.transport !== undefined ? emp.transport : Math.round(basic * 0.10),
      other = emp.other || 0;
    var gross = basic + housing + transport + other;

    /* GOSI is assessed on basic + housing, capped */
    var gosiBase = Math.min(basic + housing, RATES.gosi.ceiling);
    var r = emp.saudi
      ? (emp.scheme === 'new' ? RATES.gosi.saudiNew : RATES.gosi.saudi)
      : RATES.gosi.expat;
    var gosiEmployee = Math.round(gosiBase * r.employee) / 100;
    var gosiEmployer = Math.round(gosiBase * r.employer) / 100;

    var deductions = gosiEmployee + (emp.loan || 0) + (emp.other_ded || 0);
    var net = gross - deductions;

    return {
      basic: basic, housing: housing, transport: transport, other: other,
      gross: gross, gosiBase: gosiBase,
      gosiEmployee: gosiEmployee, gosiEmployer: gosiEmployer,
      loan: emp.loan || 0, deductions: deductions, net: net,
      cost: gross + gosiEmployer
    };
  };

  /**
   * End-of-service benefit, KSA Labour Law art. 84:
   * half a month per year for the first five years, a full month thereafter.
   */
  S.eosb = function (wage, years) {
    var first = Math.min(years, 5);
    var rest = Math.max(0, years - 5);
    return Math.round((first * wage * 0.5 + rest * wage) * 100) / 100;
  };

  /** Straight-line depreciation for a period. */
  S.depreciation = function (cost, residual, lifeYears, months) {
    var annual = (cost - (residual || 0)) / (lifeYears || 1);
    return Math.round((annual / 12) * (months || 1) * 100) / 100;
  };

  /** IFRS 16 amortisation row: interest then principal. */
  S.leasePeriod = function (opening, annualRate, payment) {
    var interest = Math.round(opening * (annualRate / 100 / 12) * 100) / 100;
    var principal = Math.round((payment - interest) * 100) / 100;
    return { opening: opening, interest: interest, principal: principal, closing: Math.round((opening - principal) * 100) / 100 };
  };

  /** Percentage-of-completion revenue. */
  S.poc = function (contractValue, costIncurred, totalCost) {
    var pct = totalCost > 0 ? costIncurred / totalCost : 0;
    return {
      pct: Math.round(pct * 1000) / 10,
      revenue: Math.round(contractValue * pct * 100) / 100
    };
  };

  /** Advance the ZATCA chain by one document. */
  S.advanceChain = function () {
    var z = S.state.zatca;
    z.icv += 1;
    /* PIH of the next invoice is the hash of this one — represented deterministically */
    var src = z.pih + ':' + z.icv;
    var h = 5381;
    for (var i = 0; i < src.length; i++) { h = ((h * 33) ^ src.charCodeAt(i)) >>> 0; }
    var b = [];
    for (var j = 0; j < 32; j++) { h = ((h * 1103515245 + 12345) >>> 0); b.push(h & 0xff); }
    var bin = '';
    for (var k = 0; k < b.length; k++) bin += String.fromCharCode(b[k]);
    try { z.pih = btoa(bin); } catch (e) { z.pih = src; }
    save();
    return { icv: z.icv, pih: z.pih };
  };

  global.Store = S;
})(window);
