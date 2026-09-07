/* ══════════════════════════════════════════════════════════════
   icons.js — hand-drawn geometric glyph set, 18×18 grid,
   1.4 stroke. No icon font, no emoji, no third-party set.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var P = {
    /* modules */
    statements: '<path d="M4.5 2.5h7l3 3v10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z"/><path d="M11 2.6V5.5h3"/><path d="M6.6 9.2h5M6.6 12h5M6.6 6.6h2"/>',
    procure: '<path d="M2.6 3.6h2.1l1.9 8.4h7.3"/><path d="M5.4 6.1h10.1l-1.2 4.6"/><circle cx="7.6" cy="14.6" r="1.15"/><circle cx="13.1" cy="14.6" r="1.15"/>',
    treasury: '<rect x="2.6" y="5.2" width="12.8" height="8.6" rx="1.2"/><circle cx="9" cy="9.5" r="1.9"/><path d="M5.3 9.5h.6M12.1 9.5h.6"/>',
    cost: '<path d="M3 15V8.4M7 15V4.6M11 15v-4.4M15 15V6.6"/><path d="M2.2 15.4h13.6"/>',
    assets: '<path d="M9 2.4 15.6 6v6.2L9 15.8 2.4 12.2V6Z"/><path d="M9 8.9 15.4 5.4M9 8.9v6.8M9 8.9 2.6 5.4"/>',
    projects: '<rect x="2.6" y="3.4" width="12.8" height="11.2" rx="1.2"/><path d="M2.6 6.7h12.8"/><path d="M5.6 9.4h4.2M5.6 12h6.6"/>',
    hr: '<circle cx="7.1" cy="6.6" r="2.5"/><path d="M2.8 15c.5-2.7 2.2-4.1 4.3-4.1s3.8 1.4 4.3 4.1"/><path d="M12.4 5.1a2.2 2.2 0 0 1 0 4.2"/><path d="M13.2 15c-.2-1.6-.7-2.8-1.5-3.6"/>',
    compliance: '<path d="M9 2.4 15 4.6v5c0 3.6-2.5 6.1-6 7-3.5-.9-6-3.4-6-7v-5Z"/><path d="M6.4 9.1 8.2 11l3.5-3.7"/>',
    reporting: '<rect x="2.6" y="3.4" width="12.8" height="11.2" rx="1.2"/><path d="M5.6 11.4V8.8M8.4 11.4V6.4M11.2 11.4v-1.7"/>',
    audit: '<rect x="3.6" y="7.6" width="10.8" height="7.4" rx="1.2"/><path d="M6.2 7.5V5.8a2.8 2.8 0 0 1 5.6 0v1.7"/><circle cx="9" cy="11.1" r="1.05"/>',
    crm: '<circle cx="9" cy="9" r="6.4"/><circle cx="9" cy="9" r="2.4"/><path d="M9 2.6v2.1M9 13.3v2.1M2.6 9h2.1M13.3 9h2.1"/>',
    ledger: '<path d="M4.2 2.8h8.6a1.2 1.2 0 0 1 1.2 1.2v11.2H5.4a1.2 1.2 0 0 1-1.2-1.2Z"/><path d="M6.9 2.8v12.4"/><path d="M9.2 6.4h3M9.2 9h3M9.2 11.6h2"/>',
    inventory: '<path d="M2.6 6.1 9 2.9l6.4 3.2v5.8L9 15.1 2.6 11.9Z"/><path d="M2.6 6.1 9 9.3l6.4-3.2M9 9.3v5.8"/>',
    platform: '<rect x="2.6" y="2.9" width="5.6" height="5.6" rx="1.1"/><rect x="9.8" y="2.9" width="5.6" height="5.6" rx="1.1"/><rect x="2.6" y="9.5" width="5.6" height="5.6" rx="1.1"/><path d="M12.6 9.9v4.8M10.2 12.3h4.8"/>',
    edit: '<path d="M11.6 3.3 14.7 6.4 6.5 14.6H3.4v-3.1Z"/><path d="M10.2 4.7 13.3 7.8"/>',
    overview: '<rect x="2.6" y="2.9" width="5.7" height="6.6" rx="1"/><rect x="9.7" y="2.9" width="5.7" height="4.1" rx="1"/><rect x="2.6" y="10.9" width="5.7" height="4.1" rx="1"/><rect x="9.7" y="8.4" width="5.7" height="6.6" rx="1"/>',

    /* ui */
    check: '<path d="M3.8 9.4 7.2 12.8 14.2 5.6"/>',
    chev: '<path d="M6.8 4.2 11.6 9l-4.8 4.8"/>',
    down: '<path d="M4.6 7.1 9 11.5l4.4-4.4"/>',
    ext: '<path d="M10.6 3.4h4v4"/><path d="M14.6 3.4 8.6 9.4"/><path d="M12.6 10.4v3.4a1 1 0 0 1-1 1H4.2a1 1 0 0 1-1-1V6.4a1 1 0 0 1 1-1h3.4"/>',
    dl: '<path d="M9 3.2v8.2M5.6 8.4 9 11.8l3.4-3.4"/><path d="M3.4 14.4h11.2"/>',
    filter: '<path d="M2.8 4.2h12.4l-4.7 5.6v4.4l-3-1.6V9.8Z"/>',
    plus: '<path d="M9 4.2v9.6M4.2 9h9.6"/>',
    clock: '<circle cx="9" cy="9" r="6.4"/><path d="M9 5.4V9l2.6 1.7"/>',
    alert: '<path d="M9 3.2 15.8 14.8H2.2Z"/><path d="M9 7.6v3.1M9 12.7v.05"/>',
    info: '<circle cx="9" cy="9" r="6.4"/><path d="M9 8.2v4M9 5.9v.05"/>',
    doc: '<path d="M4.8 2.6h6l3 3v9.8h-9Z"/><path d="M10.5 2.7v3h3"/>',
    lock: '<rect x="3.9" y="7.9" width="10.2" height="6.9" rx="1.1"/><path d="M6.3 7.8V6a2.7 2.7 0 0 1 5.4 0v1.8"/>',
    link: '<path d="M7.6 10.4a2.9 2.9 0 0 0 4.3.3l2-2a2.9 2.9 0 0 0-4.1-4.1l-1.1 1.1"/><path d="M10.4 7.6a2.9 2.9 0 0 0-4.3-.3l-2 2a2.9 2.9 0 0 0 4.1 4.1l1.1-1.1"/>',
    refresh: '<path d="M14.6 7.6A5.8 5.8 0 0 0 4.4 5.4"/><path d="M3.4 10.4a5.8 5.8 0 0 0 10.2 2.2"/><path d="M3.6 3.9v3.7h3.7M14.4 14.1v-3.7h-3.7"/>',
    flag: '<path d="M4.6 15V3.2"/><path d="M4.6 3.8h8.8l-1.7 3 1.7 3H4.6"/>',
    user: '<circle cx="9" cy="6.4" r="2.8"/><path d="M3.6 15c.4-3.1 2.6-4.7 5.4-4.7s5 1.6 5.4 4.7"/>',
    bank: '<path d="M2.8 7.2 9 3.4l6.2 3.8"/><path d="M4.4 7.6v6M7.5 7.6v6M10.5 7.6v6M13.6 7.6v6"/><path d="M2.8 14.6h12.4"/>',
    truck: '<rect x="2.4" y="5.4" width="8" height="6.4" rx=".9"/><path d="M10.4 7.8h2.7l2.5 2.6v1.4h-5.2Z"/><circle cx="5.6" cy="13.4" r="1.2"/><circle cx="12.6" cy="13.4" r="1.2"/>',
    tag: '<path d="M8.6 2.8H15v6.4l-6.5 6.5-6.4-6.4Z"/><circle cx="11.9" cy="5.9" r="1.05"/>',
  };

  /**
   * @param {string} name  key in P
   * @param {string} cls   class applied to the <svg>
   * @param {number} size  px
   */
  function icon(name, cls, size) {
    var d = P[name] || P.doc;
    var s = size || 16;
    return '<svg class="' + (cls || 'ico') + '" viewBox="0 0 18 18" width="' + s + '" height="' + s +
      '" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      d + '</svg>';
  }

  icon.has = function (n) { return Object.prototype.hasOwnProperty.call(P, n); };
  icon.names = function () { return Object.keys(P); };

  global.Icon = icon;
})(window);
