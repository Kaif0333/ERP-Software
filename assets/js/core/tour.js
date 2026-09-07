/* ══════════════════════════════════════════════════════════════
   tour.js — guided walkthrough.

   Fourteen beats that carry a client from the group position to the
   CRM module, stopping at every point where the system does something
   rather than shows something. Non-modal: they can break out and
   explore at any moment, then resume where they left off.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var F = global.Fmt, Icon = global.Icon;
  var Tour = {};

  var BEATS = [
    {
      screen: 'group-overview', title: 'One position, eleven modules behind it',
      point: 'Every figure here is posted from a module you are about to see. Revenue from Order-to-Cash, cost from procurement and payroll, cash from treasury. Nothing on this screen is typed.'
    },
    {
      screen: 'sandbox-what-if', title: 'Put your own numbers in it',
      point: 'Eight calculators, thirty-seven inputs. Type a salary and watch the contribution stop at the SAR 45,000 ceiling. Set a resignation and drag the service past two, five and ten years. Lower a credit limit until the order blocks. When the server is connected each answer is recomputed there too, and the panel says whether the two agreed.'
    },
    {
      screen: 'statement-profit-or-loss', title: 'Presented the way KSA requires',
      point: 'Expense by function, and Zakat and income tax on separate lines — because 82% of the group is Saudi/GCC owned and 18% is not. Every subtotal foots. Add up the column.'
    },
    {
      screen: 'statement-financial-position', title: 'It balances',
      point: 'Total assets 612,400,000. Equity 343,500,000 plus liabilities 268,900,000. Both years. Click any line to drill into it.'
    },
    {
      screen: 'gl-trial-balance', title: 'The ledger underneath the statements',
      point: 'Debits and credits each foot to 1,284,650,000 and the movement column nets to nil. Sort any column, filter the accounts, click a row for the detail.'
    },
    {
      screen: 'statement-changes-equity', title: 'Equity reconciles to the riyal',
      point: 'Opening equity, profit, other comprehensive income, the statutory transfer and dividends — closing at 343,500,000, which is the figure on the balance sheet. The December 2024 column reconciles the interim period to the audited year end, so there is no unexplained jump.'
    },
    {
      screen: 'gl-journal-entry', title: 'Post a manual journal — live',
      point: 'The voucher is out for approval. It cannot post unless debits equal credits to the halala, the period is open, and the approver is not the person who raised it. Sign in as Nouf and try to approve her own voucher: the system records a control violation, not a permissions error.'
    },
    {
      screen: 'gl-period-close', title: 'Close the period — live',
      point: 'Fifteen tasks, eleven of them blocking. Press close now and it refuses and names what is outstanding. Run the payroll and the allocation first and it closes, locks the ledger against postings dated in November, and stamps the close in the immutable log.'
    },
    {
      screen: 'gl-intercompany-consolidation', title: 'Three ledgers, one set of accounts',
      point: 'Intercompany balances agree to nil, intragroup trading of 31,400,000 is eliminated, unrealised profit in stock is deferred and the dividend E01 received from E03 is removed. The bridge lands on 487,200,000 revenue and 51,970,000 profit — the consolidated figures.'
    },
    {
      screen: 'zatca-tax-invoice', title: 'A compliant Phase-2 tax invoice',
      point: 'UUID, invoice counter, previous-invoice hash, cryptographic stamp, QR payload as Base64 TLV, and Arabic on the document because the law requires it. VAT computes at 15% on every line.'
    },
    {
      screen: 'zatca-einvoicing-console', title: 'Clear an invoice — live',
      point: 'Press the button. Standard B2B invoices are CLEARED before they can be issued; simplified B2C invoices are reported within 24 hours. Watch the counter and the hash chain advance.',
      live: true
    },
    {
      screen: 'vat-wht-return-workbench', title: 'The return ties back to the invoices',
      point: 'Output VAT less input VAT gives the net payable, and withholding tax is categorised by payment type for foreign vendors. The return is assembled from cleared documents, not re-keyed.'
    },
    {
      screen: 'zakat-income-tax-computation', title: 'Zakat computed, not estimated',
      point: 'Additions, deductions, the adjusted profit, and the statutory floor and ceiling tested against the base. The rate is 2.5776%, not 2.5% — a Gregorian year is 365 days against a lunar 354, and the regulations gross the rate up accordingly. It lands on the 4,190,000 in the income statement.'
    },
    {
      screen: 'gov-portal-integrations', title: 'Eight government platforms',
      point: 'FATOORA, GOSI, Qiwa, Muqeem, Mudad, Etimad and Qawaem, with what the system sends each one and when it is next due. The Etimad claims are why the Zakat filing is a cash deadline: no certificate, no payment of the 41,590,000 outstanding.'
    },
    {
      screen: 'hr-payroll-run-november', title: 'Run the payroll — live',
      point: 'GOSI applies at 9.75% employee and 11.75% employer for Saudi nationals, and 2% employer occupational hazard only for expatriates. The WPS file is generated per disbursing bank.',
      live: true
    },
    {
      screen: 'purchase-requisition-detail', title: 'Approve a requisition — live',
      point: 'Approval commits budget immediately through an encumbrance, so the money is reserved before any vendor invoice arrives. Segregation of duties prevents the raiser approving their own document.',
      live: true
    },
    {
      screen: 'budget-forecast-cycle', title: 'The budget is a control, not a report',
      point: 'The requisition you just approved tested this budget line before it committed. Four budget versions are retained, variance is always measured against the board-approved one, and committed capex sits above spend because open purchase orders have already reserved the money.'
    },
    {
      screen: 'inv-goods-movements', title: 'Count the stock — live',
      point: 'The November cycle count is done and the variance is waiting. Post it and 260,000 is written to cost of sales and inventory closes at 88,700,000 — the figure on the balance sheet. Eight lines could not be counted and are reported as uncounted rather than assumed correct.'
    },
    {
      screen: 'cost-centre-allocation', title: 'Allocate shared cost — live',
      point: 'Machine hours, square metres, headcount and revenue drive the distribution. Run it and the pool redistributes across five cost centres and posts to the ledger.',
      live: true
    },
    {
      screen: 'ifrs16-amortisation-schedule', title: 'IFRS 16 computed, not typed',
      point: 'Right-of-use asset, lease liability, and the interest and principal split for every period. Opening liability, interest, payment, closing liability — the schedule reconciles line by line.'
    },
    {
      screen: 'crm-pipeline-board', title: 'The module being added — the sell side',
      point: 'The base specification had a complete Procure-to-Pay chain and no Order-to-Cash. This is the missing half: 147 opportunities, SAR 214.6M of pipeline, weighted to a forecast.'
    },
    {
      screen: 'crm-customer-360', title: 'One customer record, not two',
      point: 'Commercial registration, VAT number, Arabic legal name, national address, credit limit, receivables ageing, open orders and service cases — one record that finance and sales both use.'
    },
    {
      screen: 'otc-order-to-invoice', title: 'The credit gate actually blocks — live',
      point: 'This order would take the customer past their approved limit. The system does not warn and continue; it blocks release and routes it for authority.',
      live: true
    },
    {
      screen: 'approvals-inbox', title: 'Everything waiting on one person',
      point: 'Nine documents across six modules, with the delegation-of-authority limits that decide who may approve each. Two are flagged: the controller raised them, so the system will refuse them however senior the controller is. That is segregation of duties enforced, not documented.'
    },
    {
      screen: 'master-data-governance', title: 'The change that steals the money',
      point: 'A vendor bank account change is the highest-risk edit in any finance system. This one needs the original bank letter, a validated IBAN, a call-back to a number taken from the master record rather than from the request, and a second person to approve. Payments to that vendor are held until it clears.'
    },
    {
      screen: 'audit-trail-explorer', title: 'Everything you just did was recorded',
      point: 'Every action in this walkthrough is in the log with user, timestamp, IP address, module, and the old and new value. Nothing is hard-deleted; corrections are made by reversal.'
    }
  ];

  var idx = -1, active = false, bar = null;

  function esc(s) { return F.esc(s); }

  function build() {
    bar = F.el('div', 'tour');
    bar.innerHTML =
      '<div class="tour-l">' +
      '<span class="tour-n"><b id="tour-i">1</b><span>/ ' + BEATS.length + '</span></span>' +
      '<div class="tour-dots" id="tour-dots"></div>' +
      '</div>' +
      '<div class="tour-m"><div class="tour-t" id="tour-t"></div><div class="tour-p" id="tour-p"></div></div>' +
      '<div class="tour-r">' +
      '<button class="tour-b" id="tour-prev" type="button" aria-label="Previous step">' +
      '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4 6 9l5 5"/></svg></button>' +
      '<button class="tour-b pri" id="tour-next" type="button">Next' +
      '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4l5 5-5 5"/></svg></button>' +
      '<button class="tour-x" id="tour-end" type="button" aria-label="End walkthrough">' +
      '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 5l8 8M13 5l-8 8"/></svg></button>' +
      '</div>';
    document.body.appendChild(bar);

    document.getElementById('tour-dots').innerHTML =
      BEATS.map(function (_, i) { return '<button class="tour-dot" type="button" data-i="' + i + '" aria-label="Step ' + (i + 1) + '"></button>'; }).join('');

    bar.querySelector('#tour-prev').addEventListener('click', function () { go(idx - 1); });
    bar.querySelector('#tour-next').addEventListener('click', function () { go(idx + 1); });
    bar.querySelector('#tour-end').addEventListener('click', stop);
    Array.prototype.forEach.call(bar.querySelectorAll('.tour-dot'), function (d) {
      d.addEventListener('click', function () { go(parseInt(d.getAttribute('data-i'), 10)); });
    });
  }

  function go(i) {
    if (!active) return;
    if (i < 0) i = 0;
    if (i >= BEATS.length) { stop(true); return; }
    idx = i;
    var b = BEATS[i];

    document.getElementById('tour-i').textContent = String(i + 1);
    document.getElementById('tour-t').textContent = b.title;
    document.getElementById('tour-p').textContent = b.point;
    document.getElementById('tour-next').firstChild.textContent = (i === BEATS.length - 1) ? 'Finish' : 'Next';
    Array.prototype.forEach.call(bar.querySelectorAll('.tour-dot'), function (d, di) {
      d.classList.toggle('on', di === i);
      d.classList.toggle('done', di < i);
    });
    bar.classList.toggle('is-live', !!b.live);

    if (global.Shell && global.Shell.go) global.Shell.go(b.screen);

    /* draw the eye to the button on a live beat */
    if (b.live) {
      setTimeout(function () {
        var btn = document.querySelector('#view [data-flow]');
        if (btn && !btn.classList.contains('done')) {
          btn.classList.add('beckon');
          setTimeout(function () { btn.classList.remove('beckon'); }, 3200);
          if (btn.scrollIntoView) btn.scrollIntoView({ block: 'center', behavior: F.reduced() ? 'auto' : 'smooth' });
        }
      }, 420);
    }
  }

  function start() {
    if (active) return;
    active = true;
    if (!bar) build();
    document.body.classList.add('tour-on');
    bar.hidden = false;
    requestAnimationFrame(function () { bar.classList.add('in'); });
    document.addEventListener('keydown', keys);
    go(0);
  }

  function stop(finished) {
    if (!active) return;
    active = false;
    document.removeEventListener('keydown', keys);
    document.body.classList.remove('tour-on');
    if (bar) {
      bar.classList.remove('in');
      setTimeout(function () { if (bar) bar.hidden = true; }, 260);
    }
    if (finished && global.Shell && global.Shell.toast) {
      global.Shell.toast('Walkthrough complete — every screen stays open to explore', 'pos');
    }
  }

  function keys(e) {
    if (e.target && /input|textarea/i.test(e.target.tagName)) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(idx + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(idx - 1); }
    else if (e.key === 'Escape') { stop(); }
  }

  Tour.start = start;
  Tour.stop = stop;
  Tour.isActive = function () { return active; };
  Tour.beats = BEATS;
  global.Tour = Tour;
})(window);
