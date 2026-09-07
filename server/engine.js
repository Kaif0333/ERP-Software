/* ══════════════════════════════════════════════════════════════
   engine.js — the finance computations, server side.

   These are the rules a client will test: VAT, GOSI by nationality,
   gross-to-net, end-of-service, and the ZATCA counter and hash chain.
   They live here, behind the API, so the browser cannot influence
   them — which is the honest place for them.
   ══════════════════════════════════════════════════════════════ */
'use strict';

const crypto = require('node:crypto');

const RATES = {
  vatStandard: 15,
  gosi: {
    /* Saudi nationals: pension + SANED + occupational hazards.
       Expatriates: occupational hazards only, employer side. */
    saudi: { employee: 9.75, employer: 11.75 },
    /* Saudis first registered on or after 3 July 2024 are on the new scheme,
       which rises 0.5 points a year from 1 July 2025. November 2025 rates. */
    saudiNew: { employee: 10.25, employer: 12.25 },
    expat: { employee: 0, employer: 2 },
    ceiling: 45000,
  },
  wht: { services: 5, royalties: 15, management: 20 },
  zakatShare: 82,
  taxShare: 18,
};

const r2 = n => Math.round(n * 100) / 100;

/* ---------- VAT ---------- */
function vatOn(net, rate) {
  const r = rate === undefined || rate === null ? RATES.vatStandard : Number(rate);
  return r2(net * r / 100);
}

/* ---------- invoice ---------- */
function recomputeInvoice(lines, rate) {
  let net = 0, vat = 0;
  const out = lines.map(l => {
    const qty = Number(l.qty) || 0, price = Number(l.unit_price) || 0;
    const n = r2(qty * price);
    const v = vatOn(n, rate);
    net += n; vat += v;
    return { ...l, net: n, vat: v, total: r2(n + v) };
  });
  return { lines: out, net: r2(net), vat: r2(vat), total: r2(net + vat) };
}

/* ---------- payroll ---------- */
function payslip(emp) {
  const basic = Number(emp.basic) || 0;
  const housing = emp.housing != null ? Number(emp.housing) : Math.round(basic * 0.25);
  const transport = emp.transport != null ? Number(emp.transport) : Math.round(basic * 0.10);
  const other = Number(emp.other) || 0;
  const gross = basic + housing + transport + other;

  /* GOSI is assessed on basic + housing, subject to the contribution ceiling */
  const base = Math.min(basic + housing, RATES.gosi.ceiling);
  const rate = emp.saudi
    ? (emp.scheme === 'new' ? RATES.gosi.saudiNew : RATES.gosi.saudi)
    : RATES.gosi.expat;
  const ee = r2(base * rate.employee / 100);
  const er = r2(base * rate.employer / 100);
  const loan = Number(emp.loan) || 0;
  const deductions = r2(ee + loan);

  return {
    basic, housing, transport, other, gross,
    gosiBase: base, gosi_ee: ee, gosi_er: er,
    loan, deductions, net: r2(gross - deductions), cost: r2(gross + er),
  };
}

/**
 * Scale a sampled roster to the whole workforce using the actual national mix,
 * rather than multiplying the sample — the sample skews Saudi and senior, which
 * would imply a blended GOSI rate inconsistent with the stated Saudization.
 */
/* The November 2025 contributory wages behind the payroll register. Holding
   them here keeps the live action and the register on one set of numbers. */
const PAYROLL_NOV = {
  saudiLegacyBase: 4437000, saudiNewBase: 743000, expatBase: 4760000,
  saudiLegacyCount: 356, saudiNewCount: 71,
  otherDeductions: 280700, eosbAccrual: 486000, medical: 412800,
};

const r0 = n => Math.round(n);

function payrollTotals(sample, headcount, saudiPct, anchorGross, wages) {
  /* Contribution is assessed on the actual contributory wage of the population
     — basic plus housing, capped per employee — not on an average of gross,
     which would overstate it. The three bases below are the November run.     */
  const w = wages || PAYROLL_NOV;
  /* The Saudi population is the sum of the two scheme populations, not a
     rounded percentage — the two disagreed by one employee. */
  const saudi = w.saudiLegacyCount + w.saudiNewCount;
  const expat = headcount - saudi;

  const ee_legacy = r0(w.saudiLegacyBase * RATES.gosi.saudi.employee / 100);
  const ee_new = r0(w.saudiNewBase * RATES.gosi.saudiNew.employee / 100);
  const er_legacy = r0(w.saudiLegacyBase * RATES.gosi.saudi.employer / 100);
  const er_new = r0(w.saudiNewBase * RATES.gosi.saudiNew.employer / 100);
  const er_expat = r0(w.expatBase * RATES.gosi.expat.employer / 100);

  const gosi_ee = ee_legacy + ee_new;
  const gosi_er = er_legacy + er_new + er_expat;
  const otherDeductions = w.otherDeductions || 0;
  const net = anchorGross - gosi_ee - otherDeductions;

  return {
    headcount, saudi, expat,
    saudiLegacy: w.saudiLegacyCount, saudiNew: w.saudiNewCount,
    gross: anchorGross,
    gosi_ee, gosi_er, otherDeductions,
    gosiSplit: { ee_legacy, ee_new, er_legacy, er_new, er_expat },
    net,
    cost: anchorGross + gosi_er + (w.eosbAccrual || 0) + (w.medical || 0),
    eosbAccrual: w.eosbAccrual || 0,
    medical: w.medical || 0,
    blendedEmployerRate: Math.round(gosi_er / anchorGross * 1000) / 10,
    sample,
  };
}

/* ---------- end of service, KSA Labour Law art. 84 ---------- */
function eosb(wage, years) {
  const first = Math.min(years, 5);
  const rest = Math.max(0, years - 5);
  return r2(first * wage * 0.5 + rest * wage);
}

/* ---------- ZATCA ---------- */
function tlv(sellerNameAr, vatNo, isoTs, total, vatAmount) {
  const parts = [[1, sellerNameAr], [2, vatNo], [3, isoTs], [4, String(total)], [5, String(vatAmount)]];
  const bufs = parts.map(([tag, val]) => {
    const v = Buffer.from(String(val), 'utf8');
    return Buffer.concat([Buffer.from([tag, v.length]), v]);
  });
  return Buffer.concat(bufs).toString('base64');
}

function invoiceHash(canonical) {
  return crypto.createHash('sha256').update(canonical).digest('base64');
}

function nextPih(prevPih, icv) {
  return crypto.createHash('sha256').update(String(prevPih) + ':' + icv).digest('base64');
}

/** Standard (B2B) invoices are CLEARED before issue; simplified (B2C) are reported within 24h. */
function clearanceMode(docType) {
  return /simplified/i.test(docType || '') ? 'reported' : 'cleared';
}

/* ---------- credit ---------- */
function creditDecision({ limit, postedAr, openOrders, thisOrder }) {
  const exposure = r2(postedAr + openOrders);
  const resulting = r2(exposure + thisOrder);
  const breach = resulting > limit;
  return {
    limit, postedAr, openOrders, exposure, thisOrder, resulting, breach,
    decision: breach ? 'BLOCKED' : 'RELEASED',
    headroom: r2(limit - exposure),
  };
}

/* ---------- allocation ---------- */
function allocate(pool, drivers) {
  const total = drivers.reduce((a, d) => a + d.weight, 0) || 1;
  let acc = 0;
  const rows = drivers.map(d => {
    const amount = Math.round(pool * d.weight / total);
    acc += amount;
    return { ...d, share: Math.round(d.weight / total * 1000) / 10, amount };
  });
  if (acc !== pool) rows.push({ cc: 'Rounding', driver: '—', units: null, share: null, amount: pool - acc });
  return rows;
}

module.exports = {
  PAYROLL_NOV,
  RATES, r2, vatOn, recomputeInvoice, payslip, payrollTotals, eosb,
  tlv, invoiceHash, nextPih, clearanceMode, creditDecision, allocate,
};
