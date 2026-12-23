/* Al Falah Diamond — Sales PWA (salesman + admin/manager) */
(function () {
  'use strict';
  const C = window.Core, A = window.API, LS = A.LS, I = window.I18N;
  const t = I.t, tErr = I.tErr;
  const CFG = window.APP_CONFIG || {};
  const BRAND = CFG.BRAND || 'Al Falah Trade Links';
  const NEED_API = '1.4.4';               // oldest Apps Script (Code.gs) version this app works with
  const verLess = (a, b) => { const x = String(a || '0').split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); } return false; };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r2 = x => Math.round((+x || 0) * 100) / 100;
  const fmt = (v, d = 0) => (Math.abs(v) < 0.005 ? 0 : v).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
  const fmtZ = (v, d = 0) => (Math.abs(v) < 0.005 ? '' : fmt(v, d));
  const money = v => '₹' + fmt(v, Math.abs(v % 1) > 0.004 ? 2 : 0);
  const pad = n => String(n).padStart(2, '0');
  const todayIso = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const dow = iso => C.isoToUTC(iso).getUTCDay();
  const DOWN = i => I.dow(i);
  const niceDate = iso => { const d = C.isoToUTC(iso); return DOWN(d.getUTCDay()) + ', ' + d.getUTCDate() + ' ' + I.monthShort(d.getUTCMonth()); };
  const monthName = ym => { const [y, m] = ym.split('-').map(Number); return I.monthLong(m - 1) + ' ' + y; };
  const addDays = (iso, n) => { const d = C.isoToUTC(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const MONEY_KEYS = ['credit', 'recv', 'cheq', 'gpay', 'fpay', 'cash'];
  const isBoss = () => S.user && (S.user.role === 'admin' || S.user.role === 'manager');
  const isGodown = () => S.user && S.user.role === 'godown';
  const statusTxt = s => t({ draft: 'Draft', submitted: 'Submitted', approved: 'Approved' }[s] || s || '');
  const roleTxt = r => t({ admin: 'Admin', manager: 'Manager', salesman: 'Salesman', godown: 'Godown' }[r] || r || '');

  /* ---------------- app state ---------------- */
  const S = {
    user: A.user(), view: '', opts: {}, date: todayIso(), ym: todayIso().slice(0, 7),
    master: null, salesmen: [], shops: [], months: {}, // months[ym|sid] = server month response
    bills: {}, payments: {}
  };

  function toast(msg, ms) { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('on'), ms || 2600); }
  function sheet(html, onMount) {
    const scrim = document.createElement('div'); scrim.className = 'scrim';
    scrim.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(scrim);
    const close = () => { scrim.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    scrim.addEventListener('click', e => { if (e.target === scrim) close(); });
    $$('[data-close]', scrim).forEach(b => b.onclick = close);
    onMount && onMount($('.sheet', scrim), close);
    return close;
  }
  function confirmBox(title, body, okLabel, onOk, danger) {
    sheet(`<h3>${esc(title)}</h3><div class="muted">${body}</div><div class="acts"><button class="btn" data-close>${t('Cancel')}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(okLabel)}</button></div>`,
      (el, close) => { $('[data-ok]', el).onclick = () => { close(); onOk(); }; });
  }
  function errMsg(e) { return tErr(e && e.message ? e.message : String(e)); }
  function markExpr(inp) {
    const v = inp.value.trim(), val = C.evalExpr(v);
    inp.classList.toggle('bad', v !== '' && isNaN(val));
    inp.classList.toggle('ex', v !== '' && !isNaN(val) && C.isExpr(v));
    inp.title = v !== '' && !isNaN(val) && C.isExpr(v) ? '= ' + fmt(val, 2) : '';
  }
  async function loadScript(src) {
    if (document.querySelector(`script[data-src="${src}"]`)) return;
    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.dataset.src = src; s.onload = res; s.onerror = () => rej(new Error('Load failed: ' + src)); document.head.appendChild(s); });
  }
  function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
  function langSelect(id) { return `<select id="${id}" class="lang" aria-label="Language" style="width:auto">${I.LANGS.map(([k, n]) => `<option value="${k}" ${k === I.lang() ? 'selected' : ''}>${n}</option>`).join('')}</select>`; }

  /* ---------------- data shaping (server → Core state) ---------------- */
  function rateOf(master, slot) { const s = master.slots[slot]; return s.group === 'IND' ? s.rate : master.groupRates[s.group]; }
  function combine(der, raw) {
    const d = r2(der || 0), blankRaw = C.blank(raw);
    if (!d) return blankRaw ? undefined : String(raw);
    if (blankRaw) return String(d);
    return C.isExpr(String(raw)) ? `${d}+(${raw})` : `${d}+${raw}`;
  }
  function effective(f, der) {
    const e = {};
    Object.keys(f || {}).forEach(k => { if (!MONEY_KEYS.includes(k) && !C.blank(f[k])) e[k] = f[k]; });
    MONEY_KEYS.forEach(k => { const v = combine(der && der[k], f && f[k]); if (v !== undefined) e[k] = v; });
    return e;
  }
  /** months: array of server month responses (any order). Returns a Core state object. */
  function buildState(months, extra) {
    extra = extra || {};
    const st = { version: 1, salesmen: [], months: {} };
    const seen = new Set();
    const addSm = s => { if (!seen.has(s.id)) { seen.add(s.id); st.salesmen.push({ id: s.id, name: s.name }); } };
    (S.salesmen || []).forEach(addSm);
    months.forEach(m => {
      (m.salesmen || []).forEach(addSm);
      const M = { master: (m.master && m.master.master) || S.master || C.defaultMaster(), loading: {}, entries: {}, balances: {}, purchases: m.purchases || [] };
      m.loading.forEach(r => { (M.loading[r.date] = M.loading[r.date] || {})[r.sid] = { c: r.data.c || [], loose: r.data.loose || {} }; });
      const der = {}; (m.derived || []).forEach(d => der[d.date + '|' + d.sid] = d);
      Object.assign(der, extra.derived || {});
      const daily = {}; (m.daily || []).forEach(d => daily[d.date + '|' + d.sid] = d);
      const gd = {}; (m.godown || []).forEach(g => gd[g.date + '|' + g.sid] = g);
      Object.assign(gd, extra.godown || {});
      Object.entries(extra.daily || {}).forEach(([k, v]) => { daily[k] = Object.assign({}, daily[k] || {}, v, { f: Object.assign({}, (daily[k] || {}).f, v.f) }); });
      new Set([...Object.keys(der), ...Object.keys(daily), ...Object.keys(gd)]).forEach(k => {
        if (!k.startsWith(m.ym)) return;
        const [date, sid] = k.split('|');
        const e = effective(daily[k] && daily[k].f, der[k]);
        const g = gd[k], f0 = () => (daily[k] && daily[k].f) || {};
        if (g) {                     // godown keeper's entry is final
          e.rtn = String(g.rtn || 0);           // return stays with the salesman → becomes next day's PRS (register rule)
          if (g.v === 2) { delete e.dmg7; delete e.dmg416; const dv = combine(g.dmgValue, f0(k).diffr); if (dv !== undefined) e.diffr = dv; else delete e.diffr; }   // damage ₹ is deducted via DIFFR; detail is in the GODOWN sheet
          else { if (g.dmg7) e.dmg7 = String(g.dmg7); else delete e.dmg7; if (g.dmg416) e.dmg416 = String(g.dmg416); else delete e.dmg416; }
          if (g.money) { e.cash = String(g.money.cash || 0); e.cheq = String(g.money.cheq || 0); e.gpay = String(g.money.gpay || 0); e.exp = String(g.money.exp || 0); e.claims = String(g.money.claims || 0); }
        }
        if (Object.keys(e).length) (M.entries[sid] = M.entries[sid] || {})[date] = e;
      });
      (m.balances || []).forEach(b => M.balances[b.sid] = { opening: b.opening, adj: b.adj || [] });
      st.months[m.ym] = M;
    });
    return st;
  }

  async function fetchMonth(ym, sid, force) {
    const key = ym + '|' + (sid || '');
    if (!force && S.months[key] && !S.months[key].fromCache) return S.months[key];
    const m = await A.read('month', { ym, sid: sid || '' }, 'month_' + key);
    S.months[key] = m;
    if (m.master && m.master.master && ym === S.ym) S.master = m.master.master;
    return m;
  }
  /** month + earlier months needed for automatic opening balance (max 12 back) */
  async function fetchChain(ym, sid) {
    const key = ym + '|' + (sid || '');
    try {                                      // one request for the month and the months its opening balance needs
      const ms = await A.read('monthChain', { ym, sid: sid || '' }, 'chain_' + key);
      ms.forEach(m => { const k = m.ym + '|' + (sid || ''); S.months[k] = m; if (m.master && m.master.master && m.ym === S.ym) S.master = m.master.master; });
      return ms;
    } catch (e) {
      if (!/Unknown action/.test(e.message || '')) throw e;   // older Code.gs: fall back to month-by-month
    }
    const out = [await fetchMonth(ym, sid, true)];
    let cur = ym;
    for (let i = 0; i < 12; i++) {
      const last = out[out.length - 1];
      const needs = (last.salesmen || []).some(s => { const b = (last.balances || []).find(x => x.sid === s.id); return !b || C.blank(b.opening); });
      if (!needs) break;
      cur = C.prevMonth(cur);
      const pm = await fetchMonth(cur, sid, false);
      if (!pm.hasData) break;
      out.push(pm);
    }
    return out;
  }


  /* ---------------- boot ---------------- */
  const app = $('#app');
  function applyBoot(b) {
    S.user = b.user; LS.set('df_user', b.user);
    S.salesmen = b.salesmen; S.shops = b.shops; S.serverToday = b.today; S.apiVersion = b.version;
    S.master = (b.master && b.master.master) || C.defaultMaster();
  }
  function warnOldApi() {
    if (isBoss() && S.apiVersion && verLess(S.apiVersion, NEED_API) && !S.warnedApi) {
      S.warnedApi = true;
      sheet(`<h3>${t('Server code is old')}</h3><p class="muted">${t('Apps Script (Code.gs) is version {have}, this app needs {need}. Paste the new Code.gs → Deploy → Manage deployments → Edit → New version → Deploy. Until then some features (like the Godown role) will not work.', { have: esc(S.apiVersion), need: NEED_API })}</p><div class="acts"><button class="btn primary" data-close>${t('OK')}</button></div>`);
    }
  }
  async function start() {
    document.documentElement.lang = 'en';
    if (!A.apiUrl()) return renderSetupUrl();
    if (!A.token() || !S.user) return renderLogin();
    renderShell();
    const fresh = A.read('boot', { ym: S.ym }, 'boot', { fresh: true });
    const cached = A.cached('boot');
    if (cached && cached.user && S.user && cached.user.id === S.user.id) {
      // open instantly from the last boot; the server's answer (1–3 s) updates it in the background
      applyBoot(cached); A.flush(); route(); setTimeout(prefetch, 1500);
      fresh.then(b => {
        const before = JSON.stringify([S.salesmen, S.user && S.user.role]);
        applyBoot(b);
        if (isBoss() && b.master && b.master.inherited && !b.fromCache) A.call('saveMaster', { ym: S.ym, master: S.master }).catch(() => { });
        if (JSON.stringify([S.salesmen, S.user.role]) !== before) { renderShell(); route(true); }
        warnOldApi();
      }).catch(e => { if (e.code !== 'AUTH' && e.code !== 'NET') toast(errMsg(e)); });
      return;
    }
    try {
      const b = await fresh;
      applyBoot(b);
      if (isBoss() && b.master && b.master.inherited && !b.fromCache) A.call('saveMaster', { ym: S.ym, master: S.master }).catch(() => { });
      if (b.fromCache) toast(t('Offline — showing saved data'));
    } catch (e) {
      if (e.code === 'AUTH') return;
      S.master = S.master || C.defaultMaster();
      toast(errMsg(e));
    }
    A.flush();
    route();
    warnOldApi();
    setTimeout(prefetch, 1500);
  }
  // warm the phone's copies of the lists most screens need, so the first visit is quick too
  function prefetch() {
    if (!S.user || !A.apiUrl() || !navigator.onLine) return;
    const list = [['products', {}, 'products'], ['stock', {}, 'stock']];
    if (isBoss()) list.push(['month', { ym: S.ym, sid: '' }, 'month_' + S.ym + '|'], ['stockIns', {}, 'stockin_all']);
    list.forEach(([a, p, k]) => { if (!A.cached(k)) A.read(a, p, k).catch(() => { }); });
  }
  window.addEventListener('df-auth', () => { S.user = null; renderLogin(); toast(t('Please log in again')); });
  window.addEventListener('df-synced', e => {
    const fails = (e.detail || []).filter(r => !r.ok);
    if (fails.length) toast(t('Sync problem: {err}', { err: tErr(fails[0].error) }), 4000);
    Object.keys(S.months).forEach(k => S.months[k].fromCache = true);
    const editing = ['bill', 'loading', 'evening', 'stockin', 'settings', 'purchase', 'sheet'].includes(S.view);   // never wipe a form in progress
    if (!editing && !document.querySelector('.scrim') && !document.activeElement.matches('input,select,textarea')) route(true);
  });
  // a newer copy came from the server: redraw the screen, unless the user has started typing on it
  let freshT = null;
  window.addEventListener('df-fresh', () => {
    S.staleData = true;
    clearTimeout(freshT);
    freshT = setTimeout(() => {
      const busy = S.formTouched || document.querySelector('.scrim') || document.getElementById('printwrap') || (document.activeElement && document.activeElement.matches('input,select,textarea'));
      if (!busy && S.user) route(true);
    }, 250);
  });
  document.addEventListener('input', e => { if (e.target.closest && e.target.closest('#view')) S.formTouched = true; }, true);
  document.addEventListener('change', e => { if (e.target.closest && e.target.closest('#view') && !e.target.matches('#smSel,[id$=Sel],input[type=month]')) S.formTouched = true; }, true);
  function bindLang(id) { const s = $('#' + id); if (s) s.onchange = e => { I.setLang(e.target.value); start(); }; }

  /* ---------------- setup (API link) ---------------- */
  function renderSetupUrl() {
    app.innerHTML = `<div class="login"><div class="bar"><div class="logo" style="margin:0">${logoSvg()}</div><span class="sp"></span>${langSelect('lang')}</div><h1>${t('App setup')}</h1>
      <p class="muted">${t('Paste the Apps Script Web App link (it ends with /exec). You only do this once.')}</p>
      <label class="f">${t('Web App link')}<input id="url" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec"></label>
      <p class="err" id="err"></p><button class="btn primary block" id="go">${t('Save & continue')}</button></div>`;
    bindLang('lang');
    $('#go').onclick = async () => {
      const u = $('#url').value.trim();
      if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(u) && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u) && !u.startsWith('/')) { $('#err').textContent = t('This does not look like an Apps Script link'); return; }
      A.setApiUrl(u);
      try { await A.call('ping', {}); start(); } catch (e) { $('#err').textContent = t('No reply from the link: {err}', { err: errMsg(e) }); }
    };
  }

  /* ---------------- login ---------------- */
  function logoSvg() { return `<svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 9l8 13 8-13z" fill="#FFE45C"/><path d="M4 9h16M9 9l3 13 3-13M8 2.8 9 9m7-6.2L15 9" stroke="#1F4D36" stroke-width="1.1" fill="none"/></svg>`; }
  async function renderLogin() {
    app.innerHTML = `<div class="login"><div class="bar"><div class="logo" style="margin:0">${logoSvg()}</div><span class="sp"></span>${langSelect('lang')}</div><h1>${esc(BRAND)}</h1><p class="muted">${t('Pick your name and enter your PIN')}</p>
      <div class="users" id="users"><div class="tiny">${t('Loading…')}</div></div>
      <div id="pinbox" class="hidden"><div class="pin" id="dots">${'<i></i>'.repeat(4)}</div><p class="err" id="err"></p>
      <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, '⌫'].map(k => `<button data-k="${k}" aria-label="${k}">${k}</button>`).join('')}</div>
      <button class="btn primary block" id="go" style="margin-top:12px">${t('Login')}</button></div>
      <p class="tiny" style="margin-top:24px;text-align:center"><a href="#" id="chg">${t('Change API link')}</a></p></div>`;
    bindLang('lang');
    $('#chg').onclick = e => { e.preventDefault(); A.setApiUrl(''); renderSetupUrl(); };
    let users = A.cached('loginList') || [];
    try { users = await A.read('loginList', {}, 'loginList', { fresh: true }); } catch (e) { if (!users.length) { $('#users').innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; return; } }
    let sel = null, pin = '';
    const draw = () => { $$('#dots i').forEach((d, i) => d.classList.toggle('f', i < pin.length)); };
    $('#users').innerHTML = users.map(u => `<button data-id="${esc(u.id)}">${esc(u.name)}<small>${esc(roleTxt(u.role))}</small></button>`).join('') || `<p class="muted">${t('No users yet. Run setup() in Apps Script first.')}</p>`;
    $$('#users button').forEach(b => b.onclick = () => { sel = b.dataset.id; pin = ''; draw(); $$('#users button').forEach(x => x.classList.toggle('on', x === b)); $('#pinbox').classList.remove('hidden'); $('#err').textContent = ''; });
    const go = async () => {
      if (!sel || pin.length < 4) { $('#err').textContent = t('Enter the full PIN'); return; }
      $('#go').disabled = true;
      try {
        const d = await A.login(sel, pin);
        S.user = d.user;
        if (d.pinIsDefault) setTimeout(() => changePin(true), 300);
        start();
      } catch (e) { $('#err').textContent = errMsg(e); pin = ''; draw(); }
      finally { const g = $('#go'); if (g) g.disabled = false; }
    };
    $$('.pad button').forEach(b => b.onclick = () => {
      const k = b.dataset.k;
      if (k === 'C') pin = ''; else if (k === '⌫') pin = pin.slice(0, -1); else if (pin.length < 6) pin += k;
      if ($$('#dots i').length < Math.max(4, pin.length)) $('#dots').innerHTML = '<i></i>'.repeat(Math.max(4, pin.length));
      draw(); if (pin.length === 6) go();
    });
    $('#go').onclick = go;
  }
  function changePin(forced) {
    sheet(`<h3>${forced ? t('Change the default PIN') : t('Change PIN')}</h3><p class="muted">${forced ? t('Your PIN is 1234 right now. Pick a new PIN of 4–6 digits.') : t('New PIN of 4–6 digits.')}</p>
      <div class="grid2"><label class="f">${t('New PIN')}<input id="p1" type="password" inputmode="numeric" maxlength="6"></label><label class="f">${t('Repeat')}<input id="p2" type="password" inputmode="numeric" maxlength="6"></label></div>
      <p class="err" id="perr"></p><div class="acts"><button class="btn" data-close>${t('Later')}</button><button class="btn primary" id="psave">${t('Save PIN')}</button></div>`, (el, close) => {
      $('#psave', el).onclick = async () => {
        const a = $('#p1', el).value, b = $('#p2', el).value;
        if (!/^\d{4,6}$/.test(a)) return $('#perr', el).textContent = t('PIN must be 4 to 6 digits');
        if (a !== b) return $('#perr', el).textContent = t('The two PINs are different');
        if (a === '1234') return $('#perr', el).textContent = t("Don't use 1234");
        try { await A.call('saveUser', { user: { id: S.user.id, pin: a } }); close(); toast(t('PIN changed')); } catch (e) { $('#perr', el).textContent = errMsg(e); }
      };
    });
  }

  /* ---------------- shell ---------------- */
  const SALES_TABS = [['today', 'Today', '<path d="M4 5h16v15H4zM4 9h16M8 3v4M16 3v4" fill="none" stroke="currentColor" stroke-width="1.8"/>'],
    ['bill', 'New bill', '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" fill="none" stroke="currentColor" stroke-width="1.8"/>'],
    ['shops', 'Shops', '<path d="M4 10l2-6h12l2 6v10H4zM4 10h16M10 20v-6h4v6" fill="none" stroke="currentColor" stroke-width="1.8"/>'],
    ['history', 'History', '<path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5" fill="none" stroke="currentColor" stroke-width="1.8"/>']];
  const GODOWN_TABS = [['stockin', 'Stock in', '<path d="M12 3v12M7 10l5 5 5-5M4 19h16" fill="none" stroke="currentColor" stroke-width="1.8"/>'],
    ['loading', 'Loading', '<path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10" fill="none" stroke="currentColor" stroke-width="1.8"/>'],
    ['evening', 'Evening', '<path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" fill="none" stroke="currentColor" stroke-width="1.8"/>'],
    ['stock', 'Stock', '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" fill="none" stroke="currentColor" stroke-width="1.8"/>']];
  const BOSS_TABS = [['dash', 'Dashboard'], ['loading', 'Loading'], ['evening', 'Godown entry'], ['stockin', 'Stock in'], ['stock', 'Stock'], ['sheet', 'Salesman sheet'], ['bills', 'Bills'], ['shops', 'Shops'], ['purchase', 'Purchase bills'], ['bank', 'Cash & Bank'], ['reports', 'Reports'], ['settings', 'Settings']];
  function renderShell() {
    const boss = isBoss();
    app.innerHTML = `<header class="top"><div class="brand"><b>${esc(BRAND)}</b><span>${esc(S.user ? S.user.name : '')} · ${esc(S.user ? roleTxt(S.user.role) : '')}</span></div>
      <button class="chip" id="sync"><i class="dot"></i><span>Online</span></button><button class="iconbtn" id="menu" aria-label="${t('Menu')}">☰</button></header>
      ${boss ? `<nav class="tabs">${BOSS_TABS.map(x => `<button data-v="${x[0]}">${t(x[1])}</button>`).join('')}</nav>` : ''}
      <main id="view"></main>
      ${boss ? '' : `<nav class="bnav">${(isGodown() ? GODOWN_TABS : SALES_TABS).map(x => `<button data-v="${x[0]}"><svg viewBox="0 0 24 24">${x[2]}</svg>${t(x[1])}</button>`).join('')}</nav>`}`;
    $$('[data-v]').forEach(b => b.onclick = () => go(b.dataset.v));
    $('#sync').onclick = showQueue;
    $('#menu').onclick = showMenu;
    paintSync(A.status());
  }
  A.on(paintSync);
  function paintSync(st) {
    const el = $('#sync'); if (!el) return;
    el.classList.toggle('off', !st.online); el.classList.toggle('wait', st.online && (st.pending > 0 || st.failed > 0));
    el.querySelector('span').textContent = !st.online ? (st.pending ? t('Offline · {n} pending', { n: st.pending }) : t('Offline'))
      : st.failed ? t('{n} error', { n: st.failed }) : st.pending ? t('{n} syncing…', { n: st.pending }) : t('Synced');
  }
  function showQueue() {
    const q = A.queue();
    sheet(`<h3>${t('Sync')}</h3><p class="muted">${A.status().online ? t('Internet is on.') : t('No internet right now — entries are safe on the phone and will go when the net is back.')}</p>
      ${q.length ? `<div class="list">${q.map(o => `<div class="row" style="cursor:default"><div class="main"><b>${esc(o.label)}</b><small>${new Date(o.ts).toLocaleString('en-IN')}${o.error ? ' · <span class="neg">' + esc(tErr(o.error)) + '</span>' : ''}</small></div>${o.error ? `<button class="btn sm danger" data-drop="${o.opId}">${t('Remove')}</button>` : `<span class="pill submitted">${t('Pending')}</span>`}</div>`).join('')}</div>` : `<p class="empty">${t('All entries have reached the server ✓')}</p>`}
      <div class="acts"><button class="btn" data-close>${t('Close')}</button><button class="btn primary" id="retry">${t('Sync now')}</button></div>`, (el, close) => {
      $('#retry', el).onclick = async () => { LS.set('df_queue', A.queue().map(o => { delete o.error; return o; })); await A.flush(); close(); showQueue(); };
      $$('[data-drop]', el).forEach(b => b.onclick = () => confirmBox(t('Remove this entry?'), t('This entry will not go to the server.'), t('Remove'), () => { A.dropOp(b.dataset.drop); close(); showQueue(); }, true));
    });
  }
  function showMenu() {
    sheet(`<h3>${esc(S.user.name)}</h3><div class="list">
      <div class="row" style="cursor:default"><div class="main"><b>${t('Language')}</b></div>${langSelect('mlang')}</div>
      <div class="row" id="m-pin"><div class="main"><b>${t('Change PIN')}</b></div></div>
      <div class="row" id="m-refresh"><div class="main"><b>${t('Refresh data')}</b><small>${t('Fresh data from the server')}</small></div></div>
      <div class="row" id="m-install"><div class="main"><b>${t('Install the app on this phone')}</b><small>${t('Icon on the home screen')}</small></div></div>
      <div class="row" id="m-out"><div class="main"><b class="neg">${t('Logout')}</b></div></div></div>
      <p class="tiny">Version 1.1 · ${esc(A.apiUrl().slice(0, 48))}…</p><div class="acts"><button class="btn" data-close>${t('Close')}</button></div>`, (el, close) => {
      $('#mlang', el).onchange = e => { I.setLang(e.target.value); close(); start(); };
      $('#m-pin', el).onclick = () => { close(); changePin(false); };
      $('#m-refresh', el).onclick = () => { close(); S.months = {}; start(); };
      $('#m-install', el).onclick = () => { close(); installHelp(); };
      $('#m-out', el).onclick = () => { close(); if (A.queue().some(o => !o.error)) return confirmBox(t('Let it sync first'), t('Some entries have not reached the server yet. If you log out they stay on this phone and go after the next login.'), t('Log out anyway'), doLogout, true); doLogout(); };
    });
  }
  function doLogout() { A.logout(); S.user = null; S.months = {}; renderLogin(); }
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });
  function installHelp() {
    if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; return; }
    sheet(`<h3>${t('Install the app')}</h3><p>${t('<b>Android (Chrome):</b> ⋮ menu at the top → <b>Add to Home screen</b> / <b>Install app</b>.')}</p><p>${t('<b>iPhone (Safari):</b> Share button at the bottom → <b>Add to Home Screen</b>.')}</p><div class="acts"><button class="btn primary" data-close>${t('OK')}</button></div>`);
  }
  let navTok = 0;          // bumps on every navigation; a screen still loading for an old navigation stops quietly
  function go(v, opts) { S.view = v; S.opts = opts || {}; route(); window.scrollTo(0, 0); }
  function route(soft) {
    if (!S.user) return;
    if (!$('#view')) renderShell();
    const boss = isBoss();
    const views = boss ? BOSS : isGodown() ? GODOWN : SALES;
    if (!S.view || !views[S.view]) S.view = boss ? 'dash' : isGodown() ? 'loading' : 'today';
    $$('[data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === S.view));
    if (S.staleData) { S.staleData = false; S.months = {}; S.products = null; }
    S.formTouched = false;
    const fn = views[S.view], tok = ++navTok;
    Promise.resolve(fn(soft)).catch(e => { console.error(e); if (tok === navTok) $('#view').innerHTML = `<div class="banner red">${esc(errMsg(e))}</div>`; });
  }

  /* ============================================================
     SALESMAN
     ============================================================ */
  const qOps = (action, pred) => A.queue().filter(o => o.action === action && (!pred || pred(o.payload)));
  async function dayBills(date, sid) {
    const key = date + '|' + (sid || '');
    let list = [];
    try { list = await A.read('bills', { date, sid }, 'bills_' + key); } catch (e) { list = A.cached('bills_' + key) || []; }
    S.bills[key] = list;
    return mergeBills(list, date, sid);
  }
  function mergeBills(list, date, sid) {
    const map = new Map(list.map(b => [b.id, b]));
    qOps('saveBill', p => p.bill.date === date && (!sid || !p.bill.sid || p.bill.sid === sid)).forEach(o => map.set(o.payload.bill.id, Object.assign(localBill(o.payload.bill), { pending: true })));
    qOps('cancelBill', p => p.date === date).forEach(o => { const b = map.get(o.payload.id); if (b) map.set(b.id, Object.assign({}, b, { status: 'cancelled', pending: true })); });
    return [...map.values()].sort((a, b) => String(a.createdAt || a.billNo).localeCompare(String(b.createdAt || b.billNo)));
  }
  function localBill(b) {
    const items = b.items.map(it => ({ slot: it.slot, label: it.label, qty: +it.qty, rate: +it.rate, amt: r2(it.qty * it.rate) }));
    const total = r2(items.reduce((a, it) => a + it.amt, 0) - (+b.discount || 0));
    const paid = (+b.cash || 0) + (+b.gpay || 0) + (+b.cheq || 0);
    const shop = S.shops.find(s => s.id === b.shopId) || {};
    return { id: b.id, billNo: b.billNo, date: b.date, shopId: b.shopId, shop: shop.name || '', total, cash: +b.cash || 0, gpay: +b.gpay || 0, cheq: +b.cheq || 0, credit: r2(total - paid), items, discount: +b.discount || 0, note: b.note || '', status: 'active', createdAt: b.createdAt || '' };
  }
  async function dayPayments(date, sid) {
    const key = date + '|' + (sid || '');
    let list = [];
    try { list = await A.read('payments', { date, sid }, 'pays_' + key); } catch (e) { list = A.cached('pays_' + key) || []; }
    const map = new Map(list.map(p => [p.id, p]));
    qOps('savePayment', p => p.payment.date === date).forEach(o => { const p = o.payload.payment; const shop = S.shops.find(s => s.id === p.shopId) || {}; map.set(p.id, { id: p.id, date: p.date, shopId: p.shopId, shop: shop.name || '', amount: +p.amount, mode: p.mode, note: p.note, status: 'active', pending: true }); });
    qOps('cancelPayment').forEach(o => { const p = map.get(o.payload.id); if (p) map.set(p.id, Object.assign({}, p, { status: 'cancelled', pending: true })); });
    return [...map.values()];
  }
  function derivedFrom(bills, pays, date, sid) {
    const d = { date, sid, bills: 0, billTotal: 0, cash: 0, gpay: 0, cheq: 0, credit: 0, recv: 0 };
    bills.forEach(b => { if (b.status === 'cancelled') return; d.bills++; d.billTotal += b.total; d.cash += b.cash; d.gpay += b.gpay; d.cheq += b.cheq; d.credit += b.credit; });
    pays.forEach(p => { if (p.status === 'cancelled') return; d.recv += p.amount; d[p.mode === 'gpay' ? 'gpay' : p.mode === 'cheq' ? 'cheq' : 'cash'] += p.amount; });
    return d;
  }
  function queuedDaily(date, sid) {
    const ops = qOps('saveDaily', p => p.date === date && (!sid || !p.sid || p.sid === sid));
    if (!ops.length) return null;
    const p = ops[ops.length - 1].payload;
    return { f: p.f || {}, note: p.note, status: p.submit ? 'submitted' : undefined, pending: true };
  }
  const modeTxt = m => t({ cash: 'Cash', gpay: 'GPay', cheq: 'Cheque' }[m] || m);

  const SALES = {};
  /* ---- Today / day view (also used by boss as a day editor) ---- */
  SALES.today = async function () {
    const v = $('#view'), tok = navTok;
    const date = S.opts.date || S.date;
    S.date = date;
    const ym = date.slice(0, 7), sid = S.user.id;
    v.innerHTML = `<div class="view"><div class="bar"><button class="btn sm" id="dprev" aria-label="${t('Previous day')}">‹</button><input type="date" id="dpick" value="${date}" style="width:auto"><button class="btn sm" id="dnext" aria-label="${t('Next day')}">›</button><span class="sp"></span><span id="dstat"></span></div><div id="dayBody"><p class="tiny">${t('Loading…')}</p></div></div>
      <button class="fab" id="fab">+ ${t('New bill')}</button>`;
    $('#dprev').onclick = () => go('today', { date: addDays(date, -1) });
    $('#dnext').onclick = () => go('today', { date: addDays(date, 1) });
    $('#dpick').onchange = e => e.target.value && go('today', { date: e.target.value });
    $('#fab').onclick = () => go('bill', { date });
    let m;
    try { m = await fetchMonth(ym, '', true); } catch (e) { m = A.cached('month_' + ym + '|') || { ym, master: { master: S.master }, loading: [], daily: [], derived: [], balances: [], salesmen: [S.user] }; }
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const [bills, pays] = await Promise.all([dayBills(date), dayPayments(date)]);
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    if (S.date !== date || S.view !== 'today') return;
    drawDay($('#dayBody'), { m, date, sid, bills, pays, boss: false });
  };

  /** renders day hisaab: loading, bills, payments, form, live Amount/Short */
  function drawDay(box, ctx) {
    const { m, date, sid, bills, pays, boss } = ctx;
    const master = (m.master && m.master.master) || S.master || C.defaultMaster();
    const serverDaily = (m.daily || []).find(d => d.date === date && d.sid === sid) || { f: {}, status: 'draft' };
    const q = queuedDaily(date, sid);
    const cur = { f: Object.assign({}, serverDaily.f, q ? q.f : {}), note: q && q.note !== undefined ? q.note : (serverDaily.note || ''), status: (q && q.status) || serverDaily.status || 'draft', approvedBy: serverDaily.approvedBy };
    const locked = cur.status === 'approved' && !boss;
    const der = derivedFrom(bills, pays, date, sid);
    const L = ((m.loading || []).find(r => r.date === date && r.sid === sid) || {}).data || null;
    const statusPill = `<span class="pill ${cur.status}">${statusTxt(cur.status)}</span>${q && q.pending ? ` <span class="pill submitted">${t('sync pending')}</span>` : ''}`;
    const ds = $('#dstat'); if (ds) ds.innerHTML = statusPill;
    const G = (m.godown || []).find(g => g.date === date && g.sid === sid) || null;
    const GKEYS = G ? Object.assign({ rtn: String(G.rtn || 0), dmg7: G.v === 2 ? '' : (G.dmg7 ? String(G.dmg7) : ''), dmg416: G.v === 2 ? '' : (G.dmg416 ? String(G.dmg416) : '') },
      G.money ? { cash: String(G.money.cash || ''), cheq: String(G.money.cheq || ''), gpay: String(G.money.gpay || ''), exp: String(G.money.exp || ''), claims: String(G.money.claims || '') } : {}) : {};
    const FIELD = (k, label, hint) => G && k in GKEYS
      ? `<label class="f">${label} <span class="tiny">${t('from godown')}</span><input value="${esc(GKEYS[k])}" disabled></label>`
      : `<label class="f">${label}${hint ? ` <span class="tiny">${hint}</span>` : ''}<input data-k="${k}" inputmode="decimal" value="${esc(cur.f[k] ?? '')}" ${locked ? 'disabled' : ''}></label>`;
    const loadRows = L ? master.slots.map((s, i) => ({ s, c: C.num(L.c && L.c[i]) })).filter(x => x.c) : [];
    const loose = L ? C.GROUPS.filter(g => C.num(L.loose && L.loose[g.id])).map(g => `${g.name}: ${C.num(L.loose[g.id])} pcs`) : [];
    box.innerHTML = `
      ${locked ? `<div class="banner">${t('{name} has approved this day. Only the manager can change it now.', { name: esc(cur.approvedBy || t('Manager')) })}</div>` : ''}
      <div class="stats" id="kpis"></div>
      <div class="card"><h3>${t('Loading')} <span class="sp"></span><span class="tiny">${loadRows.length ? '' : t('Not entered by admin yet')}</span></h3>
        ${loadRows.length ? `<div class="grid3">${loadRows.map(x => `<div class="kv" style="border:0;padding:2px 0"><span>${esc(x.s.label)}</span><b>${fmt(x.c, x.c % 1 ? 1 : 0)} ctn</b></div>`).join('')}</div>${loose.length ? `<p class="tiny">${esc(loose.join(' · '))}</p>` : ''}` : `<p class="muted" style="margin:0">${t("Today's loading has not come yet.")}</p>`}
      </div>
      <div class="card"><h3>${t('Bills')} <span class="pill">${der.bills}</span><span class="sp"></span><b class="num">${money(der.billTotal)}</b></h3>
        <div class="list">${bills.length ? bills.map(b => `<div class="row" data-bill="${esc(b.id)}"><div class="main"><b>${esc(b.shop || '—')}</b><small>${esc(b.billNo || '')} · ${b.status === 'cancelled' ? `<span class="neg">${t('Cancelled')}</span>` : payLabel(b)}${b.pending ? ` · <span class="neg">${t('sync pending')}</span>` : ''}</small></div><div class="amt ${b.status === 'cancelled' ? 'muted' : ''}">${money(b.total)}${b.credit > 0.004 && b.status !== 'cancelled' ? `<small>${t('credit')} ${money(b.credit)}</small>` : ''}</div></div>`).join('') : `<p class="empty">${t('No bills yet today.')}</p>`}</div>
      </div>
      <div class="card"><h3>${t('Credit collected')} <span class="sp"></span><button class="btn sm" id="addPay" ${locked ? 'disabled' : ''}>+ ${t('Money received')}</button></h3>
        <div class="list">${pays.length ? pays.map(p => `<div class="row" data-pay="${esc(p.id)}"><div class="main"><b>${esc(p.shop)}</b><small>${esc(modeTxt(p.mode))}${p.status === 'cancelled' ? ` · <span class="neg">${t('Cancelled')}</span>` : ''}${p.pending ? ` · <span class="neg">${t('sync pending')}</span>` : ''}</small></div><div class="amt">${money(p.amount)}</div></div>`).join('') : `<p class="empty" style="padding:8px">${t('No old credit collected today.')}</p>`}</div>
      </div>
      <div class="card"><h3>${t("Day's account")}</h3>
        ${G ? `<p class="banner" style="margin:0 0 10px">${G.v === 2 && G.retAmount ? t('Godown entered the evening: return ₹{r} as one total (stays with the salesman, comes back as next day\'s PRS), {dmg} pcs damaged (₹{d}, deducted in DIFFR).', { r: fmt(G.rtn, 2), dmg: fmt(G.dmgPcs), d: fmt(G.dmgValue || 0, 2) }) : G.v === 2 ? t('Godown entered the evening: {pcs} pcs returned (RTN ₹{r} — stays with the salesman, comes back as next day\'s PRS), {dmg} pcs damaged (₹{d}, deducted in DIFFR).', { pcs: fmt(G.rtnPcs), r: fmt(G.rtn, 2), dmg: fmt(G.dmgPcs), d: fmt(G.dmgValue || 0, 2) }) : t('Godown entered the return: {pcs} pcs back, {dmg} pcs damaged. RTN / DMG come from there.', { pcs: fmt(G.rtnPcs), dmg: fmt(G.dmgPcs) })}${G.money ? ' ' + t('Cash, cheque, GPay, expense and claims also come from the godown entry.') : ''}${boss ? ' ' + t('To change it, use the Godown entry tab.') : ''}</p>` : ''}
        <div class="fields">${FIELD('prs', 'PRS', t("(yesterday's return)"))}${FIELD('rtn', 'RTN', t("(today's return)"))}${FIELD('e20', t('20/- packets'))}${FIELD('dmg7', t('DMG ₹7 pcs'))}${FIELD('dmg416', t('DMG ₹4.16 pcs'))}${FIELD('diffr', t('DIFFR ₹'), G && G.v === 2 && G.dmgValue ? t('+ damage ₹{v} from godown', { v: fmt(G.dmgValue, 2) }) : '')}${FIELD('exp', t('Expenses (EXP) ₹'))}${FIELD('claims', t('CLAIMS ₹'))}${boss ? FIELD('adj', t('ADJ (−) ₹')) : ''}</div>
        <details class="more" ${MONEY_KEYS.some(k => !C.blank(cur.f[k])) ? 'open' : ''}><summary>${t('Money without a bill (if any)')}</summary>
          <p class="tiny" style="margin:2px 0 8px">${t('Money from bills and credit collected is added automatically. Write here only what has no bill in the app.')}</p>
          <div class="fields">${FIELD('cash', t('Cash ₹'))}${FIELD('gpay', t('GPay ₹'))}${FIELD('cheq', t('Cheque ₹'))}${FIELD('fpay', t('FPay ₹'))}${FIELD('credit', t('Credit given ₹'))}${FIELD('recv', t('Old credit received ₹'))}</div></details>
        <label class="f" style="margin-top:10px">${t('Note')}<input data-note value="${esc(cur.note)}" ${locked ? 'disabled' : ''} placeholder="${t('Anything to tell the manager')}"></label>
        <div id="calc" style="margin-top:12px"></div>
        ${boss ? `<div class="acts" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn primary" id="approve">${cur.status === 'approved' ? t('Approved ✓ — reopen') : t('Approve')}</button><button class="btn" id="saveNow">${t('Save')}</button></div>`
          : `<button class="btn primary block" id="submit" style="margin-top:12px" ${locked ? 'disabled' : ''}>${cur.status === 'submitted' ? t('Submitted ✓ — send again') : t('Submit the day')}</button>`}
      </div>`;
    const calc = () => {
      const st = buildState([m], { derived: { [date + '|' + sid]: der }, daily: { [date + '|' + sid]: { f: cur.f } } });
      const sh = C.computeSheet(st, m.ym, sid);
      const R = sh.rows.find(r => r.iso === date);
      const coll = R.v.cash + R.v.cheq + R.v.gpay + R.v.fpay;
      $('#kpis', box).innerHTML = `<div class="stat"><span>${t('Loading')}</span><b>${fmt(R.ctn, R.ctn % 1 ? 1 : 0)} ctn</b></div><div class="stat"><span>${t('Amount')}</span><b>${money(R.amount)}</b></div><div class="stat"><span>${t('Collection')}</span><b>${money(coll)}</b></div><div class="stat hl"><span>${t('Short')}</span><b class="${R.short < -0.5 ? 'neg' : 'pos'}">${fmt(R.short)}</b></div>`;
      $('#calc', box).innerHTML = `
        <div class="kv"><span>${t('Amount (loading − return − damage)')}</span><b>${money(R.amount)}</b></div>
        ${R.prsFromAuto && R.v.prs ? `<div class="kv"><span class="tiny">${t("PRS taken from yesterday's RTN")}</span><b>${money(R.v.prs)}</b></div>` : ''}
        <div class="kv"><span>${t('Cash')}</span><b>${money(R.v.cash)}</b></div><div class="kv"><span>GPay</span><b>${money(R.v.gpay)}</b></div>
        <div class="kv"><span>${t('Cheque')}${R.v.fpay ? ' + FPay' : ''}</span><b>${money(R.v.cheq + R.v.fpay)}</b></div>
        <div class="kv"><span>${t('Credit given (+)')}</span><b>${money(R.v.credit)}</b></div><div class="kv"><span>${t('Old credit received (−)')}</span><b>${money(R.v.recv)}</b></div>
        <div class="kv"><span>${t('Expenses + claims (+)')}</span><b>${money(R.v.exp + R.v.claims)}</b></div>
        <div class="kv tot"><span>${t('Short')}</span><b class="${R.short < -0.5 ? 'neg' : 'pos'}">${fmt(R.short)}</b></div>
        <p class="tiny">${R.short < -0.5 ? t('Minus = money is short.') : R.short > 0.5 ? t('Plus = money is extra.') : t('The account is balanced.')}</p>`;
    };
    calc();
    let saveT = null;
    const save = submit => {
      clearTimeout(saveT);
      const payload = { date, f: Object.assign({}, cur.f), note: cur.note };
      if (boss) payload.sid = sid;
      if (submit) payload.submit = true;
      A.write('saveDaily', payload, `${boss ? smName(sid) + ' · ' : ''}${t("Day's account")} ${date}`);
    };
    $$('input[data-k]', box).forEach(inp => inp.addEventListener('input', () => {
      const k = inp.dataset.k, val = inp.value.trim();
      if (val === '') delete cur.f[k]; else cur.f[k] = val;
      markExpr(inp); calc();
      clearTimeout(saveT); saveT = setTimeout(() => save(false), 900);
    }));
    $$('input[data-k]', box).forEach(markExpr);
    const note = $('[data-note]', box); if (note) note.oninput = () => { cur.note = note.value; clearTimeout(saveT); saveT = setTimeout(() => save(false), 900); };
    if ($('#submit', box)) $('#submit', box).onclick = () => {
      if ($$('input.bad', box).length) return toast(t('A number in a red box is wrong'));
      save(true); cur.status = 'submitted'; toast(t('Day submitted')); if (ds) ds.innerHTML = `<span class="pill submitted">${statusTxt('submitted')}</span>`;
      $('#submit', box).textContent = t('Submitted ✓ — send again');
    };
    if ($('#saveNow', box)) $('#saveNow', box).onclick = () => { save(false); toast(t('Saved')); ctx.onChange && ctx.onChange(); };
    if ($('#approve', box)) $('#approve', box).onclick = async () => {
      save(false); await A.flush();
      const next = cur.status === 'approved' ? 'submitted' : 'approved';
      try { await A.call('setStatus', { date, sid, status: next }); toast(next === 'approved' ? t('Approved') : t('Reopened')); ctx.onChange && ctx.onChange(); } catch (e) { toast(errMsg(e)); }
    };
    $$('[data-bill]', box).forEach(r => r.onclick = () => viewBill(bills.find(b => b.id === r.dataset.bill), { locked, boss }));
    $$('[data-pay]', box).forEach(r => r.onclick = () => viewPayment(pays.find(p => p.id === r.dataset.pay), { locked }));
    const ap = $('#addPay', box); if (ap) ap.onclick = () => paymentForm({ date, sid: boss ? sid : undefined, onDone: () => (ctx.onChange ? ctx.onChange() : route()) });
  }
  const payLabel = b => { const p = []; if (b.cash) p.push(t('Cash')); if (b.gpay) p.push('GPay'); if (b.cheq) p.push(t('Cheque')); if (b.credit > 0.004) p.push(t('Credit')); return p.join(' + ') || '—'; };
  const smName = id => ((S.salesmen.find(s => s.id === id) || {}).name || '');

  /* ---- bill view / share / cancel ---- */
  function billText(b) {
    const lines = b.items.map(it => `${it.label} × ${fmt(it.qty)} @${fmt(it.rate, 2)} = ₹${fmt(it.amt, 2)}`);
    const shop = S.shops.find(s => s.id === b.shopId);
    return `*${BRAND}*\n${t('Bill')} ${b.billNo || ''} · ${b.date.split('-').reverse().join('-')}\n${b.shop}\n\n${lines.join('\n')}${b.discount ? `\n${t('Discount')} −₹${fmt(b.discount, 2)}` : ''}\n\n*${t('Total')} ₹${fmt(b.total, 2)}*\n` +
      (b.cash ? `${t('Cash')} ₹${fmt(b.cash, 2)}\n` : '') + (b.gpay ? `GPay ₹${fmt(b.gpay, 2)}\n` : '') + (b.cheq ? `${t('Cheque')} ₹${fmt(b.cheq, 2)}\n` : '') +
      (b.credit > 0.004 ? `${t('Credit')} ₹${fmt(b.credit, 2)}\n` : '') + (shop && shop.due > 0.5 ? `${t('Total due (incl. old) approx')} ₹${fmt(shop.due + (b.pending ? b.credit : 0))}\n` : '') + `\n${t('Thank you')} 🙏`;
  }
  function waLink(phone, text) { const p = String(phone || '').replace(/\D/g, ''); const num = p.length === 10 ? '91' + p : p; return (num ? `https://wa.me/${num}` : 'https://wa.me/') + '?text=' + encodeURIComponent(text); }
  function viewBill(b, opt) {
    if (!b) return;
    const shop = S.shops.find(s => s.id === b.shopId) || {};
    sheet(`<h3>${esc(b.shop)} <span class="tiny">${esc(b.billNo || '')}</span></h3>
      <div class="list">${b.items.map(it => `<div class="kv"><span>${esc(it.label)} × ${fmt(it.qty)} <span class="tiny">@${fmt(it.rate, 2)}</span></span><b>${money(it.amt)}</b></div>`).join('')}
      ${b.discount ? `<div class="kv"><span>${t('Discount')}</span><b>−${money(b.discount)}</b></div>` : ''}<div class="kv tot"><span>${t('Total')}</span><b>${money(b.total)}</b></div>
      <div class="kv"><span>${t('Payment')}</span><b>${esc(payLabel(b))}</b></div>${b.credit > 0.004 ? `<div class="kv"><span>${t('Credit')}</span><b class="neg">${money(b.credit)}</b></div>` : ''}</div>
      ${b.status === 'cancelled' ? `<p class="banner red">${t('This bill is cancelled.')}</p>` : ''}
      <div class="acts">${b.status !== 'cancelled' && !opt.locked ? `<button class="btn danger" id="bcancel">${t('Cancel bill')}</button>` : ''}<button class="btn" data-close>${t('Close')}</button>
      <a class="btn yellow" target="_blank" rel="noopener" href="${esc(waLink(shop.phone, billText(b)))}">${t('Send on WhatsApp')}</a></div>`, (el, close) => {
      const c = $('#bcancel', el); if (c) c.onclick = () => confirmBox(t('Cancel this bill?'), `${esc(b.shop)} · ${money(b.total)}`, t('Cancel bill'), () => { A.write('cancelBill', { id: b.id, date: b.date }, t('Cancel bill') + ' ' + (b.billNo || '')); close(); toast(t('Bill cancelled')); route(); }, true);
    });
  }
  function viewPayment(p, opt) {
    if (!p) return;
    sheet(`<h3>${esc(p.shop)}</h3><div class="kv"><span>${t('Amount')}</span><b>${money(p.amount)}</b></div><div class="kv"><span>${t('Mode')}</span><b>${esc(modeTxt(p.mode))}</b></div>${p.note ? `<p class="muted">${esc(p.note)}</p>` : ''}
      <div class="acts">${p.status !== 'cancelled' && !opt.locked ? `<button class="btn danger" id="pc">${t('Cancel')}</button>` : ''}<button class="btn" data-close>${t('Close')}</button></div>`, (el, close) => {
      const c = $('#pc', el); if (c) c.onclick = () => { A.write('cancelPayment', { id: p.id }, t('Cancel payment') + ' ' + p.shop); close(); route(); };
    });
  }

  /* ---- shop picker / add shop ---- */
  function shopForm(prefill, onSaved) {
    const s = prefill || {};
    const boss = isBoss();
    sheet(`<h3>${s.id ? t('Edit shop') : t('New shop')}</h3>
      <label class="f">${t('Shop name')}<input id="sn" value="${esc(s.name || '')}" maxlength="80"></label>
      <div class="grid2" style="margin-top:10px"><label class="f">${t('Area')}<input id="sa" value="${esc(s.area || '')}"></label><label class="f">${t('Mobile (WhatsApp)')}<input id="sp" inputmode="tel" value="${esc(s.phone || '')}"></label></div>
      ${boss ? `<div class="grid2" style="margin-top:10px"><label class="f">${t('Salesman')}<select id="ss"><option value="">${t('— anyone —')}</option>${S.salesmen.map(x => `<option value="${x.id}" ${x.id === s.sid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label><label class="f">${t('Old due (opening) ₹')}<input id="so" inputmode="decimal" value="${esc(s.openingDue || '')}"></label></div>
      <label class="f" style="margin-top:10px;flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="sact" style="width:auto" ${s.active === false ? '' : 'checked'}> ${t('Active')}</label>` : ''}
      <p class="err" id="serr"></p><div class="acts"><button class="btn" data-close>${t('Cancel')}</button><button class="btn primary" id="ssave">${t('Save')}</button></div>`, (el, close) => {
      $('#sn', el).focus();
      $('#ssave', el).onclick = () => {
        const name = $('#sn', el).value.trim(); if (!name) return $('#serr', el).textContent = t('Enter shop name');
        const shop = { id: s.id || A.uid('shop'), name, area: $('#sa', el).value.trim(), phone: $('#sp', el).value.trim() };
        if (boss) { shop.sid = $('#ss', el).value; shop.openingDue = $('#so', el).value.trim(); shop.active = $('#sact', el).checked; }
        A.write('saveShop', { shop }, t('Shop') + ' ' + name);
        const local = Object.assign({ due: s.due || 0, sid: boss ? shop.sid : S.user.id, active: true }, s, shop);
        const i = S.shops.findIndex(x => x.id === shop.id); if (i >= 0) S.shops[i] = local; else S.shops.push(local);
        S.shops.sort((a, b) => a.name.localeCompare(b.name));
        close(); onSaved && onSaved(local);
      };
    });
  }
  function pickShop(onPick) {
    sheet(`<h3>${t('Pick a shop')}</h3><input id="q" placeholder="${t('Search by name or area')}" autocomplete="off">
      <div class="list" id="sl" style="max-height:52vh;overflow:auto;margin-top:8px"></div>
      <div class="acts"><button class="btn" data-close>${t('Close')}</button><button class="btn primary" id="newshop">+ ${t('New shop')}</button></div>`, (el, close) => {
      const draw = () => {
        const q = $('#q', el).value.trim().toLowerCase();
        const mine = S.shops.filter(s => s.active !== false && (!q || (s.name + ' ' + (s.area || '')).toLowerCase().includes(q)))
          .sort((a, b) => (b.sid === S.user.id) - (a.sid === S.user.id) || a.name.localeCompare(b.name)).slice(0, 80);
        $('#sl', el).innerHTML = mine.map(s => `<div class="row" data-id="${esc(s.id)}"><div class="main"><b>${esc(s.name)}</b><small>${esc(s.area || '')}</small></div><div class="amt">${s.due > 0.5 ? `<small>${t('due')}</small>${money(s.due)}` : ''}</div></div>`).join('') || `<p class="empty">${t('No shop found')}</p>`;
        $$('#sl .row', el).forEach(r => r.onclick = () => { close(); onPick(S.shops.find(s => s.id === r.dataset.id)); });
      };
      $('#q', el).oninput = draw; draw(); $('#q', el).focus();
      $('#newshop', el).onclick = () => { close(); shopForm({ name: $('#q', el).value.trim() }, onPick); };
    });
  }

  /* ---- new bill ---- */
  SALES.bill = async function () {
    const v = $('#view'), tok = navTok;
    const date = S.opts.date || S.date || todayIso();
    const ym = date.slice(0, 7);
    let m = S.months[ym + '|'] || A.cached('month_' + ym + '|');
    if (!m) { try { m = await fetchMonth(ym, '', false); } catch (e) { m = null; } }
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const master = (m && m.master && m.master.master) || S.master || C.defaultMaster();
    const L = m ? (((m.loading || []).find(r => r.date === date && r.sid === S.user.id) || {}).data || null) : null;
    const loaded = new Set(L ? (L.c || []).map((x, i) => (C.num(x) ? i : -1)).filter(i => i >= 0) : []);
    const prods = master.slots.map((s, i) => ({ i, s, rate: rateOf(master, i) })).filter(x => x.s.label && x.s.pcs > 0 && x.rate > 0)
      .sort((a, b) => (loaded.has(b.i) - loaded.has(a.i)) || a.i - b.i);
    const bill = { shop: S.opts.shop || null, qty: {}, rate: {}, discount: '', cash: '', gpay: '', cheq: '', note: '' };
    v.innerHTML = `<div class="view"><div class="bar"><h2 style="margin:0">${t('New bill')}</h2><span class="sp"></span><span class="tiny">${niceDate(date)}</span></div>
      <div class="card"><div class="row" id="shopRow" style="border:0;padding:2px"><div class="main"><b id="shopName"></b><small id="shopSub"></small></div><button class="btn sm">${t('Change')}</button></div></div>
      <div class="card"><input id="pq" placeholder="${t('Search product')}" autocomplete="off" style="margin-bottom:6px">
        <div class="prodhead"><span>${t('Product · rate/pc')}</span><span>Ctn</span><span>Pcs</span><span>₹</span></div><div id="plist"></div></div>
      <div class="card totalbar" id="tot"></div></div>`;
    const drawShop = () => { $('#shopName').textContent = bill.shop ? bill.shop.name : t('Pick a shop'); $('#shopSub').textContent = bill.shop ? ((bill.shop.area || '') + (bill.shop.due > 0.5 ? ' · ' + t('due') + ' ' + money(bill.shop.due) : '')) : t('Tap here'); };
    $('#shopRow').onclick = () => pickShop(s => { bill.shop = s; drawShop(); });
    drawShop();
    const qtyOf = i => { const q = bill.qty[i] || {}; return C.num(q.c) * master.slots[i].pcs + C.num(q.p); };
    const rateFor = i => (bill.rate[i] !== undefined ? +bill.rate[i] : prods.find(p => p.i === i).rate);
    const total = () => r2(Object.keys(bill.qty).reduce((a, i) => a + qtyOf(+i) * rateFor(+i), 0) - C.num(bill.discount));
    const drawList = () => {
      const q = $('#pq').value.trim().toLowerCase();
      $('#plist').innerHTML = prods.filter(p => !q || p.s.label.toLowerCase().includes(q)).map(p => {
        const qq = bill.qty[p.i] || {}; const amt = qtyOf(p.i) * rateFor(p.i);
        return `<div class="prod ${loaded.has(p.i) ? 'loaded' : ''} ${amt ? 'has' : ''}" data-i="${p.i}"><div class="nm"><b>${esc(p.s.label)}</b><small data-rate>${p.s.pcs} pcs · ₹${fmt(rateFor(p.i), 2)}/pc ✎</small></div>
          <input data-c inputmode="numeric" value="${esc(qq.c || '')}" aria-label="Carton"><input data-p inputmode="numeric" value="${esc(qq.p || '')}" aria-label="Pieces"><div class="am" data-am>${fmtZ(amt)}</div></div>`;
      }).join('') || `<p class="empty">${t('No product found')}</p>`;
      $$('#plist .prod').forEach(row => {
        const i = +row.dataset.i;
        const upd = () => { bill.qty[i] = { c: $('[data-c]', row).value.trim(), p: $('[data-p]', row).value.trim() }; if (!qtyOf(i)) delete bill.qty[i]; const a = qtyOf(i) * rateFor(i); $('[data-am]', row).textContent = fmtZ(a); row.classList.toggle('has', !!a); drawTot(); };
        $('[data-c]', row).oninput = upd; $('[data-p]', row).oninput = upd;
        $('[data-rate]', row).onclick = () => sheet(`<h3>${esc(master.slots[i].label)} — ${t('rate')}</h3><label class="f">${t('Rate ₹ per piece')}<input id="rr" inputmode="decimal" value="${rateFor(i)}"></label><div class="acts"><button class="btn" data-close>${t('Cancel')}</button><button class="btn primary" id="rok">${t('OK')}</button></div>`, (el, close) => {
          $('#rok', el).onclick = () => { const r = parseFloat($('#rr', el).value); if (r > 0) bill.rate[i] = r; close(); drawList(); drawTot(); };
        });
      });
    };
    const drawTot = () => {
      const tt = total(), paid = C.num(bill.cash) + C.num(bill.gpay) + C.num(bill.cheq), credit = r2(tt - paid);
      const box = $('#tot');
      if (!box.dataset.ready) {
        box.dataset.ready = '1';
        box.innerHTML = `<div class="kv tot" style="margin-top:0;border-top:0"><span>${t('Total')}</span><b id="tt"></b></div>
          <div class="bar" style="margin:6px 0"><button class="btn sm" data-full="cash">${t('All cash')}</button><button class="btn sm" data-full="gpay">${t('All GPay')}</button><button class="btn sm" data-full="credit">${t('All credit')}</button></div>
          <div class="grid3"><label class="f">${t('Cash')}<input id="bcash" inputmode="decimal"></label><label class="f">GPay<input id="bgpay" inputmode="decimal"></label><label class="f">${t('Cheque')}<input id="bcheq" inputmode="decimal"></label></div>
          <details class="more"><summary>${t('Discount / note')}</summary><div class="grid2"><label class="f">${t('Discount ₹')}<input id="bdisc" inputmode="decimal"></label><label class="f">${t('Note')}<input id="bnote"></label></div></details>
          <div class="kv"><span>${t('Credit (balance)')}</span><b id="bcred"></b></div><p class="err" id="berr"></p>
          <button class="btn primary block" id="bsave">${t('Save bill')}</button>`;
        [['bcash', 'cash'], ['bgpay', 'gpay'], ['bcheq', 'cheq'], ['bdisc', 'discount'], ['bnote', 'note']].forEach(([id, k]) => { $('#' + id).oninput = e => { bill[k] = e.target.value.trim(); drawTot(); }; });
        $$('[data-full]', box).forEach(b => b.onclick = () => { const t2 = total(); bill.cash = bill.gpay = bill.cheq = ''; if (b.dataset.full !== 'credit') bill[b.dataset.full] = String(t2); $('#bcash').value = bill.cash; $('#bgpay').value = bill.gpay; $('#bcheq').value = bill.cheq; drawTot(); });
        $('#bsave').onclick = saveBill;
      }
      $('#tt').textContent = money(tt);
      $('#bcred').textContent = money(Math.max(credit, 0));
      $('#bcred').className = credit > 0.004 ? 'neg' : '';
      $('#berr').textContent = credit < -0.5 ? t('Payment is more than the total') : '';
    };
    const saveBill = () => {
      if (!bill.shop) return pickShop(s => { bill.shop = s; drawShop(); });
      const items = Object.keys(bill.qty).map(Number).filter(i => qtyOf(i) > 0).map(i => ({ slot: i, label: master.slots[i].label, qty: qtyOf(i), rate: rateFor(i) }));
      if (!items.length) return toast(t('Add at least one product'));
      const tt = total(), paid = C.num(bill.cash) + C.num(bill.gpay) + C.num(bill.cheq);
      if (paid - tt > 0.5) return toast(t('Payment is more than the total'));
      const no = nextBillNo(date);
      const b = { id: A.uid('bill'), billNo: no, date, shopId: bill.shop.id, items, discount: C.num(bill.discount), cash: C.num(bill.cash), gpay: C.num(bill.gpay), cheq: C.num(bill.cheq), note: bill.note, createdAt: new Date().toISOString() };
      A.write('saveBill', { bill: b }, `${t('Bill')} ${no} · ${bill.shop.name}`);
      const lb = Object.assign(localBill(b), { pending: true });
      const sh = S.shops.find(s => s.id === bill.shop.id); if (sh) sh.due = r2((sh.due || 0) + lb.credit);
      sheet(`<h3>${t('Bill saved ✓')}</h3><p class="muted">${esc(bill.shop.name)} · ${money(lb.total)}${lb.credit > 0.004 ? ` · ${t('credit')} ${money(lb.credit)}` : ''}</p>
        <div class="acts"><button class="btn" id="done">${t('Back to today')}</button><button class="btn" id="again">${t('New bill')}</button><a class="btn yellow" target="_blank" rel="noopener" href="${esc(waLink(bill.shop.phone, billText(lb)))}">${t('Send on WhatsApp')}</a></div>`, (el, close) => {
        $('#done', el).onclick = () => { close(); go('today', { date }); };
        $('#again', el).onclick = () => { close(); go('bill', { date }); };
      });
    };
    $('#pq').oninput = drawList;
    drawList(); drawTot();
    if (!bill.shop) setTimeout(() => pickShop(s => { bill.shop = s; drawShop(); }), 50);
  };
  /** Bill no = 2 letters of name + salesman no. + yymmdd + daily serial, e.g. SA04-261128-03.
      The salesman no. (Order in Users) keeps SAMI / SANJAY / SANTOSH apart. */
  function nextBillNo(date) {
    const ini = (S.user.name || 'XX').replace(/[^A-Z]/gi, '').slice(0, 2).toUpperCase().padEnd(2, 'X');
    const prefix = `${ini}${pad(Math.max(0, Math.round(+S.user.order || 0)) % 100)}-${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}-`;
    const k = 'df_billseq_' + S.user.id + '_' + date;
    const seen = mergeBills(S.bills[date + '|'] || [], date, '')            // bills already known for the day (server + queued)
      .map(b => String(b.billNo || '')).filter(no => no.startsWith(prefix)).map(no => parseInt(no.slice(prefix.length), 10) || 0);
    const n = Math.max(LS.get(k, 0) || 0, ...seen, 0) + 1;
    LS.set(k, n);
    return prefix + pad(n);
  }

  /* ---- payment (credit collected) ---- */
  function paymentForm(o) {
    let shop = o.shop || null;
    sheet(`<h3>${t('Old credit received')}</h3><div class="row" id="pshop" style="border:1px solid var(--rule);border-radius:9px;padding:10px"><div class="main"><b id="psn">${shop ? esc(shop.name) : t('Pick a shop')}</b><small id="psd">${shop && shop.due ? t('due') + ' ' + money(shop.due) : ''}</small></div></div>
      <div class="grid2" style="margin-top:10px"><label class="f">${t('Amount ₹')}<input id="pamt" inputmode="decimal"></label><label class="f">${t('Mode')}<select id="pmode"><option value="cash">${t('Cash')}</option><option value="gpay">GPay</option><option value="cheq">${t('Cheque')}</option></select></label></div>
      <label class="f" style="margin-top:10px">${t('Note')}<input id="pnote" placeholder="${t('Cheque no. etc.')}"></label><p class="err" id="perr"></p>
      <div class="acts"><button class="btn" data-close>${t('Cancel')}</button><button class="btn primary" id="psave">${t('Save')}</button></div>`, (el, close) => {
      $('#pshop', el).onclick = () => pickShopInline(el, s => { shop = s; $('#psn', el).textContent = s.name; $('#psd', el).textContent = s.due ? t('due') + ' ' + money(s.due) : ''; });
      $('#psave', el).onclick = () => {
        const amt = C.num($('#pamt', el).value);
        if (!shop) return $('#perr', el).textContent = t('Pick a shop');
        if (!(amt > 0)) return $('#perr', el).textContent = t('Enter amount');
        const p = { id: A.uid('pay'), date: o.date, shopId: shop.id, amount: amt, mode: $('#pmode', el).value, note: $('#pnote', el).value.trim() };
        if (o.sid) p.sid = o.sid;
        A.write('savePayment', { payment: p }, `${t('Collection')} ${shop.name} ${money(amt)}`);
        const sh = S.shops.find(s => s.id === shop.id); if (sh) sh.due = r2((sh.due || 0) - amt);
        close(); toast(t('Saved')); o.onDone && o.onDone();
      };
    });
  }
  function pickShopInline(parentEl, cb) {
    const scrim = parentEl.closest('.scrim'); scrim.style.display = 'none';
    pickShop(s => { scrim.style.display = ''; cb(s); });
    const obs = new MutationObserver(() => { if (!document.querySelectorAll('.scrim').length || [...document.querySelectorAll('.scrim')].every(x => x === scrim)) { scrim.style.display = ''; obs.disconnect(); } });
    obs.observe(document.body, { childList: true });
  }

  /* ---- shops list + ledger ---- */
  SALES.shops = async function () {
    const v = $('#view'), tok = navTok;
    v.innerHTML = `<div class="view"><div class="bar"><h2 style="margin:0">${t('Shops')}</h2><span class="sp"></span><button class="btn sm primary" id="addShop">+ ${t('New shop')}</button></div>
      <input id="sq" placeholder="${t('Search')}" style="margin-bottom:10px"><label class="chk tiny" style="display:flex;gap:6px;align-items:center;margin-bottom:8px"><input type="checkbox" id="onlyDue" style="width:auto"> ${t('Only with dues')}</label>
      <div class="stats" id="shopKpi"></div><div class="card"><div class="list" id="slist"></div></div></div>`;
    try { S.shops = await A.read('shops', {}, 'shops'); } catch (e) { S.shops = S.shops || []; }
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const draw = () => {
      const q = $('#sq').value.trim().toLowerCase(), od = $('#onlyDue').checked;
      const list = S.shops.filter(s => (isBoss() || s.active !== false) && (!q || (s.name + ' ' + (s.area || '')).toLowerCase().includes(q)) && (!od || s.due > 0.5));
      const mine = isBoss() ? list : list.filter(s => !s.sid || s.sid === S.user.id).concat(list.filter(s => s.sid && s.sid !== S.user.id));
      $('#shopKpi').innerHTML = `<div class="stat"><span>${t('Shops')}</span><b>${list.length}</b></div><div class="stat hl"><span>${t('Total due')}</span><b>${money(list.reduce((a, s) => a + Math.max(s.due, 0), 0))}</b></div>`;
      $('#slist').innerHTML = mine.map(s => `<div class="row" data-id="${esc(s.id)}"><div class="main"><b>${esc(s.name)}</b><small>${esc(s.area || '')}${isBoss() && s.sid ? ' · ' + esc(smName(s.sid)) : ''}${s.active === false ? ' · ' + t('inactive') : ''}</small></div><div class="amt ${s.due > 0.5 ? 'neg' : ''}">${s.due > 0.5 ? money(s.due) : `<small>${t('clear')}</small>`}</div></div>`).join('') || `<p class="empty">${t('No shops yet. Add one with "+ New shop".')}</p>`;
      $$('#slist .row').forEach(r => r.onclick = () => shopLedger(S.shops.find(s => s.id === r.dataset.id)));
    };
    $('#sq').oninput = draw; $('#onlyDue').onchange = draw; draw();
    $('#addShop').onclick = () => shopForm({}, () => draw());
  };
  async function shopLedger(shop) {
    let data = null, err = '';
    try { data = await A.read('shopLedger', { shopId: shop.id }, 'ledger_' + shop.id); } catch (e) { err = errMsg(e); }
    const s = data ? data.shop : shop;
    const ev = data ? [...data.bills.map(b => ({ d: b.date, k: 'bill', b })), ...data.payments.map(p => ({ d: p.date, k: 'pay', p }))].sort((a, b) => b.d.localeCompare(a.d)) : [];
    const remind = t('reminder_text', { shop: s.name, brand: BRAND, due: fmt(s.due) });
    sheet(`<h3>${esc(s.name)}</h3><p class="muted" style="margin-top:-6px">${esc(s.area || '')} ${s.phone ? '· ' + esc(s.phone) : ''}</p>
      ${err ? `<p class="banner">${esc(err)}</p>` : ''}${data && data.fromCache ? `<p class="banner">${t('Offline — old account')}</p>` : ''}
      <div class="stats"><div class="stat hl"><span>${t('Due')}</span><b class="${s.due > 0.5 ? 'neg' : ''}">${money(s.due)}</b></div><div class="stat"><span>${t('Opening')}</span><b>${money(C.num(s.openingDue))}</b></div></div>
      <div class="list" style="max-height:44vh;overflow:auto">${ev.map(e => e.k === 'bill'
        ? `<div class="row" style="cursor:default"><div class="main"><b>${t('Bill')} ${esc(e.b.billNo || '')}</b><small>${esc(e.d)} · ${esc(e.b.salesman || '')}${e.b.status === 'cancelled' ? ` · <span class="neg">${t('Cancelled')}</span>` : ''}</small></div><div class="amt">${money(e.b.total)}${e.b.credit > 0.004 ? `<small class="neg">+${money(e.b.credit)} ${t('credit')}</small>` : ''}</div></div>`
        : `<div class="row" style="cursor:default"><div class="main"><b>${t('Money received')} · ${esc(modeTxt(e.p.mode))}</b><small>${esc(e.d)}${e.p.status === 'cancelled' ? ` · <span class="neg">${t('Cancelled')}</span>` : ''}</small></div><div class="amt pos">−${money(e.p.amount)}</div></div>`).join('') || `<p class="empty">${t('No transactions yet')}</p>`}</div>
      <div class="acts"><button class="btn" data-close>${t('Close')}</button>${s.phone ? `<a class="btn" href="tel:${esc(s.phone)}">${t('Call')}</a>` : ''}
        ${s.due > 0.5 ? `<a class="btn" target="_blank" rel="noopener" href="${esc(waLink(s.phone, remind))}">${t('Remind')}</a>` : ''}
        <button class="btn" id="edit">${t('Edit')}</button><button class="btn" id="pay">${t('Money received')}</button><button class="btn primary" id="nb">${t('New bill')}</button></div>`, (el, close) => {
      $('#edit', el).onclick = () => { close(); shopForm(s, () => route()); };
      $('#pay', el).onclick = () => { close(); paymentForm({ date: todayIso(), shop: s, onDone: () => route() }); };
      $('#nb', el).onclick = () => { close(); if (isBoss()) return toast(t("Bills are made from the salesman's phone")); go('bill', { date: todayIso(), shop: s }); };
    });
  }

  /* ---- history (month) ---- */
  SALES.history = async function () {
    const v = $('#view'), tok = navTok;
    const ym = S.opts.ym || S.date.slice(0, 7);
    v.innerHTML = `<div class="view"><div class="bar"><button class="btn sm" id="mp">‹</button><h2 style="margin:0">${monthName(ym)}</h2><button class="btn sm" id="mn">›</button></div><div id="hb"><p class="tiny">${t('Loading…')}</p></div></div>`;
    $('#mp').onclick = () => go('history', { ym: C.prevMonth(ym) });
    $('#mn').onclick = () => go('history', { ym: C.nextMonth(ym) });
    let m;
    try { m = await fetchMonth(ym, '', true); } catch (e) { m = A.cached('month_' + ym + '|'); if (!m) { $('#hb').innerHTML = `<div class="banner red">${esc(errMsg(e))}</div>`; return; } }
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const st = buildState([m]); const sh = C.computeSheet(st, ym, S.user.id);
    const dmap = {}; (m.daily || []).forEach(d => dmap[d.date] = d);
    const rows = sh.rows.filter(r => r.hasAny || dmap[r.iso]);
    $('#hb').innerHTML = `<div class="stats"><div class="stat"><span>${t('Sale amount')}</span><b>${money(sh.tot.amount)}</b></div><div class="stat"><span>${t('Collection')}</span><b>${money(sh.tot.v.cash + sh.tot.v.gpay + sh.tot.v.cheq + sh.tot.v.fpay)}</b></div><div class="stat hl"><span>${t('Short (month)')}</span><b class="${sh.tot.short < -0.5 ? 'neg' : ''}">${fmt(sh.tot.short)}</b></div></div>
      <div class="card"><div class="list">${rows.reverse().map(r => { const st2 = (dmap[r.iso] || {}).status || 'draft'; return `<div class="row" data-d="${r.iso}"><div class="main"><b>${niceDate(r.iso)}</b><small>${fmt(r.ctn, r.ctn % 1 ? 1 : 0)} ctn · <span class="pill ${st2}">${statusTxt(st2)}</span></small></div><div class="amt">${money(r.amount)}<small class="${r.short < -0.5 ? 'neg' : ''}">${t('short')} ${fmt(r.short)}</small></div></div>`; }).join('') || `<p class="empty">${t('No entries this month.')}</p>`}</div></div>`;
    $$('#hb [data-d]').forEach(r => r.onclick = () => go('today', { date: r.dataset.d }));
  };

  /* ============================================================
     ADMIN / MANAGER
     ============================================================ */
  const BOSS = {};
  function monthBar(id, ym, onChange, extra) {
    return { html: `<div class="bar"><button class="btn sm" id="${id}p">‹</button><input type="month" id="${id}" value="${ym}" style="width:auto"><button class="btn sm" id="${id}n">›</button>${extra || ''}</div>`,
      bind: () => { $('#' + id + 'p').onclick = () => onChange(C.prevMonth(ym)); $('#' + id + 'n').onclick = () => onChange(C.nextMonth(ym)); $('#' + id).onchange = e => e.target.value && onChange(e.target.value); } };
  }
  async function bossMonth(ym, force) {
    const m = await fetchMonth(ym, '', force);
    if (m.salesmen) S.salesmen = m.salesmen;
    return m;
  }

  /* ---- dashboard ---- */
  BOSS.dash = async function () {
    const v = $('#view'), tok = navTok;
    const date = S.opts.date || S.date;
    S.date = date;
    const ym = date.slice(0, 7);
    v.innerHTML = `<div class="view"><div class="bar"><h2 style="margin:0">${t('Dashboard')}</h2><span class="sp"></span><button class="btn sm" id="dp">‹</button><input type="date" id="dd" value="${date}" style="width:auto"><button class="btn sm" id="dn">›</button><button class="btn sm" id="rf">${t('Refresh')}</button></div><div id="db"><p class="tiny">${t('Loading…')}</p></div></div>`;
    $('#dp').onclick = () => go('dash', { date: addDays(date, -1) }); $('#dn').onclick = () => go('dash', { date: addDays(date, 1) });
    $('#dd').onchange = e => e.target.value && go('dash', { date: e.target.value });
    $('#rf').onclick = () => { S.months = {}; go('dash', { date }); };
    const shopsP = A.read('shops', {}, 'shops').catch(() => S.shops);   // in parallel with the month
    const chain = await fetchChain(ym, '');
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const m = chain[0]; S.salesmen = m.salesmen || S.salesmen;
    const st = buildState(chain);
    const sheets = S.salesmen.map(s => ({ s, sh: C.computeSheet(st, ym, s.id) }));
    const der = {}; (m.derived || []).forEach(d => der[d.date + '|' + d.sid] = d);
    const dly = {}; (m.daily || []).forEach(d => dly[d.date + '|' + d.sid] = d);
    const shops = (await shopsP) || []; S.shops = shops;
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const T = { amt: 0, coll: 0, short: 0, ctn: 0, billed: 0 };
    const rows = sheets.map(({ s, sh }) => {
      const R = sh.rows.find(r => r.iso === date); const d = der[date + '|' + s.id] || {}; const st2 = (dly[date + '|' + s.id] || {}).status || (R.hasAny ? 'draft' : '');
      const coll = R.v.cash + R.v.gpay + R.v.cheq + R.v.fpay;
      if (R.hasAny) { T.amt += R.amount; T.coll += coll; T.short += R.short; T.ctn += R.ctn; T.billed += d.billTotal || 0; }
      return `<tr class="click" data-sid="${s.id}"><td class="l stick">${esc(s.name)}</td><td class="n">${fmtZ(R.ctn, R.ctn % 1 ? 1 : 0)}</td><td class="n">${R.hasAny ? fmt(R.amount) : ''}</td><td class="n">${d.bills ? d.bills + ' · ' + fmt(d.billTotal) : ''}</td><td class="n">${fmtZ(coll)}</td><td class="n">${fmtZ(R.v.credit)}</td><td class="n ${R.short < -0.5 ? 'neg' : ''}">${R.hasAny ? fmt(R.short) : ''}</td><td>${st2 ? `<span class="pill ${st2}">${statusTxt(st2)}</span>` : ''}</td><td class="n ${sh.final < 0 ? 'neg' : ''}">${fmt(sh.final)}</td></tr>`;
    }).join('');
    const mt = sheets.reduce((a, x) => { a.amt += x.sh.tot.amount; a.short += x.sh.tot.short; a.coll += x.sh.tot.v.cash + x.sh.tot.v.gpay + x.sh.tot.v.cheq + x.sh.tot.v.fpay; return a; }, { amt: 0, short: 0, coll: 0 });
    const unm = new Set(); (m.loading || []).forEach(r => ((r.data && r.data.unmapped) || []).forEach(n => unm.add(n)));
    const pendingSubmit = sheets.filter(({ s, sh }) => { const R = sh.rows.find(r => r.iso === date); return R.hasAny && ((dly[date + '|' + s.id] || {}).status || 'draft') !== 'approved'; }).length;
    $('#db').innerHTML = `${unm.size ? `<div class="banner red">${t('{n} products have no register column, so their value is not in the account: {list}', { n: unm.size, list: esc([...unm].slice(0, 6).join(', ')) })} — ${t('Settings → Products')}</div>` : ''}<div class="stats"><div class="stat"><span>${t("Day's sale")}</span><b>${money(T.amt)}</b></div><div class="stat"><span>${t("Day's collection")}</span><b>${money(T.coll)}</b></div><div class="stat"><span>${t("Day's short")}</span><b class="${T.short < -0.5 ? 'neg' : ''}">${fmt(T.short)}</b></div><div class="stat"><span>${t('Waiting for approval')}</span><b>${pendingSubmit}</b></div>
      <div class="stat"><span>${t('{month} sale', { month: monthName(ym) })}</span><b>${money(mt.amt)}</b></div><div class="stat"><span>${t('Month short')}</span><b class="${mt.short < -0.5 ? 'neg' : ''}">${fmt(mt.short)}</b></div><div class="stat hl"><span>${t('Total due from shops')}</span><b>${money(shops.reduce((a, s) => a + Math.max(s.due, 0), 0))}</b></div></div>
      <div class="tw"><table class="g"><thead><tr><th class="stick" style="text-align:left">${t('Salesman')}</th><th class="n">Ctn</th><th class="n">${t('Amount')}</th><th class="n">${t('Bills')}</th><th class="n">${t('Collection')}</th><th class="n">${t('Credit')}</th><th class="n">${t('Short')}</th><th>${t('Status')}</th><th class="n">${t('Balance')}</th></tr></thead><tbody>${rows}</tbody>
      <tfoot><tr><td class="stick">${t('Total')}</td><td class="n">${fmtZ(T.ctn)}</td><td class="n">${fmt(T.amt)}</td><td class="n">${fmtZ(T.billed)}</td><td class="n">${fmt(T.coll)}</td><td></td><td class="n">${fmt(T.short)}</td><td></td><td class="n">${fmt(sheets.reduce((a, x) => a + x.sh.final, 0))}</td></tr></tfoot></table></div>
      <p class="tiny">${t("Click a row → see that day's account, correct it and approve.")}</p>`;
    $$('#db tr[data-sid]').forEach(tr => tr.onclick = () => dayEditor(date, tr.dataset.sid, () => { S.months = {}; route(); }));
  };
  async function dayEditor(date, sid, onChange) {
    const ym = date.slice(0, 7);
    const [m, bills, pays] = await Promise.all([bossMonth(ym, true), dayBills(date, sid), dayPayments(date, sid)]);
    sheet(`<h3>${esc(smName(sid))} · ${niceDate(date)} <span id="dstat"></span></h3><div id="ed"></div><div class="acts"><button class="btn" data-close>${t('Close')}</button></div>`, (el, close) => {
      drawDay($('#ed', el), { m, date, sid, bills, pays, boss: true, onChange: () => { close(); onChange && onChange(); } });
    });
  }

  /* ---- loading grid ---- */
  /* ---- salesman month sheet + balance ---- */
  BOSS.sheet = async function () {
    const v = $('#view'), tok = navTok;
    const ym = S.opts.ym || S.date.slice(0, 7);
    if (!S.opts.sid && !S.sheetSid) S.sheetSid = (S.salesmen[0] || {}).id;
    const sid = S.opts.sid || S.sheetSid; S.sheetSid = sid;
    const mb = monthBar('sm', ym, n => go('sheet', { ym: n, sid }), `<select id="smSel" style="width:auto">${S.salesmen.map(s => `<option value="${s.id}" ${s.id === sid ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`);
    v.innerHTML = `<div class="view">${mb.html}<div id="sb"><p class="tiny">${t('Loading…')}</p></div></div>`;
    mb.bind(); $('#smSel').onchange = e => go('sheet', { ym, sid: e.target.value });
    if (!sid) { $('#sb').innerHTML = `<div class="banner">${t('Add salesmen first in Settings → Users.')}</div>`; return; }
    const chain = await fetchChain(ym, '');
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const m = chain[0]; const st = buildState(chain); const sh = C.computeSheet(st, ym, sid);
    const der = {}; (m.derived || []).forEach(d => { if (d.sid === sid) der[d.date] = d; });
    const dly = {}; (m.daily || []).forEach(d => { if (d.sid === sid) dly[d.date] = d; });
    const B = (m.balances || []).find(b => b.sid === sid) || { opening: '', adj: [] };
    const cols = [['Ctn', R => fmtZ(R.ctn, R.ctn % 1 ? 1 : 0)], [t('Amount'), R => R.hasAny ? fmt(R.amount) : ''], [t('Bills'), R => fmtZ((der[R.iso] || {}).billTotal || 0)], ['PRS', R => fmtZ(R.v.prs)], ['RTN', R => fmtZ(R.v.rtn)], [t('Credit'), R => fmtZ(R.v.credit)], [t('Received'), R => fmtZ(R.v.recv)], ['Exp', R => fmtZ(R.v.exp)], [t('Cheque'), R => fmtZ(R.v.cheq)], ['GPay', R => fmtZ(R.v.gpay)], [t('Cash'), R => fmtZ(R.v.cash)]];
    $('#sb').innerHTML = `<div class="bar" style="justify-content:flex-end;margin:-4px 0 10px"><button class="btn" id="tinv">🧾 ${t('Tax invoice (PDF)')}</button><button class="btn yellow" id="stmt">🧾 ${t('Monthly statement (PDF)')}</button></div><div class="stats"><div class="stat"><span>${t('Sale')}</span><b>${money(sh.tot.amount)}</b></div><div class="stat"><span>${t('Short')}</span><b class="${sh.tot.short < -0.5 ? 'neg' : ''}">${fmt(sh.tot.short)}</b></div><div class="stat"><span>${t('Opening')}</span><b>${fmt(sh.opening)}</b></div><div class="stat hl"><span>${t('Final balance')}</span><b class="${sh.final < 0 ? 'neg' : 'pos'}">${fmt(sh.final)}</b></div></div>
      <div class="tw"><table class="g"><thead><tr><th class="stick">${t('Date')}</th>${cols.map(c => `<th class="n">${c[0]}</th>`).join('')}<th class="n">${t('Short')}</th><th>${t('Status')}</th></tr></thead><tbody>
      ${sh.rows.map(R => `<tr class="click" data-d="${R.iso}"><td class="l stick">${+R.iso.slice(8)} <span class="tiny">${DOWN(dow(R.iso))}</span></td>${cols.map(c => `<td class="n">${c[1](R)}</td>`).join('')}<td class="n ${R.short < -0.5 ? 'neg' : ''}">${R.hasAny ? fmt(R.short) : ''}</td><td>${dly[R.iso] ? `<span class="pill ${dly[R.iso].status}">${statusTxt(dly[R.iso].status)}</span>` : ''}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td class="stick">${t('Total')}</td><td class="n">${fmt(sh.tot.ctn, sh.tot.ctn % 1 ? 1 : 0)}</td><td class="n">${fmt(sh.tot.amount)}</td><td class="n">${fmt(Object.values(der).reduce((a, d) => a + d.billTotal, 0))}</td><td class="n">${fmt(sh.tot.v.prs)}</td><td class="n">${fmt(sh.tot.v.rtn)}</td><td class="n">${fmt(sh.tot.v.credit)}</td><td class="n">${fmt(sh.tot.v.recv)}</td><td class="n">${fmt(sh.tot.v.exp)}</td><td class="n">${fmt(sh.tot.v.cheq)}</td><td class="n">${fmt(sh.tot.v.gpay)}</td><td class="n">${fmt(sh.tot.v.cash)}</td><td class="n">${fmt(sh.tot.short)}</td><td></td></tr></tfoot></table></div>
      <div class="grid2" style="margin-top:12px"><div class="card"><h3>${t('Balance')}</h3>
        <div class="kv"><span>${t('Received − credit given')}</span><b>${fmt(sh.bu34)}</b></div><div class="kv"><span>${t('Total short')}</span><b>${fmt(sh.tot.short)}</b></div>
        <label class="f" style="margin:8px 0">${t('Opening balance')} <span class="tiny">${sh.openingSource === 'auto' ? t('blank = from last month ({v})', { v: fmt(sh.opening) }) : ''}</span><input id="bop" inputmode="decimal" value="${esc(B.opening || '')}" placeholder="${sh.openingSource === 'auto' ? fmt(sh.opening) : '0'}"></label>
        <div class="kv"><span>${t('Adjustments')}</span><b>${fmt(sh.adjTotal)}</b></div><div class="kv tot"><span>${t('Final balance')}</span><b class="${sh.final < 0 ? 'neg' : 'pos'}">${fmt(sh.final)}</b></div></div>
      <div class="card"><h3>${t('Adjustments')} <span class="sp"></span><button class="btn sm" id="aadd">+ ${t('Add')}</button></h3><p class="tiny" style="margin-top:-4px">${t('Cheque bounce, rate difference… for minus write −5188')}</p><div id="alist"></div><button class="btn primary" id="bsave" style="margin-top:10px">${t('Save balance')}</button></div></div>`;
    $('#stmt').onclick = () => statement(sh, S.salesmen.find(x => x.id === sid) || { name: '' }, ym);
    $('#tinv').onclick = () => taxInvoice(sh, S.salesmen.find(x => x.id === sid) || { name: '' }, ym).catch(e => toast(errMsg(e)));
    $$('#sb tr[data-d]').forEach(tr => tr.onclick = () => dayEditor(tr.dataset.d, sid, () => { S.months = {}; route(); }));
    const adj = (B.adj || []).map(a => Object.assign({}, a));
    const drawAdj = () => {
      $('#alist').innerHTML = adj.map((a, j) => `<div class="grid3" style="grid-template-columns:110px 1fr 40px;margin-bottom:6px" data-j="${j}"><input class="aa" inputmode="decimal" value="${esc(a.amt)}" placeholder="${t('Amount')}"><input class="an" value="${esc(a.note)}" placeholder="${t('Note')}"><button class="btn sm danger" data-x aria-label="${t('Remove')}">✕</button></div>`).join('') || `<p class="tiny">${t('No adjustments')}</p>`;
      $$('#alist [data-j]').forEach(row => { const j = +row.dataset.j; $('.aa', row).oninput = e => adj[j].amt = e.target.value.trim(); $('.an', row).oninput = e => adj[j].note = e.target.value; $('[data-x]', row).onclick = () => { adj.splice(j, 1); drawAdj(); }; });
    };
    drawAdj();
    $('#aadd').onclick = () => { adj.push({ amt: '', note: '' }); drawAdj(); };
    $('#bsave').onclick = async () => {
      try { await A.call('saveBalance', { ym, sid, opening: $('#bop').value.trim(), adj: adj.filter(a => a.amt || a.note) }); toast(t('Balance saved')); S.months = {}; route(); } catch (e) { toast(errMsg(e)); }
    };
  };

  /* ---- salesman monthly statement: print / save as PDF / share ---- */
  function statement(sh, sm, ym) {
    const CO = (window.APP_CONFIG || {}).COMPANY || { name: (window.APP_CONFIG || {}).BRAND || '' };
    const r20 = (sh.master && sh.master.rate20) || 0;
    const n2 = v => Math.abs(v) < 0.005 ? '' : fmt(v, 2);
    const rows = sh.rows.filter(R => R.hasAny);
    const loadV = R => R.amount - R.v.prs + R.v.rtn + R.v.diffr + R.v.e20 * r20;   // value of stock loaded that day
    const hasAdj = rows.some(R => Math.abs(R.v.adj) > 0.005);
    const cols = [
      ['Ctn', R => fmtZ(R.ctn, R.ctn % 1 ? 1 : 0), T => fmt(T.ctn, T.ctn % 1 ? 1 : 0)],
      ['Loading ₹', loadV], ['+ PRS', R => R.v.prs], ['− RTN', R => R.v.rtn], ['− Damage', R => R.v.diffr + R.v.e20 * r20],
      ['= Amount', R => R.amount], ['Cash', R => R.v.cash], ['Cheque', R => R.v.cheq], ['GPay', R => R.v.gpay + R.v.fpay],
      ['Exp + Claims', R => R.v.exp + R.v.claims], ['Udhaar diya', R => R.v.credit], ['Udhaar mila', R => R.v.recv]
    ].concat(hasAdj ? [['Adj', R => R.v.adj]] : []).concat([['Short', R => R.short]]);
    const sum = f => rows.reduce((a, R) => a + f(R), 0);
    const cell = (c, R) => c[0] === 'Ctn' ? c[1](R) : n2(c[1](R));
    const dd = iso => iso.slice(8) + '-' + iso.slice(5, 7) + '-' + iso.slice(0, 4);
    const today = new Date(); const td = String(today.getDate()).padStart(2, '0') + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + today.getFullYear();
    const no = 'ST/' + ym.replace('-', '') + '/' + String(sm.order || 0).padStart(2, '0');
    const fb = sh.final;
    const html = `<div class="stmt">
      <div class="st-head"><div><h1>${esc(CO.name)}</h1><p>${esc(CO.address || '')}</p>${CO.godown ? `<p><b>Godown:</b> ${esc(CO.godown)}</p>` : ''}<p>${CO.gstin ? `<b>GSTIN:</b> ${esc(CO.gstin)} &nbsp; ` : ''}${CO.pan ? `<b>PAN:</b> ${esc(CO.pan)} &nbsp; ` : ''}${CO.state ? `<b>State:</b> ${esc(CO.state)} &nbsp; ` : ''}${CO.phone ? `<b>Ph:</b> ${esc(CO.phone)}` : ''}</p>${CO.deals ? `<p>${esc(CO.deals)}</p>` : ''}</div></div>
      <h2>SALESMAN STATEMENT OF ACCOUNT</h2>
      <div class="st-meta"><div><b>Salesman:</b> ${esc(sm.name)}${sm.order ? ` (No. ${sm.order})` : ''}<br><b>Period:</b> ${dd(ym + '-01')} to ${dd(C.monthDates(ym).slice(-1)[0])}</div><div style="text-align:right"><b>Statement No:</b> ${no}<br><b>Date:</b> ${td}</div></div>
      <table class="st-t"><thead><tr><th>Date</th>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>
      ${rows.map(R => `<tr><td>${dd(R.iso)}</td>${cols.map(c => `<td>${cell(c, R)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length + 1}">No entries this month</td></tr>`}
      </tbody><tfoot><tr><td>Total</td>${cols.map(c => `<td>${c[0] === 'Ctn' ? c[2](sh.tot) : fmt(sum(c[1]), 2)}</td>`).join('')}</tr></tfoot></table>
      <div class="st-bottom"><div class="st-note"><b>How it is worked out</b><br>Amount = Loading ₹ + PRS (yesterday's return) − RTN (today's return, stays with salesman) − Damage.<br>Short = Cash + Cheque + GPay + Exp/Claims + Udhaar diya − Udhaar mila − Amount.<br>Minus (−) = amount due from the salesman.${rows.length ? '' : ''}</div>
      <table class="st-sum">
        <tr><td>Opening balance (from last month)</td><td>${fmt(sh.opening, 2)}</td></tr>
        <tr><td>Total short this month</td><td>${fmt(sh.tot.short, 2)}</td></tr>
        <tr><td>Udhaar mila − Udhaar diya</td><td>${fmt(sh.bu34, 2)}</td></tr>
        ${sh.adjList.map(a => `<tr><td>Adjustment${a.note ? ': ' + esc(a.note) : ''}</td><td>${fmt(C.num(a.amt), 2)}</td></tr>`).join('')}
        <tr class="fin"><td>Closing balance ${fb < -0.005 ? '(due from salesman)' : fb > 0.005 ? '(excess / payable to salesman)' : ''}</td><td>₹ ${fmt(fb, 2)}</td></tr>
      </table></div>
      <div class="st-sign"><div>Salesman signature</div><div>For ${esc(CO.name)}<br><br>Authorised signatory</div></div>
      <p class="st-foot">This is a statement of account between the distributor and its salesman, not a GST tax invoice. Computer generated from the Diamond Sales app.</p>
    </div>`;
    const ov = document.createElement('div'); ov.id = 'printwrap';
    ov.innerHTML = `<div class="pw-bar"><button class="btn" id="pwx">✕ ${t('Close')}</button><span class="sp"></span><button class="btn yellow" id="pwp">${t('Print / Save PDF')}</button></div><div class="pw-page">${html}</div><p class="tiny pw-tip">${t('In the print screen choose "Save as PDF", then share the PDF on WhatsApp.')}</p>`;
    document.body.appendChild(ov); document.body.classList.add('printing');
    const old = document.title; document.title = `Statement ${sm.name} ${monthName(ym)}`;
    const close = () => { ov.remove(); document.body.classList.remove('printing'); document.title = old; };
    const fit = () => { const pg = $('.pw-page', ov), st = $('.stmt', ov); st.style.zoom = ''; const w = pg.clientWidth - 28; st.style.zoom = st.scrollWidth > w ? String(w / st.scrollWidth) : ''; };
    fit(); window.addEventListener('resize', fit);
    window.onbeforeprint = () => { $('.stmt', ov).style.zoom = ''; }; window.onafterprint = fit;
    $('#pwx').onclick = () => { window.removeEventListener('resize', fit); window.onbeforeprint = window.onafterprint = null; close(); }; $('#pwp').onclick = () => window.print();
  }

  /* ---- GST tax invoice from a salesman's month (party = CASH, salesman name not printed) ---- */
  const HSN_BY_CAT = { chips: '200520', chulbule: '210690', extruded: '210690', rings: '210690', pellets: '210690', namkeen: '210690',
    'pop corn': '190410', 'sweet snacks': '190590', biscuit: '190590', cake: '190590', rusk: '190590', confectionery: '170490', diaper: '961900', diper: '961900' };
  function invDefaults(master, products) {         // per register column: invoice name, MRP, HSN, GST %
    const out = {};
    master.slots.forEach((sl, i) => {
      if (!sl.label) return;
      const ps = (products || []).filter(p => p.slot === i);
      const top = (arr) => { const c = {}; arr.forEach(x => { if (x !== '' && x != null) c[x] = (c[x] || 0) + 1; }); return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || ''; };
      const cat = top(ps.map(p => String(p.category || '').trim()));
      const lab = sl.label.toUpperCase();
      const kind = cat || (/DIPER|DIAPER/.test(lab) ? 'Diaper' : /RUSK/.test(lab) ? 'Rusk' : '');
      out[i] = { n: (kind ? kind.toUpperCase() + ' - ' : '') + sl.label, m: top(ps.map(p => p.mrp)), h: HSN_BY_CAT[kind.toLowerCase()] || '', g: 5 };
    });
    return out;
  }
  function invSetup(master, products) {
    const d = invDefaults(master, products), saved = (master.inv && master.inv.slots) || (S.master && S.master.inv && S.master.inv.slots) || {};
    Object.keys(d).forEach(i => { if (saved[i]) d[i] = Object.assign({}, d[i], saved[i]); });
    return d;
  }
  function rupeesInWords(n) {
    const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const two = x => x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : '');
    const three = x => (x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + (x % 100 ? two(x % 100) : '');
    n = Math.round(Math.abs(n)); if (!n) return 'Rupees Zero Only';
    const cr = Math.floor(n / 1e7), lk = Math.floor(n / 1e5) % 100, th = Math.floor(n / 1e3) % 100, rest = n % 1000;
    const parts = [];
    if (cr) parts.push((cr >= 100 ? three(cr) : two(cr)) + ' Crore'); if (lk) parts.push(two(lk) + ' Lakh'); if (th) parts.push(two(th) + ' Thousand'); if (rest) parts.push(three(rest));
    return 'Rupees ' + parts.join(' ') + ' Only';
  }
  async function taxInvoice(sh, sm, ym) {
    const CO = (window.APP_CONFIG || {}).COMPANY || {};
    const master = sh.master, products = await loadProducts();
    const setup = invSetup(master, products);
    // pieces loaded per register column; loose pieces of a rate group go to that group's biggest column
    const pcs = master.slots.map((sl, i) => (sh.tot.cart[i] || 0) * (sl.pcs || 0));
    C.GROUPS.forEach(g => {
      const lz = sh.tot.loose[g.id] || 0; if (!lz) return;
      let best = -1; master.slots.forEach((sl, i) => { if (sl.group === g.id && sl.label && (best < 0 || pcs[i] > pcs[best])) best = i; });
      if (best >= 0) pcs[best] += lz;
    });
    const base = master.slots.map((sl, i) => ({ i, sl, pcs: pcs[i], rate: rateOf(master, i) || 0 })).filter(x => x.pcs > 0 && x.sl.pcs > 0);
    const gross = base.reduce((a, x) => a + x.pcs * x.rate, 0);      // value of stock loaded (incl. GST)
    const sale = sh.tot.amount;                                       // salesman's sale for the month (after PRS / return / damage)
    const lastDay = C.monthDates(ym).slice(-1)[0];
    const todayIso = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const st = { no: ym.slice(2, 4) + ym.slice(5, 7) + '/' + String(sm.order || 0).padStart(2, '0'), date: lastDay < todayIso ? lastDay : todayIso, basis: 'sale' };
    const dd = iso => { const [y, m, d] = iso.split('-'); return d + '-' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1] + '-' + y; };
    const r2 = v => Math.round(v * 100) / 100;
    const build = () => {
      const k = st.basis === 'sale' && gross > 0 && sale > 0 && sale < gross ? sale / gross : 1;
      const lines = base.map(x => {
        const set = setup[x.i] || {}, g = C.num(set.g) / 100, boxes = x.pcs * k / x.sl.pcs;
        const incl = x.pcs * x.rate * k, taxable = r2(incl / (1 + g)), half = r2(taxable * g / 2);
        return { name: set.n || x.sl.label, mrp: set.m, hsn: set.h || '', boxes, rate: x.sl.pcs * x.rate / (1 + g), taxable, g: g * 100, cgst: half, sgst: half, amount: r2(taxable + 2 * half) };
      });
      const T = lines.reduce((a, l) => { a.boxes += l.boxes; a.taxable += l.taxable; a.cgst += l.cgst; a.sgst += l.sgst; a.amount += l.amount; return a; }, { boxes: 0, taxable: 0, cgst: 0, sgst: 0, amount: 0 });
      const grand = Math.round(T.amount), roff = r2(grand - T.amount);
      const byRate = {}; lines.forEach(l => { const b = byRate[l.g] = byRate[l.g] || { taxable: 0, cgst: 0, sgst: 0 }; b.taxable += l.taxable; b.cgst += l.cgst; b.sgst += l.sgst; });
      const n2 = v => fmt(v, 2), q2 = v => fmt(v, v % 1 ? 2 : 0);
      const bank = CO.bank || {};
      const html = `<div class="tinv">
        <table class="ti-top"><tr><td class="ti-co"><div class="ti-name">${esc(CO.name || '')}</div><div>ADDRESS: ${esc(CO.address || '')}</div>${CO.phone ? `<div>Ph: ${esc(CO.phone)}</div>` : ''}</td><td class="ti-gst">GSTIN:<br><b>${esc(CO.gstin || '')}</b>${CO.pan ? `<br><span>PAN: ${esc(CO.pan)}</span>` : ''}</td></tr>
          <tr><td colspan="2" class="ti-title">TAX INVOICE</td></tr></table>
        <table class="ti-box"><tr><td>Invoice No.: <b>${esc(st.no)}</b></td><td>Invoice Date: <b>${dd(st.date)}</b></td></tr>
          <tr><th>Billing Address</th><th>Shipping Address</th></tr>
          <tr><td>Party Name: <b>CASH</b><br>Address:<br>Place of Supply: ${esc(CO.state || 'Maharashtra (27)')}<br>GSTIN: —</td><td>Party Name: <b>CASH</b><br>Address:<br>Place of Supply: ${esc(CO.state || 'Maharashtra (27)')}<br>GSTIN: —</td></tr></table>
        <table class="ti-t"><thead><tr><th>Sr.</th><th>Description</th><th>MRP</th><th>HSN No.</th><th>Qty (box)</th><th>Rate</th><th>Discount</th><th>Taxable amount</th><th>GST rate</th><th>CGST</th><th>SGST</th><th>Amount</th></tr></thead><tbody>
        ${lines.map((l, j) => `<tr><td>${j + 1}</td><td class="l">${esc(l.name)}</td><td>${l.mrp ? esc(l.mrp) + '/-' : ''}</td><td>${esc(l.hsn)}</td><td>${q2(l.boxes)}</td><td>${n2(l.rate)}</td><td></td><td>${n2(l.taxable)}</td><td>${fmt(l.g, l.g % 1 ? 1 : 0)}%</td><td>${n2(l.cgst)}</td><td>${n2(l.sgst)}</td><td>${n2(l.amount)}</td></tr>`).join('') || '<tr><td colspan="12">No sale this month</td></tr>'}
        </tbody><tfoot><tr><td></td><td class="l">TOTAL BOX</td><td></td><td></td><td>${q2(T.boxes)}</td><td></td><td>0.00</td><td>${n2(T.taxable)}</td><td></td><td>${n2(T.cgst)}</td><td>${n2(T.sgst)}</td><td>${n2(T.amount)}</td></tr></tfoot></table>
        <div class="ti-bottom"><table class="ti-tax"><tr><th>Tax details</th><th>Taxable</th><th>CGST</th><th>SGST</th><th>Total GST</th></tr>
          ${Object.keys(byRate).map(g => { const b = byRate[g]; return `<tr><td>GST ${g}% (CGST ${+g / 2}% + SGST ${+g / 2}%)</td><td>${n2(b.taxable)}</td><td>${n2(b.cgst)}</td><td>${n2(b.sgst)}</td><td>${n2(b.cgst + b.sgst)}</td></tr>`; }).join('')}</table>
          <table class="ti-sum"><tr><td>Sub total (taxable)</td><td>${n2(T.taxable)}</td></tr><tr><td>CGST</td><td>${n2(T.cgst)}</td></tr><tr><td>SGST</td><td>${n2(T.sgst)}</td></tr><tr><td>Discount</td><td>0.00</td></tr><tr><td>Round off</td><td>${n2(roff)}</td></tr><tr class="fin"><td>GRAND TOTAL</td><td>₹ ${fmt(grand, 2)}</td></tr></table></div>
        <div class="ti-words">Total amount in words: <b>${rupeesInWords(grand)}</b></div>
        ${bank.name ? `<div class="ti-bank">Bank Name: ${esc(bank.name)} &nbsp; · &nbsp; A/c No: ${esc(bank.account || '')} &nbsp; · &nbsp; IFSC: ${esc(bank.ifsc || '')}</div>` : ''}
        <div class="ti-cert">Certified that the particulars given above are true and correct and the amount indicated represents the price actually charged.</div>
        <table class="ti-foot"><tr><td><b>Terms &amp; Conditions:</b><ol>${(CO.terms || []).map(x => `<li>${esc(x)}</li>`).join('')}</ol></td><td class="ti-sig">For ${esc(CO.name || '')}<br><br><br>Authorised signatory<div class="ti-eo">Checked by: ____________ &nbsp; E. &amp; O.E.</div></td></tr></table>
      </div>`;
      return { html, grand, k };
    };
    const ov = document.createElement('div'); ov.id = 'printwrap';
    ov.innerHTML = `<div class="pw-bar"><button class="btn" id="pwx">✕ ${t('Close')}</button><span class="sp"></span><button class="btn yellow" id="pwp">${t('Print / Save PDF')}</button></div>
      <div class="pw-ctl card"><div class="tiny">${t('Not printed')}: ${esc(sm.name)} · ${monthName(ym)}</div>
        <div class="grid3"><label class="f">${t('Invoice no.')}<input id="tino" value="${esc(st.no)}"></label><label class="f">${t('Invoice date')}<input id="tidt" type="date" value="${st.date}"></label>
        <label class="f">${t('Quantity basis')}<select id="tibs"><option value="sale">${t('Month sale (after return / damage)')}</option><option value="load">${t('Stock loaded (before return)')}</option></select></label></div>
        <div id="tinote" class="tiny"></div></div>
      <div class="pw-page" id="tipage"></div><p class="tiny pw-tip">${t('In the print screen choose "Save as PDF", then share the PDF on WhatsApp.')}</p>`;
    document.body.appendChild(ov); document.body.classList.add('printing');
    const old = document.title;
    const fit = () => { const pg = $('#tipage', ov), el = $('.tinv', ov); if (!el) return; el.style.zoom = ''; const w = pg.clientWidth - 28; el.style.zoom = el.scrollWidth > w ? String(w / el.scrollWidth) : ''; };
    const draw = () => {
      const r = build(); $('#tipage', ov).innerHTML = r.html; document.title = 'Tax Invoice ' + st.no.replace(/[\/\\]/g, '-');
      const unset = base.filter(x => !(setup[x.i] && setup[x.i].h)).length;
      $('#tinote', ov).innerHTML = `${t('Month sale')} ₹${fmt(sale, 2)} · ${t('Stock loaded')} ₹${fmt(gross, 2)} · ${t('Invoice total')} <b>₹${fmt(r.grand, 2)}</b>`
        + (st.basis === 'sale' && sale >= gross && gross > 0 ? `<br><b class="neg">${t('Sale is not less than the stock loaded (opening PRS), so the invoice uses the stock loaded.')}</b>` : '')
        + (st.basis === 'sale' && r.k < 1 ? `<br>${t('Quantities are reduced in the same ratio so the invoice total equals the month sale.')}` : '')
        + (unset ? `<br><b class="neg">${t('{n} lines have no HSN code — set them in Settings → Tax invoice setup.', { n: unset })}</b>` : '');
      fit();
    };
    $('#tino', ov).oninput = e => { st.no = e.target.value.trim(); draw(); };
    $('#tidt', ov).onchange = e => { if (e.target.value) { st.date = e.target.value; draw(); } };
    $('#tibs', ov).onchange = e => { st.basis = e.target.value; draw(); };
    draw(); window.addEventListener('resize', fit);
    window.onbeforeprint = () => { const el = $('.tinv', ov); if (el) el.style.zoom = ''; }; window.onafterprint = fit;
    $('#pwx', ov).onclick = () => { window.removeEventListener('resize', fit); window.onbeforeprint = window.onafterprint = null; ov.remove(); document.body.classList.remove('printing'); document.title = old; };
    $('#pwp', ov).onclick = () => window.print();
  }
  async function invSetupCard(master, ym) {
    const box = $('#invCard'); if (!box) return;
    const products = await loadProducts(); if (!$('#invCard')) return;
    const set = invSetup(master, products);
    box.innerHTML = `<h3>${t('Tax invoice setup')} <span class="sp"></span><button class="btn sm primary" id="isave">${t('Save')}</button></h3>
      <p class="tiny" style="margin-top:-4px">${t('Name, MRP, HSN and GST % printed on the salesman tax invoice, one line per register column. Rates come from "Products & rates".')}</p>
      <div class="tw" style="max-height:60vh"><table class="g"><thead><tr><th>Col</th><th style="text-align:left">${t('Label')}</th><th style="text-align:left">${t('Invoice name')}</th><th>MRP</th><th>HSN</th><th>GST %</th></tr></thead><tbody>
      ${Object.keys(set).map(i => `<tr data-i="${i}"><td class="tiny">${C.colL(C.SLOT_SM_START + +i)}</td><td class="tiny">${esc(master.slots[i].label)}</td><td style="padding:2px"><input data-f="n" value="${esc(set[i].n)}" style="min-width:150px;padding:6px"></td><td style="padding:2px"><input data-f="m" inputmode="decimal" value="${esc(set[i].m)}" style="width:56px;padding:6px"></td><td style="padding:2px"><input data-f="h" inputmode="numeric" value="${esc(set[i].h)}" style="width:86px;padding:6px"></td><td style="padding:2px"><input data-f="g" inputmode="decimal" value="${esc(set[i].g)}" style="width:52px;padding:6px"></td></tr>`).join('')}</tbody></table></div>`;
    $$('#invCard tr[data-i]').forEach(tr => $$('[data-f]', tr).forEach(inp => inp.oninput = () => { set[tr.dataset.i][inp.dataset.f] = inp.value.trim(); }));
    $('#isave').onclick = async () => {
      if (Object.values(set).some(x => x.g !== '' && !(C.num(x.g) >= 0 && C.num(x.g) <= 40))) return toast(t('GST % looks wrong'));
      master.inv = { slots: set };
      try { await A.call('saveMaster', { ym, master }); if (ym === S.ym) S.master = master; S.months = {}; toast(t('Saved')); } catch (e) { toast(errMsg(e)); }
    };
  }

  /* ---- bills browser ---- */
  BOSS.bills = async function () {
    const v = $('#view'), tok = navTok;
    const date = S.opts.date || S.date; S.date = date;
    const sid = S.opts.sid || '';
    v.innerHTML = `<div class="view"><div class="bar"><h2 style="margin:0">${t('Bills')}</h2><span class="sp"></span><input type="date" id="bd" value="${date}" style="width:auto"><select id="bs" style="width:auto"><option value="">${t('All salesmen')}</option>${S.salesmen.map(s => `<option value="${s.id}" ${s.id === sid ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div><div id="bb"><p class="tiny">${t('Loading…')}</p></div></div>`;
    $('#bd').onchange = e => go('bills', { date: e.target.value, sid }); $('#bs').onchange = e => go('bills', { date, sid: e.target.value });
    const [bills, pays] = await Promise.all([dayBills(date, sid), dayPayments(date, sid)]);
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const act = bills.filter(b => b.status !== 'cancelled');
    const T = act.reduce((a, b) => { a.t += b.total; a.c += b.cash; a.g += b.gpay; a.q += b.cheq; a.u += b.credit; return a; }, { t: 0, c: 0, g: 0, q: 0, u: 0 });
    $('#bb').innerHTML = `<div class="stats"><div class="stat"><span>${t('Bills')}</span><b>${act.length}</b></div><div class="stat"><span>${t('Total')}</span><b>${money(T.t)}</b></div><div class="stat"><span>${t('Cash')}</span><b>${money(T.c)}</b></div><div class="stat"><span>GPay</span><b>${money(T.g)}</b></div><div class="stat"><span>${t('Cheque')}</span><b>${money(T.q)}</b></div><div class="stat hl"><span>${t('Credit given')}</span><b>${money(T.u)}</b></div><div class="stat"><span>${t('Credit collected')}</span><b>${money(pays.filter(p => p.status !== 'cancelled').reduce((a, p) => a + p.amount, 0))}</b></div></div>
      <div class="tw"><table class="g"><thead><tr><th class="stick">${t('Bill')}</th><th>${t('Salesman')}</th><th style="text-align:left">${t('Shop')}</th><th style="text-align:left">${t('Items')}</th><th class="n">${t('Total')}</th><th class="n">${t('Cash')}</th><th class="n">GPay</th><th class="n">${t('Cheque')}</th><th class="n">${t('Credit')}</th><th>${t('Status')}</th></tr></thead><tbody>
      ${bills.map(b => `<tr class="click" data-id="${esc(b.id)}"><td class="l stick">${esc(b.billNo)}</td><td>${esc(b.salesman || smName(b.sid))}</td><td>${esc(b.shop)}</td><td class="tiny">${esc(b.items.map(i => i.label + '×' + i.qty).join(', ').slice(0, 60))}</td><td class="n">${fmt(b.total, 2)}</td><td class="n">${fmtZ(b.cash)}</td><td class="n">${fmtZ(b.gpay)}</td><td class="n">${fmtZ(b.cheq)}</td><td class="n neg">${fmtZ(b.credit)}</td><td>${b.status === 'cancelled' ? `<span class="pill red">${t('Cancelled')}</span>` : ''}</td></tr>`).join('') || `<tr><td colspan="10" class="empty">${t('No bills on this day')}</td></tr>`}</tbody></table></div>`;
    $$('#bb tr[data-id]').forEach(tr => tr.onclick = () => viewBill(bills.find(b => b.id === tr.dataset.id), { locked: false, boss: true }));
  };

  BOSS.shops = SALES.shops;

  /* ---- purchase & stock ---- */
  BOSS.purchase = async function () {
    const v = $('#view'), tok = navTok;
    const ym = S.opts.ym || S.date.slice(0, 7);
    const mb = monthBar('pm', ym, n => go('purchase', { ym: n }), `<span class="sp"></span><button class="btn sm" id="pman">+ ${t('Manual bill')}</button><button class="btn sm primary" id="ppdf">+ ${t('Invoice PDF')}</button><input type="file" id="pfile" accept="application/pdf,.pdf" multiple hidden>`);
    v.innerHTML = `<div class="view"><h2>${t('Purchase & stock')}</h2>${mb.html}<div id="pb"><p class="tiny">${t('Loading…')}</p></div></div>`;
    mb.bind();
    const [list, m, ins] = await Promise.all([A.read('purchases', { ym }, 'purch_' + ym), bossMonth(ym, true), A.read('stockIns', {}, 'stockin_all').catch(() => [])]);   // all months: a bill can be counted in the godown days later
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const master = (m.master && m.master.master) || S.master || C.defaultMaster();
    const word = s2 => String(s2 || '').toUpperCase().replace(/[^A-Z]/g, ' ').trim().split(/\s+/)[0] || '';
    const godownCtn = b => {                    // what the godown keeper counted for this bill
      const nb = String(b.billNo || '').toUpperCase().replace(/\s/g, '');
      let hit = ins.filter(x => x.kind !== 'opening' && nb && String(x.billNo || '').toUpperCase().replace(/\s/g, '') === nb);
      if (!hit.length) hit = ins.filter(x => x.kind !== 'opening' && !x.billNo && x.date === b.date && word(x.company) === word(b.supplier));
      return hit.length ? hit.reduce((a, x) => a + C.num(x.ctn), 0) : null;
    };
    $('#ppdf').onclick = () => $('#pfile').click();
    $('#pman').onclick = () => manualPurchase(ym, master);
    $('#pfile').onchange = async e => {
      const files = [...e.target.files]; e.target.value = '';
      try { await loadScript('lib/pdf.min.js'); await loadScript('invoice.js'); window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js'; }
      catch (err) { return toast(t('PDF reader did not load — check the internet')); }
      for (const f of files) {
        try {
          const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
          const pages = []; for (let p = 1; p <= doc.numPages; p++) { const tc = await (await doc.getPage(p)).getTextContent(); pages.push(tc.items.map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5] }))); }
          const textLen = pages.reduce((a, pg) => a + pg.map(i => i.str).join('').replace(/\s/g, '').length, 0);
          if (textLen < 40) { noTextPdf(f.name, ym, master); continue; }      // a photo saved as PDF: no text to read
          let inv;
          try { inv = window.Invoice.parseInvoice(pages); } catch (perr) { noTextPdf(f.name, ym, master, errMsg(perr)); continue; }
          if (list.some(x => x.billNo === inv.billNo && x.supplier === inv.supplier)) { toast(t('{no} is already saved', { no: inv.billNo })); continue; }
          const inGodown = await findStockInBill(inv.billNo, inv.supplier);
          if (inGodown) toast(t('Bill {no}: its stock was already added to the godown on {date}.', { no: inv.billNo, date: inGodown.date }), 5000);
          const map = LS.get('df_pdfmap', {});
          const items = inv.items.map(it => { const k = window.Invoice.normKey(it.desc); let slot = -1; if (k in map) slot = map[k]; else { const sg = window.Invoice.suggestSlot(it.desc, master, g => master.groupRates[g]); slot = sg.slot; } return { desc: it.desc, hsn: it.hsn || '', ctn: it.ctn, unit: it.unit || '', rate: it.rate, amount: it.amount, gst: it.gst ?? '', slot }; });
          editPurchase({ id: A.uid('pur'), date: inv.date || ym + '-01', supplier: inv.supplier || '', billNo: inv.billNo || '', shipTo: inv.shipTo || '', direct: !!(inv.shipTo && !/al\s*falah/i.test(inv.shipTo)), items, taxable: inv.taxable, cgst: inv.cgst, sgst: inv.sgst, igst: inv.igst, roundOff: inv.roundOff, tcs: inv.tcs || 0, total: inv.total, statedCtn: inv.statedCtn, format: inv.format, warnings: inv.warnings, fileName: f.name }, master);
        } catch (err) { console.error(err); toast(f.name + ': ' + errMsg(err), 4000); }
      }
    };
    const tot = list.reduce((a, b) => a + C.num(b.total), 0), ctn = list.reduce((a, b) => a + (b.items || []).reduce((x, it) => x + C.num(it.ctn), 0), 0);
    $('#pb').innerHTML = `<div class="stats"><div class="stat"><span>${t('Bills')}</span><b>${list.length}</b></div><div class="stat"><span>${t('Cartons')}</span><b>${fmt(ctn)}</b></div><div class="stat hl"><span>${t('Purchase total')}</span><b>${money(tot)}</b></div></div>
      <div class="card"><div class="list">${list.sort((a, b) => b.date.localeCompare(a.date)).map(b => `<div class="row" data-id="${esc(b.id)}"><div class="main"><b>${esc(b.supplier)} · ${esc(b.billNo)}</b><small>${esc(b.date)} · ${fmt((b.items || []).reduce((x, it) => x + C.num(it.ctn), 0))} ctn${b.direct ? ' · ' + t('direct dispatch') : ''}${(b.items || []).some(it => !(it.slot >= 0)) ? ` · <span class="neg">${t('column not set')}</span>` : ''}${b.direct ? '' : (() => { const g = godownCtn(b), bc = (b.items || []).reduce((x, it) => x + C.num(it.ctn), 0); return g === null ? ` · <span class="neg">${t('godown has not entered it')}</span> <button class="btn sm" data-addst="${esc(b.id)}">+ ${t('Add to godown stock')}</button>` : Math.abs(g - bc) < 0.05 ? ` · <span class="pos">${t('godown ✓ {n} ctn', { n: fmt(g, g % 1 ? 2 : 0) })}</span>` : ` · <span class="neg">${t('godown counted {n} ctn (difference {d})', { n: fmt(g, g % 1 ? 2 : 0), d: fmt(g - bc, 2) })}</span>`; })()}</small></div><div class="amt">${money(C.num(b.total))}</div></div>`).join('') || `<p class="empty">${t('No purchase this month')}</p>`}</div></div>
      <p class="tiny">${t('Each bill is matched with the godown keeper\'s "Stock in" entry by bill number (or same date + company) — a difference means the cartons counted in the godown do not match the bill.')}</p>`;
    $$('#pb [data-id]').forEach(r => r.onclick = () => editPurchase(list.find(b => b.id === r.dataset.id), master, true));
    $$('#pb [data-addst]').forEach(btn => btn.onclick = async ev => {
      ev.stopPropagation();
      const b = list.find(x => x.id === btn.dataset.addst); if (!b) return;
      const prods = await loadProducts(); if (!prods.length) return toast(t('The admin has not added the product list yet.'));
      const inv = { supplier: b.supplier, billNo: b.billNo, date: b.date, items: (b.items || []).filter(it => C.num(it.ctn) > 0).map(it => ({ desc: it.desc, ctn: it.ctn, unit: it.unit || 'ctn' })) };
      autoAddStock(inv, prods, { after: () => { if (S.view === 'purchase') go('purchase', { ym }); } });
    });
  };
  /** A PDF that has no readable text (a photo scanned to PDF) or an unknown layout → offer the manual bill */
  function noTextPdf(fileName, ym, master, why) {
    sheet(`<h3>${t('This PDF cannot be read')}</h3>
      <p class="muted">${why ? esc(fileName + ': ' + why) : t('{file} has no text inside — it is a photo saved as PDF. Scanner apps make a picture, not a computer PDF, so the app cannot read the numbers.', { file: esc(fileName) })}</p>
      <p>${t('Fill it as a manual bill — the product list of that supplier comes pre-filled, you only type cartons.')}</p>
      <div class="acts"><button class="btn" data-close>${t('Close')}</button><button class="btn primary" id="nm">+ ${t('Manual bill')}</button></div>`, (el, close) => {
      $('#nm', el).onclick = () => { close(); manualPurchase(ym, master); };
    });
  }

  /** Manual purchase bill: pick a supplier → its products (from all its saved bills) come pre-filled */
  async function manualPurchase(ym, master) {
    try { await loadScript('invoice.js'); } catch (e) { /* only used for column suggestions */ }
    let tpls = [];
    try { tpls = await A.read('purchaseTemplates', {}, 'ptpl'); } catch (e) { tpls = A.cached('ptpl') || []; if (!tpls.length) toast(errMsg(e)); }
    const date = todayIso().slice(0, 7) === ym ? todayIso() : ym + '-01';
    const map = LS.get('df_pdfmap', {});
    const slotFor = it => {
      if (it.slot >= 0) return it.slot;
      const k = window.Invoice ? window.Invoice.normKey(it.desc) : '';
      if (k && k in map) return map[k];
      return window.Invoice ? window.Invoice.suggestSlot(it.desc, master, g => master.groupRates[g]).slot : -1;
    };
    const open = tpl => editPurchase({
      id: A.uid('pur'), date, supplier: tpl ? tpl.supplier : '', billNo: '', direct: false, format: 'Manual',
      taxMode: tpl ? tpl.tax : 'cgst', gstPct: 5,
      items: tpl ? tpl.items.map(it => ({ desc: it.desc, hsn: it.hsn || '', unit: it.unit || '', rate: it.rate || '', gst: it.gst ?? '', ctn: '', amount: '', slot: slotFor(it) }))
        : [{ desc: '', ctn: '', rate: '', amount: '', slot: -1 }],
      taxable: '', cgst: '', sgst: '', igst: '', roundOff: '', total: ''
    }, master, false, { auto: true });
    sheet(`<h3>${t('Manual purchase bill')}</h3><p class="muted">${t('Pick the supplier. Its product list from earlier bills comes pre-filled — you only type cartons.')}</p>
      <div class="list">${tpls.map((x, i) => `<div class="row" data-i="${i}"><div class="main"><b>${esc(x.supplier)}</b><small>${t('{n} products · last bill {no} ({date})', { n: x.items.length, no: esc(x.lastBillNo || '—'), date: esc(x.lastDate || '') })}</small></div><span class="tiny">›</span></div>`).join('')}
      <div class="row" data-i="-1"><div class="main"><b>${t('Other supplier (blank bill)')}</b><small>${t('Type every line yourself')}</small></div><span class="tiny">›</span></div></div>
      ${tpls.length ? '' : `<p class="tiny">${t('No saved bills yet. Upload one PDF of each supplier once — after that its list comes here.')}</p>`}
      <div class="acts"><button class="btn" data-close>${t('Close')}</button></div>`, (el, close) => {
      $$('.row[data-i]', el).forEach(r => r.onclick = () => { close(); const i = +r.dataset.i; open(i >= 0 ? tpls[i] : null); });
    });
  }

  function editPurchase(b, master, existing, opt) {
    b = JSON.parse(JSON.stringify(b));
    opt = opt || {};
    let auto = !!opt.auto;
    if (!b.taxMode) b.taxMode = C.num(b.igst) > 0 ? 'igst' : C.num(b.cgst) > 0 ? 'cgst' : 'cgst';
    if (!b.gstPct) b.gstPct = 5;
    const manual = b.format === 'Manual';
    const opts = slot => `<option value="-1">${t('— not in register —')}</option>` + master.slots.map((s, i) => s.label ? `<option value="${i}" ${i === slot ? 'selected' : ''}>${C.colL(C.SLOT_SM_START + i)} · ${esc(s.label)} (${s.pcs})</option>` : '').join('');
    const row = (it, j) => `<tr data-j="${j}" style="${it.slot >= 0 ? '' : 'background:#FDECEA'}"><td style="min-width:240px"><input class="pd" value="${esc(it.desc)}" style="border:0"></td>
      <td><input class="pc ci" inputmode="decimal" value="${esc(it.ctn)}" style="width:64px"></td><td><input class="pr ci" inputmode="decimal" value="${esc(it.rate ?? '')}" style="width:84px"></td>
      <td><input class="pa ci" inputmode="decimal" style="width:96px" value="${esc(it.amount)}"></td><td><select class="ps" style="border:0;min-width:170px">${opts(it.slot)}</select></td>
      <td><button class="btn sm danger" data-x aria-label="${t('Remove')}">✕</button></td></tr>`;
    const items = () => b.items.map(row).join('');
    const TOT = [['taxable', 'Taxable'], ['cgst', 'CGST'], ['sgst', 'SGST'], ['igst', 'IGST'], ['roundOff', 'Round off'], ['total', 'Bill total']];
    sheet(`<h3>${existing ? t('Purchase bill') : manual ? t('Manual purchase bill') : t('New purchase bill')}</h3>${(b.warnings || []).map(w => `<p class="banner">${esc(tErr(w))}</p>`).join('')}
      <div class="grid3"><label class="f">${t('Date')}<input type="date" id="pdt" value="${esc(b.date)}"></label><label class="f">${t('Supplier')}<input id="psup" value="${esc(b.supplier)}"></label><label class="f">${t('Bill no')}<input id="pno" value="${esc(b.billNo)}"></label></div>
      <label class="f" style="flex-direction:row;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="pdir" style="width:auto" ${b.direct ? 'checked' : ''}> ${t('Direct dispatch (goods went straight to the party — not in godown stock)')}</label>
      ${manual ? `<p class="tiny" style="margin:0 0 6px">${t('Type cartons from the paper bill. Amount = cartons × rate (fix the rate if it changed). Empty lines are skipped on save.')}</p>` : ''}
      <input id="pq" placeholder="${t('Search product')}" autocomplete="off" style="margin-bottom:6px">
      <div class="tw" style="max-height:46vh"><table class="g"><thead><tr><th style="text-align:left">${t('Product')}</th><th>Ctn</th><th>${t('Rate')}</th><th>${t('Amount')}</th><th>${t('Register column')}</th><th></th></tr></thead><tbody id="pit">${items()}</tbody></table></div>
      <button class="btn sm" id="padd" style="margin-top:6px">+ ${t('Line')}</button>
      <div class="bar" style="margin-top:10px;gap:10px;flex-wrap:wrap"><label class="f" style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" id="pauto" style="width:auto" ${auto ? 'checked' : ''}> ${t('Calculate totals automatically')}</label>
        <select id="ptax" style="width:auto"><option value="cgst" ${b.taxMode === 'cgst' ? 'selected' : ''}>CGST + SGST</option><option value="igst" ${b.taxMode === 'igst' ? 'selected' : ''}>IGST</option><option value="none" ${b.taxMode === 'none' ? 'selected' : ''}>${t('No GST')}</option></select>
        <label class="f" style="flex-direction:row;align-items:center;gap:6px">GST %<input id="ppct" inputmode="decimal" value="${esc(b.gstPct)}" style="width:64px"></label></div>
      <div class="grid3" style="margin-top:10px">${TOT.map(([k, l]) => `<label class="f">${t(l)}<input data-t="${k}" inputmode="decimal" value="${esc(b[k] ?? '')}"></label>`).join('')}</div>
      <p class="tiny" id="pchk"></p>
      <div class="acts">${existing ? `<button class="btn danger" id="pdel">${t('Delete')}</button>` : ''}<button class="btn" data-close>${t('Cancel')}</button><button class="btn primary" id="psave">${t('Save')}</button></div>`, (el, close) => {
      const setTot = (k, v) => { b[k] = v; const inp = $(`[data-t="${k}"]`, el); if (inp && document.activeElement !== inp) inp.value = v; };
      const recalc = () => {
        if (!auto) return;
        const taxable = r2(b.items.reduce((a, it) => a + C.num(it.amount), 0)), pct = C.num(b.gstPct);
        const half = b.taxMode === 'cgst' ? r2(taxable * pct / 200) : 0, ig = b.taxMode === 'igst' ? r2(taxable * pct / 100) : 0;
        const raw = r2(taxable + 2 * half + ig), total = Math.round(raw);
        setTot('taxable', taxable ? String(taxable) : ''); setTot('cgst', half ? String(half) : ''); setTot('sgst', half ? String(half) : ''); setTot('igst', ig ? String(ig) : '');
        setTot('roundOff', taxable ? String(r2(total - raw)) : ''); setTot('total', taxable ? String(total) : '');
      };
      const chk = () => {
        recalc();
        const filled = b.items.filter(it => C.num(it.ctn) || C.num(it.amount));
        const sum = r2(filled.reduce((a, it) => a + C.num(it.amount), 0)), c = filled.reduce((a, it) => a + C.num(it.ctn), 0);
        const parts = r2(C.num(b.taxable) + C.num(b.cgst) + C.num(b.sgst) + C.num(b.igst) + C.num(b.roundOff));
        $('#pchk', el).textContent = `${t('{n} lines', { n: filled.length })} · ${fmt(c)} ctn · ₹${fmt(sum, 2)} ` +
          (Math.abs(sum - C.num(b.taxable)) < 1 ? t('✓ matches taxable') : '· ' + t('taxable') + ' ₹' + fmt(C.num(b.taxable), 2)) +
          (C.num(b.total) ? (Math.abs(parts - C.num(b.total)) < 1 ? ' · ' + t('✓ total adds up') : ' · ' + t('total does not add up (₹{v})', { v: fmt(parts, 2) })) : '') +
          (manual ? ' · ' + t('Match the total with the paper bill.') : '');
      };
      const bindRow = tr => {
        const j = +tr.dataset.j, it = b.items[j];
        const amt = () => { if (C.num(it.rate) && it.ctn !== '') { it.amount = String(r2(C.num(it.ctn) * C.num(it.rate))); $('.pa', tr).value = it.amount; } else if (it.ctn === '' && manual) { it.amount = ''; $('.pa', tr).value = ''; } };
        $('.pd', tr).oninput = e => it.desc = e.target.value;
        $('.pc', tr).oninput = e => { it.ctn = e.target.value.trim(); amt(); chk(); };
        $('.pr', tr).oninput = e => { it.rate = e.target.value.trim(); amt(); chk(); };
        $('.pa', tr).oninput = e => { it.amount = e.target.value.trim(); chk(); };
        $('.ps', tr).onchange = e => { it.slot = +e.target.value; tr.style.background = it.slot >= 0 ? '' : '#FDECEA'; };
        $('[data-x]', tr).onclick = () => { b.items.splice(j, 1); redraw(); };
      };
      const filter = () => { const q = $('#pq', el).value.trim().toLowerCase(); $$('#pit tr', el).forEach(tr => { tr.style.display = !q || (b.items[+tr.dataset.j].desc || '').toLowerCase().includes(q) ? '' : 'none'; }); };
      const redraw = () => { $('#pit', el).innerHTML = items(); $$('#pit tr', el).forEach(bindRow); filter(); chk(); };
      $$('#pit tr', el).forEach(bindRow); chk();
      $('#pq', el).oninput = filter;
      $$('[data-t]', el).forEach(inp => inp.oninput = () => { b[inp.dataset.t] = inp.value.trim(); if (auto) { auto = false; $('#pauto', el).checked = false; } chk(); });
      $('#pauto', el).onchange = e => { auto = e.target.checked; chk(); };
      $('#ptax', el).onchange = e => { b.taxMode = e.target.value; if (!auto) { auto = true; $('#pauto', el).checked = true; } chk(); };
      $('#ppct', el).oninput = e => { b.gstPct = C.num(e.target.value); chk(); };
      $('#padd', el).onclick = () => { b.items.push({ desc: '', ctn: '', rate: '', amount: '', slot: -1 }); $('#pq', el).value = ''; redraw(); const last = $$('#pit tr', el).pop(); if (last) $('.pd', last).focus(); };
      $('#psave', el).onclick = async () => {
        b.date = $('#pdt', el).value; b.supplier = $('#psup', el).value.trim(); b.billNo = $('#pno', el).value.trim(); b.direct = $('#pdir', el).checked;
        if (!b.date) return toast(t('Enter the date'));
        if (!b.supplier) return toast(t('Enter the supplier'));
        const out = Object.assign({}, b, { items: b.items.filter(it => C.num(it.ctn) || C.num(it.amount)) });
        if (!out.items.length) return toast(t('Fill at least one line'));
        const map = LS.get('df_pdfmap', {}); out.items.forEach(it => { const k = window.Invoice ? window.Invoice.normKey(it.desc) : ''; if (k && it.slot >= 0) map[k] = it.slot; }); LS.set('df_pdfmap', map);
        const btn = $('#psave', el); btn.disabled = true;
        try {
          await A.call('savePurchase', { purchase: out }); close(); toast(t('Purchase saved')); S.months = {};
          const ymOut = out.date.slice(0, 7);
          go('purchase', { ym: ymOut });
          if (!existing && !out.direct) {
            const prods = await loadProducts();
            if (prods.length) autoAddStock({ supplier: out.supplier, billNo: out.billNo, date: out.date, items: out.items.filter(it => C.num(it.ctn) > 0).map(it => ({ desc: it.desc, ctn: it.ctn, unit: it.unit || 'ctn' })) }, prods, { quietDup: true, after: () => { if (S.view === 'purchase') go('purchase', { ym: ymOut }); } });
          }
        }
        catch (e) { toast(errMsg(e), 4000); btn.disabled = false; }
      };
      const del = $('#pdel', el); if (del) del.onclick = () => confirmBox(t('Delete this bill?'), esc(b.supplier + ' ' + b.billNo), t('Delete'), async () => { try { await A.call('deletePurchase', { id: b.id }); close(); go('purchase', { ym: b.date.slice(0, 7) }); } catch (e) { toast(errMsg(e)); } }, true);
    });
  }

  /* ---- settings: products, export, users ---- */
  BOSS.settings = async function () {
    const v = $('#view'), tok = navTok;
    const ym = S.opts.ym || S.date.slice(0, 7);
    const mb = monthBar('st', ym, n => go('settings', { ym: n }));
    v.innerHTML = `<div class="view"><h2>${t('Settings')}</h2>
      <div class="card"><h3>${t('Language')} <span class="sp"></span>${langSelect('slang')}</h3><p class="tiny" style="margin:-4px 0 0">${t('Each phone remembers its own language.')}</p></div>
      <div class="card"><h3>${t('Excel for the CA')}</h3><p class="muted" style="margin-top:-4px">${t('Same format as the old DIAMOND register: LOADING, one sheet per salesman, CREDITS, DAILY CASH, PURCHASE.')}</p>${mb.html}<button class="btn yellow" id="exp">${t('Export {month} Excel', { month: monthName(ym) })}</button></div>
      <div class="card" id="usersCard"></div>
      <div class="card" id="prodCard"><p class="tiny">${t('Loading…')}</p></div>
      <div class="card" id="storeCard"><h3>${t('Storage (Google Sheet)')} <span class="sp"></span><button class="btn sm" id="stchk">${t('Check')}</button></h3><p class="tiny" style="margin:-4px 0 0">${t('A Google Sheet holds 1 crore cells. Check once a month.')}</p><div id="stbox"></div></div>
      <div class="card" id="invCard"><p class="tiny">${t('Loading…')}</p></div>
      <div class="card"><h3>${t('Products & rates')} · ${monthName(ym)} <span class="sp"></span><button class="btn sm primary" id="msave">${t('Save rates')}</button></h3><p class="tiny" style="margin-top:-4px">${t('These rates are for this month. A new month copies the previous month.')}</p><div id="mbox"><p class="tiny">${t('Loading…')}</p></div></div></div>`;
    mb.bind();
    $('#slang').onchange = e => { I.setLang(e.target.value); renderShell(); route(); };
    $('#exp').onclick = () => exportExcel(ym);
    $('#stchk').onclick = async () => {
      const box = $('#stbox'), btn = $('#stchk'); btn.disabled = true; box.innerHTML = `<p class="tiny">${t('Checking and tidying the sheet…')}</p>`;
      try {
        const u = await A.call('usage', {}, 90000);
        if (!$('#stbox')) return;
        const col = u.pct >= 70 ? 'var(--red)' : u.pct >= 50 ? '#C98A00' : 'var(--green2)';
        box.innerHTML = `<div style="height:14px;border-radius:7px;background:var(--rule2);overflow:hidden;margin:10px 0 6px"><div style="height:100%;width:${Math.min(u.pct, 100)}%;background:${col}"></div></div>
          <div class="kv"><span>${t('Used')}</span><b>${fmt(u.pct, 1)}% · ${fmt(u.cells)} / ${fmt(u.limit)}</b></div>
          ${u.sheets.map(x => `<div class="kv"><span class="tiny">${esc(x.name)} · ${fmt(x.used)} ${t('rows')}</span><span class="tiny">${fmt(x.cells)}</span></div>`).join('')}
          <p class="tiny">${u.pct >= 70 ? '<b class="neg">' + t('Time to archive: keep a copy of this year and start the next year fresh (balances, shop dues and godown stock are carried forward). Ask for the archive step.') + '</b>' : t('Plenty of space. Activity log older than {d} days is cleared automatically.', { d: u.logDays })}</p>`;
      } catch (e) { box.innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; }
      finally { const b2 = $('#stchk'); if (b2) b2.disabled = false; }
    };
    if (S.user.role === 'admin') usersCard(); else $('#usersCard').remove();
    const m = await bossMonth(ym, true);
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const master = JSON.parse(JSON.stringify((m.master && m.master.master) || S.master || C.defaultMaster()));
    productsCard(master).catch(e => { const b = $('#prodCard'); if (b) b.innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; });
    invSetupCard(master, ym).catch(e => { const b = $('#invCard'); if (b) b.innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; });
    const gopt = g => [['IND', t('Own rate')], ...C.GROUPS.map(x => [x.id, t('{name} group', { name: x.name })])].map(([id, n]) => `<option value="${id}" ${id === g ? 'selected' : ''}>${n}</option>`).join('');
    $('#mbox').innerHTML = `<div class="grid3" style="margin-bottom:10px">${C.GROUPS.map(g => `<label class="f">${t('{name} group ₹/pc', { name: g.name })}<input data-gr="${g.id}" inputmode="decimal" value="${master.groupRates[g.id]}"></label>`).join('')}<label class="f">${t('20/- deduction ₹')}<input id="r20" inputmode="decimal" value="${master.rate20}"></label></div>
      <div class="tw" style="max-height:60vh"><table class="g"><thead><tr><th>Col</th><th style="text-align:left">${t('Label')}</th><th>${t('Pcs/ctn')}</th><th>${t('Group')}</th><th>${t('Rate ₹/pc')}</th><th class="n">₹/ctn</th></tr></thead><tbody>
      ${master.slots.map((s, i) => `<tr data-i="${i}"><td class="tiny">${C.colL(C.SLOT_SM_START + i)}</td><td style="padding:2px"><input data-f="label" value="${esc(s.label)}" style="min-width:110px;padding:6px"></td><td style="padding:2px"><input data-f="pcs" inputmode="decimal" value="${s.pcs}" style="width:70px;padding:6px"></td><td style="padding:2px"><select data-f="group" style="padding:6px">${gopt(s.group)}</select></td><td style="padding:2px"><input data-f="rate" inputmode="decimal" value="${s.group === 'IND' ? s.rate : ''}" ${s.group === 'IND' ? '' : 'disabled'} style="width:80px;padding:6px"></td><td class="n" data-c>${fmt(s.pcs * (s.group === 'IND' ? s.rate : master.groupRates[s.group]), 2)}</td></tr>`).join('')}</tbody></table></div>`;
    $$('#mbox tr[data-i]').forEach(tr => { const i = +tr.dataset.i; $$('[data-f]', tr).forEach(inp => inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', () => {
      const s = master.slots[i], f = inp.dataset.f;
      if (f === 'label') s.label = inp.value.trim(); else if (f === 'pcs') s.pcs = +inp.value || 0; else if (f === 'rate') s.rate = +inp.value || 0;
      else if (f === 'group') { s.group = inp.value; const ri = $('[data-f=rate]', tr); ri.disabled = s.group !== 'IND'; ri.value = s.group === 'IND' ? s.rate : ''; }
      $('[data-c]', tr).textContent = fmt(s.pcs * (s.group === 'IND' ? s.rate : master.groupRates[s.group]), 2);
    })); });
    $$('[data-gr]').forEach(inp => inp.oninput = () => master.groupRates[inp.dataset.gr] = +inp.value || 0);
    $('#r20').oninput = e => master.rate20 = +e.target.value || 0;
    $('#msave').onclick = async () => { try { await A.call('saveMaster', { ym, master }); if (ym === S.ym) S.master = master; S.months = {}; toast(t('Rates saved')); } catch (e) { toast(errMsg(e)); } };
  };
  async function usersCard() {
    const box = $('#usersCard');
    box.innerHTML = `<h3>${t('Users')} <span class="sp"></span><button class="btn sm primary" id="uadd">+ ${t('User')}</button></h3><div class="list" id="ul"><p class="tiny">${t('Loading…')}</p></div>`;
    let users = [];
    try { users = await A.call('users', {}); } catch (e) { if (!$('#ul')) return; $('#ul').innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; return; }
    if (!$('#ul')) return;                       // left Settings meanwhile
    $('#ul').innerHTML = users.map(u => `<div class="row" data-id="${esc(u.id)}"><div class="main"><b>${esc(u.name)}</b><small>${esc(roleTxt(u.role))}${u.phone ? ' · ' + esc(u.phone) : ''}${u.active ? '' : ` · <span class="neg">${t('inactive')}</span>`}</small></div><span class="tiny">${t('Edit')} ›</span></div>`).join('');
    $$('#ul .row').forEach(r => r.onclick = () => userForm(users.find(u => u.id === r.dataset.id)));
    $('#uadd').onclick = () => userForm({ role: 'salesman', active: true, order: users.reduce((m, x) => Math.max(m, +x.order || 0), 0) + 1 });
  }
  function userForm(u) {
    sheet(`<h3>${u.id ? t('Edit user') : t('New user')}</h3><div class="grid2"><label class="f">${t('Name')}<input id="un" value="${esc(u.name || '')}"></label><label class="f">${t('Role')}<select id="ur">${['salesman', 'godown', 'manager', 'admin'].map(r => `<option value="${r}" ${r === u.role ? 'selected' : ''}>${roleTxt(r)}</option>`).join('')}</select></label>
      <label class="f">${t('Mobile')}<input id="up" inputmode="tel" value="${esc(u.phone || '')}"></label><label class="f">${t('Salesman no. (used in bill no.)')}<input id="uo" inputmode="numeric" value="${esc(u.order ?? '')}"></label>
      <label class="f">${u.id ? t('New PIN (blank = same)') : t('PIN (4–6 digits)')}<input id="upin" inputmode="numeric" maxlength="6"></label><label class="f" style="flex-direction:row;align-items:center;gap:8px;margin-top:22px"><input type="checkbox" id="ua" style="width:auto" ${u.active !== false ? 'checked' : ''}> ${t('Active')}</label></div>
      <p class="tiny">${t('Manager: can see, edit and approve everything except users. Salesman: only own work.')} ${t('Godown: loading, evening return / damage and stock — no money.')}</p><p class="err" id="uerr"></p>
      <div class="acts"><button class="btn" data-close>${t('Cancel')}</button><button class="btn primary" id="us">${t('Save')}</button></div>`, (el, close) => {
      $('#us', el).onclick = async () => {
        const x = { id: u.id, name: $('#un', el).value.trim(), role: $('#ur', el).value, phone: $('#up', el).value.trim(), order: +$('#uo', el).value || 0, active: $('#ua', el).checked };
        const pin = $('#upin', el).value.trim(); if (pin) x.pin = pin;
        if (!u.id && !pin) return $('#uerr', el).textContent = t('Give a PIN for the new user');
        if (x.role === 'salesman' && !(x.order >= 1 && x.order <= 99)) return $('#uerr', el).textContent = t('Salesman no. must be 1 to 99');
        try {
          const saved = await A.call('saveUser', { user: x });
          if (saved && saved.role && saved.role !== x.role) { $('#uerr', el).textContent = t('Saved as {got}, not {want} — the server code (Code.gs) is old. Deploy the new version, then edit this user again.', { got: roleTxt(saved.role), want: roleTxt(x.role) }); usersCard(); return; }
          close(); toast(t('Saved')); usersCard(); const b = await A.read('boot', { ym: S.ym }, 'boot', { fresh: true }); S.salesmen = b.salesmen; } catch (e) { $('#uerr', el).textContent = errMsg(e); }
      };
    });
  }
  async function exportExcel(ym) {
    const btn = $('#exp'); btn.disabled = true; btn.textContent = t('Building…');
    try {
      await loadScript('lib/exceljs.min.js');
      const chain = await fetchChain(ym, '');
      chain[0].purchases = await A.read('purchases', { ym }, 'purch_' + ym);
      S.salesmen = chain[0].salesmen || S.salesmen;
      const st = buildState(chain);
      const { wb, fileName } = C.buildWorkbook(window.ExcelJS, st, ym, { todayIso: todayIso() });
      addGodownSheet(wb, chain[0]);
      const buf = await wb.xlsx.writeBuffer();
      download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName);
      toast(t('Downloaded: {file}', { file: fileName }));
    } catch (e) { console.error(e); toast(t('Export failed: {err}', { err: errMsg(e) }), 4000); }
    finally { btn.disabled = false; btn.textContent = t('Export {month} Excel', { month: monthName(ym) }); }
  }

  /* ============================================================
     GODOWN KEEPER — stock in, flavour-wise loading, evening entry
     (return / damage / cash / cheque / GPay / expense / claims), stock.
     Admin / manager use the same screens.
     ============================================================ */
  const GODOWN = {};
  const DMG_CATS = [{ cat: '5', label: '₹5' }, { cat: '10', label: '₹10' }, { cat: '20', label: '₹20' }, { cat: '50', label: '₹50' }, { cat: 'x1', label: '' }, { cat: 'x2', label: '' }];
  const pcsOf = (pr, q) => (q ? C.num(q.c) * (+pr.pkg || 0) + C.num(q.p) : 0);
  const ctnTxt = (pcs, pkg) => { if (!pkg) return fmt(pcs) + ' pcs'; const neg = pcs < 0, a = Math.abs(pcs), c = Math.floor(a / pkg), p = Math.round(a - c * pkg); return (neg ? '−' : '') + (c ? c + ' ctn' : '') + (c && p ? ' + ' : '') + (p || !c ? p + ' pcs' : ''); };
  const skuCtn = (sku, byId) => Object.keys(sku || {}).reduce((a, id) => { const pr = byId[id]; return a + (pr && pr.pkg ? pcsOf(pr, sku[id]) / pr.pkg : 0); }, 0);
  const clone = o => JSON.parse(JSON.stringify(o || {}));

  async function loadProducts(force) {
    if (S.products && S.products.length && !force) return S.products;   // an empty list is asked again (admin may have just added it)
    try { S.products = await A.read('products', {}, 'products'); } catch (e) { S.products = A.cached('products') || []; }
    S.prodById = {}; S.products.forEach(p => { S.prodById[p.id] = p; });
    return S.products;
  }
  async function loadStock() { try { return await A.read('stock', {}, 'stock'); } catch (e) { return A.cached('stock') || []; } }
  function godownFor(m, date, sid) {
    const ops = qOps('saveGodown', p => p.date === date && p.sid === sid);
    if (ops.length) { const p = ops[ops.length - 1].payload; return Object.assign({ v: 2, pending: true }, clone(p), { money: p.money ? Object.assign({ gpayList: p.money.gpay }, clone(p.money)) : null }); }
    return (m.godown || []).find(g => g.date === date && g.sid === sid) || null;
  }
  function loadingFor(m, date, sid) {
    const ops = qOps('saveLoading', p => p.date === date && p.sid === sid);
    if (ops.length) { const p = ops[ops.length - 1].payload; return p.sku ? { sku: p.sku, pending: true } : { c: p.c || [], loose: p.loose || {}, pending: true }; }
    return ((m.loading || []).find(r => r.date === date && r.sid === sid) || {}).data || null;
  }
  const oldCtn = L => (L && !L.sku ? (L.c || []).reduce((a, x) => a + C.num(x), 0) : 0);
  function smPicker(sms, sid, sub) { return `<div class="smpick" id="smp">${sms.map(x => { const s = sub(x.id); return `<button data-sid="${esc(x.id)}" class="${x.id === sid ? 'on' : ''} ${s.done ? 'done' : ''}">${esc(x.name)}<small>${esc(s.txt)}</small></button>`; }).join('')}</div>`; }
  function noProducts(box) {
    box.innerHTML = `<div class="banner">${isBoss() ? t('Add the flavour list first: Settings → Products → Import Excel.') : t('The admin has not added the product list yet.')}</div>`;
  }

  const aliasKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 120);
  const SYN = { bhujia: 'bhujiya', khatta: 'khata', mixture: 'mix', mogar: 'dal', ring: 'rings', wheel: 'wheels', pipes: 'pipe', simply: 'classic', noodle: 'noodles', tikha: 'teekha', bikaneri: 'bikanery' };
  const DROP = new Set(['yd', 'ys', 'ydru', 'av', 'namkeen', 'potato', 'with', 'tool', 'pkt', 'pk', 'pack', 'pcs', 'gm', 'rs', 'crispies', 'tr', 'and', 'rainbow', 'bubble', 'water', 'toys', 'toy', 'sour', 'pl', 'rlw', 'cr']);
  function nameInfo(s) {
    const low = String(s || '').toLowerCase();
    const mm = low.match(/\brs\.?\s*(\d+)|rs(\d+)|\br\s?(\d+)\b/);
    const mrp = mm ? +(mm[1] || mm[2] || mm[3]) : 0;
    const pk = low.match(/(\d+)\s*(?:pkt|pk|pcs|pack)/), g = low.match(/(\d+(?:\.\d+)?)\s*g(?:m|ms|ram)?(?![a-z])/);
    const words = low.replace(/(\d+)/g, ' $1 ').split(/[^a-z0-9]+/).filter(w => w && !/^\d/.test(w)).map(w => SYN[w] || w).filter(w => w.length > 1 && !DROP.has(w));
    return { mrp, pkg: pk ? +pk[1] : 0, gm: g ? +g[1] : 0, words: new Set(words) };
  }
  function matchProduct(desc, prods) {
    const key = aliasKey(desc);
    const al = prods.find(p => (p.aliases || []).includes(key));
    if (al) return { pid: al.id, status: 'saved' };
    const a = nameInfo(desc);
    const sc = prods.filter(p => p.active !== false).map(p => {
      const b = nameInfo(p.name); b.mrp = +p.mrp || b.mrp; b.pkg = +p.pkg || b.pkg; b.gm = +p.gm || b.gm;
      if (a.mrp && b.mrp && a.mrp !== b.mrp) return { p, s: -1, w: 0 };
      const inter = [...a.words].filter(w => b.words.has(w)).length;
      const w = a.words.size + b.words.size ? 2 * inter / (a.words.size + b.words.size) : 0;   // name words in common
      const pkgOff = a.pkg && b.pkg && a.pkg !== b.pkg;
      let s = w + (a.pkg && b.pkg ? (pkgOff ? -0.25 : 0.25) : 0) + (a.gm && b.gm && Math.abs(a.gm - b.gm) <= 1 ? 0.2 : 0);
      return { p, s, w, pkgOff };
    }).sort((x, y) => y.s - x.s);
    const best = sc[0], second = sc[1] || { s: -1 };
    if (!best || best.s < 0.35) return { pid: '', status: 'none' };
    // sure only when most name words agree, the carton size does not contradict and nothing else is close
    return { pid: best.p.id, status: best.w >= 0.8 && !best.pkgOff && best.s - second.s >= 0.08 ? 'auto' : 'check', score: best.s };
  }

  /** Is this company bill already in godown Stock in? (server list, read fresh when online, plus entries still waiting to sync) */
  const billKey = b => String(b || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const coWord = c => String(c || '').toUpperCase().replace(/[^A-Z]/g, ' ').trim().split(/\s+/)[0] || '';
  async function findStockInBill(billNo, company, exceptId) {
    const k = billKey(billNo); if (!k) return null;
    let list = A.cached('stockin_all') || [];
    try { list = await A.read('stockIns', {}, 'stockin_all', { fresh: true }); } catch (e) { }
    const all = list.concat(qOps('saveStockIn').map(o => Object.assign({ pending: true }, o.payload.stockIn)));
    return all.find(x => x.id !== exceptId && x.kind !== 'opening' && billKey(x.billNo) === k && (!company || !x.company || coWord(x.company) === coWord(company))) || null;
  }
  function billDoneSheet(billNo, hit) {
    sheet(`<h3>${t('This bill is already processed')}</h3>
      <p class="banner red">${t('Bill {no} ({co}) was entered on {date} and its stock is already added to the godown.', { no: esc(billNo), co: esc(hit.company || ''), date: esc(hit.date || '') })}${hit.pending ? ' (' + t('waiting to sync') + ')' : ''}</p>
      <p class="muted">${t('Saving it again would count the same stock twice. To correct it, open that entry in Stock in and change it.')}</p>
      <div class="acts"><button class="btn primary" data-close>${t('OK')}</button></div>`);
  }
  /** company invoice PDF → fill the Stock-in form (godown keeper or admin) */
  async function pdfToStockIn(file, prods, onFill, opts) {
    try { await loadScript('lib/pdf.min.js'); await loadScript('invoice.js'); window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js'; }
    catch (err) { return toast(t('PDF reader did not load — check the internet')); }
    let inv;
    try {
      const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      const pages = []; for (let i = 1; i <= doc.numPages; i++) { const tc = await (await doc.getPage(i)).getTextContent(); pages.push(tc.items.map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5] }))); }
      if (pages.reduce((a, pg) => a + pg.map(i => i.str).join('').replace(/\s/g, '').length, 0) < 40) return sheet(`<h3>${t('This PDF cannot be read')}</h3><p class="muted">${t('{file} has no text inside — it is a photo saved as PDF. Scanner apps make a picture, not a computer PDF, so the app cannot read the numbers.', { file: esc(file.name) })}</p><p>${t('Fill the cartons by hand below.')}</p><div class="acts"><button class="btn primary" data-close>${t('OK')}</button></div>`);
      inv = window.Invoice.parseInvoice(pages);
    } catch (err) { return sheet(`<h3>${t('This PDF cannot be read')}</h3><p class="muted">${esc(file.name + ': ' + errMsg(err))}</p><p>${t('Fill the cartons by hand below.')}</p><div class="acts"><button class="btn primary" data-close>${t('OK')}</button></div>`); }
    return stockMapSheet(inv, prods, onFill, opts);
  }
  const coShort = c => String(c || '').replace(/\s+(PVT\.?\s*)?(LTD\.?|LIMITED)$/i, '').replace(/\b\w+/g, w => w[0] + w.slice(1).toLowerCase());
  /** a company bill goes straight into godown stock; only lines whose product the app does not know yet are asked */
  function autoAddStock(inv, prods, opts) {
    opts = opts || {};
    return stockMapSheet(inv, prods, (inv2, use, skipped) => {
      if (!use.length) { toast(t('Nothing added — no line had a product')); return; }
      const sku = {}; use.forEach(l => { const cur = sku[l.pid] || { c: '', p: '' }; sku[l.pid] = { c: String(Math.round((C.num(cur.c) + l.qty) * 100) / 100), p: '' }; });
      const company = coShort(inv.supplier) || t('Company');
      const date = inv.date && /^\d{4}-\d{2}-\d{2}$/.test(inv.date) ? inv.date : todayIso();
      A.write('saveStockIn', { stockIn: { id: A.uid('in'), date, kind: 'purchase', company, billNo: inv.billNo || '', sku } }, `${t('Stock in')} ${company} ${date}`);
      const ctn = use.reduce((a, l) => a + l.qty, 0);
      toast(t('Added to godown stock: {c} ctn, {n} lines{s}', { c: fmt(ctn, ctn % 1 ? 2 : 0), n: use.length, s: skipped ? ' · ' + t('{k} skipped', { k: skipped }) : '' }), 5000);
      if (opts.after) A.flush().catch(() => { }).finally(opts.after);
    }, { auto: true, quietDup: opts.quietDup });
  }
  /** bill lines → pick the product for each line once (the app remembers), then hand the lines on */
  async function stockMapSheet(inv, prods, onFill, opts) {
    opts = opts || {};
    const hit = await findStockInBill(inv.billNo, inv.supplier);
    if (hit) return opts.quietDup ? toast(t('Bill {no}: its stock was already added to the godown on {date}.', { no: inv.billNo, date: hit.date }), 5000) : billDoneSheet(inv.billNo, hit);
    const act = prods.filter(p => p.active !== false);
    const all = inv.items.map(it => Object.assign({ desc: it.desc, qty: C.num(it.ctn), unit: it.unit || '' }, matchProduct(it.desc, act)));
    const sure = l => l.pid && (l.status === 'saved' || l.status === 'auto');
    const finish = () => {
      const use = all.filter(l => l.pid && l.qty > 0);
      const map = all.filter(l => l.pid && l.touched).map(l => ({ key: aliasKey(l.desc), pid: l.pid }));
      if (map.length) {
        A.write('addAliases', { map }, t('Remember PDF products'));
        map.forEach(mp => { const p = S.prodById[mp.pid]; if (p) { (S.products || []).forEach(o => { o.aliases = (o.aliases || []).filter(k => k !== mp.key); }); p.aliases = (p.aliases || []).concat(mp.key); } });
      }
      onFill(inv, use, all.filter(l => l.qty > 0).length - use.length);
    };
    if (opts.auto && all.every(l => sure(l) || !(l.qty > 0))) return finish();      // every product known: straight in, nothing to ask
    const lines = opts.auto ? all.filter(l => !sure(l) && l.qty > 0) : all;
    if (opts.auto) lines.forEach(l => { l.touched = true; });
    const optHtml = sel => `<option value="">— ${t('skip this line')} —</option>` + act.map(p => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
    const badge = st => ({ saved: `<span class="pos">✓ ${t('remembered')}</span>`, auto: `<span class="pos">✓ ${t('matched')}</span>`, check: `<span class="neg">⚠ ${t('check')}</span>`, none: `<span class="neg">✗ ${t('pick the product')}</span>` }[st] || '');
    const totC = lines.reduce((a, l) => a + l.qty, 0);
    sheet(`<h3>${esc(inv.supplier || t('Invoice'))} · ${esc(inv.billNo || '')}</h3>
      <p class="tiny" style="margin-top:-6px">${esc(inv.date || '')} · ${t('{n} lines', { n: lines.length })} · ${fmt(totC)} ctn${inv.statedCtn ? ` (${t('bill says')} ${fmt(inv.statedCtn)})` : ''}</p>
      ${opts.auto ? `<p class="banner">${t('{k} of {n} lines are new to the app. Pick their product once — the other lines are added as they are, and next time these too go in by themselves.', { k: lines.length, n: all.length })}</p>` : `<p class="tiny">${t('Lines marked ⚠ or ✗: pick the right product once — next time the app remembers it.')}</p>`}
      <div class="list" style="max-height:52vh;overflow:auto">${lines.map((l, i) => `<div class="pmap" data-i="${i}"><div class="nm"><b>${esc(l.desc)}</b><small>${fmt(l.qty)} ${esc(l.unit || 'ctn')} · <span class="bd">${badge(l.status)}</span></small></div><select>${optHtml(l.pid)}</select></div>`).join('')}</div>
      <div class="acts"><button class="btn" data-close>${t('Cancel')}</button><button class="btn primary" id="pfill">${opts.auto ? t('Add to godown stock') : t('Fill the form')}</button></div>`, (el, close) => {
      $$('.pmap', el).forEach(row => { const l = lines[+row.dataset.i]; $('select', row).onchange = ev => { l.pid = ev.target.value; l.status = l.pid ? 'saved' : 'none'; l.touched = true; $('.bd', row).innerHTML = l.pid ? `<span class="pos">✓ ${t('chosen')}</span>` : badge('none'); }; });
      $('#pfill', el).onclick = () => {
        if (!opts.auto) lines.forEach(l => { if (l.pid) l.touched = true; });
        close(); finish();
      };
    });
  }

  /** flavour-wise list with two number boxes per product (cartons + pieces). */
  function flavourList(box, o) {
    const prods = o.products.filter(p => p.active !== false);
    let q = '', only = !!o.onlyFilled;
    const has = id => o.qty[id] && (C.num(o.qty[id].c) || C.num(o.qty[id].p));
    box.innerHTML = `<div class="bar" style="gap:8px;margin-bottom:6px"><input class="fq" placeholder="${t('Search product')}" autocomplete="off" style="flex:1">
        <label class="tiny" style="display:flex;gap:6px;align-items:center;white-space:nowrap"><input type="checkbox" class="fonly" style="width:auto" ${only ? 'checked' : ''}> ${esc(o.onlyLabel || t('Only filled'))}</label></div>
      <div class="fhead"><span>${t('Product')}</span><span>${esc(o.c1 || 'Ctn')}</span><span>${esc(o.c2 || 'Pcs')}</span></div><div class="flist"></div>`;
    const list = $('.flist', box);
    const draw = () => {
      const ql = q.toLowerCase();
      const vis = prods.filter(p => (!ql || (p.name + ' ' + p.category).toLowerCase().includes(ql)) && (!only || has(p.id) || (o.keep && o.keep(p.id))));
      let cat = null, h = '';
      vis.forEach(p => {
        if (p.category !== cat) { cat = p.category; h += `<div class="fcat">${esc(cat || '—')}</div>`; }
        const v = o.qty[p.id] || {};
        h += `<div class="frow ${has(p.id) ? 'has' : ''}" data-id="${esc(p.id)}"><div class="nm"><b>${esc(p.name)}</b><small>${o.info ? o.info(p) : `₹${fmt(p.mrp)} · ${p.pkg}/ctn`}</small></div>
          <input data-f="c" inputmode="decimal" value="${esc(v.c || '')}" ${o.locked ? 'disabled' : ''} aria-label="Ctn"><input data-f="p" inputmode="numeric" value="${esc(v.p || '')}" ${o.locked ? 'disabled' : ''} aria-label="Pcs"></div>`;
      });
      list.innerHTML = h || `<p class="empty">${esc(o.empty || t('No product found'))}</p>`;
      $$('.frow', list).forEach(row => { const id = row.dataset.id;
        $$('input', row).forEach(inp => inp.oninput = () => { const cur = o.qty[id] = o.qty[id] || { c: '', p: '' }; cur[inp.dataset.f] = inp.value.trim(); if (!cur.c && !cur.p) delete o.qty[id]; markExpr(inp); row.classList.toggle('has', !!has(id)); o.onChange && o.onChange(); }); });
    };
    $('.fq', box).oninput = e => { q = e.target.value.trim(); draw(); };
    $('.fonly', box).onchange = e => { only = e.target.checked; draw(); };
    draw();
    return { redraw: draw };
  }

  /* ---- 1. stock received from the company ---- */
  BOSS.stockin = GODOWN.stockin = async function () {
    const v = $('#view'), tok = navTok;
    const ym = S.opts.ym || S.date.slice(0, 7);
    if (S.opts.edit) return stockInForm(S.opts.edit, ym);
    const mb = monthBar('si', ym, n => go('stockin', { ym: n }), `<span class="sp"></span><button class="btn sm" id="sio">+ ${t('Opening stock')}</button><button class="btn sm primary" id="sin">+ ${t('Stock received')}</button>`);
    v.innerHTML = `<div class="view"><h2>${t('Stock in')}</h2>${mb.html}<div id="sib"><p class="tiny">${t('Loading…')}</p></div></div>`;
    mb.bind();
    $('#sin').onclick = () => go('stockin', { ym, edit: { kind: 'purchase' } });
    $('#sio').onclick = () => go('stockin', { ym, edit: { kind: 'opening' } });
    let list = [];
    try { list = await A.read('stockIns', { ym }, 'stockin_' + ym); } catch (e) { list = A.cached('stockin_' + ym) || []; }
    await loadProducts();
    if (tok !== navTok) return;
    const queued = qOps('saveStockIn').map(o => Object.assign(clone(o.payload.stockIn), { pending: true }));
    const map = new Map(list.map(x => [x.id, x])); queued.forEach(x => { if (String(x.date).slice(0, 7) === ym) map.set(x.id, Object.assign({}, map.get(x.id), x, { ctn: skuCtn(x.sku, S.prodById) })); });
    const rows = [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
    const tot = rows.filter(r => r.kind !== 'opening').reduce((a, r) => a + C.num(r.ctn), 0);
    $('#sib').innerHTML = `<div class="stats"><div class="stat"><span>${t('Entries')}</span><b>${rows.length}</b></div><div class="stat hl"><span>${t('Cartons received')}</span><b>${fmt(tot, tot % 1 ? 2 : 0)}</b></div></div>
      <div class="card"><div class="list">${rows.map(r => `<div class="row" data-id="${esc(r.id)}"><div class="main"><b>${esc(r.kind === 'opening' ? t('Opening stock') : r.company)}${r.billNo ? ' · ' + esc(r.billNo) : ''}</b><small>${esc(r.date)}${r.updatedBy ? ' · ' + esc(r.updatedBy) : ''}${r.pending ? ` · <span class="neg">${t('sync pending')}</span>` : ''}</small></div><div class="amt">${fmt(C.num(r.ctn), C.num(r.ctn) % 1 ? 2 : 0)} ctn</div></div>`).join('') || `<p class="empty">${t('No stock entry this month.')}</p>`}</div></div>`;
    $$('#sib [data-id]').forEach(r => r.onclick = () => go('stockin', { ym, edit: clone(map.get(r.dataset.id)) }));
  };
  async function stockInForm(x, ym) {
    const v = $('#view'), tok = navTok;
    v.innerHTML = `<div class="view"><p class="tiny">${t('Loading…')}</p></div>`;
    const prods = await loadProducts();
    let companies = [];
    try { companies = [...new Set((await A.read('stockIns', {}, 'stockin_all')).map(r => r.company).filter(c => c && c !== 'OPENING STOCK'))]; } catch (e) { companies = []; }
    if (tok !== navTok) return;
    const e = Object.assign({ id: '', date: todayIso(), kind: 'purchase', company: '', billNo: '', sku: {} }, clone(x));
    const isNew = !e.id; if (isNew) e.id = A.uid('in');
    const locked = !isNew && !isBoss() && e.date < todayIso();
    const opening = e.kind === 'opening';
    v.innerHTML = `<div class="view"><div class="bar"><button class="btn sm" id="sback">‹ ${t('Back')}</button><h2 style="margin:0">${opening ? t('Opening stock') : t('Stock received')}</h2></div>
      ${locked ? `<div class="banner">${t('Only the manager can change an older entry')}</div>` : ''}
      ${opening ? `<p class="tiny">${t('Count everything lying in the godown once, on the day you start. After that only enter what the company sends.')}</p>` : ''}
      <div class="card"><div class="grid3"><label class="f">${t('Date')}<input type="date" id="sdt" value="${esc(e.date)}" ${locked ? 'disabled' : ''}></label>
        ${opening ? '' : `<label class="f">${t('Company')}<input id="sco" list="colist" value="${esc(e.company)}" ${locked ? 'disabled' : ''} placeholder="Prataap Snacks"><datalist id="colist">${[...new Set(['Prataap Snacks', 'Quest Telecom', ...companies])].map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
        <label class="f">${t('Bill no')} <span class="tiny">(${t('optional')})</span><input id="sbn" value="${esc(e.billNo || '')}" ${locked ? 'disabled' : ''}></label>`}</div></div>
      ${locked ? '' : `<div class="card"><div class="bar" style="gap:8px"><button class="btn yellow" id="spdf">📄 ${t('Fill from invoice PDF')}</button><input type="file" id="spf" accept="application/pdf,.pdf" hidden><span class="tiny">${t('Prataap / Quest (Tally) computer PDF')}</span></div></div>`}
      <div class="card" id="sfl"></div>
      <div class="card totalbar"><div class="kv tot" style="margin-top:0;border-top:0"><span>${t('Total')}</span><b id="stot"></b></div>
        <div class="acts" style="display:flex;gap:8px;flex-wrap:wrap">${!isNew && !locked ? `<button class="btn danger" id="sdel">${t('Delete')}</button>` : ''}<button class="btn primary" id="ssave" ${locked ? 'disabled' : ''}>${t('Save')}</button></div></div></div>`;
    $('#sback').onclick = () => go('stockin', { ym });
    if (!prods.length) return noProducts($('#sfl'));
    const totDraw = () => { const c = skuCtn(e.sku, S.prodById); $('#stot').textContent = `${fmt(c, c % 1 ? 2 : 0)} ctn · ${t('{n} lines', { n: Object.keys(e.sku).length })}`; };
    const fl = flavourList($('#sfl'), { products: prods, qty: e.sku, locked, onlyFilled: !isNew, onChange: totDraw });
    const pb = $('#spdf'); if (pb) {
      pb.onclick = () => $('#spf').click();
      $('#spf').onchange = ev => { const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
        if (isNew && !opening) return pdfToStockIn(f, prods, (inv, use, skipped) => {
          const sku = {}; use.forEach(l => { const cur = sku[l.pid] || { c: '', p: '' }; sku[l.pid] = { c: String(r2(C.num(cur.c) + l.qty)), p: '' }; });
          const company = coShort(inv.supplier) || $('#sco').value.trim() || t('Company');
          const date = inv.date || $('#sdt').value || todayIso();
          if (!use.length) return toast(t('Nothing added — no line had a product'));
          A.write('saveStockIn', { stockIn: { id: e.id, date, kind: 'purchase', company, billNo: inv.billNo || '', sku } }, `${t('Stock in')} ${company} ${date}`);
          const ctn = use.reduce((a, l) => a + l.qty, 0);
          toast(t('Added to godown stock: {c} ctn, {n} lines{s}', { c: fmt(ctn, ctn % 1 ? 2 : 0), n: use.length, s: skipped ? ' · ' + t('{k} skipped', { k: skipped }) : '' }), 5000);
          go('stockin', { ym: date.slice(0, 7) });
        }, { auto: true });
        pdfToStockIn(f, prods, (inv, use, skipped) => {
        use.forEach(l => { const cur = e.sku[l.pid] || { c: '', p: '' }; e.sku[l.pid] = { c: String(r2(C.num(cur.c) + l.qty)), p: cur.p || '' }; });
        if (!opening) { if (inv.supplier) $('#sco').value = inv.supplier.replace(/\s+(PVT\.?\s*)?(LTD\.?|LIMITED)$/i, '').replace(/\b\w+/g, w => w[0] + w.slice(1).toLowerCase()); if (inv.billNo) $('#sbn').value = inv.billNo; }
        if (inv.date) $('#sdt').value = inv.date;
        const only = $('#sfl .fonly'); if (only && !only.checked) only.click(); else fl.redraw();
        totDraw(); toast(t('{n} lines filled from the PDF{s} — check and Save', { n: use.length, s: skipped ? ' · ' + t('{k} skipped', { k: skipped }) : '' }), 5000);
      }); };
    }
    totDraw();
    const ss = $('#ssave'); if (ss) ss.onclick = async () => {
      if ($$('#sfl input.bad').length) return toast(t('A number in a red box is wrong'));
      e.date = $('#sdt').value; if (!opening) { e.company = $('#sco').value.trim(); e.billNo = $('#sbn').value.trim(); }
      if (!e.date) return toast(t('Enter the date'));
      if (!opening && !e.company) return toast(t('Enter the company name'));
      if (!Object.keys(e.sku).length) return toast(t('Fill at least one line'));
      if (!opening && e.billNo) {
        ss.disabled = true;
        const hit = await findStockInBill(e.billNo, e.company, e.id);
        ss.disabled = false;
        if (hit) return billDoneSheet(e.billNo, hit);
      }
      A.write('saveStockIn', { stockIn: { id: e.id, date: e.date, kind: e.kind, company: opening ? '' : e.company, billNo: e.billNo || '', sku: e.sku } }, `${t('Stock in')} ${opening ? t('Opening stock') : e.company} ${e.date}`);
      toast(t('Saved')); go('stockin', { ym: e.date.slice(0, 7) });
    };
    const sd = $('#sdel'); if (sd) sd.onclick = () => confirmBox(t('Delete this entry?'), esc((e.company || t('Opening stock')) + ' · ' + e.date), t('Delete'), async () => {
      try { await A.call('deleteStockIn', { id: e.id }); toast(t('Deleted')); go('stockin', { ym }); } catch (err) { toast(errMsg(err)); }
    }, true);
  }

  /* ---- 2. flavour-wise loading per salesman ---- */
  BOSS.loading = GODOWN.loading = async function () {
    const v = $('#view'), tok = navTok;
    const date = S.opts.date || S.date; S.date = date;
    const ym = date.slice(0, 7);
    v.innerHTML = `<div class="view"><div class="bar"><h2 style="margin:0">${t('Loading')}</h2><span class="sp"></span><button class="btn sm" id="lp">‹</button><input type="date" id="ld" value="${date}" style="width:auto"><button class="btn sm" id="ln">›</button></div><div id="lb"><p class="tiny">${t('Loading…')}</p></div></div>`;
    $('#lp').onclick = () => go('loading', { date: addDays(date, -1) }); $('#ln').onclick = () => go('loading', { date: addDays(date, 1) });
    $('#ld').onchange = e => e.target.value && go('loading', { date: e.target.value });
    const [m, prods, stock] = await Promise.all([bossMonth(ym, true), loadProducts(), loadStock()]);
    if (tok !== navTok) return;
    const sms = S.salesmen || [];
    if (!sms.length) { $('#lb').innerHTML = `<div class="banner">${t('Add salesmen first in Settings → Users.')}</div>`; return; }
    if (!prods.length) return noProducts($('#lb'));
    const sid = S.loadSid = [S.opts.sid, S.loadSid].find(id => id && sms.some(x => x.id === id)) || sms[0].id;
    const statusOf = id => ((m.daily || []).find(d => d.date === date && d.sid === id) || {}).status;
    const locked = statusOf(sid) === 'approved' && !isBoss();
    const L = loadingFor(m, date, sid);
    const qty = clone(L && L.sku);
    const left = {}; stock.forEach(x => { left[x.pid] = x.left; });
    const sub = id => { const l = loadingFor(m, date, id); const c = l ? (l.sku ? skuCtn(l.sku, S.prodById) : oldCtn(l)) : 0; return { done: !!c, txt: c ? fmt(c, c % 1 ? 1 : 0) + ' ctn' : t('No loading') }; };
    $('#lb').innerHTML = `${smPicker(sms, sid, sub)}
      ${locked ? `<div class="banner">${t('Approved — only the manager can change it')}</div>` : ''}
      ${L && !L.sku && oldCtn(L) ? `<div class="banner">${t('This day was filled the old way (register columns, {n} ctn). Saving here replaces it with flavour-wise loading.', { n: fmt(oldCtn(L)) })}</div>` : ''}
      ${L && L.unmapped && L.unmapped.length && isBoss() ? `<div class="banner red">${t('{n} products have no register column, so their value is not in the account: {list}', { n: L.unmapped.length, list: esc(L.unmapped.slice(0, 6).join(', ')) })}</div>` : ''}
      ${!stock.some(x => x.inP) && !qOps('saveStockIn').length ? `<div class="banner">${t('No company stock is entered in the godown yet, so stock shows "—". Enter the company bill in the "Stock in" tab (Maal aaya) — a bill saved only in "Purchase bills" is not added to godown stock.')}</div>` : ''}
      <div class="card" id="lfl"></div>
      <div class="card totalbar"><div class="kv tot" style="margin-top:0;border-top:0"><span>${esc(smName(sid))}</span><b id="ltot"></b></div>
        <div class="acts" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="lcopy" ${locked ? 'disabled' : ''}>${t('Same as previous day')}</button><button class="btn" id="lsave" ${locked ? 'disabled' : ''}>${t('Save')}</button><button class="btn primary" id="lnext" ${locked ? 'disabled' : ''}>${t('Save & next salesman')}</button></div></div>`;
    $$('#smp button').forEach(b => b.onclick = () => go('loading', { date, sid: b.dataset.sid }));
    const totDraw = () => { const c = skuCtn(qty, S.prodById); $('#ltot').textContent = `${fmt(c, c % 1 ? 2 : 0)} ctn · ${t('{n} lines', { n: Object.keys(qty).length })}`; };
    const fl = flavourList($('#lfl'), { products: prods, qty, locked, onlyFilled: Object.keys(qty).length > 0, onChange: totDraw,
      info: p => `₹${fmt(p.mrp)} · ${p.pkg}/ctn · ${t('stock')} ${left[p.id] !== undefined ? ctnTxt(left[p.id], p.pkg) : '—'}` });
    totDraw();
    // godown stock this entry may use = server stock + what this salesman/day already had saved + stock-in still waiting to sync
    const avail = id => {
      const p = S.prodById[id]; if (!p) return Infinity;
      const pcsOf = q => q ? C.num(q.c) * (+p.pkg || 0) + C.num(q.p) : 0;
      const savedHere = (((m.loading || []).find(r => r.date === date && r.sid === sid) || {}).data || {}).sku || {};
      const pendingIn = qOps('saveStockIn').reduce((a, o) => a + pcsOf(((o.payload.stockIn || {}).sku || {})[id]), 0);
      return (left[id] || 0) + pcsOf(savedHere[id]) + pendingIn;
    };
    const short = () => Object.keys(qty).map(id => {
      const p = S.prodById[id]; if (!p) return null;
      const want = C.num(qty[id].c) * (+p.pkg || 0) + C.num(qty[id].p), have = avail(id);
      return want > 0 && want > have + 0.001 ? { p, want, have } : null;
    }).filter(Boolean);
    const save = async next => {
      if ($$('#lfl input.bad').length) return toast(t('A number in a red box is wrong'));
      let over = short();
      if (over.length) {                       // check once more against the server's latest stock before stopping
        try { const fresh = await A.read('stock', {}, 'stock', { fresh: true }); Object.keys(left).forEach(k => delete left[k]); fresh.forEach(x => { left[x.pid] = x.left; }); over = short(); } catch (e) { }
      }
      if (over.length) {                       // loading only from godown stock — no override
        return sheet(`<h3>${t('Not enough stock in the godown')}</h3>
          <p class="muted">${t('{n} products are loaded more than the godown has:', { n: over.length })}</p>
          <div class="list" style="max-height:40vh;overflow:auto">${over.map(x => `<div class="kv"><span>${esc(x.p.name)}</span><b class="neg">${ctnTxt(x.want, x.p.pkg)} / ${ctnTxt(Math.max(0, x.have), x.p.pkg)}</b></div>`).join('')}</div>
          <p class="tiny">${t('Loading / in godown. Maybe the company bill is not entered in Stock in yet, or a number is wrong.')}</p>
          <p class="banner red">${t('Loading is allowed only from stock in the godown. Enter the company bill first (Purchase bills or Stock in), then load.')}</p>
          <div class="acts"><button class="btn primary" data-close>${t('Go back and fix')}</button></div>`);
      }
      next = next.next;
      A.write('saveLoading', { date, sid, sku: qty }, `${t('Loading')} ${smName(sid)} ${date}`);
      toast(Object.keys(qty).length ? t('Loading saved') : t('Loading cleared'));
      const i = sms.findIndex(x => x.id === sid);
      go('loading', { date, sid: next && i < sms.length - 1 ? sms[i + 1].id : sid });
    };
    $('#lsave').onclick = () => save({ next: false }); $('#lnext').onclick = () => save({ next: true });
    $('#lcopy').onclick = async () => {
      const prev = addDays(date, -1);
      const pm = prev.slice(0, 7) === ym ? m : await bossMonth(prev.slice(0, 7), true);
      const P = loadingFor(pm, prev, sid);
      if (!P || !P.sku) return toast(t('No loading found for {date}', { date: prev }));
      Object.keys(qty).forEach(k => delete qty[k]); Object.assign(qty, clone(P.sku));
      fl.redraw(); totDraw(); toast(t('Copied — check and Save'));
    };
  };

  /* ---- 3. evening: return, damage, money ---- */
  BOSS.evening = GODOWN.evening = async function () {
    const v = $('#view'), tok = navTok;
    const date = S.opts.date || S.date; S.date = date;
    const ym = date.slice(0, 7);
    v.innerHTML = `<div class="view"><div class="bar"><h2 style="margin:0">${t('Evening')}</h2><span class="sp"></span><button class="btn sm" id="ep">‹</button><input type="date" id="ed" value="${date}" style="width:auto"><button class="btn sm" id="en">›</button></div><div id="eb"><p class="tiny">${t('Loading…')}</p></div></div>`;
    $('#ep').onclick = () => go('evening', { date: addDays(date, -1) }); $('#en').onclick = () => go('evening', { date: addDays(date, 1) });
    $('#ed').onchange = e => e.target.value && go('evening', { date: e.target.value });
    const m = await bossMonth(ym, true);
    if (tok !== navTok) return;
    const sms = S.salesmen || [];
    if (!sms.length) { $('#eb').innerHTML = `<div class="banner">${t('Add salesmen first in Settings → Users.')}</div>`; return; }
    const sid = S.eveSid = [S.opts.sid, S.eveSid].find(id => id && sms.some(x => x.id === id)) || (sms.find(x => loadingFor(m, date, x.id)) || sms[0]).id;
    const statusOf = id => ((m.daily || []).find(d => d.date === date && d.sid === id) || {}).status;
    const locked = statusOf(sid) === 'approved' && !isBoss();
    const G = godownFor(m, date, sid);
    const old = G && G.v !== 2;
    // return is entered only as one ₹ amount (an older product-wise entry opens with its value)
    let retAmt = G && G.v === 2 && G.retAmount ? String(G.retAmount) : (G && G.v === 2 && G.rtn ? String(G.rtn) : '');
    const rates = LS.get('df_dmgrate', {});
    const dmg = DMG_CATS.map(d => { const g = (G && G.v === 2 ? G.dmg || [] : []).find(x => x.cat === d.cat) || {}; return { cat: d.cat, label: d.label, name: g.name || (rates['n' + d.cat] || ''), rate: g.rate ?? (rates[d.cat] ?? ''), pcs: g.pcs || '' }; });
    const M0 = (G && G.v === 2 && G.money) || {};
    const mo = { cash: M0.cash ? String(M0.cash) : '', cheques: clone(M0.cheques || []), gpay: clone(M0.gpayList || M0.gpay || []), tempo: M0.tempo ? String(M0.tempo) : '', other: M0.other ? String(M0.other) : '', claims: M0.claims ? String(M0.claims) : '' };
    if (!Array.isArray(mo.gpay)) mo.gpay = [];
    let note = (G && G.note) || '';
    const sub = id => { const g = godownFor(m, date, id), l = loadingFor(m, date, id); return { done: !!g, txt: g ? '✓ ' + t('Done') : l ? t('Loaded') : t('No loading') }; };
    const D = (k, l) => `<label class="f">${l}<input data-m="${k}" inputmode="decimal" value="${esc(mo[k])}" ${locked ? 'disabled' : ''}></label>`;
    $('#eb').innerHTML = `${smPicker(sms, sid, sub)}
      ${locked ? `<div class="banner">${t('Approved — only the manager can change it')}</div>` : ''}
      ${old ? `<div class="banner">${t('This day was entered in the old way. Saving here replaces it.')}</div>` : ''}
      ${G && G.pending ? `<p class="tiny neg">${t('sync pending')}</p>` : ''}
      <div class="card"><h3>1 · ${t('Return (good stock back)')}</h3>
        <div id="ertot"><label class="f">${t('Total return ₹ (all products together)')}<input id="eret" inputmode="decimal" value="${esc(retAmt)}" ${locked ? 'disabled' : ''}></label><p class="tiny">${t('Write the rupee value of the stock the salesman brought back. It stays with him and is added to tomorrow as PRS.')}</p></div></div>
      <div class="card"><h3>2 · ${t('Damage')}</h3>
        <div class="dhead"><span>${t('Category')}</span><span>${t('Rate/pc')}</span><span>Pcs</span><span>₹</span></div>
        <div id="edm">${dmg.map((d, i) => `<div class="drow" data-i="${i}">${d.label ? `<b>${esc(d.label)}</b>` : `<input data-d="name" value="${esc(d.name)}" placeholder="${t('Other {n}', { n: i - 3 })}" ${locked ? 'disabled' : ''}>`}
          <input data-d="rate" inputmode="decimal" value="${esc(d.rate)}" ${locked ? 'disabled' : ''}><input data-d="pcs" inputmode="numeric" value="${esc(d.pcs)}" ${locked ? 'disabled' : ''}><span class="dv"></span></div>`).join('')}</div></div>
      <div class="card"><h3>3 · ${t('Money brought back')}</h3>
        <div class="fields">${D('cash', t('Cash ₹'))}</div>
        <h4 class="sub">${t('Cheques')} <button class="btn sm" id="addcq" ${locked ? 'disabled' : ''}>+ ${t('Cheque')}</button></h4><div id="ecq"></div>
        <h4 class="sub">GPay <button class="btn sm" id="addgp" ${locked ? 'disabled' : ''}>+ GPay</button></h4><div id="egp"></div>
        <h4 class="sub">${t('Expense & claims')}</h4><div class="fields">${D('tempo', t('Tempo ₹'))}${D('other', t('Other expense ₹'))}${D('claims', t('Claims / discount ₹'))}</div>
        <label class="f" style="margin-top:10px">${t('Note')}<input id="enote" value="${esc(note)}" ${locked ? 'disabled' : ''}></label></div>
      <div class="card" id="esum"></div>
      <div class="card totalbar"><div class="acts" style="display:flex;gap:8px;flex-wrap:wrap;margin:0"><button class="btn" id="esave" ${locked ? 'disabled' : ''}>${t('Save')}</button><button class="btn primary" id="enext" ${locked ? 'disabled' : ''}>${t('Save & next salesman')}</button></div></div>`;
    $$('#smp button').forEach(b => b.onclick = () => go('evening', { date, sid: b.dataset.sid }));
    const sum = () => {
      const rv = C.num(retAmt);
      let dv = 0, dp = 0; dmg.forEach((d, i) => { const val = C.num(d.rate) * C.num(d.pcs); dv += val; dp += C.num(d.pcs); const el = $(`#edm .drow[data-i="${i}"] .dv`); if (el) el.textContent = val ? fmt(val, 2) : ''; });
      const cq = mo.cheques.reduce((a, l) => a + C.num(l.amt), 0), gp = mo.gpay.reduce((a, l) => a + C.num(l.amt), 0);
      const gPrev = { v: 2, date, sid, rtn: r2(rv), dmgValue: r2(dv), money: { cash: C.num(mo.cash), cheq: cq, gpay: gp, exp: C.num(mo.tempo) + C.num(mo.other), claims: C.num(mo.claims) } };
      const st = buildState([m], { godown: { [date + '|' + sid]: gPrev } });
      const R = C.computeSheet(st, ym, sid).rows.find(r => r.iso === date);
      $('#esum').innerHTML = `<h3>${t('Summary')}</h3>
        <div class="kv"><span>${t('Return')}</span><b>${money(r2(rv))}</b></div><div class="kv"><span>${t('Damage')} (${fmt(dp)} pcs)</span><b>${money(r2(dv))}</b></div>
        <p class="tiny" style="margin:2px 0 6px">${t('RTN = return ₹ (the stock stays with the salesman and is added to tomorrow\'s amount as PRS). Damage ₹ is deducted through DIFFR.')}</p>
        <div class="kv"><span>${t('Cash')} + ${t('Cheque')} + GPay</span><b>${money(r2(C.num(mo.cash) + cq + gp))}</b></div><div class="kv"><span>${t('Expense')} + ${t('Claims')}</span><b>${money(r2(C.num(mo.tempo) + C.num(mo.other) + C.num(mo.claims)))}</b></div>
        ${R && R.hasAny ? `<div class="kv"><span>${t('Amount (loading − return − damage)')}</span><b>${money(R.amount)}</b></div><div class="kv tot"><span>${t('Short')}</span><b class="${R.short < -0.5 ? 'neg' : 'pos'}">${fmt(R.short)}</b></div><p class="tiny">${t('Credit given / old credit received are not in this — the manager adds them while approving.')}</p>` : ''}
        `;
    };
    $('#eret').oninput = e => { retAmt = e.target.value.trim(); markExpr(e.target); sum(); };
    sum();
    $$('#edm .drow').forEach(row => { const d = dmg[+row.dataset.i]; $$('input', row).forEach(inp => inp.oninput = () => { d[inp.dataset.d] = inp.value.trim(); if (inp.dataset.d !== 'name') markExpr(inp); sum(); }); });
    $$('[data-m]').forEach(inp => inp.oninput = () => { mo[inp.dataset.m] = inp.value.trim(); markExpr(inp); sum(); });
    const lines = (box, arr, kind) => {
      $(box).innerHTML = arr.map((l, i) => `<div class="mline" data-i="${i}"><input data-k="amt" inputmode="decimal" placeholder="₹" value="${esc(l.amt || '')}" ${locked ? 'disabled' : ''}><input data-k="date" type="date" value="${esc(l.date || '')}" ${locked ? 'disabled' : ''} aria-label="${kind === 'cq' ? t('Cheque date') : t('Date')}">${kind === 'cq' ? `<input data-k="no" placeholder="${t('Cheque no')}" value="${esc(l.no || '')}" ${locked ? 'disabled' : ''}>` : ''}<button class="btn sm danger" data-x ${locked ? 'disabled' : ''} aria-label="${t('Remove')}">✕</button></div>`).join('') || `<p class="tiny" style="margin:0 0 6px">${t('None')}</p>`;
      $$(box + ' .mline').forEach(row => { const l = arr[+row.dataset.i];
        $$('input', row).forEach(inp => inp.oninput = () => { l[inp.dataset.k] = inp.value.trim(); if (inp.dataset.k === 'amt') markExpr(inp); sum(); });
        $('[data-x]', row).onclick = () => { arr.splice(+row.dataset.i, 1); lines(box, arr, kind); sum(); }; });
    };
    lines('#ecq', mo.cheques, 'cq'); lines('#egp', mo.gpay, 'gp');
    $('#addcq').onclick = () => { mo.cheques.push({ amt: '', date: '', no: '' }); lines('#ecq', mo.cheques, 'cq'); const r = $$('#ecq .mline').pop(); if (r) $('input', r).focus(); };
    $('#addgp').onclick = () => { mo.gpay.push({ amt: '', date }); lines('#egp', mo.gpay, 'gp'); const r = $$('#egp .mline').pop(); if (r) $('input', r).focus(); };
    $('#enote').oninput = e => note = e.target.value;
    sum();
    const save = next => {
      if ($$('#eb input.bad').length) return toast(t('A number in a red box is wrong'));
      if (C.num(retAmt) && S.apiVersion && verLess(S.apiVersion, '1.4.6')) return toast(t('The server code is old — ask the admin to deploy Code.gs 1.4.6, then save the return.'), 5000);
      if (mo.cheques.some(l => C.num(l.amt) && !l.date)) return toast(t('Enter the cheque date'));
      const r = LS.get('df_dmgrate', {}); dmg.forEach(d => { if (d.rate !== '') r[d.cat] = d.rate; if (d.name) r['n' + d.cat] = d.name; }); LS.set('df_dmgrate', r);
      const payload = { date, sid, note,
        ret: [],
        retAmount: retAmt,
        dmg: dmg.filter(d => C.num(d.pcs)).map(d => ({ cat: d.cat, name: d.label || d.name, rate: d.rate, pcs: d.pcs })),
        money: { cash: mo.cash, cheques: mo.cheques.filter(l => C.num(l.amt)), gpay: mo.gpay.filter(l => C.num(l.amt)), tempo: mo.tempo, other: mo.other, claims: mo.claims } };
      A.write('saveGodown', payload, `${t('Evening')} ${smName(sid)} ${date}`);
      toast(t('Saved'));
      const i = sms.findIndex(x => x.id === sid);
      go('evening', { date, sid: next && i < sms.length - 1 ? sms[i + 1].id : sid });
    };
    $('#esave').onclick = () => save(false); $('#enext').onclick = () => save(true);
  };

  /* ---- 4. godown stock (all time, as of today) ---- */
  BOSS.stock = GODOWN.stock = async function () {
    const v = $('#view'), tok = navTok;
    v.innerHTML = `<div class="view"><div class="bar"><h2 style="margin:0">${t('Godown stock')}</h2><span class="sp"></span><span class="tiny">${t('as of today')}</span></div><div id="gsb"><p class="tiny">${t('Loading…')}</p></div></div>`;
    const [prods, stock] = await Promise.all([loadProducts(), loadStock()]);
    if (tok !== navTok) return;
    if (!prods.length) return noProducts($('#gsb'));
    const by = {}; stock.forEach(x => { by[x.pid] = x; });
    const rows = prods.filter(p => by[p.id]);
    const totC = rows.reduce((a, p) => a + by[p.id].left / (p.pkg || 1), 0);
    $('#gsb').innerHTML = `<div class="stats"><div class="stat hl"><span>${t('Cartons in godown')}</span><b>${fmt(totC, 1)}</b></div><div class="stat"><span>${t('Products')}</span><b>${rows.filter(p => by[p.id].left > 0).length}</b></div><div class="stat"><span>${t('Minus stock')}</span><b class="${rows.some(p => by[p.id].left < 0) ? 'neg' : ''}">${rows.filter(p => by[p.id].left < 0).length}</b></div></div>
      <input id="gsq" placeholder="${t('Search product')}" style="margin-bottom:8px">
      <div class="tw" style="max-height:none"><table class="g"><thead><tr><th class="stick" style="text-align:left">${t('Product')}</th><th class="n">${t('Came in')}</th><th class="n">${t('Went')}</th><th class="n">${t('Left')}</th></tr></thead><tbody id="gst"></tbody></table></div>
      <p class="tiny">${t('Left = opening stock + received from company − loaded. Returns stay in the salesman\'s van, so they are not godown stock. Minus means more went out than was entered as received — check the stock-in entries.')}</p>`;
    const draw = () => { const q = $('#gsq').value.trim().toLowerCase();
      $('#gst').innerHTML = rows.filter(p => !q || p.name.toLowerCase().includes(q)).map(p => { const x = by[p.id];
        return `<tr><td class="l stick">${esc(p.name)}</td><td class="n">${ctnTxt(x.inP, p.pkg)}</td><td class="n">${ctnTxt(x.outP, p.pkg)}</td><td class="n ${x.left < 0 ? 'neg' : ''}"><b>${ctnTxt(x.left, p.pkg)}</b></td></tr>`; }).join('') || `<tr><td colspan="4" class="empty">${t('No stock movement yet.')}</td></tr>`; };
    $('#gsq').oninput = draw; draw();
  };

  /* ---- 5. reports for admin: damage, cheques, GPay, expense & claims ---- */
  /* ---------------- Cash & Bank (admin / manager) ----------------
     Money the godown keeper collects (cash, each cheque, each GPay) shows here day by day;
     the admin decides which bank each part goes to, and can withdraw or adjust any account. */
  BOSS.bank = async function () {
    const v = $('#view'), tok = navTok;
    const date = S.opts.date || S.bankDate || S.date; S.bankDate = date;
    v.innerHTML = `<div class="view"><div class="bar"><h2 style="margin:0">${t('Cash & Bank')}</h2><span class="sp"></span><button class="btn sm" id="bp">‹</button><input type="date" id="bd" value="${date}" style="width:auto"><button class="btn sm" id="bn">›</button></div><div id="bb"><p class="tiny">${t('Loading…')}</p></div></div>`;
    $('#bp').onclick = () => go('bank', { date: addDays(date, -1) }); $('#bn').onclick = () => go('bank', { date: addDays(date, 1) });
    $('#bd').onchange = e => e.target.value && go('bank', { date: e.target.value });
    if (S.apiVersion && verLess(S.apiVersion, '1.5.0')) { $('#bb').innerHTML = `<div class="banner red">${t('Cash & Bank needs the new server code. Paste Code.gs 1.5.0 in Apps Script and deploy a New version.')}</div>`; return; }
    let cb;
    try { cb = await A.read('cashbook', {}, 'cashbook'); } catch (e) { if (tok === navTok) $('#bb').innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; return; }
    if (tok !== navTok) return;
    const n2 = x => fmt(x, 2), dd = iso => iso ? iso.slice(8) + '-' + iso.slice(5, 7) : '';
    const accs = cb.accounts || [], cash = accs.find(a => a.id === 'CASH'), banks = accs.filter(a => a.id !== 'CASH');
    const live = banks.filter(a => a.active);
    const tx = cb.tx || [], coll = cb.coll || [];
    const used = {}; tx.forEach(x => { if (x.ref) used[x.ref] = x; });
    const start = cash && cash.openDate || cb.from;
    // balances
    const bal = {}; accs.forEach(a => { bal[a.id] = a.opening; });
    bal.CASH = (cash ? cash.opening : 0) + coll.filter(c => c.date >= start).reduce((s, c) => s + c.cash, 0);
    tx.forEach(x => {
      if (x.kind === 'adjust') bal[x.account] = (bal[x.account] || 0) + x.amount;
      else if (x.kind === 'withdraw') { bal[x.account] = (bal[x.account] || 0) - x.amount; bal.CASH += x.amount; }
      else { bal[x.account] = (bal[x.account] || 0) + x.amount; if (x.kind === 'dep_cash') bal.CASH -= x.amount; }
    });
    const accName = id => id === 'CASH' ? t('Cash in hand') : ((accs.find(a => a.id === id) || {}).name || '?');
    // the day's collection
    const day = coll.filter(c => c.date === date);
    const sumL = arr => arr.reduce((s, l) => s + l.amt, 0);
    const dT = day.reduce((a, c) => { a.cash += c.cash; a.q += sumL(c.cheques); a.g += sumL(c.gpay); return a; }, { cash: 0, q: 0, g: 0 });
    // cheques / GPay lines not yet put in a bank (from the start date), and those put in on this date
    const lines = kind => coll.filter(c => c.date >= start).flatMap(c => (kind === 'q' ? c.cheques : c.gpay).map(l => Object.assign({ ref: `${c.date}|${c.sid}|${kind}|${l.i}`, cdate: c.date, name: c.name }, l)));
    const pendQ = lines('q').filter(l => !used[l.ref]), pendG = lines('g').filter(l => !used[l.ref]);
    const lastBank = k => { const id = LS.get('df_bank_' + k, ''); return live.some(b => b.id === id) ? id : (live[0] || {}).id; };
    const bankSel = (k, cls) => `<select class="${cls}" style="width:auto;padding:6px">${live.map(b => `<option value="${b.id}" ${b.id === lastBank(k) ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>`;
    const pendRow = (l, k) => `<div class="kv bline" data-ref="${esc(l.ref)}"><span><b>${esc(l.name)}</b> · ${dd(l.cdate)}${l.no ? ' · ' + t('No.') + ' ' + esc(l.no) : ''}${l.date && k === 'q' ? ' · ' + t('cheque date') + ' ' + dd(l.date) : ''}</span><span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end"><b>${money(l.amt)}</b>${live.length ? bankSel(k, 'bsel') + `<button class="btn sm primary" data-put="${k}">${t('Put in bank')}</button>` : ''}</span></div>`;
    const KIND = { dep_cash: t('Cash deposited'), dep_cheque: t('Cheque deposited'), dep_gpay: t('GPay received'), withdraw: t('Withdrawn to cash'), adjust: t('Adjustment') };
    const filt = S.bankFilter || '';
    const txShown = tx.filter(x => !filt || x.account === filt || (filt === 'CASH' && (x.kind === 'dep_cash' || x.kind === 'withdraw'))).slice(-60).reverse();
    const setup = !cash || !banks.length;
    $('#bb').innerHTML = `
      ${setup ? `<div class="banner">${t('First time: set the cash in hand on the start date, and add your bank accounts (name and balance on that date).')}</div>` : ''}
      <div class="card"><h3>${t('Balances')} <span class="sp"></span><button class="btn sm" id="bacc">⚙ ${t('Accounts')}</button></h3>
        <div class="kv"><span>💵 <b>${t('Cash in hand')}</b>${cash ? '' : ' <span class="tiny neg">(' + t('not set') + ')</span>'}</span><span style="display:flex;gap:6px;align-items:center"><b class="${bal.CASH < 0 ? 'neg' : ''}">${money(r2(bal.CASH))}</b><button class="btn sm" data-adj="CASH">± ${t('Adjust')}</button></span></div>
        ${banks.map(b => `<div class="kv ${b.active ? '' : 'muted'}"><span>🏦 <b>${esc(b.name)}</b>${b.active ? '' : ' (' + t('closed') + ')'}</span><span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end"><b class="${bal[b.id] < 0 ? 'neg' : ''}">${money(r2(bal[b.id] || 0))}</b>${b.active ? `<button class="btn sm" data-wd="${b.id}">↩ ${t('Withdraw')}</button><button class="btn sm" data-adj="${b.id}">± ${t('Adjust')}</button>` : ''}</span></div>`).join('')}
        ${!banks.length ? `<p class="tiny">${t('No bank account yet.')}</p>` : ''}
      </div>
      <div class="card"><h3>${t('Collection on {d}', { d: dd(date) })}</h3>
        ${day.length ? `<div class="tw"><table class="g"><thead><tr><th style="text-align:left">${t('Salesman')}</th><th>${t('Cash')}</th><th>${t('Cheque')}</th><th>GPay</th></tr></thead><tbody>
          ${day.map(c => `<tr><td class="l">${esc(c.name)}</td><td class="n">${c.cash ? n2(c.cash) : ''}</td><td class="n">${c.cheques.length ? n2(sumL(c.cheques)) + (c.cheques.length > 1 ? ' (' + c.cheques.length + ')' : '') : ''}</td><td class="n">${c.gpay.length ? n2(sumL(c.gpay)) : ''}</td></tr>`).join('')}
          </tbody><tfoot><tr><td class="l">${t('Total')}</td><td class="n">${n2(dT.cash)}</td><td class="n">${n2(dT.q)}</td><td class="n">${n2(dT.g)}</td></tr></tfoot></table></div>
          <div class="kv tot"><span>${t('Total collected')}</span><b>${money(r2(dT.cash + dT.q + dT.g))}</b></div>` : `<p class="muted">${t('The godown has not entered any money for this day.')}</p>`}
      </div>
      <div class="card"><h3>💵 ${t('Cash in hand → bank')}</h3>
        <div class="kv"><span>${t('Cash in hand now')}</span><b>${money(r2(bal.CASH))}</b></div>
        ${live.length ? `<button class="btn primary" id="bdep">${t('Deposit cash in a bank')}</button>` : `<p class="tiny">${t('Add a bank account first.')}</p>`}
      </div>
      <div class="card"><h3>🧾 ${t('Cheques not yet in a bank')} (${pendQ.length})</h3>${pendQ.map(l => pendRow(l, 'q')).join('') || `<p class="muted">${t('All cheques are put in a bank.')}</p>`}</div>
      <div class="card"><h3>📱 ${t('GPay not yet assigned to a bank')} (${pendG.length})</h3>${pendG.map(l => pendRow(l, 'g')).join('') || `<p class="muted">${t('All GPay is assigned.')}</p>`}</div>
      <div class="card"><h3>${t('Entries')} <span class="sp"></span><select id="bfil" style="width:auto;padding:6px"><option value="">${t('All accounts')}</option>${accs.map(a => `<option value="${a.id}" ${filt === a.id ? 'selected' : ''}>${esc(accName(a.id))}</option>`).join('')}</select></h3>
        ${txShown.map(x => `<div class="kv"><span>${dd(x.date)} · <b>${esc(KIND[x.kind] || x.kind)}</b> · ${esc(accName(x.account))}${x.note ? ' · ' + esc(x.note) : ''}${x.ref ? ' · ' + esc(((coll.find(c => x.ref.startsWith(c.date + '|' + c.sid + '|')) || {}).name) || '') + ' (' + dd(x.ref.split('|')[0]) + ')' : ''}</span><span style="display:flex;gap:6px;align-items:center"><b class="${x.kind === 'withdraw' || x.amount < 0 ? 'neg' : ''}">${money(x.kind === 'withdraw' ? -x.amount : x.amount)}</b><button class="btn sm" data-del="${x.id}" title="${t('Delete')}">✕</button></span></div>`).join('') || `<p class="muted">${t('No entries yet.')}</p>`}
      </div>`;
    const save = async (txo, msg) => {
      try { await A.call('saveBankTx', { tx: txo }); toast(msg || t('Saved')); go('bank', { date }); } catch (e) { toast(errMsg(e), 5000); }
    };
    // put one cheque / GPay line in a bank
    $$('#bb [data-put]').forEach(btn => btn.onclick = () => {
      const row = btn.closest('.bline'), k = btn.dataset.put, ref = row.dataset.ref, bank = $('.bsel', row).value;
      const l = (k === 'q' ? pendQ : pendG).find(x => x.ref === ref); if (!l || !bank) return;
      LS.set('df_bank_' + k, bank); btn.disabled = true;
      save({ date: k === 'q' ? date : l.cdate, account: bank, kind: k === 'q' ? 'dep_cheque' : 'dep_gpay', amount: String(l.amt), ref }, t('{a} put in {b}', { a: money(l.amt), b: accName(bank) }));
    });
    // cash → bank, bank → cash, adjust
    const amtSheet = (title, opts, onOk) => sheet(`<h3>${title}</h3>
        ${opts.bank ? `<label class="f">${t('Bank')}<select id="xa">${live.map(b => `<option value="${b.id}" ${b.id === opts.bank ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>` : ''}
        <label class="f">${opts.signed ? t('Amount (+ adds, − takes away)') : t('Amount ₹')}<input id="xm" inputmode="decimal" value="${esc(opts.amount || '')}"></label>
        <label class="f">${t('Date')}<input id="xd" type="date" value="${date}"></label>
        <label class="f">${t('Note')}${opts.signed ? ' *' : ''}<input id="xn" placeholder="${esc(opts.ph || '')}"></label>
        ${opts.hint ? `<p class="tiny">${opts.hint}</p>` : ''}
        <div class="acts"><button class="btn" data-close>${t('Cancel')}</button><button class="btn primary" id="xok">${t('Save')}</button></div>`, (el, close) => {
        $('#xok', el).onclick = () => {
          const amount = $('#xm', el).value.trim().replace(/,/g, ''), n = C.num(amount);
          if (opts.signed ? !n : !(n > 0)) return toast(t('Enter the amount'));
          if (opts.signed && !$('#xn', el).value.trim()) return toast(t('Write what the adjustment is for'));
          close(); onOk({ amount, date: $('#xd', el).value || date, note: $('#xn', el).value.trim(), bank: opts.bank ? $('#xa', el).value : null });
        };
      });
    const dep = $('#bdep'); if (dep) dep.onclick = () => amtSheet(t('Deposit cash in a bank'), { bank: lastBank('c'), amount: bal.CASH > 0 ? String(r2(bal.CASH)) : '', hint: t('Cash in hand now: {a}', { a: money(r2(bal.CASH)) }) }, r => {
      if (C.num(r.amount) > bal.CASH + 0.005) toast(t('Note: this is more than the cash in hand ({a}).', { a: money(r2(bal.CASH)) }), 5000);
      LS.set('df_bank_c', r.bank); save({ date: r.date, account: r.bank, kind: 'dep_cash', amount: r.amount, note: r.note }, t('{a} put in {b}', { a: money(C.num(r.amount)), b: accName(r.bank) }));
    });
    $$('#bb [data-wd]').forEach(b => b.onclick = () => amtSheet(t('Withdraw from {b} to cash in hand', { b: accName(b.dataset.wd) }), { ph: t('e.g. ATM, self cheque') }, r => save({ date: r.date, account: b.dataset.wd, kind: 'withdraw', amount: r.amount, note: r.note })));
    $$('#bb [data-adj]').forEach(b => b.onclick = () => amtSheet(t('Adjust {b}', { b: accName(b.dataset.adj) }), { signed: true, ph: t('e.g. bank charges, paid to company, salary') }, r => save({ date: r.date, account: b.dataset.adj, kind: 'adjust', amount: r.amount, note: r.note })));
    $$('#bb [data-del]').forEach(b => b.onclick = async () => {
      const x = tx.find(y => y.id === b.dataset.del); if (!x) return;
      sheet(`<h3>${t('Delete this entry?')}</h3><p>${dd(x.date)} · ${esc(KIND[x.kind] || '')} · ${esc(accName(x.account))} · <b>${money(x.amount)}</b></p>
        <div class="acts"><button class="btn" data-close>${t('Cancel')}</button><button class="btn danger" id="xdel">${t('Delete')}</button></div>`, (el, close) => {
        $('#xdel', el).onclick = async () => { close(); try { await A.call('deleteBankTx', { id: x.id }); toast(t('Deleted')); go('bank', { date }); } catch (e) { toast(errMsg(e)); } };
      });
    });
    $('#bfil').onchange = e => { S.bankFilter = e.target.value; go('bank', { date }); };
    // accounts: cash opening + bank accounts
    $('#bacc').onclick = () => {
      const rows = [cash || { id: 'CASH', name: t('Cash in hand'), opening: '', openDate: date, active: true }].concat(banks);
      sheet(`<h3>${t('Accounts')}</h3>
        <p class="tiny">${t('Balance on the start date. Collections from that date onward are counted.')}</p>
        <div id="xacc">${rows.map((a, i) => `<div class="card" data-i="${i}" style="padding:10px;margin:8px 0">
          <label class="f">${a.id === 'CASH' ? '💵 ' + t('Cash in hand') : t('Bank name')}${a.id === 'CASH' ? '' : `<input data-k="name" value="${esc(a.name || '')}" placeholder="BOI Current">`}</label>
          <div class="grid2"><label class="f">${t('Opening balance ₹')}<input data-k="opening" inputmode="decimal" value="${esc(String(a.opening ?? ''))}"></label><label class="f">${t('On date')}<input data-k="openDate" type="date" value="${esc(a.openDate || date)}"></label></div>
          ${a.id !== 'CASH' && a.id ? `<label style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" style="width:auto" data-k="active" ${a.active ? 'checked' : ''}> ${t('In use')}</label>` : ''}</div>`).join('')}</div>
        <button class="btn" id="xadd">+ ${t('Add bank account')}</button>
        <div class="acts"><button class="btn" data-close>${t('Close')}</button><button class="btn primary" id="xsave">${t('Save')}</button></div>`, (el, close) => {
        $('#xadd', el).onclick = () => {
          const i = rows.length; rows.push({ id: '', name: '', opening: '', openDate: (cash && cash.openDate) || date, active: true });
          $('#xacc', el).insertAdjacentHTML('beforeend', `<div class="card" data-i="${i}" style="padding:10px;margin:8px 0"><label class="f">${t('Bank name')}<input data-k="name" placeholder="BOI Current"></label>
            <div class="grid2"><label class="f">${t('Opening balance ₹')}<input data-k="opening" inputmode="decimal"></label><label class="f">${t('On date')}<input data-k="openDate" type="date" value="${rows[i].openDate}"></label></div></div>`);
          $(`#xacc [data-i="${i}"] [data-k=name]`, el).focus();
        };
        $('#xsave', el).onclick = async () => {
          const out = [];
          $$('#xacc [data-i]', el).forEach(card => {
            const a = Object.assign({}, rows[+card.dataset.i]);
            $$('[data-k]', card).forEach(inp => { a[inp.dataset.k] = inp.type === 'checkbox' ? inp.checked : inp.value.trim(); });
            if (a.id !== 'CASH' && !a.name) return;                    // empty new line
            out.push(a);
          });
          $('#xsave', el).disabled = true;
          try { for (const a of out) await A.call('saveAccount', { account: { id: a.id, name: a.name, opening: String(a.opening || '0').replace(/,/g, ''), openDate: a.openDate, active: a.active !== false } }); close(); toast(t('Saved')); go('bank', { date }); }
          catch (e) { $('#xsave', el).disabled = false; toast(errMsg(e), 5000); }
        };
      });
    };
  };

  BOSS.reports = async function () {
    const v = $('#view'), tok = navTok;
    const ym = S.opts.ym || S.date.slice(0, 7), tab = S.opts.tab || 'damage';
    const mb = monthBar('rp', ym, n => go('reports', { ym: n, tab }));
    const TABS = [['damage', 'Damage'], ['cheque', 'Cheques'], ['gpay', 'GPay'], ['exp', 'Expense & claims']];
    v.innerHTML = `<div class="view"><h2>${t('Reports')}</h2>${mb.html}<div class="smpick">${TABS.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${t(l)}</button>`).join('')}</div><div id="rpb"><p class="tiny">${t('Loading…')}</p></div></div>`;
    mb.bind(); $$('[data-t]').forEach(b => b.onclick = () => go('reports', { ym, tab: b.dataset.t }));
    const m = await bossMonth(ym, true);
    if (tok !== navTok) return;
    const G = (m.godown || []).filter(g => g.v === 2).sort((a, b) => a.date.localeCompare(b.date) || smName(a.sid).localeCompare(smName(b.sid)));
    const name = id => esc(smName(id)), d = iso => iso.slice(8) + '/' + iso.slice(5, 7);
    const tbl = (head, rows, foot) => `<div class="tw" style="max-height:none"><table class="g"><thead><tr>${head.map((h, i) => `<th class="${i > 1 ? 'n' : ''}" style="${i < 2 ? 'text-align:left' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${head.length}" class="empty">${t('Nothing this month.')}</td></tr>`}</tbody>${foot ? `<tfoot><tr>${foot.map(f => `<td class="n">${f}</td>`).join('')}</tr></tfoot>` : ''}</table></div>`;
    const bySm = f => { const o = {}; G.forEach(g => { o[g.sid] = (o[g.sid] || 0) + f(g); }); return o; };
    let h = '';
    if (tab === 'damage') {
      const cv = (g, c) => (g.dmg || []).filter(x => x.cat === c);
      const cell = (g, c) => cv(g, c).map(x => `${fmt(C.num(x.pcs))}${x.name && c.startsWith('x') ? ' ' + esc(x.name) : ''}`).join(', ');
      const rows = G.filter(g => g.dmgValue).map(g => `<tr><td class="l">${d(g.date)}</td><td>${name(g.sid)}</td>${DMG_CATS.map(c => `<td class="n">${cell(g, c.cat)}</td>`).join('')}<td class="n"><b>${fmt(g.dmgValue, 2)}</b></td></tr>`);
      const catTot = DMG_CATS.map(c => G.reduce((a, g) => a + cv(g, c.cat).reduce((s, x) => s + C.num(x.pcs), 0), 0));
      const sm = bySm(g => g.dmgValue || 0);
      h = `<h3>${t('Day-wise')}</h3>` + tbl([t('Date'), t('Salesman'), '₹5 pcs', '₹10 pcs', '₹20 pcs', '₹50 pcs', t('Other 1'), t('Other 2'), t('Damage ₹')], rows, [t('Total'), '', ...catTot.map(x => fmtZ(x)), fmt(G.reduce((a, g) => a + (g.dmgValue || 0), 0), 2)]) +
        `<h3>${t('Salesman-wise')}</h3>` + tbl([t('Salesman'), '', t('Damage ₹')], Object.keys(sm).filter(k => sm[k]).map(k => `<tr><td class="l">${name(k)}</td><td></td><td class="n">${fmt(sm[k], 2)}</td></tr>`));
    } else if (tab === 'cheque' || tab === 'gpay') {
      const rows = [], key = tab === 'cheque' ? 'cheques' : 'gpayList'; let tot = 0;
      G.forEach(g => ((g.money && g.money[key]) || []).forEach(l => { tot += C.num(l.amt); rows.push(`<tr><td class="l">${d(g.date)}</td><td>${name(g.sid)}</td><td class="n">${fmt(C.num(l.amt), 2)}</td><td class="n">${esc(l.date || '')}</td>${tab === 'cheque' ? `<td class="n">${esc(l.no || '')}</td>` : ''}</tr>`); }));
      h = tbl([t('Date'), t('Salesman'), t('Amount'), tab === 'cheque' ? t('Cheque date') : t('GPay date'), ...(tab === 'cheque' ? [t('Cheque no')] : [])], rows, [t('Total'), '', fmt(tot, 2), '', ...(tab === 'cheque' ? [''] : [])]);
    } else {
      const sm = {}; G.forEach(g => { if (!g.money) return; const o = sm[g.sid] = sm[g.sid] || { tempo: 0, other: 0, claims: 0, cash: 0 }; o.tempo += g.money.tempo; o.other += g.money.other; o.claims += g.money.claims; o.cash += g.money.cash; });
      const T2 = { tempo: 0, other: 0, claims: 0, cash: 0 }; Object.values(sm).forEach(o => Object.keys(T2).forEach(k => T2[k] += o[k]));
      h = tbl([t('Salesman'), '', t('Cash'), t('Tempo'), t('Other expense'), t('Claims / discount')], Object.keys(sm).map(k => `<tr><td class="l">${name(k)}</td><td></td><td class="n">${fmtZ(sm[k].cash)}</td><td class="n">${fmtZ(sm[k].tempo)}</td><td class="n">${fmtZ(sm[k].other)}</td><td class="n">${fmtZ(sm[k].claims)}</td></tr>`), [t('Total'), '', fmt(T2.cash), fmt(T2.tempo), fmt(T2.other), fmt(T2.claims)]) +
        `<h3>${t('Day-wise')}</h3>` + tbl([t('Date'), t('Salesman'), t('Tempo'), t('Other expense'), t('Claims / discount')], G.filter(g => g.money && (g.money.tempo || g.money.other || g.money.claims)).map(g => `<tr><td class="l">${d(g.date)}</td><td>${name(g.sid)}</td><td class="n">${fmtZ(g.money.tempo)}</td><td class="n">${fmtZ(g.money.other)}</td><td class="n">${fmtZ(g.money.claims)}</td></tr>`));
    }
    $('#rpb').innerHTML = h;
  };

  /* ---- settings: product (flavour) list ---- */
  function suggestSlotFor(p, master) {
    const c = master.slots.map((sl, i) => ({ sl, i, r: rateOf(master, i) || 0 }))
      .filter(x => x.sl.label && +x.sl.pcs === +p.pkg && x.r >= p.mrp * 0.5 && x.r <= p.mrp * 0.95);
    c.sort((a, b) => (a.sl.group === 'IND') - (b.sl.group === 'IND') || a.i - b.i);
    return c.length ? c[0].i : -1;
  }
  async function productsCard(master) {
    const box = $('#prodCard'); if (!box) return;
    const list = clone(await loadProducts(true));
    if (!$('#prodCard')) return;
    let q = '', onlyUn = false;
    const opts = slot => `<option value="-1">— ${t('not set')} —</option>` + master.slots.map((sl, i) => sl.label ? `<option value="${i}" ${i === slot ? 'selected' : ''}>${C.colL(C.SLOT_SM_START + i)} · ${esc(sl.label)} (${sl.pcs} · ₹${fmt(rateOf(master, i) || 0, 2)})</option>` : '').join('');
    box.innerHTML = `<h3>${t('Products (flavours)')} <span class="pill" id="pcnt"></span><span class="sp"></span><button class="btn sm" id="pimp">${t('Import Excel')}</button><button class="btn sm" id="padd2">+ ${t('Product')}</button><button class="btn sm primary" id="psv">${t('Save products')}</button><input type="file" id="pxl" accept=".xlsx" hidden></h3>
      <p class="tiny" style="margin-top:-4px">${t('The godown keeper receives, loads and takes back stock by these products. "Register column" decides which column of the CA register a product counts in, and at what rate.')}</p>
      <div id="pwarn"></div>
      <div class="bar" style="gap:8px"><input id="pq2" placeholder="${t('Search product')}" style="flex:1"><label class="tiny" style="display:flex;gap:6px;align-items:center;white-space:nowrap"><input type="checkbox" id="pun" style="width:auto"> ${t('Only not set')}</label></div>
      <div class="tw" style="max-height:60vh"><table class="g"><thead><tr><th style="text-align:left">${t('Category')}</th><th style="text-align:left">${t('Name')}</th><th>MRP</th><th>${t('Pcs/ctn')}</th><th>${t('Register column')}</th><th>${t('Active')}</th></tr></thead><tbody id="ptb"></tbody></table></div>`;
    const draw = () => {
      const un = list.filter(p => !(p.slot >= 0)).length;
      $('#pcnt').textContent = list.length;
      $('#pwarn').innerHTML = !list.length ? `<p class="banner">${t('No products yet. Tap "Import Excel" and pick the product list file (columns CATEGORY, PRODUCT, MRP, GM, PKG).')}</p>`
        : un ? `<p class="banner red">${t('{n} products have no register column — their value will be 0.', { n: un })}</p>` : '';
      $('#ptb').innerHTML = list.map((p, j) => ({ p, j })).filter(({ p }) => (!q || (p.name + ' ' + p.category).toLowerCase().includes(q)) && (!onlyUn || !(p.slot >= 0))).map(({ p, j }) =>
        `<tr data-j="${j}" style="${p.slot >= 0 ? '' : 'background:#FDECEA'}"><td style="padding:2px"><input data-f="category" value="${esc(p.category || '')}" style="width:110px;padding:6px"></td><td style="padding:2px"><input data-f="name" value="${esc(p.name)}" style="min-width:230px;padding:6px"></td>
         <td style="padding:2px"><input data-f="mrp" inputmode="decimal" value="${esc(p.mrp)}" style="width:60px;padding:6px"></td><td style="padding:2px"><input data-f="pkg" inputmode="numeric" value="${esc(p.pkg)}" style="width:64px;padding:6px"></td>
         <td style="padding:2px"><select data-f="slot" style="padding:6px;min-width:200px">${opts(p.slot)}</select></td><td><input type="checkbox" data-f="active" style="width:auto" ${p.active !== false ? 'checked' : ''}></td></tr>`).join('');
      $$('#ptb tr').forEach(tr => { const p = list[+tr.dataset.j];
        $$('[data-f]', tr).forEach(inp => inp.addEventListener(inp.tagName === 'SELECT' || inp.type === 'checkbox' ? 'change' : 'input', () => {
          const f = inp.dataset.f;
          if (f === 'active') p.active = inp.checked; else if (f === 'slot') { p.slot = +inp.value; tr.style.background = p.slot >= 0 ? '' : '#FDECEA'; $('#pwarn').innerHTML = ''; }
          else if (f === 'mrp' || f === 'pkg') p[f] = C.num(inp.value); else p[f] = inp.value.trim();
        })); });
    };
    draw();
    $('#pq2').oninput = e => { q = e.target.value.trim().toLowerCase(); draw(); };
    $('#pun').onchange = e => { onlyUn = e.target.checked; draw(); };
    $('#padd2').onclick = () => { list.unshift({ id: '', name: '', category: '', mrp: 5, gm: 0, pkg: 0, slot: -1, active: true }); q = ''; $('#pq2').value = ''; draw(); const f = $('#ptb input[data-f="name"]'); if (f) f.focus(); };
    $('#pimp').onclick = () => $('#pxl').click();
    $('#pxl').onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try {
        await loadScript('lib/exceljs.min.js');
        const wb = new window.ExcelJS.Workbook(); await wb.xlsx.load(await f.arrayBuffer());
        const ws = wb.worksheets[0];
        const val = c => { const v = c.value; return v && typeof v === 'object' ? (v.result ?? v.text ?? (v.richText ? v.richText.map(r => r.text).join('') : '')) : v; };
        let hr = 0, col = {};
        for (let r = 1; r <= Math.min(ws.rowCount, 15) && !hr; r++) ws.getRow(r).eachCell((c, ci) => { const h = String(val(c) || '').trim().toUpperCase(); if (h === 'PRODUCT' || h === 'PRODUCT NAME') hr = r; if (h) col[h] = ci; });
        if (!hr) throw new Error(t('No PRODUCT column found in the first rows'));
        col = {}; ws.getRow(hr).eachCell((c, ci) => { col[String(val(c) || '').trim().toUpperCase()] = ci; });
        const get = (row, k) => (col[k] ? val(row.getCell(col[k])) : '');
        const byName = new Map(list.map(p => [p.name.trim().toUpperCase(), p]));
        let added = 0, updated = 0;
        for (let r = hr + 1; r <= ws.rowCount; r++) {
          const row = ws.getRow(r), name = String(get(row, 'PRODUCT') || get(row, 'PRODUCT NAME') || '').trim();
          if (!name) continue;
          const x = { category: String(get(row, 'CATEGORY') || '').trim(), mrp: C.num(get(row, 'MRP')), gm: C.num(get(row, 'GM')), pkg: C.num(get(row, 'PKG') || get(row, 'PCS')) };
          const cur = byName.get(name.toUpperCase());
          if (cur) { Object.assign(cur, x); if (!(cur.slot >= 0)) cur.slot = suggestSlotFor(cur, master); updated++; }
          else { const p = Object.assign({ id: '', name, slot: -1, active: true }, x); p.slot = suggestSlotFor(p, master); list.push(p); byName.set(name.toUpperCase(), p); added++; }
        }
        draw();
        toast(t('{a} new, {u} updated — check the register columns, then Save products', { a: added, u: updated }), 5000);
      } catch (err) { console.error(err); toast(errMsg(err), 4000); }
    };
    $('#psv').onclick = async () => {
      const bad = list.find(p => !p.name || !(p.pkg > 0));
      if (bad) return toast(t('Every product needs a name and pcs per carton'));
      const btn = $('#psv'); btn.disabled = true;
      try {
        await A.call('saveProducts', { products: list.map((p, i) => ({ id: p.id, name: p.name, category: p.category, mrp: p.mrp, gm: p.gm, pkg: p.pkg, slot: p.slot, active: p.active !== false, order: i + 1 })) });
        toast(t('Products saved')); await productsCard(master);
      } catch (err) { toast(errMsg(err), 4000); btn.disabled = false; }
    };
  }

  /** extra Excel sheet: everything the godown entered, day by day */
  function addGodownSheet(wb, m) {
    const G = (m.godown || []).filter(g => g.v === 2).sort((a, b) => a.date.localeCompare(b.date) || smName(a.sid).localeCompare(smName(b.sid)));
    const ws = wb.addWorksheet('GODOWN');
    const head = ['DATE', 'SALESMAN', 'RETURN PCS', 'RETURN ₹', ...DMG_CATS.flatMap((c, i) => i < 4 ? [`DMG ${c.label} PCS`, `${c.label} RATE`] : [`DMG OTHER ${i - 3}`, 'PCS', 'RATE']), 'DAMAGE ₹', 'RTN ₹', 'CASH', 'CHEQUE ₹', 'CHEQUE DETAIL', 'GPAY ₹', 'GPAY DETAIL', 'TEMPO', 'OTHER EXP', 'CLAIMS', 'NOTE'];
    ws.addRow(head).font = { bold: true };
    G.forEach(g => {
      const dm = c => (g.dmg || []).find(x => x.cat === c) || {};
      const M = g.money || {};
      ws.addRow([g.date, smName(g.sid), g.rtnPcs || 0, g.retValue || 0, ...DMG_CATS.flatMap((c, i) => { const x = dm(c.cat); return i < 4 ? [C.num(x.pcs) || null, C.num(x.rate) || null] : [x.name || '', C.num(x.pcs) || null, C.num(x.rate) || null]; }),
        g.dmgValue || 0, g.rtn || 0, M.cash || 0, M.cheq || 0, (M.cheques || []).map(l => `${C.num(l.amt)} (${l.date || ''}${l.no ? ' #' + l.no : ''})`).join('; '),
        M.gpay || 0, (M.gpayList || []).map(l => `${C.num(l.amt)} (${l.date || ''})`).join('; '), M.tempo || 0, M.other || 0, M.claims || 0, g.note || '']);
    });
    const n = G.length + 1, colOf = i => { let s = '', x = i; while (x > 0) { const r = (x - 1) % 26; s = String.fromCharCode(65 + r) + s; x = Math.floor((x - 1) / 26); } return s; };
    const sumCols = ['RETURN PCS', 'RETURN ₹', 'DAMAGE ₹', 'RTN ₹', 'CASH', 'CHEQUE ₹', 'GPAY ₹', 'TEMPO', 'OTHER EXP', 'CLAIMS'];
    const tot = head.map((h, i) => (i === 0 ? 'TOTAL' : sumCols.includes(h) && n > 1 ? { formula: `SUM(${colOf(i + 1)}2:${colOf(i + 1)}${n})` } : null));
    ws.addRow(tot).font = { bold: true };
    ws.columns.forEach((c, i) => { c.width = i === 1 ? 16 : head[i] && head[i].includes('DETAIL') ? 28 : 11; });
    ws.views = [{ state: 'frozen', ySplit: 1, xSplit: 2 }];
  }

  window.__dfdebug = { S, buildState, effective };
  start();
})();
