/* ============================================================
   Invoice PDF parser — Prataap Snacks (SAP format) and
   Tally-format distributor invoices (e.g. Quest Telecom)
   Input: pages = [[{str,x,y}, ...], ...]  (pdf.js text items)
   ============================================================ */
(function (root) {
  'use strict';

  const clean = s => String(s || '').replace(/<\(>&<\)>/g, '&').replace(/\s+/g, ' ');
  function rowsFromPages(pages) {
    const rows = [];
    pages.forEach((items, p) => {
      const pr = [];
      items.forEach(it => {
        const s = clean(it.str).trim(); if (!s) return;
        let r = pr.find(r => Math.abs(r.y - it.y) < 2.5);
        if (!r) { r = { y: it.y, items: [] }; pr.push(r); }
        r.items.push({ x: it.x, s });
      });
      pr.sort((a, b) => b.y - a.y);
      pr.forEach(r => { r.items.sort((a, b) => a.x - b.x); rows.push({ page: p + 1, segs: r.items.map(i => i.s), xs: r.items.map(i => i.x) }); });
    });
    return rows;
  }

  const N = s => { if (s === null || s === undefined) return NaN; let t = String(s).replace(/[₹,\s]/g, ''); let neg = false; if (/^\(-\)/.test(t)) { neg = true; t = t.replace('(-)', ''); } if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); } const v = parseFloat(t); return isNaN(v) ? NaN : (neg ? -v : v); };
  const isNum = s => /^[-(]?[₹\s]*[\d,]+(\.\d+)?\)?$/.test(String(s).trim());
  const lastNum = segs => { for (let i = segs.length - 1; i >= 0; i--) { const v = N(segs[i]); if (isNum(segs[i]) || /₹/.test(segs[i])) { if (!isNaN(v)) return v; } } return NaN; };
  const r2 = x => Math.round(x * 100) / 100;
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const pad = n => String(n).padStart(2, '0');
  function parseDate(s) {
    if (!s) return null;
    let m = /(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-\s,]*(\d{2,4})/.exec(s);
    if (m && MON[m[2].toLowerCase()]) { let y = +m[3]; if (y < 100) y += 2000; return y + '-' + pad(MON[m[2].toLowerCase()]) + '-' + pad(+m[1]); }
    m = /(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/.exec(s);
    if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) { let y = +m[3]; if (y < 100) y += 2000; return y + '-' + pad(+m[2]) + '-' + pad(+m[1]); }
    return null;
  }
  const joined = rows => rows.map(r => r.segs.join(' ')).join('\n');

  /* ---------- Prataap Snacks (SAP layout) ---------- */
  function parsePrataap(rows) {
    const out = { format: 'Prataap Snacks', supplier: 'PRATAAP SNACKS LTD', items: [], warnings: [] };
    let cur = null, lastItem = null, inItems = false, done = false, pendingNums = null;
    const fillNew = (it, n) => {
      it.ctn = n[0]; it.rate = n[1];
      const t = n.slice(2);                                   // [disc?] gst% net cgst sgst igst total
      [it.amount, it.cgst, it.sgst, it.igst, it.lineTotal] = t.slice(-5);
      it.gst = t[t.length - 6]; it.disc = t.length >= 7 ? t[0] : 0;
      out.items.push(it); lastItem = it; cur = null;
    };
    for (const r of rows) {
      const S = r.segs, line = S.join(' ');
      if (/Invoice No\./i.test(line) && !out.billNo) out.billNo = S[S.length - 1];
      if (/Invoice Date/i.test(line) && !out.date) out.date = parseDate(S[S.length - 1]);
      if (/^Ship To Party/i.test(line)) out._shipNext = true;
      else if (out._shipNext && !out.shipTo && r.xs[0] < 120 && !/GSTIN/i.test(S[0])) { out.shipTo = S[0].trim(); out._shipNext = false; }
      if (/Net Value/i.test(line) && /Description/i.test(line)) { inItems = true; continue; }
      if (/Total Sales Value/i.test(line)) {
        const nums = S.filter(isNum).map(N);
        if (nums.length >= 5) { [out.taxable, out.cgst, out.sgst, out.igst, out.total] = nums.slice(-5); }
        done = true; inItems = false; continue;
      }
      if (/^Grand Total/i.test(line)) { const v = lastNum(S); if (!isNaN(v)) out.total = v; }
      if (/^TCS\b/i.test(line)) { const v = lastNum(S); if (!isNaN(v)) out.tcs = v; }
      if (/Total Cartons/i.test(line)) { const i = S.findIndex(s => /Total Cartons/i.test(s)); out.statedCtn = N(S[i + 1]); }
      if (!inItems || done) continue;
      if (/^Page \d+ of \d+/i.test(S[0])) continue;
      const hsnAt = S.findIndex((x, k) => k > 1 && /^\d{6,8}$/.test(x));
      if (/^\d{1,3}$/.test(S[0]) && hsnAt > 1) {                                             // 2026-12 layout: "1 | YD Namkeen … | 21069099 | Carton"
        cur = { sr: +S[0], desc: S.slice(1, hsnAt).join(' '), hsn: S[hsnAt], unit: S[hsnAt + 1] || '' };
        if (pendingNums) { fillNew(cur, pendingNums); pendingNums = null; }
        continue;
      }
      if (S.length >= 7 && S.every(isNum)) {                                                  // 2026-12 layout number row: qty rate [disc] gst% net cgst sgst igst total
        if (cur && cur.hsn) { fillNew(cur, S.map(N)); } else pendingNums = S.map(N);
        continue;
      }
      if (/^\d{1,3}$/.test(S[0]) && S.length >= 2 && !/^\d{6,8}$/.test(S[1])) {           // "1  YD Namkeen Chulbule Cream N"
        cur = { sr: +S[0], desc: S.slice(1).join(' ') }; continue;
      }
      if (/^\d{6,8}$/.test(S[0]) && S.length >= 9) {                                        // HSN row with numbers
        const it = cur || { sr: out.items.length + 1, desc: '' };
        it.hsn = S[0]; it.ctn = N(S[1]); it.unit = S[2];
        const nums = S.slice(3).map(N);
        [it.rate, it.disc, it.gst, it.amount, it.cgst, it.sgst, it.igst, it.lineTotal] = nums;
        out.items.push(it); lastItem = it; cur = null; continue;
      }
      if (lastItem && !cur && S.length === 1 && !isNum(S[0])) { lastItem.desc = (lastItem.desc + ' ' + S[0]).trim(); continue; }
    }
    delete out._shipNext;
    return out;
  }

  /* ---------- Tally layout (Quest Telecom and similar) ---------- */
  const QTY_RE = /^([\d,]+(?:\.\d+)?)\s*([A-Za-z]{2,6})$/;
  function parseTally(rows) {
    const out = { format: 'Tally invoice', items: [], warnings: [] };
    // supplier = first line after "Tax Invoice"
    const ti = rows.findIndex(r => /Tax Invoice/i.test(r.segs.join(' ')));
    if (ti >= 0 && rows[ti + 1]) out.supplier = rows[ti + 1].segs[0].toUpperCase();
    for (let i = 0; i < rows.length; i++) {
      const line = rows[i].segs.join(' ');
      if (/Invoice No\./i.test(line) && !out.billNo && rows[i + 1]) {
        const S = rows[i + 1].segs;
        const bn = S.find(s => /[A-Z0-9][\/\-][A-Z0-9]/i.test(s) && !/^\d{1,2}-[A-Za-z]{3}-\d{2,4}$/.test(s) && !/,/.test(s));
        if (bn) out.billNo = bn;
        const dt = S.find(s => /^\d{1,2}-[A-Za-z]{3}-\d{2,4}$/.test(s.trim()));
        if (dt) out.date = parseDate(dt);
      }
      if (/Consignee \(Ship to\)/i.test(line) && rows[i + 1]) out.shipTo = rows[i + 1].segs[0];
    }
    let inItems = false, done = false, last = null;
    for (const r of rows) {
      const S = r.segs, line = S.join(' ');
      if (/Description of Goods/i.test(line)) { inItems = true; continue; }
      if (!inItems || done) continue;
      const hsnIdx = S.findIndex((s, k) => k > 0 && /^\d{6,8}$/.test(s));
      if (/^\d{1,3}$/.test(S[0]) && hsnIdx > 1 && QTY_RE.test(S[hsnIdx + 1] || '')) {
        const desc = S.slice(1, hsnIdx);
        if (desc.length > 1 && last) last.desc = (last.desc + ' ' + desc.slice(0, -1).join(' ')).trim();
        const after = S.slice(hsnIdx + 1);
        const qtys = after.filter(s => QTY_RE.test(s));
        const billed = qtys[qtys.length - 1] || qtys[0];
        const it = { sr: +S[0], desc: desc[desc.length - 1], hsn: S[hsnIdx], ctn: N(QTY_RE.exec(billed)[1]), unit: QTY_RE.exec(billed)[2] };
        const nums = after.filter(s => isNum(s)).map(N);          // [rateIncl, rate, amount]
        it.amount = nums[nums.length - 1];
        it.rate = nums.length >= 3 ? nums[nums.length - 2] : (nums.length === 2 ? nums[0] : NaN);
        it.rateIncl = nums.length >= 3 ? nums[nums.length - 3] : NaN;
        out.items.push(it); last = it; continue;
      }
      if (/CGST/i.test(line) && !/HSN/i.test(line)) { const v = lastNum(S); if (!isNaN(v)) out.cgst = (out.cgst || 0) + v; continue; }
      if (/SGST|UTGST/i.test(line) && !/HSN/i.test(line)) { const v = lastNum(S); if (!isNaN(v)) out.sgst = (out.sgst || 0) + v; continue; }
      if (/IGST/i.test(line) && !/HSN/i.test(line)) { const v = lastNum(S); if (!isNaN(v)) out.igst = (out.igst || 0) + v; continue; }
      if (/Round\s*Off/i.test(line)) { const v = lastNum(S); if (!isNaN(v)) out.roundOff = /less|\(-\)|-/i.test(line.replace(/Round\s*Off/i, '')) ? -Math.abs(v) : v; continue; }
      if (/^Total$/i.test(S[0]) || (S.some(s => /^Total$/i.test(s)) && /₹/.test(line))) {
        const v = lastNum(S); if (!isNaN(v)) out.total = v;
        const q = S.find(s => isNum(s)); if (q) out.statedCtn = N(q);
        done = true; continue;
      }
      if (S.length === 1 && isNum(S[0]) && out.items.length && out.taxable === undefined) { out.taxable = N(S[0]); continue; }
      if (S.length === 1 && last && !isNum(S[0]) && !/Total|GST|Round|Amount|Declaration/i.test(S[0])) { last.desc = (last.desc + ' ' + S[0]).trim(); }
    }
    return out;
  }

  function parseInvoice(pages) {
    const rows = rowsFromPages(pages);
    const text = joined(rows);
    let inv;
    if (/Prataap Snacks/i.test(text) && /Carton/i.test(text) && /Net Value/i.test(text)) inv = parsePrataap(rows);
    else if (/Description of Goods/i.test(text)) inv = parseTally(rows);
    else throw new Error('This invoice format was not recognised. Supported now: Prataap Snacks and Tally (like Quest Telecom).');
    if (!inv.items.length) throw new Error('No product lines found in the invoice.');
    // reconcile
    const sumAmt = r2(inv.items.reduce((a, i) => a + (i.amount || 0), 0));
    const sumCtn = r2(inv.items.reduce((a, i) => a + (i.ctn || 0), 0));
    if (inv.taxable === undefined || isNaN(inv.taxable)) inv.taxable = sumAmt;
    ['cgst', 'sgst', 'igst', 'roundOff', 'tcs'].forEach(k => { if (inv[k] === undefined || isNaN(inv[k])) inv[k] = 0; });
    if (inv.total === undefined || isNaN(inv.total)) inv.total = r2(inv.taxable + inv.cgst + inv.sgst + inv.igst + inv.roundOff + inv.tcs);
    inv.checks = {
      itemsVsTaxable: Math.abs(sumAmt - inv.taxable) < 1,
      ctnVsStated: inv.statedCtn === undefined || isNaN(inv.statedCtn) ? null : Math.abs(sumCtn - inv.statedCtn) < 0.01,
      totalAddsUp: Math.abs(inv.taxable + inv.cgst + inv.sgst + inv.igst + inv.roundOff + inv.tcs - inv.total) < 1.01,
      sumAmt, sumCtn
    };
    if (!inv.checks.itemsVsTaxable) inv.warnings.push(`Items total is ₹${sumAmt}, but the invoice taxable is ₹${inv.taxable}.`);
    if (inv.checks.ctnVsStated === false) inv.warnings.push(`Items have ${sumCtn} cartons, but the invoice says ${inv.statedCtn}.`);
    if (!inv.checks.totalAddsUp) inv.warnings.push('Taxable + GST + round off does not match the invoice total.');
    if (!inv.date) inv.warnings.push('Invoice date not found — pick the date yourself.');
    if (!inv.billNo) inv.warnings.push('Bill number not found.');
    return inv;
  }

  /* ---------- product → register column suggestion ---------- */
  const normKey = d => String(d || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  function packInfo(desc) {
    const d = String(desc || '');
    let m = /(\d{2,3})\s*(?:pkts?|pk|pcs?|packs?)/i.exec(d);
    const pkt = m ? +m[1] : null;
    m = /rs\.?\s*(\d{1,3})/i.exec(d) || /pk(\d{1,2})\b/i.exec(d);
    const mrp = m ? +m[1] : null;
    return { pkt, mrp };
  }
  function suggestSlot(desc, master, groupRate) {
    const { pkt, mrp } = packInfo(desc);
    if (!pkt) return { slot: -1, sure: false };
    const band = mrp === 5 ? [3, 5.5] : mrp === 10 ? [6, 10] : mrp === 20 ? [10, 20] : null;
    const cands = [];
    master.slots.forEach((s, i) => {
      if (!s.label || s.pcs !== pkt) return;
      const r = s.group === 'IND' ? s.rate : groupRate(s.group);
      if (band && (r < band[0] || r > band[1])) return;
      cands.push(i);
    });
    return { slot: cands.length ? cands[0] : -1, sure: cands.length === 1, cands };
  }

  const API = { rowsFromPages, parseInvoice, parseDate, normKey, packInfo, suggestSlot };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.Invoice = API;
})(typeof window !== 'undefined' ? window : globalThis);
