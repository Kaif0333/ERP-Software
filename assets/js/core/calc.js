/* ══════════════════════════════════════════════════════════════
   calc.js — the formulas behind the what-if sandbox.

   One implementation, used by both sides: the browser loads it as
   window.Calc, and the server requires the same file. There is no
   second copy to drift, so a number the client types produces the
   same answer whether or not the API is reachable.

   Every function is pure: inputs in, a result object out, no state.
   ══════════════════════════════════════════════════════════════ */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.Calc = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  var r2 = function (n) { return Math.round(n * 100) / 100; };
  var r0 = function (n) { return Math.round(n); };
  var num = function (v, d) {
    var n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[, ]/g, ''));
    return isFinite(n) ? n : (d === undefined ? 0 : d);
  };
  var clamp = function (n, lo, hi) { return Math.min(hi, Math.max(lo, n)); };

  /* Statutory constants, held in one place and quoted on screen so the
     client can see the rate a figure was produced with. */
  var RATES = {
    vat: { standard: 15, reduced: 5, zero: 0 },
    gosi: {
      ceiling: 45000,
      saudiLegacy: { employee: 9.75, employer: 11.75 },   /* registered before 3 Jul 2024 */
      saudiNew: { employee: 10.25, employer: 12.25 },     /* from 3 Jul 2024; +0.5pt a year to 2028 */
      expat: { employee: 0, employer: 2 }
    },
    zakat: { hijri: 2.5, gregorian: 2.5776 },             /* 2.5% × 365/354 */
    wht: {
      services: 5, royalties: 15, management: 20, dividends: 5,
      rent: 5, interest: 5, tickets: 5, insurance: 5
    },
    incomeTax: 20
  };

  /* ─────────── 1 · gross to net ─────────── */
  function payslip(i) {
    var basic = Math.max(0, num(i.basic));
    var housing = Math.max(0, num(i.housing, r0(basic * 0.25)));
    var transport = Math.max(0, num(i.transport, r0(basic * 0.10)));
    var other = Math.max(0, num(i.other));
    var loan = Math.max(0, num(i.loan));
    var saudi = String(i.nationality || 'saudi') === 'saudi';
    var scheme = String(i.scheme || 'legacy');

    var gross = r2(basic + housing + transport + other);
    /* contribution is assessed on basic + housing only, and capped */
    var base = Math.min(basic + housing, RATES.gosi.ceiling);
    var rate = saudi
      ? (scheme === 'new' ? RATES.gosi.saudiNew : RATES.gosi.saudiLegacy)
      : RATES.gosi.expat;

    var ee = r2(base * rate.employee / 100);
    var er = r2(base * rate.employer / 100);
    var deductions = r2(ee + loan);

    return {
      gross: gross,
      contributoryWage: r2(base),
      capped: (basic + housing) > RATES.gosi.ceiling,
      rateLabel: rate.employee + '% / ' + rate.employer + '%',
      gosiEmployee: ee,
      gosiEmployer: er,
      loan: r2(loan),
      deductions: deductions,
      net: r2(gross - deductions),
      costToCompany: r2(gross + er)
    };
  }

  /* ─────────── 2 · end-of-service benefit ───────────
     Article 84 sets the award; Article 85 reduces it on resignation. */
  function eosb(i) {
    var wage = Math.max(0, num(i.wage));
    var years = Math.max(0, num(i.years));
    var reason = String(i.reason || 'end-of-contract');

    var firstFive = Math.min(years, 5);
    var beyond = Math.max(0, years - 5);
    var award = r2(firstFive * wage * 0.5 + beyond * wage);

    var factor = 1, basis = 'Article 84 — full award';
    if (reason === 'resignation') {
      if (years < 2) { factor = 0; basis = 'Article 85 — under 2 years, no award on resignation'; }
      else if (years < 5) { factor = 1 / 3; basis = 'Article 85 — one third, 2 to 5 years'; }
      else if (years < 10) { factor = 2 / 3; basis = 'Article 85 — two thirds, 5 to 10 years'; }
      else { factor = 1; basis = 'Article 85 — full award, 10 years or more'; }
    } else if (reason === 'article-77') {
      basis = 'Article 77 — termination by the employer, full award';
    }

    return {
      award: award,
      factor: factor,
      factorLabel: factor === 1 ? '100%' : factor === 0 ? '0%' : r0(factor * 1000) / 10 + '%',
      basis: basis,
      payable: r2(award * factor),
      halfMonthYears: r2(firstFive),
      fullMonthYears: r2(beyond)
    };
  }

  /* ─────────── 3 · VAT on a line ─────────── */
  function vatLine(i) {
    var qty = Math.max(0, num(i.qty));
    var unit = Math.max(0, num(i.unit));
    var rate = num(i.rate, 15);
    var net = r2(qty * unit);
    var vat = r2(net * rate / 100);
    return {
      net: net, rate: rate, vat: vat, total: r2(net + vat),
      rateLabel: rate === 15 ? 'Standard 15%' : rate === 5 ? 'Reduced 5%' : rate === 0 ? 'Zero-rated' : rate + '%'
    };
  }

  /* ─────────── 4 · Zakat base and charge ─────────── */
  function zakat(i) {
    var equity = num(i.equity);
    var longTerm = num(i.longTerm);
    var deductible = Math.max(0, num(i.deductible));
    var adjProfit = num(i.adjustedProfit);
    var ownership = clamp(num(i.ownership, 100), 0, 100);
    var gregorian = String(i.yearBasis || 'gregorian') === 'gregorian';

    var additions = r2(equity + longTerm);
    var beforeProfit = r2(additions - deductible);
    var base = r2(beforeProfit + adjProfit);

    /* the base may not fall below adjusted profit, and may not exceed
       equity adjusted for the book-to-adjusted profit difference */
    var floored = base < adjProfit && adjProfit > 0;
    var applied = floored ? adjProfit : base;
    var negative = applied < 0;
    if (negative) applied = 0;

    var assessed = r2(applied * ownership / 100);
    var rate = gregorian ? RATES.zakat.gregorian : RATES.zakat.hijri;
    return {
      additions: additions,
      deductions: r2(-deductible),
      beforeProfit: beforeProfit,
      base: base,
      floored: floored,
      applied: r2(applied),
      ownership: ownership,
      assessed: assessed,
      rate: rate,
      rateLabel: rate + '%' + (gregorian ? ' — 2.5% × 365/354' : ' — lunar year'),
      charge: r2(assessed * rate / 100)
    };
  }

  /* ─────────── 5 · IFRS 16 lease at commencement ─────────── */
  function lease(i) {
    var payment = Math.max(0, num(i.payment));
    var months = clamp(r0(num(i.months, 12)), 1, 600);
    var annualRate = Math.max(0, num(i.rate));
    var advance = String(i.timing || 'arrears') === 'advance';

    var m = annualRate / 100 / 12;
    var pv = 0;
    if (m === 0) {
      pv = payment * months;
    } else {
      /* ordinary annuity, multiplied up by (1+m) when paid in advance */
      pv = payment * (1 - Math.pow(1 + m, -months)) / m;
      if (advance) pv = pv * (1 + m);
    }
    pv = r2(pv);

    var firstInterest = r2(advance ? (pv - payment) * m : pv * m);
    var monthlyAmort = r2(pv / months);
    var undiscounted = r2(payment * months);

    return {
      presentValue: pv,
      rouAsset: pv,
      liability: pv,
      undiscounted: undiscounted,
      financeCostTotal: r2(undiscounted - pv),
      firstMonthInterest: firstInterest,
      firstMonthPrincipal: r2(payment - firstInterest),
      monthlyAmortisation: monthlyAmort,
      monthlyRate: m,
      timing: advance ? 'In advance' : 'In arrears'
    };
  }

  /* ─────────── 6 · depreciation ─────────── */
  function depreciation(i) {
    var cost = Math.max(0, num(i.cost));
    var residual = clamp(num(i.residual), 0, cost);
    var life = Math.max(0.5, num(i.life, 5));
    var months = Math.max(0, r0(num(i.monthsInService)));
    var method = String(i.method || 'straight-line');

    var depreciable = r2(cost - residual);
    var annual, accumulated;

    if (method === 'reducing-balance') {
      /* the ZATCA pools work this way: a fixed rate on the written-down value */
      var rate = clamp(num(i.rate, 25), 0, 100) / 100;
      var nbvRun = cost, acc = 0;
      var wholeYears = Math.floor(months / 12);
      for (var y = 0; y < wholeYears; y++) {
        var charge = nbvRun * rate;
        acc += charge; nbvRun -= charge;
      }
      var partMonths = months - wholeYears * 12;
      var partCharge = nbvRun * rate * (partMonths / 12);
      acc += partCharge; nbvRun -= partCharge;
      annual = r2(nbvRun * rate);
      accumulated = r2(Math.min(acc, depreciable));
      return {
        method: 'Reducing balance at ' + (rate * 100) + '%',
        depreciable: depreciable,
        annualCharge: annual,
        monthlyCharge: r2(annual / 12),
        accumulated: accumulated,
        netBookValue: r2(cost - accumulated),
        fullyDepreciated: false
      };
    }

    annual = r2(depreciable / life);
    accumulated = r2(Math.min(annual * (months / 12), depreciable));
    return {
      method: 'Straight line over ' + life + ' years',
      depreciable: depreciable,
      annualCharge: annual,
      monthlyCharge: r2(annual / 12),
      accumulated: accumulated,
      netBookValue: r2(cost - accumulated),
      fullyDepreciated: accumulated >= depreciable - 0.005
    };
  }

  /* ─────────── 7 · credit exposure ─────────── */
  function credit(i) {
    var limit = Math.max(0, num(i.limit));
    var postedAr = Math.max(0, num(i.postedAr));
    var openOrders = Math.max(0, num(i.openOrders));
    var thisOrder = Math.max(0, num(i.thisOrder));

    var exposure = r2(postedAr + openOrders);
    var resulting = r2(exposure + thisOrder);
    var breach = resulting > limit;
    return {
      exposure: exposure,
      resulting: resulting,
      headroom: r2(limit - exposure),
      excess: breach ? r2(resulting - limit) : 0,
      utilisation: limit > 0 ? r2(resulting / limit * 100) : 0,
      breach: breach,
      decision: breach ? 'BLOCKED' : 'RELEASED',
      reason: breach
        ? 'Resulting exposure exceeds the approved limit — release requires CFO authority'
        : 'Within the approved limit — the order releases'
    };
  }

  /* ─────────── 8 · withholding tax ─────────── */
  function wht(i) {
    var amount = Math.max(0, num(i.amount));
    var kind = String(i.kind || 'services');
    var statutory = RATES.wht[kind] !== undefined ? RATES.wht[kind] : 5;
    var treaty = String(i.treaty || 'none');
    var applied = statutory;
    if (treaty === 'reduced') applied = Math.min(statutory, num(i.treatyRate, statutory));
    if (treaty === 'exempt') applied = 0;

    var tax = r2(amount * applied / 100);
    return {
      statutoryRate: statutory,
      appliedRate: applied,
      relief: r2(amount * (statutory - applied) / 100),
      wht: tax,
      remittance: r2(amount - tax),
      kindLabel: kind.charAt(0).toUpperCase() + kind.slice(1)
    };
  }

  return {
    RATES: RATES,
    payslip: payslip,
    eosb: eosb,
    vatLine: vatLine,
    zakat: zakat,
    lease: lease,
    depreciation: depreciation,
    credit: credit,
    wht: wht,
    /* dispatch by name, used by the API route and the UI alike */
    run: function (name, input) {
      var fn = { payslip: payslip, eosb: eosb, vatLine: vatLine, zakat: zakat,
        lease: lease, depreciation: depreciation, credit: credit, wht: wht }[name];
      if (!fn) throw new Error('no such calculation: ' + name);
      return fn(input || {});
    }
  };
});
