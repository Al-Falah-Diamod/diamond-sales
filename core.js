/* ============================================================
   Al Falah · Diamond Sales Register — core logic
   Mirrors the salesman-sheet formulas of DIAMOND_<MONTH>.xlsx
   ============================================================ */
(function (root) {
  'use strict';

  /* ---------- column helpers ---------- */
  function colL(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  function colN(s) { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n; }

  const SLOT_COUNT = 39;              // C..AO on salesman sheet, F..AR on LOADING
  const SLOT_SM_START = 3;            // salesman sheet col C
  const SLOT_LD_START = 6;            // LOADING col F

  /* Qty groups: products sold at one per-piece rate.
     qtyCol  = salesman-sheet QTY column, looseCol = extra loose pcs column,
     loadCol = LOADING column that feeds looseCol. */
  const GROUPS = [
    { id: 'AY', name: '₹4.20', rate: 4.2,  qtyCol: 'AY', looseCol: 'AX', loadCol: 'AY', hdr: 'ckp',    hdrFill: 'F8CBAD', bodyFill: 'F8CBAD' },
    { id: 'AQ', name: '₹4.29', rate: 4.29, qtyCol: 'AQ', looseCol: 'AP', loadCol: 'AU', hdr: 'PCS',    hdrFill: 'FFD966', bodyFill: 'B4C7E7' },
    { id: 'AS', name: '₹4.16', rate: 4.16, qtyCol: 'AS', looseCol: 'AR', loadCol: 'AV', hdr: 'PC_nm',  hdrFill: 'FFFF00', bodyFill: 'FFFF00' },
    { id: 'AU', name: '₹7',    rate: 7,    qtyCol: 'AU', looseCol: 'AT', loadCol: 'AW', hdr: '7 pcs',  hdrFill: '92D050', bodyFill: '92D050' },
    { id: 'AW', name: '₹7.50', rate: 7.5,  qtyCol: 'AW', looseCol: 'AV', loadCol: 'AX', hdr: '10/7.5', hdrFill: '548235', bodyFill: '548235' }
  ];
  const GROUP_BY_ID = Object.fromEntries(GROUPS.map(g => [g.id, g]));

  /* Default product master = June 2025 sheet formulas */
  const DEFAULT_SLOTS = [
    ['160', 160, 'AY', 0, 'F4B183'], ['120', 144, 'AY', 0, 'F4B183'], ['100', 100, 'AY', 0, 'F4B183'], ['90', 90, 'AY', 0, 'F4B183'],
    ['210', 210, 'AQ', 0, '9DC3E6'], ['280', 280, 'AQ', 0, '9DC3E6'], ['180', 180, 'IND', 4.25, '9DC3E6'], ['96', 96, 'IND', 4.25, '9DC3E6'],
    ['1802', 180, 'IND', 4.16, 'FFD966'], ['240', 240, 'AS', 0, 'FFFF00'], ['300', 300, 'AS', 0, 'FFFF00'],
    ['7*90', 90, 'AU', 0, 'A9D18E'], ['7*120', 120, 'AU', 0, 'A9D18E'], ['7.5*90', 90, 'AW', 0, 'A9D18E'], ['7.5*120', 120, 'AW', 0, 'A9D18E'],
    ['160*10', 160, 'AW', 0, '548235'], ['48*112', 48, 'IND', 11, '00B050'], ['144*8', 144, 'IND', 7, '548235'], ['60*21', 60, 'IND', 16, '00B050'],
    ['90*8', 90, 'IND', 11, 'A9D18E'], ['110 IMLI', 1, 'IND', 1840, 'BF9000'], ['150 IMLI', 20, 'IND', 160, 'BF9000'],
    ['240*5 MG', 240, 'IND', 4, 'FFE699'], ['144*10 MG', 144, 'IND', 8, 'FFE699'], ['BON BON', 18, 'IND', 128, 'BF9000'],
    ['9DPR', 1, 'IND', 6.5, 'FFE699'], ['40 DT', 40, 'IND', 8.45, 'FFE699'], ['102*10 WP', 102, 'IND', 8, 'FFE699'],
    ['60 DWAS', 60, 'IND', 8, 'FFE699'], ['36WP', 41, 'IND', 28, 'FFE699'], ['71WP', 26, 'IND', 52, 'FFE699'],
    ['96 S diper', 96, 'IND', 16, 'C5E0B4'], ['96 M diper', 96, 'IND', 19.5, 'C5E0B4'], ['96 L diper', 96, 'IND', 23.5, 'C5E0B4'],
    ['108', 108, 'AQ', 0, 'FFFF00'], ['144', 144, 'AS', 0, 'FFFF00'], ['RUSK', 36, 'IND', 8.25, '4472C4'],
    ['149 GIFT22', 1, 'IND', 125, '548235'], ['', 1, 'IND', 125, '4472C4']
  ].map(([label, pcs, group, rate, color]) => ({ label, pcs, group, rate, color }));

  const DEFAULT_SALESMEN = ['RAVINDER', 'SAMI ALI', 'DESBANDHU', 'SANJAY', 'DUBEY', 'BANDHU', 'SANTOSH', 'SONU', 'PARVEZ ALI', 'AJAY GUPTA', 'SATYAM', 'WHOLE'];

  /* Entry fields → salesman sheet column */
  const FIELDS = [
    { k: 'e20',    col: 'BE', hdr: '20/-',    ui: '20/-',     tip: '₹20 packs (deducted × 20/- rate)' },
    { k: 'dmg7',   col: 'BF', hdr: 'DMG',     ui: 'DMG ₹7',   tip: 'Damage pcs, minus from ₹7 group' },
    { k: 'dmg416', col: 'BG', hdr: 'DMG',     ui: 'DMG ₹4.16',tip: 'Damage pcs, minus from ₹4.16 group' },
    { k: 'diffr',  col: 'BH', hdr: 'DIFFR',   ui: 'DIFFR',    tip: 'Difference amount (minus)' },
    { k: 'prs',    col: 'BI', hdr: 'PRS',     ui: 'PRS',      tip: 'Previous return stock value (plus). Blank = last day RTN' },
    { k: 'rtn',    col: 'BJ', hdr: 'RTN',     ui: 'RTN',      tip: 'Return stock value today (minus)' },
    { k: 'credit', col: 'BL', hdr: 'CREDIT',  ui: 'CREDIT',   tip: 'Credit given to shops' },
    { k: 'recv',   col: 'BM', hdr: 'RECVIED', ui: 'RECEIVED', tip: 'Old credit received' },
    { k: 'claims', col: 'BN', hdr: 'CLAIMS',  ui: 'CLAIMS',   tip: 'Claims' },
    { k: 'exp',    col: 'BO', hdr: 'EXP',     ui: 'EXP',      tip: 'Expenses' },
    { k: 'cheq',   col: 'BP', hdr: 'CHEQ',    ui: 'CHEQ',     tip: 'Cheque' },
    { k: 'gpay',   col: 'BQ', hdr: 'GPAY',    ui: 'GPAY',     tip: 'GPay — type like 1380+732+2600' },
    { k: 'fpay',   col: 'BR', hdr: 'FPAY',    ui: 'FPAY',     tip: 'FPay' },
    { k: 'cash',   col: 'BS', hdr: 'CASH',    ui: 'CASH',     tip: 'Cash' },
    { k: 'adj',    col: 'BU', hdr: '',        ui: 'ADJ (−)',  tip: 'BU column: amount minus from SHORT (e.g. GPay not counted for salesman)' }
  ];
  const FIELD_KEYS = FIELDS.map(f => f.k);

  /* ---------- safe arithmetic evaluator (no eval) ---------- */
  function evalExpr(raw) {
    if (raw === null || raw === undefined) return 0;
    if (typeof raw === 'number') return isFinite(raw) ? raw : NaN;
    let s = String(raw).trim().replace(/,/g, '');
    if (s === '') return 0;
    if (s[0] === '=') s = s.slice(1);
    let i = 0;
    const peek = () => s[i];
    const ws = () => { while (s[i] === ' ') i++; };
    function num() {
      ws();
      if (peek() === '(') { i++; const v = expr(); ws(); if (s[i] !== ')') throw 0; i++; return v; }
      if (peek() === '-') { i++; return -num(); }
      if (peek() === '+') { i++; return num(); }
      const m = /^\d*\.?\d+(?:[eE][+-]?\d+)?/.exec(s.slice(i)) || /^\d+\.?/.exec(s.slice(i));
      if (!m) throw 0;
      i += m[0].length; return parseFloat(m[0]);
    }
    function term() { let v = num(); for (;;) { ws(); const c = peek(); if (c === '*') { i++; v *= num(); } else if (c === '/') { i++; const d = num(); v = d === 0 ? NaN : v / d; } else return v; } }
    function expr() { let v = term(); for (;;) { ws(); const c = peek(); if (c === '+') { i++; v += term(); } else if (c === '-') { i++; v -= term(); } else return v; } }
    try { const v = expr(); ws(); if (i !== s.length) return NaN; return v; } catch (e) { return NaN; }
  }
  const isExpr = raw => typeof raw === 'string' && /[+\-*/()]/.test(raw.trim().replace(/^[-+]?/, ''));
  const num = raw => { const v = evalExpr(raw); return isNaN(v) ? 0 : v; };
  const blank = raw => raw === null || raw === undefined || String(raw).trim() === '';

  /* ---------- dates ---------- */
  const pad = n => String(n).padStart(2, '0');
  function daysInMonth(ym) { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function monthDates(ym) { const n = daysInMonth(ym); const out = []; for (let d = 1; d <= n; d++) out.push(ym + '-' + pad(d)); return out; }
  function prevMonth(ym) { let [y, m] = ym.split('-').map(Number); m--; if (m === 0) { m = 12; y--; } return y + '-' + pad(m); }
  function nextMonth(ym) { let [y, m] = ym.split('-').map(Number); m++; if (m === 13) { m = 1; y++; } return y + '-' + pad(m); }
  const MONTHS = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
  function monthTitle(ym) { const [y, m] = ym.split('-').map(Number); return MONTHS[m - 1] + ' ' + y; }
  function isoToUTC(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); }

  /* ---------- state ---------- */
  function uid() { return 's' + Math.random().toString(36).slice(2, 9); }
  function cloneMaster(m) { return JSON.parse(JSON.stringify(m)); }
  function defaultMaster() {
    return { slots: DEFAULT_SLOTS.map(s => ({ ...s })), groupRates: Object.fromEntries(GROUPS.map(g => [g.id, g.rate])), rate20: 11 };
  }
  function newState() {
    return { version: 1, salesmen: DEFAULT_SALESMEN.map(n => ({ id: uid(), name: n })), months: {}, ui: {} };
  }
  function ensureMonth(state, ym) {
    if (!state.months[ym]) {
      const earlier = Object.keys(state.months).filter(k => k < ym).sort().pop();
      const later = Object.keys(state.months).filter(k => k > ym).sort()[0];
      const src = earlier || later;
      state.months[ym] = { master: src ? cloneMaster(state.months[src].master) : defaultMaster(), loading: {}, entries: {}, balances: {} };
    }
    const M = state.months[ym];
    M.loading = M.loading || {}; M.entries = M.entries || {}; M.balances = M.balances || {}; M.purchases = M.purchases || [];
    return M;
  }
  function monthHasData(M) {
    if (!M) return false;
    if (Object.values(M.loading).some(d => Object.keys(d).length)) return true;
    if (Object.values(M.entries).some(d => Object.keys(d).length)) return true;
    return Object.keys(M.balances).length > 0;
  }

  /* ---------- calculations ---------- */
  function loadOf(M, iso, sid) { return (M.loading[iso] && M.loading[iso][sid]) || null; }
  function entryOf(M, sid, iso) { return (M.entries[sid] && M.entries[sid][iso]) || null; }

  function loadingValue(master, L) {          // value of loaded stock (before returns etc.)
    if (!L) return { ctn: 0, value: 0, qty: {} };
    let ctn = 0, value = 0; const qty = {};
    GROUPS.forEach(g => qty[g.id] = 0);
    master.slots.forEach((s, i) => {
      const c = num(L.c && L.c[i]); if (!c) return;
      ctn += c;
      if (s.group === 'IND') value += c * s.pcs * s.rate;
      else qty[s.group] += c * s.pcs;
    });
    GROUPS.forEach(g => { qty[g.id] += num(L.loose && L.loose[g.id]); value += qty[g.id] * master.groupRates[g.id]; });
    return { ctn, value, qty };
  }

  function computeRow(master, L, E, prsAuto) {
    const v = {}; FIELD_KEYS.forEach(k => v[k] = num(E && E[k]));
    const prsFromAuto = (!E || blank(E.prs)) && prsAuto !== null && prsAuto !== undefined;
    if (prsFromAuto) v.prs = prsAuto;
    const cart = []; let ctn = 0;
    for (let i = 0; i < SLOT_COUNT; i++) { const c = num(L && L.c && L.c[i]); cart.push(c); ctn += c; }
    const loose = {}; GROUPS.forEach(g => loose[g.id] = num(L && L.loose && L.loose[g.id]));
    const qty = {};
    GROUPS.forEach(g => {
      let q = loose[g.id];
      master.slots.forEach((s, i) => { if (s.group === g.id) q += cart[i] * s.pcs; });
      if (g.id === 'AS') q -= v.dmg416;
      if (g.id === 'AU') q -= v.dmg7;
      qty[g.id] = q;
    });
    let amount = 0;
    GROUPS.forEach(g => amount += qty[g.id] * master.groupRates[g.id]);
    master.slots.forEach((s, i) => { if (s.group === 'IND' && cart[i]) amount += cart[i] * s.pcs * s.rate; });
    amount += v.prs - v.rtn - v.diffr - v.e20 * master.rate20;
    const collected = v.cash + v.cheq + v.gpay + v.fpay + v.exp + v.claims + v.credit;
    const short = collected - v.recv - amount - v.adj;
    const hasAny = ctn > 0 || GROUPS.some(g => loose[g.id]) || (E && FIELD_KEYS.some(k => !blank(E[k])));
    return { cart, loose, ctn, qty, v, amount, short, collected, prsFromAuto, hasAny };
  }

  function lastRtn(state, ym, sid, beforeIso) {   // RTN of the previous day that has an entry (same month, else previous month)
    let M = state.months[ym];
    let dates = monthDates(ym).filter(d => d < beforeIso).reverse();
    for (let hop = 0; hop < 2; hop++) {
      if (M) for (const d of dates) { const E = entryOf(M, sid, d); if (E && !blank(E.rtn)) return num(E.rtn); if (E && FIELD_KEYS.some(k => !blank(E[k]))) return 0; }
      ym = prevMonth(ym); M = state.months[ym]; dates = monthDates(ym).reverse();
    }
    return null;
  }

  const _sheetCache = new Map();
  function computeSheet(state, ym, sid, depth) {
    depth = depth || 0;
    const M = state.months[ym];
    const master = M ? M.master : defaultMaster();
    const dates = monthDates(ym);
    const rows = [];
    let prevRtn = M ? lastRtn(state, ym, sid, dates[0]) : null;
    const tot = { ctn: 0, amount: 0, short: 0, collected: 0, cart: new Array(SLOT_COUNT).fill(0), qty: {}, loose: {}, v: {} };
    GROUPS.forEach(g => { tot.qty[g.id] = 0; tot.loose[g.id] = 0; });
    FIELD_KEYS.forEach(k => tot.v[k] = 0);
    dates.forEach(iso => {
      const L = M ? loadOf(M, iso, sid) : null; const E = M ? entryOf(M, sid, iso) : null;
      // PRS auto-carry only on a day with loading (a credit-received-only day has no PRS in the old sheets)
      const loaded = !!(L && (((L.c || []).some(x => num(x))) || GROUPS.some(g => num(L.loose && L.loose[g.id]))));
      const r = computeRow(master, L, E, loaded ? prevRtn : null);
      r.iso = iso; rows.push(r);
      const ownRtn = E && !blank(E.rtn);
      if (ownRtn) prevRtn = E.rtnGodown ? 0 : num(E.rtn);      // returns taken into the godown are not carried as next day's PRS
      else if (E && FIELD_KEYS.some(k => !blank(E[k]))) prevRtn = 0;
      tot.ctn += r.ctn; tot.amount += r.amount; tot.short += r.short; tot.collected += r.collected;
      r.cart.forEach((c, i) => tot.cart[i] += c);
      GROUPS.forEach(g => { tot.qty[g.id] += r.qty[g.id]; tot.loose[g.id] += r.loose[g.id]; });
      FIELD_KEYS.forEach(k => tot.v[k] += r.v[k]);
    });
    const B = (M && M.balances[sid]) || {};
    let opening = 0, openingSource = 'manual';
    if (!blank(B.opening)) opening = num(B.opening);
    else {
      const pm = prevMonth(ym);
      if (depth < 36 && state.months[pm] && monthHasData(state.months[pm])) { opening = computeSheet(state, pm, sid, depth + 1).final; openingSource = 'auto'; }
      else openingSource = 'none';
    }
    const adjList = (B.adj || []).filter(a => !blank(a.amt) || (a.note && a.note.trim()));
    const adjTotal = adjList.reduce((s, a) => s + num(a.amt), 0);
    const bu34 = tot.v.recv - tot.v.credit;          // BU34 = BM34 - BL34
    const bv34 = bu34 + tot.short;                   // BV34 = BU34 + BT34
    const bv36 = bv34 + opening;
    const final = bv36 + adjTotal;                   // BV45
    return { ym, sid, master, rows, tot, opening, openingSource, adjList, adjTotal, bu34, bv34, bv36, final };
  }

  /* ============================================================
     EXCEL EXPORT  (ExcelJS)
     ============================================================ */
  const FONT = { name: 'Calibri', size: 11 };
  const fill = hex => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + hex } });
  const thin = { style: 'thin', color: { argb: 'FF000000' } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  function lum(hex) { const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }
  const fcFor = hex => (hex && lum(hex) < 0.5 ? 'FFFFFFFF' : 'FF000000');
  const r2 = x => Math.round(x * 1e6) / 1e6;

  function cellVal(raw) {                              // raw user text → ExcelJS value
    if (blank(raw)) return null;
    const v = evalExpr(raw);
    if (isNaN(v)) return String(raw);
    if (isExpr(String(raw))) return { formula: String(raw).trim().replace(/^=/, '').replace(/,/g, ''), result: r2(v) };
    return v;
  }
  function gpayItems(raw) {
    if (blank(raw)) return [];
    const s = String(raw).replace(/^=/, '').replace(/[\s,]/g, '');
    if (!/^\d+(\.\d+)?(\+\d+(\.\d+)?)+$/.test(s)) return [];
    return s.split('+').map(Number);
  }
  function safeSheetName(name, used) {
    let n = String(name || 'SHEET').replace(/[\[\]:*?\/\\]/g, ' ').trim().slice(0, 31) || 'SHEET';
    let base = n, k = 2;
    while (used.has(n.toUpperCase()) || ['LOADING', 'CREDITS', 'DAILY CASH'].includes(n.toUpperCase())) { n = (base.slice(0, 28) + ' ' + k++); }
    used.add(n.toUpperCase()); return n;
  }
  const q = name => "'" + name.replace(/'/g, "''") + "'";

  const SM_WIDTHS = { A: 8.5, B: 6.5, AP: 4.5, AQ: 7.5, AR: 7.5, AS: 7.5, AT: 5.5, AU: 6.5, AV: 5.5, AW: 6.5, AX: 4.5, AY: 6.5, BE: 5, BF: 5, BG: 6.5, BH: 6.5, BI: 7, BJ: 7.5, BK: 9, BL: 7.5, BM: 8.5, BN: 6.5, BO: 6.5, BP: 7.5, BQ: 8, BR: 7, BS: 8.5, BT: 9.5, BU: 7.5, BV: 9.5, BW: 6.5 };

  function buildWorkbook(ExcelJS, state, ym, opts) {
    opts = opts || {};
    const M = ensureMonth(state, ym);
    const master = M.master;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Al Falah Diamond Register'; wb.created = new Date();
    const dates = monthDates(ym);
    const salesmen = state.salesmen;
    const used = new Set();
    const sheetNames = {}; salesmen.forEach(s => sheetNames[s.id] = safeSheetName(s.name.toUpperCase(), used));

    /* ---------- LOADING ---------- */
    const L = wb.addWorksheet('LOADING', { views: [{ state: 'frozen', xSplit: 3, ySplit: 1, zoomScale: 90 }] });
    const ldHdr = ['HELPER', 'SR NAME', 'DATE', 'SR EXTRA', 'RTN'];
    for (let c = 1; c <= 5; c++) { const cell = L.getCell(1, c); cell.value = ldHdr[c - 1]; cell.font = { ...FONT, bold: true }; cell.border = box; cell.alignment = { horizontal: 'center' }; }
    L.getCell(1, 5).fill = fill('9DC3E6');
    master.slots.forEach((s, i) => {
      const cell = L.getCell(1, SLOT_LD_START + i);
      cell.value = s.label === '' ? null : (/^\d+$/.test(s.label) ? Number(s.label) : s.label);
      cell.fill = fill(s.color || 'FFFFFF'); cell.font = { ...FONT, bold: true, color: { argb: fcFor(s.color) } }; cell.border = box; cell.alignment = { horizontal: 'center' };
    });
    const ldExtra = { AS: 'TOTAL', AT: 'LOOSE PCS' };
    GROUPS.forEach(g => ldExtra[g.loadCol] = String(g.rate));
    Object.entries(ldExtra).forEach(([col, v]) => { const cell = L.getCell(1, colN(col)); cell.value = v; cell.font = { ...FONT, bold: true }; cell.border = box; cell.alignment = { horizontal: 'center' }; });
    L.getCell(1, colN('AV')).fill = fill('FFFF00'); L.getCell(1, colN('AT')).fill = fill('FFE699');
    let r = 2;
    const ldEnd = colL(SLOT_LD_START + SLOT_COUNT - 1);          // AR
    dates.forEach(iso => {
      const day = M.loading[iso]; if (!day) return;
      const rowsForDay = salesmen.filter(s => { const x = day[s.id]; return x && ((x.c || []).some(v => !blank(v)) || GROUPS.some(g => !blank(x.loose && x.loose[g.id]))); });
      if (!rowsForDay.length) return;
      const startR = r;
      rowsForDay.forEach(s => {
        const x = day[s.id];
        L.getCell(r, 1).value = { formula: `B${r}&C${r}`, result: s.name.toUpperCase() + (isoToUTC(iso).getTime() / 86400000 + 25569) };
        L.getCell(r, 2).value = s.name.toUpperCase();
        const dc = L.getCell(r, 3); dc.value = isoToUTC(iso); dc.numFmt = 'd-mmm';
        master.slots.forEach((sl, i) => { const v = cellVal(x.c && x.c[i]); const cell = L.getCell(r, SLOT_LD_START + i); if (v !== null) cell.value = v; cell.fill = fill(sl.color || 'FFFFFF'); cell.font = { ...FONT, bold: true, color: { argb: fcFor(sl.color) } }; });
        GROUPS.forEach(g => { const v = cellVal(x.loose && x.loose[g.id]); if (v !== null) L.getCell(r, colN(g.loadCol)).value = v; });
        const lv = loadingValue(master, x);
        L.getCell(r, colN('AS')).value = { formula: `SUM(F${r}:${ldEnd}${r})`, result: r2(lv.ctn) };
        L.getCell(r, colN('AT')).value = { formula: `SUM(AU${r}:AY${r})`, result: r2(GROUPS.reduce((a, g) => a + num(x.loose && x.loose[g.id]), 0)) };
        L.getCell(r, colN('AT')).fill = fill('FFE699'); L.getCell(r, colN('AV')).fill = fill('FFFF00');
        L.getCell(r, 5).fill = fill('9DC3E6');
        r++;
      });
      // SUB TOTAL row for the day
      L.getCell(r, 1).value = 'SUB TOAL'; L.getCell(r, 2).value = 'SUB TOAL';
      const dc = L.getCell(r, 3); dc.value = isoToUTC(iso); dc.numFmt = 'd-mmm';
      for (let c = SLOT_LD_START; c <= colN('AY'); c++) {
        const cl = colL(c);
        let res = 0; for (let k = startR; k < r; k++) { const v = L.getCell(k, c).value; res += typeof v === 'number' ? v : (v && typeof v.result === 'number' ? v.result : 0); }
        const cell = L.getCell(r, c); cell.value = { formula: `SUM(${cl}${startR}:${cl}${r - 1})`, result: r2(res) };
        cell.fill = fill('9DC3E6'); cell.font = { ...FONT, bold: true }; cell.numFmt = '0;-0;;@';
      }
      for (let c = 1; c <= 5; c++) { L.getCell(r, c).fill = fill('9DC3E6'); L.getCell(r, c).font = { ...FONT, bold: true }; }
      r += 1;
    });
    L.getColumn(1).width = 16; L.getColumn(2).width = 12; L.getColumn(3).width = 7.5; L.getColumn(4).width = 6; L.getColumn(5).width = 5;
    for (let c = SLOT_LD_START; c <= colN('AY'); c++) L.getColumn(c).width = 6.5;
    for (let rr = 2; rr < r; rr++) for (let c = SLOT_LD_START; c <= colN('AT'); c++) { const cell = L.getCell(rr, c); if (!cell.numFmt || cell.numFmt === 'General') cell.numFmt = '0;-0;;@'; }

    /* ---------- salesman sheets ---------- */
    const finals = {};
    salesmen.forEach(s => {
      const S = computeSheet(state, ym, s.id);
      finals[s.id] = S;
      const name = sheetNames[s.id];
      const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', xSplit: 2, ySplit: 1, zoomScale: 90 }] });
      // ---- header row ----
      const hdr = {};
      hdr.A = 'Date'; hdr.B = s.name.toUpperCase() === 'WHOLE' ? 'WHOLE SALER' : 'TOTAL';
      master.slots.forEach((sl, i) => hdr[colL(SLOT_SM_START + i)] = sl.label === '' ? null : (/^\d+$/.test(sl.label) ? Number(sl.label) : sl.label));
      GROUPS.forEach(g => { hdr[g.looseCol] = g.hdr; hdr[g.qtyCol] = 'QTY'; });
      hdr.BC = 'QTY'; hdr.BK = 'AMOUNT'; hdr.BT = 'SHORT';
      FIELDS.forEach(f => hdr[f.col] = f.hdr || null);
      const hdrFill = { A: '4472C4', AZ: 'E2F0D9', BA: 'E2F0D9', BB: 'E2F0D9', BC: 'E2F0D9', BD: 'FFD966', BE: 'E2F0D9', BF: '92D050', BG: 'FFFF00', BH: 'FFD966', BI: 'F4B183', BJ: 'FFD966', BK: '8FAADC', BL: 'FFFF00', BM: 'FFFF00', BN: 'F4B183', BO: 'F4B183', BP: '92D050', BQ: '92D050', BR: '92D050', BS: '92D050', BT: 'FFC000' };
      GROUPS.forEach(g => { hdrFill[g.looseCol] = g.hdrFill; hdrFill[g.qtyCol] = g.bodyFill; });
      hdrFill.AP = 'FFD966'; hdrFill.AQ = 'B4C7E7';
      for (let c = 1; c <= colN('BU'); c++) {
        const cl = colL(c); const cell = ws.getCell(1, c);
        const isSlot = c >= SLOT_SM_START && c < SLOT_SM_START + SLOT_COUNT;
        if (hdr[cl] !== undefined && hdr[cl] !== null) cell.value = hdr[cl];
        const fhex = isSlot ? (master.slots[c - SLOT_SM_START].color || null) : (hdrFill[cl] || null);
        if (fhex) cell.fill = fill(fhex);
        cell.font = { ...FONT, bold: c <= colN('AQ') || cl === 'AV' || cl === 'AW', color: { argb: fcFor(fhex || 'FFFFFF') } };
        cell.border = box; cell.alignment = { horizontal: 'center', vertical: 'middle' };
      }
      ws.getRow(1).height = 15;
      // ---- data rows ----
      const NAME = '$A$35';
      S.rows.forEach((R, idx) => {
        const rr = 2 + idx;
        const a = ws.getCell(rr, 1); a.value = isoToUTC(R.iso); a.numFmt = 'd-mmm'; a.border = box; a.font = { ...FONT, bold: idx === 0 };
        if (idx === 0) a.fill = fill('FFFF00');
        ws.getCell(rr, 2).value = { formula: `SUM(C${rr}:AO${rr})`, result: r2(R.ctn) };
        ws.getCell(rr, 2).fill = fill('DBDBDB'); ws.getCell(rr, 2).border = { left: thin, right: thin };
        for (let i = 0; i < SLOT_COUNT; i++) {
          const cl = colL(SLOT_LD_START + i);
          const cell = ws.getCell(rr, SLOT_SM_START + i);
          cell.value = { formula: `SUMIFS(LOADING!${cl}:${cl},LOADING!$B:$B,${NAME},LOADING!$C:$C,$A${rr})`, result: r2(R.cart[i]) };
          cell.numFmt = '0;-0;;@';
        }
        GROUPS.forEach(g => {
          const lc = ws.getCell(rr, colN(g.looseCol));
          lc.value = { formula: `SUMIFS(LOADING!${g.loadCol}:${g.loadCol},LOADING!$B:$B,${NAME},LOADING!$C:$C,$A${rr})`, result: r2(R.loose[g.id]) };
          lc.numFmt = '0;-0;;@';
          const parts = [];
          master.slots.forEach((sl, i) => { if (sl.group === g.id) parts.push(`${colL(SLOT_SM_START + i)}${rr}*${sl.pcs}`); });
          parts.push(`${g.looseCol}${rr}`);
          let f = parts.join('+');
          if (g.id === 'AS') f += `-BG${rr}`;
          if (g.id === 'AU') f += `-BF${rr}`;
          const qc = ws.getCell(rr, colN(g.qtyCol));
          qc.value = { formula: f, result: r2(R.qty[g.id]) }; qc.fill = fill(g.bodyFill); qc.numFmt = '0;-0;;@';
          if (g.id === 'AW') { qc.font = { ...FONT, bold: true, color: { argb: 'FFFFFFFF' } }; qc.border = box; }
        });
        ws.getCell(rr, colN('BA')).fill = fill('F8CBAD'); ws.getCell(rr, colN('BC')).fill = fill('E2F0D9');
        // entries
        const E = entryOf(M, s.id, R.iso) || {};
        FIELDS.forEach(f => {
          const cell = ws.getCell(rr, colN(f.col));
          let v = cellVal(E[f.k]);
          if (f.k === 'prs' && R.prsFromAuto && R.v.prs) v = r2(R.v.prs);
          if (v !== null) cell.value = v;
        });
        ws.getCell(rr, colN('BI')).fill = fill('F4B183'); ws.getCell(rr, colN('BJ')).fill = fill('FFD966'); ws.getCell(rr, colN('BN')).fill = fill('B4C7E7');
        // AMOUNT
        let bk = GROUPS.map(g => `(${g.qtyCol}${rr}*${master.groupRates[g.id]})`).join('+');
        master.slots.forEach((sl, i) => {
          if (sl.group !== 'IND' || (!sl.rate && !R.cart[i])) return;
          const cl = colL(SLOT_SM_START + i);
          bk += sl.pcs === 1 ? `+(${cl}${rr}*${sl.rate})` : `+(${cl}${rr}*${sl.pcs}*${sl.rate})`;
        });
        bk += `+BI${rr}-BJ${rr}-BH${rr}-(BE${rr}*${master.rate20})`;
        const bkc = ws.getCell(rr, colN('BK')); bkc.value = { formula: bk, result: r2(R.amount) }; bkc.numFmt = '0'; bkc.fill = fill('8FAADC');
        const btc = ws.getCell(rr, colN('BT'));
        btc.value = { formula: `BS${rr}+BP${rr}+BQ${rr}+BR${rr}+BO${rr}+BN${rr}+BL${rr}-BM${rr}-BK${rr}-BU${rr}`, result: r2(R.short) }; btc.numFmt = '0'; btc.fill = fill('FFFF00');
        // GPAY breakdown BV.. (like the original sheet)
        gpayItems(E.gpay).slice(0, 14).forEach((amt, j) => { const c = ws.getCell(rr, colN('BV') + j); c.value = amt; c.fill = fill('FFE699'); });
      });
      // ---- TOTAL row 34 ----
      const TR = 34, lastR = 33;
      ws.getCell(TR, 1).value = 'TOTAL';
      for (let c = 1; c <= colN('BV'); c++) { const cell = ws.getCell(TR, c); cell.fill = fill('FFFF00'); cell.font = { ...FONT, bold: true }; }
      const sumRes = c => { let t = 0; for (let k = 2; k <= lastR; k++) { const v = ws.getCell(k, c).value; t += typeof v === 'number' ? v : (v && typeof v.result === 'number' ? v.result : 0); } return r2(t); };
      for (let c = 2; c <= colN('BT'); c++) {
        const cl = colL(c); const cell = ws.getCell(TR, c);
        cell.value = { formula: `SUM(${cl}2:${cl}${lastR})`, result: sumRes(c) };
        cell.numFmt = (cl === 'BK' || cl === 'BT' || c >= colN('BE')) ? '0' : '0;-0;;@';
      }
      ws.getCell(TR, colN('BU')).value = { formula: `BM${TR}-BL${TR}`, result: r2(S.bu34) };
      ws.getCell(TR, colN('BV')).value = { formula: `BU${TR}+BT${TR}`, result: r2(S.bv34) };
      ws.getCell(TR, colN('BV')).numFmt = '0';
      // ---- name + balance block ----
      const a35 = ws.getCell(35, 1); a35.value = s.name.toUpperCase(); a35.fill = fill('00B050'); a35.font = { ...FONT, bold: true, color: { argb: 'FFFF0000' } };
      ws.getCell(35, 2).fill = fill('00B050');
      const B = M.balances[s.id] || {};
      const bv35 = ws.getCell(35, colN('BV'));
      bv35.value = blank(B.opening) ? r2(S.opening) : cellVal(B.opening); bv35.numFmt = '0';
      ws.getCell(35, colN('BW')).value = 'BALANCE';
      if (S.openingSource === 'auto') ws.getCell(35, colN('BX')).value = 'carried from ' + monthTitle(prevMonth(ym));
      const bv36 = ws.getCell(36, colN('BV')); bv36.value = { formula: `SUM(BV34:BV35)`, result: r2(S.bv36) }; bv36.numFmt = '0'; bv36.font = { ...FONT, bold: true, color: { argb: 'FFFF0000' } };
      S.adjList.slice(0, 8).forEach((adj, j) => {
        const rr = 37 + j; const c = ws.getCell(rr, colN('BV'));
        const v = cellVal(adj.amt); if (v !== null) c.value = v; c.numFmt = '0'; c.font = { ...FONT, bold: true }; c.fill = fill('FFE699');
        if (adj.note) ws.getCell(rr, colN('BW')).value = adj.note;
      });
      if (S.adjList.length > 8) ws.getCell(44, colN('BV')).value = r2(S.adjList.slice(8).reduce((t, a) => t + num(a.amt), 0)); // overflow lumped on row 44
      const bv45 = ws.getCell(45, colN('BV')); bv45.value = { formula: `SUM(BV36:BV44)`, result: r2(S.final) }; bv45.numFmt = '0'; bv45.font = { ...FONT, bold: true, color: { argb: 'FFFF0000' } };
      ws.getCell(45, colN('BW')).value = 'FINAL BALANCE'; ws.getCell(45, colN('BW')).font = { ...FONT, bold: true };
      // widths
      for (let c = 1; c <= colN('CI'); c++) { const cl = colL(c); ws.getColumn(c).width = SM_WIDTHS[cl] || (c >= SLOT_SM_START && c < SLOT_SM_START + SLOT_COUNT ? 5 : 6.5); }
    });

    /* ---------- CREDITS ---------- */
    const C = wb.addWorksheet('CREDITS', { views: [{ zoomScale: 100 }] });
    ['', 'DATE', 'SALESMAN NAME', 'CRD AMT', 'RECVIED', 'BALANCE'].forEach((h, i) => { const cell = C.getCell(1, i + 1); cell.value = h || null; cell.fill = fill('FFFF00'); cell.font = { ...FONT, bold: true }; cell.border = box; });
    let cr = 2; const exportDate = isoToUTC(opts.todayIso || new Date().toISOString().slice(0, 10));
    salesmen.forEach(s => {
      const S = finals[s.id];
      const d = C.getCell(cr, 2); d.value = exportDate; d.numFmt = 'dd-mm-yy';
      C.getCell(cr, 3).value = s.name.toUpperCase(); C.getCell(cr, 3).font = { ...FONT, size: 12, bold: true };
      const dc = C.getCell(cr, 4); dc.value = { formula: `${q(sheetNames[s.id])}!BV45`, result: r2(S.final) }; dc.numFmt = '0';
      C.getCell(cr, 5).numFmt = '0';
      const fc = C.getCell(cr, 6); fc.value = { formula: `D${cr}+E${cr}`, result: r2(S.final) }; fc.numFmt = '0';
      for (let c = 2; c <= 6; c++) { C.getCell(cr, c).border = box; C.getCell(cr, c).font = { ...FONT, size: 12, bold: c >= 3 }; }
      cr++;
    });
    C.getCell(cr, 3).value = 'TOTAL';
    const totFinal = salesmen.reduce((t, s) => t + finals[s.id].final, 0);
    ['D', 'E', 'F'].forEach(cl => { const cell = C.getCell(`${cl}${cr}`); cell.value = { formula: `SUM(${cl}2:${cl}${cr - 1})`, result: cl === 'E' ? 0 : r2(totFinal) }; cell.numFmt = '0'; });
    for (let c = 2; c <= 6; c++) { const cell = C.getCell(cr, c); cell.fill = fill('FFC000'); cell.font = { ...FONT, size: 12, bold: true }; cell.border = box; }
    C.getColumn(1).width = 4; C.getColumn(2).width = 11.5; C.getColumn(3).width = 20; C.getColumn(4).width = 13; C.getColumn(5).width = 12; C.getColumn(6).width = 13;

    /* ---------- DAILY CASH (cash / cheque / gpay / fpay per salesman per day) ---------- */
    const D = wb.addWorksheet('DAILY CASH', { views: [{ state: 'frozen', xSplit: 1, ySplit: 2, zoomScale: 90 }] });
    const blocks = [['CASH', 'BS', '92D050'], ['CHEQUE', 'BP', 'FFD966'], ['GPAY', 'BQ', '9DC3E6'], ['FPAY', 'BR', 'F4B183']];
    let startC = 2;
    D.getCell(2, 1).value = 'Date'; D.getCell(2, 1).font = { ...FONT, bold: true }; D.getCell(2, 1).border = box; D.getCell(2, 1).fill = fill('4472C4');
    dates.forEach((iso, i) => { const c = D.getCell(3 + i, 1); c.value = isoToUTC(iso); c.numFmt = 'd-mmm'; c.border = box; });
    const totRow = 3 + dates.length;
    D.getCell(totRow, 1).value = 'TOTAL'; D.getCell(totRow, 1).font = { ...FONT, bold: true }; D.getCell(totRow, 1).fill = fill('FFFF00');
    blocks.forEach(([title, col, hex]) => {
      const t = D.getCell(1, startC); t.value = title; t.font = { ...FONT, bold: true }; t.fill = fill(hex);
      D.mergeCells(1, startC, 1, startC + salesmen.length);
      t.alignment = { horizontal: 'center' };
      salesmen.forEach((s, j) => {
        const c = startC + j; const h = D.getCell(2, c); h.value = s.name.toUpperCase(); h.font = { ...FONT, bold: true, size: 9 }; h.fill = fill(hex); h.border = box; h.alignment = { horizontal: 'center', wrapText: true };
        let colTot = 0;
        dates.forEach((iso, i) => {
          const R = finals[s.id].rows[i]; const fk = FIELDS.find(f => f.col === col).k; const v = R.v[fk];
          colTot += v;
          const cell = D.getCell(3 + i, c); cell.value = { formula: `${q(sheetNames[s.id])}!${col}${2 + i}`, result: r2(v) }; cell.numFmt = '0;-0;;@'; cell.border = box;
        });
        const tc = D.getCell(totRow, c); tc.value = { formula: `SUM(${colL(c)}3:${colL(c)}${totRow - 1})`, result: r2(colTot) }; tc.numFmt = '0'; tc.fill = fill('FFFF00'); tc.font = { ...FONT, bold: true }; tc.border = box;
        D.getColumn(c).width = 9;
      });
      const tc = startC + salesmen.length; const th = D.getCell(2, tc); th.value = 'TOTAL'; th.font = { ...FONT, bold: true }; th.fill = fill('FFC000'); th.border = box;
      for (let i = 0; i <= dates.length; i++) {
        const rr = 3 + i; let t = 0; for (let j = 0; j < salesmen.length; j++) { const v = D.getCell(rr, startC + j).value; t += v && typeof v.result === 'number' ? v.result : 0; }
        const cell = D.getCell(rr, tc); cell.value = { formula: `SUM(${colL(startC)}${rr}:${colL(tc - 1)}${rr})`, result: r2(t) }; cell.numFmt = '0;-0;;@'; cell.font = { ...FONT, bold: true }; cell.border = box; cell.fill = fill(i === dates.length ? 'FFFF00' : 'FFF2CC');
      }
      D.getColumn(tc).width = 10;
      startC = tc + 2;
    });
    D.getColumn(1).width = 8.5;

    /* ---------- PURCHASE (bill-wise cartons per register column) ---------- */
    const bills = (M.purchases || []).slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || String(a.billNo).localeCompare(String(b.billNo)));
    if (bills.length) {
      const P = wb.addWorksheet('PURCHASE', { views: [{ state: 'frozen', xSplit: 3, ySplit: 1, zoomScale: 90 }] });
      const PS = 4;                                             // slots start at column D
      const cOther = PS + SLOT_COUNT, cTot = cOther + 1, cTax = cTot + 1, cCg = cTax + 1, cSg = cCg + 1, cIg = cSg + 1, cRo = cIg + 1, cAmt = cRo + 1, cStock = cAmt + 1, cNote = cStock + 1;
      const hdrs = { 1: 'DATE', 2: 'SUPPLIER', 3: 'BILL NO', [cOther]: 'OTHER CTN', [cTot]: 'TOTAL CTN', [cTax]: 'TAXABLE', [cCg]: 'CGST', [cSg]: 'SGST', [cIg]: 'IGST', [cRo]: 'R/OFF + TCS', [cAmt]: 'BILL AMOUNT', [cStock]: 'IN STOCK', [cNote]: 'SHIP TO / NOTE' };
      for (let c = 1; c <= cNote; c++) {
        const cell = P.getCell(1, c);
        if (c >= PS && c < cOther) { const sl = master.slots[c - PS]; cell.value = sl.label === '' ? null : (/^\d+$/.test(sl.label) ? Number(sl.label) : sl.label); cell.fill = fill(sl.color || 'FFFFFF'); cell.font = { ...FONT, bold: true, color: { argb: fcFor(sl.color) } }; }
        else { cell.value = hdrs[c]; cell.fill = fill(c <= 3 ? '4472C4' : (c >= cTax && c <= cAmt ? 'FFC000' : 'E2F0D9')); cell.font = { ...FONT, bold: true, color: { argb: c <= 3 ? 'FFFFFFFF' : 'FF000000' } }; }
        cell.border = box; cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: c > cOther };
      }
      P.getRow(1).height = 30;
      let pr = 2;
      bills.forEach(b => {
        const per = new Array(SLOT_COUNT).fill(0); let other = 0, tot = 0;
        (b.items || []).forEach(it => { const c = num(it.ctn); tot += c; if (it.slot >= 0 && it.slot < SLOT_COUNT) per[it.slot] += c; else other += c; });
        const d = P.getCell(pr, 1); if (b.date) { d.value = isoToUTC(b.date); d.numFmt = 'dd-mm-yy'; }
        P.getCell(pr, 2).value = b.supplier || ''; P.getCell(pr, 3).value = b.billNo || '';
        per.forEach((v, i) => { if (v) P.getCell(pr, PS + i).value = r2(v); });
        if (other) P.getCell(pr, cOther).value = r2(other);
        P.getCell(pr, cTot).value = { formula: `SUM(${colL(PS)}${pr}:${colL(cOther)}${pr})`, result: r2(tot) };
        [[cTax, b.taxable], [cCg, b.cgst], [cSg, b.sgst], [cIg, b.igst], [cRo, num(b.roundOff) + num(b.tcs)], [cAmt, b.total]].forEach(([c, v]) => { const cell = P.getCell(pr, c); cell.value = r2(num(v)); cell.numFmt = '#,##0.00'; });
        P.getCell(pr, cStock).value = b.direct ? 'NO' : 'YES';
        P.getCell(pr, cNote).value = b.direct ? ('Direct dispatch: ' + (b.shipTo || '')) : (b.note || '');
        for (let c = 1; c <= cNote; c++) { P.getCell(pr, c).border = box; if (c >= PS && c <= cTot) P.getCell(pr, c).numFmt = '0;-0;;@'; }
        P.getCell(pr, cTot).font = { ...FONT, bold: true }; P.getCell(pr, cAmt).font = { ...FONT, bold: true };
        pr++;
      });
      const last = pr - 1;
      const sumRow = (label, rr, fn, fillHex) => {
        P.getCell(rr, 1).value = label; P.mergeCells(rr, 1, rr, 3);
        for (let c = PS; c <= cAmt; c++) {
          const L = colL(c); const cell = P.getCell(rr, c); const f = fn(L, c);
          if (f) cell.value = f; cell.numFmt = c >= cTax ? '#,##0.00' : '0;-0;;@';
        }
        for (let c = 1; c <= cNote; c++) { const cell = P.getCell(rr, c); cell.fill = fill(fillHex); cell.font = { ...FONT, bold: true }; cell.border = box; }
      };
      const colSum = (c, filter) => { let t = 0; for (let k = 2; k <= last; k++) { if (filter && P.getCell(k, cStock).value !== 'YES') continue; const v = P.getCell(k, c).value; t += typeof v === 'number' ? v : (v && typeof v.result === 'number' ? v.result : 0); } return r2(t); };
      sumRow('TOTAL', pr, (L, c) => ({ formula: `SUM(${L}2:${L}${last})`, result: colSum(c) }), 'FFFF00');
      const stockR = pr + 2, loadR = pr + 3, diffR = pr + 4;
      const SC = colL(cStock);
      sumRow('PURCHASED TO GODOWN', stockR, (L, c) => c <= cTot ? { formula: `SUMIF($${SC}$2:$${SC}$${last},"YES",${L}2:${L}${last})`, result: colSum(c, true) } : null, 'E2F0D9');
      // loaded cartons this month (from LOADING, excluding SUB TOTAL rows)
      const loadedPer = new Array(SLOT_COUNT).fill(0);
      dates.forEach(iso => { const day = M.loading[iso]; if (!day) return; salesmen.forEach(s => { const x = day[s.id]; if (x && x.c) x.c.forEach((v, i) => loadedPer[i] += num(v)); }); });
      sumRow('LOADED TO SALESMEN', loadR, (L, c) => {
        if (c >= PS && c < cOther) { const lc = colL(SLOT_LD_START + c - PS); return { formula: `SUMIFS(LOADING!${lc}:${lc},LOADING!$B:$B,"<>SUB TOAL",LOADING!$C:$C,">0")`, result: r2(loadedPer[c - PS]) }; }
        if (c === cTot) return { formula: `SUM(${colL(PS)}${loadR}:${colL(cOther)}${loadR})`, result: r2(loadedPer.reduce((a, b) => a + b, 0)) };
        return null;
      }, 'FCE4D6');
      sumRow('PURCHASED − LOADED', diffR, (L, c) => {
        if (c > cTot) return null;
        const a = P.getCell(stockR, c).value, b2 = P.getCell(loadR, c).value;
        const av = a && typeof a.result === 'number' ? a.result : 0, bv = b2 && typeof b2.result === 'number' ? b2.result : 0;
        return { formula: `${L}${stockR}-${L}${loadR}`, result: r2(av - bv) };
      }, 'FFF2CC');
      P.getColumn(1).width = 10; P.getColumn(2).width = 22; P.getColumn(3).width = 18;
      for (let c = PS; c <= cTot; c++) P.getColumn(c).width = 6.5;
      for (let c = cTax; c <= cAmt; c++) P.getColumn(c).width = 13;
      P.getColumn(cStock).width = 9; P.getColumn(cNote).width = 32;

      /* ---------- PURCHASE ITEMS (line-wise, like the invoice) ---------- */
      const I = wb.addWorksheet('PURCHASE ITEMS', { views: [{ state: 'frozen', ySplit: 1, zoomScale: 90 }] });
      const ih = ['DATE', 'SUPPLIER', 'BILL NO', 'SR', 'DESCRIPTION', 'HSN', 'CTN', 'UNIT', 'RATE (ex GST)', 'AMOUNT', 'GST %', 'REGISTER COLUMN'];
      ih.forEach((h, k) => { const cell = I.getCell(1, k + 1); cell.value = h; cell.font = { ...FONT, bold: true }; cell.fill = fill('FFC000'); cell.border = box; cell.alignment = { horizontal: 'center' }; });
      let ir = 2;
      bills.forEach(b => (b.items || []).forEach((it, k) => {
        const sl = it.slot >= 0 ? master.slots[it.slot] : null;
        const vals = [b.date ? isoToUTC(b.date) : null, b.supplier || '', b.billNo || '', it.sr || k + 1, it.desc || '', it.hsn || '', r2(num(it.ctn)), it.unit || '', r2(num(it.rate)), r2(num(it.amount)), it.gst === undefined || it.gst === '' ? null : num(it.gst), sl ? `${colL(SLOT_SM_START + it.slot)} · ${sl.label}` : 'NOT IN REGISTER'];
        vals.forEach((v, c) => { const cell = I.getCell(ir, c + 1); if (v !== null) cell.value = v; cell.border = box; });
        I.getCell(ir, 1).numFmt = 'dd-mm-yy'; I.getCell(ir, 9).numFmt = '#,##0.00'; I.getCell(ir, 10).numFmt = '#,##0.00';
        if (!sl) I.getCell(ir, 12).font = { ...FONT, color: { argb: 'FFC00000' } };
        ir++;
      }));
      I.getCell(ir, 5).value = 'TOTAL';
      I.getCell(ir, 7).value = { formula: `SUM(G2:G${ir - 1})`, result: r2(bills.reduce((a, b) => a + (b.items || []).reduce((x, it) => x + num(it.ctn), 0), 0)) };
      I.getCell(ir, 10).value = { formula: `SUM(J2:J${ir - 1})`, result: r2(bills.reduce((a, b) => a + (b.items || []).reduce((x, it) => x + num(it.amount), 0), 0)) };
      I.getCell(ir, 10).numFmt = '#,##0.00';
      for (let c = 1; c <= 12; c++) { const cell = I.getCell(ir, c); cell.fill = fill('FFFF00'); cell.font = { ...FONT, bold: true }; cell.border = box; }
      [10, 22, 18, 5, 58, 10, 7, 8, 13, 13, 7, 22].forEach((w, k) => I.getColumn(k + 1).width = w);
    }

    // order: LOADING, salesmen..., CREDITS, DAILY CASH, PURCHASE, PURCHASE ITEMS
    return { wb, fileName: `DIAMOND_${monthTitle(ym).replace(' ', '_')}.xlsx` };
  }

  /* ============================================================
     IMPORT old-format workbook (ExcelJS workbook already loaded)
     ============================================================ */
  function cv(cell) {
    const v = cell.value;
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return v;
    if (v instanceof Date) return v;
    if (typeof v === 'object') {
      if ('result' in v) { const r = v.result; if (r && typeof r === 'object' && r.error) return null; return r; }
      if (v.richText) return v.richText.map(t => t.text).join('');
      if ('error' in v) return null;
      if ('formula' in v || 'sharedFormula' in v) return null;
      return null;
    }
    return v;
  }
  function cvNum(cell) { const v = cv(cell); if (typeof v === 'number') return v; if (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))) return Number(v); return 0; }
  function cvRaw(cell) {                      // keep simple arithmetic formulas as expression text
    const v = cell.value;
    if (v && typeof v === 'object' && typeof v.formula === 'string') {
      const f = v.formula.trim();
      if (/^[\d+\-*/. ()]+$/.test(f)) return f;
    }
    const n = cvNum(cell);
    return n ? String(r2(n)) : '';
  }
  function cellFormula(cell) { const v = cell.value; return v && typeof v === 'object' && typeof v.formula === 'string' ? v.formula : null; }
  function toIso(d) {
    if (d instanceof Date) return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    if (typeof d === 'number' && d > 30000 && d < 80000) { const dt = new Date(Math.round((d - 25569) * 86400000)); return toIso(dt); }
    return null;
  }
  function isSalesmanSheet(ws) {
    const a1 = cv(ws.getCell('A1')), bk1 = cv(ws.getCell('BK1')), a35 = cv(ws.getCell('A35'));
    return String(a1).trim().toLowerCase() === 'date' && String(bk1).trim().toUpperCase() === 'AMOUNT' && typeof a35 === 'string' && a35.trim() !== '';
  }
  function parseMaster(ws) {
    const master = defaultMaster();
    // labels
    for (let i = 0; i < SLOT_COUNT; i++) { const v = cv(ws.getCell(1, SLOT_SM_START + i)); master.slots[i].label = v === null || v === undefined ? '' : (v instanceof Date ? '' : String(v)); }
    // find first data row with real formulas
    let fr = null;
    for (let r = 2; r <= 33 && !fr; r++) if (cellFormula(ws.getCell(r, colN('BK'))) && cellFormula(ws.getCell(r, colN('AQ')))) fr = r;
    if (!fr) return { master, parsed: false };
    const seen = new Set();
    GROUPS.forEach(g => {
      const f = cellFormula(ws.getCell(fr, colN(g.qtyCol))) || '';
      const re = /([A-Z]{1,2})\d+\*([\d.]+)/g; let m;
      while ((m = re.exec(f))) { const i = colN(m[1]) - SLOT_SM_START; if (i >= 0 && i < SLOT_COUNT) { master.slots[i].group = g.id; master.slots[i].pcs = Number(m[2]); master.slots[i].rate = 0; seen.add(i); } }
    });
    const bk = cellFormula(ws.getCell(fr, colN('BK'))) || '';
    let m; const re3 = /\(([A-Z]{1,2})\d+\*([\d.]+)\*([\d.]+)\)/g;
    while ((m = re3.exec(bk))) { const i = colN(m[1]) - SLOT_SM_START; if (i >= 0 && i < SLOT_COUNT) { master.slots[i].group = 'IND'; master.slots[i].pcs = Number(m[2]); master.slots[i].rate = Number(m[3]); seen.add(i); } }
    const re2 = /\(([A-Z]{1,2})\d+\*([\d.]+)\)/g;
    while ((m = re2.exec(bk))) {
      const col = m[1]; const g = GROUPS.find(x => x.qtyCol === col);
      if (g) { master.groupRates[g.id] = Number(m[2]); continue; }
      if (col === 'BE') { master.rate20 = Number(m[2]); continue; }
      const i = colN(col) - SLOT_SM_START;
      if (i >= 0 && i < SLOT_COUNT) { master.slots[i].group = 'IND'; master.slots[i].pcs = 1; master.slots[i].rate = Number(m[2]); seen.add(i); }
    }
    for (let i = 0; i < SLOT_COUNT; i++) if (!seen.has(i)) { master.slots[i].group = 'IND'; master.slots[i].pcs = 0; master.slots[i].rate = 0; }
    return { master, parsed: true, formulaRow: fr };
  }

  /* SheetJS workbook → minimal ExcelJS-like adapter (ExcelJS can't parse files with Excel Tables reliably) */
  function adaptSheetJS(XLSX, sjs) {
    const worksheets = sjs.SheetNames.map(name => {
      const sh = sjs.Sheets[name];
      return {
        name,
        getCell(a, b) {
          const addr = typeof a === 'number' ? colL(b) + a : a;
          const c = sh[addr];
          if (!c) return { value: null };
          let res = c.t === 'e' ? null : (c.t === 'n' ? c.v : (c.t === 'b' ? (c.v ? 1 : 0) : (c.v === undefined ? null : c.v)));
          if (c.f) return { value: { formula: String(c.f), result: res } };
          return { value: res };
        }
      };
    });
    return { worksheets };
  }

  function importWorkbook(wbx, state) {
    const warnings = [];
    const sheets = wbx.worksheets.filter(isSalesmanSheet);
    if (!sheets.length) throw new Error('No salesman sheet found in this file (needs sheets with A1 = Date, BK1 = AMOUNT, A35 = name).');
    // month = most common month among dates
    const cnt = {};
    sheets.forEach(ws => { for (let r = 2; r <= 33; r++) { const iso = toIso(cv(ws.getCell(r, 1))); if (iso) cnt[iso.slice(0, 7)] = (cnt[iso.slice(0, 7)] || 0) + 1; } });
    const ym = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
    const { master, parsed } = parseMaster(sheets[0]);
    if (!parsed) warnings.push('Rates/pcs not found in formulas — default master used. Check in Settings.');
    const M = { master, loading: {}, entries: {}, balances: {} };
    let skipped = 0;
    const names = [];
    sheets.forEach(ws => {
      const name = String(cv(ws.getCell('A35'))).trim();
      let s = state.salesmen.find(x => x.name.toUpperCase() === name.toUpperCase());
      if (!s) { s = { id: uid(), name: name.toUpperCase() }; state.salesmen.push(s); }
      names.push(s.name);
      const sid = s.id;
      M.entries[sid] = {};
      for (let r = 2; r <= 33; r++) {
        const iso = toIso(cv(ws.getCell(r, 1)));
        if (!iso) continue;
        const c = []; let anyL = false;
        for (let i = 0; i < SLOT_COUNT; i++) { const n = cvNum(ws.getCell(r, SLOT_SM_START + i)); c.push(n ? String(r2(n)) : ''); if (n) anyL = true; }
        const loose = {}; GROUPS.forEach(g => { const n = cvNum(ws.getCell(r, colN(g.looseCol))); loose[g.id] = n ? String(r2(n)) : ''; if (n) anyL = true; });
        const E = {}; let anyE = false;
        FIELDS.forEach(f => { const raw = cvRaw(ws.getCell(r, colN(f.col))); if (raw !== '') { E[f.k] = raw; anyE = true; } });
        if (iso.slice(0, 7) !== ym) { if (anyL || anyE) skipped++; continue; }
        if (anyL) { M.loading[iso] = M.loading[iso] || {}; M.loading[iso][sid] = { c, loose }; }
        if (anyE) M.entries[sid][iso] = E;
      }
      // balance block
      const B = { opening: cvRaw(ws.getCell(35, colN('BV'))), adj: [] };
      for (let r = 37; r <= 44; r++) {
        const amt = cvRaw(ws.getCell(r, colN('BV')));
        const note = cv(ws.getCell(r, colN('BW')));
        if (amt !== '' || (note && String(note).trim())) B.adj.push({ amt, note: note ? String(note) : '' });
      }
      M.balances[sid] = B;
    });
    if (skipped) warnings.push(`${skipped} row(s) dusre month ki date wali thi — skip ki gayi.`);
    return { ym, month: M, names, warnings, sheetsFound: sheets.length };
  }

  /* ============================================================
     STOCK & DISTRIBUTION (separate from loading / salesman sheets)
     Stock comes from purchase bills (godown bills only), keyed by
     invoice product name. Distribution = cartons given per salesman per day.
     ============================================================ */
  const prodKey = d => String(d || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  function distCompute(state, ym, depth) {
    depth = depth || 0;
    const M = state.months[ym] || { purchases: [], dist: {}, distOpening: {} };
    const dist = M.dist || {}, manualOpen = M.distOpening || {};
    const P = new Map();                          // key -> product row
    const get = (key, name) => { if (!P.has(key)) P.set(key, { key, name: name || key, opening: 0, openingSource: 'none', received: 0, receivedByDate: {}, bills: [], given: 0, givenBySm: {}, givenByDate: {} }); const p = P.get(key); if (name && (!p.name || p.name === key)) p.name = name; return p; };
    // opening: carry previous month's closing balance
    const pm = prevMonth(ym);
    const pM = state.months[pm];
    const prevHas = pM && (((pM.purchases || []).length) || Object.keys(pM.dist || {}).length || Object.keys(pM.distOpening || {}).length);
    if (prevHas && depth < 24) distCompute(state, pm, depth + 1).products.forEach(p => { if (Math.abs(p.balance) > 1e-9) { const r = get(p.key, p.name); r.opening = p.balance; r.openingSource = 'auto'; } });
    Object.entries(manualOpen).forEach(([k, raw]) => { if (blank(raw)) return; const r = get(k); r.opening = num(raw); r.openingSource = 'manual'; });
    (M.purchases || []).forEach(b => {
      if (b.direct) return;
      (b.items || []).forEach(it => {
        const k = prodKey(it.desc); if (!k) return;
        const r = get(k, it.desc); const c = num(it.ctn);
        r.received += c; const d = b.date || ym + '-01'; r.receivedByDate[d] = (r.receivedByDate[d] || 0) + c;
        r.bills.push((b.supplier || '') + ' ' + (b.billNo || ''));
      });
    });
    Object.entries(dist).forEach(([iso, byProd]) => Object.entries(byProd || {}).forEach(([k, bySm]) => Object.entries(bySm || {}).forEach(([sid, raw]) => {
      const v = num(raw); if (!v) return;
      const r = get(k); r.given += v; r.givenBySm[sid] = (r.givenBySm[sid] || 0) + v; r.givenByDate[iso] = (r.givenByDate[iso] || 0) + v;
    })));
    const products = [...P.values()];
    products.forEach(p => { p.balance = p.opening + p.received - p.given; });
    products.sort((a, b) => a.name.localeCompare(b.name));
    const tot = products.reduce((t, p) => { t.opening += p.opening; t.received += p.received; t.given += p.given; t.balance += p.balance; return t; }, { opening: 0, received: 0, given: 0, balance: 0 });
    return { ym, products, tot };
  }
  // available stock just before a date (opening + received up to & incl. date − given before date)
  function distAvailableOn(p, iso) {
    let rec = 0, giv = 0;
    Object.entries(p.receivedByDate).forEach(([d, v]) => { if (d <= iso) rec += v; });
    Object.entries(p.givenByDate).forEach(([d, v]) => { if (d < iso) giv += v; });
    return p.opening + rec - giv;
  }

  function buildDistWorkbook(ExcelJS, state, ym) {
    const M = ensureMonth(state, ym); const D = distCompute(state, ym);
    const wb = new ExcelJS.Workbook(); wb.creator = 'Al Falah Diamond Register';
    const sms = state.salesmen;
    const hdr = (ws, r, labels, hex) => labels.forEach((h, k) => { const c = ws.getCell(r, k + 1); c.value = h; c.font = { ...FONT, bold: true }; c.fill = fill(hex || 'FFC000'); c.border = box; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });
    // STOCK
    const S = wb.addWorksheet('STOCK', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1, zoomScale: 90 }] });
    hdr(S, 1, ['PRODUCT', 'OPENING', 'RECEIVED', 'DISTRIBUTED', 'BALANCE', ...sms.map(s => s.name.toUpperCase())]);
    D.products.forEach((p, i) => {
      const r = 2 + i; const smEnd = colL(5 + sms.length);
      S.getCell(r, 1).value = p.name; S.getCell(r, 2).value = r2(p.opening); S.getCell(r, 3).value = r2(p.received);
      sms.forEach((s, j) => { const v = p.givenBySm[s.id] || 0; if (v) S.getCell(r, 6 + j).value = r2(v); });
      S.getCell(r, 4).value = sms.length ? { formula: `SUM(F${r}:${smEnd}${r})`, result: r2(p.given) } : 0;
      S.getCell(r, 5).value = { formula: `B${r}+C${r}-D${r}`, result: r2(p.balance) };
      for (let c = 1; c <= 5 + sms.length; c++) { const cell = S.getCell(r, c); cell.border = box; if (c > 1) cell.numFmt = '0.##;[Red]-0.##;;@'; }
      S.getCell(r, 5).font = { ...FONT, bold: true }; S.getCell(r, 5).fill = fill('FFF2CC');
    });
    const tr = 2 + D.products.length;
    S.getCell(tr, 1).value = 'TOTAL';
    for (let c = 2; c <= 5 + sms.length; c++) { const L = colL(c); let t = 0; for (let k = 2; k < tr; k++) { const v = S.getCell(k, c).value; t += typeof v === 'number' ? v : (v && typeof v.result === 'number' ? v.result : 0); } S.getCell(tr, c).value = { formula: `SUM(${L}2:${L}${tr - 1})`, result: r2(t) }; S.getCell(tr, c).numFmt = '0.##;[Red]-0.##;;@'; }
    for (let c = 1; c <= 5 + sms.length; c++) { const cell = S.getCell(tr, c); cell.fill = fill('FFFF00'); cell.font = { ...FONT, bold: true }; cell.border = box; }
    S.getColumn(1).width = 58; for (let c = 2; c <= 5 + sms.length; c++) S.getColumn(c).width = 11; S.getRow(1).height = 30;
    // DAY-WISE
    const W = wb.addWorksheet('DAY-WISE', { views: [{ state: 'frozen', ySplit: 1, xSplit: 2, zoomScale: 90 }] });
    hdr(W, 1, ['DATE', 'PRODUCT', ...sms.map(s => s.name.toUpperCase()), 'TOTAL']);
    let wr = 2; const names = Object.fromEntries(D.products.map(p => [p.key, p.name]));
    Object.keys(M.dist || {}).sort().forEach(iso => {
      Object.entries(M.dist[iso] || {}).forEach(([k, bySm]) => {
        const vals = sms.map(s => num(bySm && bySm[s.id]));
        if (!vals.some(v => v)) return;
        const d = W.getCell(wr, 1); d.value = isoToUTC(iso); d.numFmt = 'dd-mm-yy';
        W.getCell(wr, 2).value = names[k] || k;
        vals.forEach((v, j) => { if (v) W.getCell(wr, 3 + j).value = r2(v); });
        const L1 = colL(3), L2 = colL(2 + sms.length);
        W.getCell(wr, 3 + sms.length).value = { formula: `SUM(${L1}${wr}:${L2}${wr})`, result: r2(vals.reduce((a, b) => a + b, 0)) };
        for (let c = 1; c <= 3 + sms.length; c++) W.getCell(wr, c).border = box;
        W.getCell(wr, 3 + sms.length).font = { ...FONT, bold: true };
        wr++;
      });
    });
    W.getCell(wr, 2).value = 'TOTAL';
    for (let c = 3; c <= 3 + sms.length; c++) { const L = colL(c); let t = 0; for (let k = 2; k < wr; k++) { const v = W.getCell(k, c).value; t += typeof v === 'number' ? v : (v && typeof v.result === 'number' ? v.result : 0); } W.getCell(wr, c).value = { formula: `SUM(${L}2:${L}${wr - 1})`, result: r2(t) }; }
    for (let c = 1; c <= 3 + sms.length; c++) { const cell = W.getCell(wr, c); cell.fill = fill('FFFF00'); cell.font = { ...FONT, bold: true }; cell.border = box; }
    W.getColumn(1).width = 10; W.getColumn(2).width = 58; for (let c = 3; c <= 3 + sms.length; c++) W.getColumn(c).width = 11; W.getRow(1).height = 30;
    return { wb, fileName: `DISTRIBUTION_${monthTitle(ym).replace(' ', '_')}.xlsx` };
  }

  const API = { prodKey, distCompute, distAvailableOn, buildDistWorkbook, colL, colN, SLOT_COUNT, SLOT_SM_START, SLOT_LD_START, GROUPS, GROUP_BY_ID, FIELDS, FIELD_KEYS, DEFAULT_SLOTS, DEFAULT_SALESMEN,
    adaptSheetJS, evalExpr, isExpr, num, blank, daysInMonth, monthDates, prevMonth, nextMonth, monthTitle, isoToUTC, uid, newState, ensureMonth, defaultMaster, cloneMaster, monthHasData,
    loadingValue, computeRow, computeSheet, buildWorkbook, importWorkbook, parseMaster, gpayItems, MONTHS };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.Core = API;
})(typeof window !== 'undefined' ? window : globalThis);
