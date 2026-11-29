/* Al Falah Diamond — Sales PWA (salesman + admin/manager) */
(function () {
  'use strict';
  const C = window.Core, A = window.API, LS = A.LS, I = window.I18N;
  const t = I.t, tErr = I.tErr;
  const CFG = window.APP_CONFIG || {};
  const BRAND = CFG.BRAND || 'Al Falah Trade Links';
  const NEED_API = '1.3.0';               // oldest Apps Script (Code.gs) version this app works with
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
        const g = gd[k];
        if (g) {                     // godown keeper's return / damage is final
          e.rtn = String(g.rtn); e.rtnGodown = true;
          if (g.dmg7) e.dmg7 = String(g.dmg7); else delete e.dmg7;
          if (g.dmg416) e.dmg416 = String(g.dmg416); else delete e.dmg416;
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
  async function start() {
    document.documentElement.lang = 'en';
    if (!A.apiUrl()) return renderSetupUrl();
    if (!A.token() || !S.user) return renderLogin();
    renderShell();
    try {
      const b = await A.read('boot', { ym: S.ym }, 'boot');
      S.user = b.user; LS.set('df_user', b.user);
      S.salesmen = b.salesmen; S.shops = b.shops; S.serverToday = b.today; S.apiVersion = b.version;
      S.master = (b.master && b.master.master) || C.defaultMaster();
      if (isBoss() && b.master && b.master.inherited && !b.fromCache) A.call('saveMaster', { ym: S.ym, master: S.master }).catch(() => { });
      if (b.fromCache) toast(t('Offline — showing saved data'));
    } catch (e) {
      if (e.code === 'AUTH') return;
      S.master = S.master || C.defaultMaster();
      toast(errMsg(e));
    }
    A.flush();
    route();
    if (isBoss() && S.apiVersion && verLess(S.apiVersion, NEED_API) && !S.warnedApi) {
      S.warnedApi = true;
      sheet(`<h3>${t('Server code is old')}</h3><p class="muted">${t('Apps Script (Code.gs) is version {have}, this app needs {need}. Paste the new Code.gs → Deploy → Manage deployments → Edit → New version → Deploy. Until then some features (like the Godown role) will not work.', { have: esc(S.apiVersion), need: NEED_API })}</p><div class="acts"><button class="btn primary" data-close>${t('OK')}</button></div>`);
    }
  }
  window.addEventListener('df-auth', () => { S.user = null; renderLogin(); toast(t('Please log in again')); });
  window.addEventListener('df-synced', e => {
    const fails = (e.detail || []).filter(r => !r.ok);
    if (fails.length) toast(t('Sync problem: {err}', { err: tErr(fails[0].error) }), 4000);
    Object.keys(S.months).forEach(k => S.months[k].fromCache = true);
    const editing = ['bill', 'loading', 'returns', 'settings', 'purchase', 'sheet'].includes(S.view);   // never wipe a form in progress
    if (!editing && !document.querySelector('.scrim') && !document.activeElement.matches('input,select,textarea')) route(true);
  });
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
    try { users = await A.read('loginList', {}, 'loginList'); } catch (e) { if (!users.length) { $('#users').innerHTML = `<p class="err">${esc(errMsg(e))}</p>`; return; } }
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
  const GODOWN_TABS = [['loading', 'Loading', '<path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10" fill="none" stroke="currentColor" stroke-width="1.8"/>'],
    ['returns', 'Return', '<path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" fill="none" stroke="currentColor" stroke-width="1.8"/>'],
    ['stock', 'Stock', '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" fill="none" stroke="currentColor" stroke-width="1.8"/>']];
  const BOSS_TABS = [['dash', 'Dashboard'], ['loading', 'Loading'], ['returns', 'Return'], ['sheet', 'Salesman sheet'], ['bills', 'Bills'], ['shops', 'Shops'], ['purchase', 'Purchase & stock'], ['settings', 'Settings']];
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
    const GKEYS = { rtn: G && String(G.rtn), dmg7: G && (G.dmg7 ? String(G.dmg7) : ''), dmg416: G && (G.dmg416 ? String(G.dmg416) : '') };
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
        ${G ? `<p class="banner" style="margin:0 0 10px">${t('Godown entered the return: {pcs} pcs back, {dmg} pcs damaged. RTN / DMG come from there.', { pcs: fmt(G.rtnPcs), dmg: fmt(G.dmgPcs) })}${boss ? ' ' + t('To change it, use the Return tab.') : ''}</p>` : ''}
        <div class="fields">${FIELD('prs', 'PRS', t("(yesterday's return)"))}${FIELD('rtn', 'RTN', t("(today's return)"))}${FIELD('e20', t('20/- packets'))}${FIELD('dmg7', t('DMG ₹7 pcs'))}${FIELD('dmg416', t('DMG ₹4.16 pcs'))}${FIELD('diffr', t('DIFFR ₹'))}${FIELD('exp', t('Expenses (EXP) ₹'))}${FIELD('claims', t('CLAIMS ₹'))}${boss ? FIELD('adj', t('ADJ (−) ₹')) : ''}</div>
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
    const chain = await fetchChain(ym, '');
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const m = chain[0]; S.salesmen = m.salesmen || S.salesmen;
    const st = buildState(chain);
    const sheets = S.salesmen.map(s => ({ s, sh: C.computeSheet(st, ym, s.id) }));
    const der = {}; (m.derived || []).forEach(d => der[d.date + '|' + d.sid] = d);
    const dly = {}; (m.daily || []).forEach(d => dly[d.date + '|' + d.sid] = d);
    let shops = S.shops; try { shops = await A.read('shops', {}, 'shops'); S.shops = shops; } catch (e) { }
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const T = { amt: 0, coll: 0, short: 0, ctn: 0, billed: 0 };
    const rows = sheets.map(({ s, sh }) => {
      const R = sh.rows.find(r => r.iso === date); const d = der[date + '|' + s.id] || {}; const st2 = (dly[date + '|' + s.id] || {}).status || (R.hasAny ? 'draft' : '');
      const coll = R.v.cash + R.v.gpay + R.v.cheq + R.v.fpay;
      if (R.hasAny) { T.amt += R.amount; T.coll += coll; T.short += R.short; T.ctn += R.ctn; T.billed += d.billTotal || 0; }
      return `<tr class="click" data-sid="${s.id}"><td class="l stick">${esc(s.name)}</td><td class="n">${fmtZ(R.ctn, R.ctn % 1 ? 1 : 0)}</td><td class="n">${R.hasAny ? fmt(R.amount) : ''}</td><td class="n">${d.bills ? d.bills + ' · ' + fmt(d.billTotal) : ''}</td><td class="n">${fmtZ(coll)}</td><td class="n">${fmtZ(R.v.credit)}</td><td class="n ${R.short < -0.5 ? 'neg' : ''}">${R.hasAny ? fmt(R.short) : ''}</td><td>${st2 ? `<span class="pill ${st2}">${statusTxt(st2)}</span>` : ''}</td><td class="n ${sh.final < 0 ? 'neg' : ''}">${fmt(sh.final)}</td></tr>`;
    }).join('');
    const mt = sheets.reduce((a, x) => { a.amt += x.sh.tot.amount; a.short += x.sh.tot.short; a.coll += x.sh.tot.v.cash + x.sh.tot.v.gpay + x.sh.tot.v.cheq + x.sh.tot.v.fpay; return a; }, { amt: 0, short: 0, coll: 0 });
    const pendingSubmit = sheets.filter(({ s, sh }) => { const R = sh.rows.find(r => r.iso === date); return R.hasAny && ((dly[date + '|' + s.id] || {}).status || 'draft') !== 'approved'; }).length;
    $('#db').innerHTML = `<div class="stats"><div class="stat"><span>${t("Day's sale")}</span><b>${money(T.amt)}</b></div><div class="stat"><span>${t("Day's collection")}</span><b>${money(T.coll)}</b></div><div class="stat"><span>${t("Day's short")}</span><b class="${T.short < -0.5 ? 'neg' : ''}">${fmt(T.short)}</b></div><div class="stat"><span>${t('Waiting for approval')}</span><b>${pendingSubmit}</b></div>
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
  BOSS.loading = async function () {
    const v = $('#view'), tok = navTok;
    const date = S.opts.date || S.date; S.date = date;
    const ym = date.slice(0, 7);
    v.innerHTML = `<div class="view"><div class="bar"><h2 style="margin:0">${t('Loading')}</h2><span class="sp"></span><button class="btn sm" id="lp">‹</button><input type="date" id="ld" value="${date}" style="width:auto"><button class="btn sm" id="ln">›</button><button class="btn sm" id="copy">${t('Same as previous day')}</button></div><div id="lb"><p class="tiny">${t('Loading…')}</p></div></div>`;
    $('#lp').onclick = () => go('loading', { date: addDays(date, -1) }); $('#ln').onclick = () => go('loading', { date: addDays(date, 1) });
    $('#ld').onchange = e => e.target.value && go('loading', { date: e.target.value });
    const m = await bossMonth(ym, true);
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const master = (m.master && m.master.master) || S.master || C.defaultMaster();
    const day = {}; (m.loading || []).forEach(r => { if (r.date === date) day[r.sid] = r.data; });
    qOps('saveLoading', p => p.date === date).forEach(o => day[o.payload.sid] = { c: o.payload.c, loose: o.payload.loose });
    const slots = master.slots.map((s, i) => ({ s, i })).filter(x => x.s.label);
    const sms = S.salesmen;
    let h = `<div class="tw"><table class="g ${isGodown() ? 'nomoney' : ''}" id="lg"><thead><tr><th class="stick" style="text-align:left">${t('Salesman')}</th>${slots.map(({ s }) => `<th><span class="sw" style="background:#${esc(s.color || 'DDD')}"></span>${esc(s.label)}</th>`).join('')}${C.GROUPS.map(g => `<th title="${t('Loose pieces')}">${g.name} pcs</th>`).join('')}<th class="n">Ctn</th><th class="n val">${t('Value')}</th></tr></thead><tbody>`;
    sms.forEach(s => {
      const L = day[s.id] || {};
      h += `<tr data-sid="${s.id}"><td class="l stick">${esc(s.name)}</td>${slots.map(({ i }) => `<td style="padding:0"><input class="ci" inputmode="decimal" data-i="${i}" value="${esc((L.c || [])[i] || '')}"></td>`).join('')}${C.GROUPS.map(g => `<td style="padding:0"><input class="ci" inputmode="numeric" data-g="${g.id}" value="${esc((L.loose || {})[g.id] || '')}"></td>`).join('')}<td class="n" data-o="ctn"></td><td class="n" data-o="val"></td></tr>`;
    });
    h += `</tbody><tfoot><tr><td class="stick">${t('Total')}</td>${slots.map(({ i }) => `<td class="n" data-t="${i}"></td>`).join('')}${C.GROUPS.map(g => `<td class="n" data-t="${g.id}"></td>`).join('')}<td class="n" data-t="ctn"></td><td class="n" data-t="val"></td></tr></tfoot></table></div>
      <p class="tiny">${t("Every change saves itself and shows on the salesman's phone right away.")}</p>`;
    $('#lb').innerHTML = sms.length ? h : `<div class="banner">${t('Add salesmen first in Settings → Users.')}</div>`;
    if (!isBoss()) {             // godown: an approved day is locked
      const appr = new Set((m.daily || []).filter(d => d.date === date && d.status === 'approved').map(d => d.sid));
      $$('#lg tbody tr').forEach(tr => { if (appr.has(tr.dataset.sid)) { $$('input', tr).forEach(i => i.disabled = true); tr.title = t('Approved — only the manager can change it'); } });
    }
    const rowData = tr => { const c = new Array(C.SLOT_COUNT).fill(''); $$('input[data-i]', tr).forEach(inp => c[+inp.dataset.i] = inp.value.trim()); const loose = {}; $$('input[data-g]', tr).forEach(inp => loose[inp.dataset.g] = inp.value.trim()); return { c, loose }; };
    const totals = () => {
      const tc = {}, tl = {}; let tctn = 0, tval = 0;
      $$('#lg tbody tr').forEach(tr => {
        const d = rowData(tr), lv = C.loadingValue(master, d);
        tr.querySelector('[data-o=ctn]').textContent = fmtZ(lv.ctn, lv.ctn % 1 ? 1 : 0); tr.querySelector('[data-o=val]').textContent = fmtZ(lv.value);
        tctn += lv.ctn; tval += lv.value; d.c.forEach((x, i) => tc[i] = (tc[i] || 0) + C.num(x)); C.GROUPS.forEach(g => tl[g.id] = (tl[g.id] || 0) + C.num(d.loose[g.id]));
      });
      $$('#lg tfoot [data-t]').forEach(td => { const k = td.dataset.t; td.textContent = k === 'ctn' ? fmtZ(tctn) : k === 'val' ? fmtZ(tval) : (k in tl ? fmtZ(tl[k]) : fmtZ(tc[k] || 0, 1).replace(/\.0$/, '')); });
    };
    totals();
    const timers = {};
    $$('#lg input.ci').forEach(inp => { markExpr(inp); inp.addEventListener('input', () => {
      markExpr(inp); totals();
      const tr = inp.closest('tr'), sid = tr.dataset.sid;
      clearTimeout(timers[sid]); timers[sid] = setTimeout(() => { const d = rowData(tr); A.write('saveLoading', { date, sid, c: d.c, loose: d.loose, labels: master.slots.map(s => s.label) }, `${t('Loading')} ${smName(sid)} ${date}`); }, 700);
    }); });
    gridKeys($('#lg'));
    $('#copy').onclick = async () => {
      const prev = addDays(date, -1); const pm = await bossMonth(prev.slice(0, 7), true);
      const pr = (pm.loading || []).filter(r => r.date === prev);
      if (!pr.length) return toast(t('No loading found for {date}', { date: prev }));
      confirmBox(t('Copy the previous day?'), t("{prev}'s loading will be copied to {date} (what is filled now will change).", { prev, date }), t('Copy'), () => {
        pr.forEach(r => A.write('saveLoading', { date, sid: r.sid, c: r.data.c, loose: r.data.loose, labels: master.slots.map(s => s.label) }, `${t('Loading')} ${smName(r.sid)} ${date}`));
        setTimeout(() => go('loading', { date }), 300);
      });
    };
  };
  function gridKeys(table) {
    if (!table) return;
    table.addEventListener('keydown', e => {
      const tg = e.target; if (!tg.classList.contains('ci')) return;
      const td = tg.closest('td'), tr = tg.closest('tr'), ci = [...tr.children].indexOf(td);
      let nx = null;
      if (e.key === 'Enter' || e.key === 'ArrowDown') { const r = tr.nextElementSibling; nx = r && r.children[ci] && r.children[ci].querySelector('input'); }
      else if (e.key === 'ArrowUp') { const r = tr.previousElementSibling; nx = r && r.children[ci] && r.children[ci].querySelector('input'); }
      if (nx) { e.preventDefault(); nx.focus(); nx.select(); }
    });
    table.addEventListener('focusin', e => { if (e.target.classList.contains('ci')) setTimeout(() => e.target.select(), 0); });
  }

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
    $('#sb').innerHTML = `<div class="stats"><div class="stat"><span>${t('Sale')}</span><b>${money(sh.tot.amount)}</b></div><div class="stat"><span>${t('Short')}</span><b class="${sh.tot.short < -0.5 ? 'neg' : ''}">${fmt(sh.tot.short)}</b></div><div class="stat"><span>${t('Opening')}</span><b>${fmt(sh.opening)}</b></div><div class="stat hl"><span>${t('Final balance')}</span><b class="${sh.final < 0 ? 'neg' : 'pos'}">${fmt(sh.final)}</b></div></div>
      <div class="tw"><table class="g"><thead><tr><th class="stick">${t('Date')}</th>${cols.map(c => `<th class="n">${c[0]}</th>`).join('')}<th class="n">${t('Short')}</th><th>${t('Status')}</th></tr></thead><tbody>
      ${sh.rows.map(R => `<tr class="click" data-d="${R.iso}"><td class="l stick">${+R.iso.slice(8)} <span class="tiny">${DOWN(dow(R.iso))}</span></td>${cols.map(c => `<td class="n">${c[1](R)}</td>`).join('')}<td class="n ${R.short < -0.5 ? 'neg' : ''}">${R.hasAny ? fmt(R.short) : ''}</td><td>${dly[R.iso] ? `<span class="pill ${dly[R.iso].status}">${statusTxt(dly[R.iso].status)}</span>` : ''}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td class="stick">${t('Total')}</td><td class="n">${fmt(sh.tot.ctn)}</td><td class="n">${fmt(sh.tot.amount)}</td><td class="n">${fmt(Object.values(der).reduce((a, d) => a + d.billTotal, 0))}</td><td class="n">${fmt(sh.tot.v.prs)}</td><td class="n">${fmt(sh.tot.v.rtn)}</td><td class="n">${fmt(sh.tot.v.credit)}</td><td class="n">${fmt(sh.tot.v.recv)}</td><td class="n">${fmt(sh.tot.v.exp)}</td><td class="n">${fmt(sh.tot.v.cheq)}</td><td class="n">${fmt(sh.tot.v.gpay)}</td><td class="n">${fmt(sh.tot.v.cash)}</td><td class="n">${fmt(sh.tot.short)}</td><td></td></tr></tfoot></table></div>
      <div class="grid2" style="margin-top:12px"><div class="card"><h3>${t('Balance')}</h3>
        <div class="kv"><span>${t('Received − credit given')}</span><b>${fmt(sh.bu34)}</b></div><div class="kv"><span>${t('Total short')}</span><b>${fmt(sh.tot.short)}</b></div>
        <label class="f" style="margin:8px 0">${t('Opening balance')} <span class="tiny">${sh.openingSource === 'auto' ? t('blank = from last month ({v})', { v: fmt(sh.opening) }) : ''}</span><input id="bop" inputmode="decimal" value="${esc(B.opening || '')}" placeholder="${sh.openingSource === 'auto' ? fmt(sh.opening) : '0'}"></label>
        <div class="kv"><span>${t('Adjustments')}</span><b>${fmt(sh.adjTotal)}</b></div><div class="kv tot"><span>${t('Final balance')}</span><b class="${sh.final < 0 ? 'neg' : 'pos'}">${fmt(sh.final)}</b></div></div>
      <div class="card"><h3>${t('Adjustments')} <span class="sp"></span><button class="btn sm" id="aadd">+ ${t('Add')}</button></h3><p class="tiny" style="margin-top:-4px">${t('Cheque bounce, rate difference… for minus write −5188')}</p><div id="alist"></div><button class="btn primary" id="bsave" style="margin-top:10px">${t('Save balance')}</button></div></div>`;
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
    const [list, m] = await Promise.all([A.read('purchases', { ym }, 'purch_' + ym), bossMonth(ym, true)]);
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const master = (m.master && m.master.master) || S.master || C.defaultMaster();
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
          const map = LS.get('df_pdfmap', {});
          const items = inv.items.map(it => { const k = window.Invoice.normKey(it.desc); let slot = -1; if (k in map) slot = map[k]; else { const sg = window.Invoice.suggestSlot(it.desc, master, g => master.groupRates[g]); slot = sg.slot; } return { desc: it.desc, hsn: it.hsn || '', ctn: it.ctn, unit: it.unit || '', rate: it.rate, amount: it.amount, gst: it.gst ?? '', slot }; });
          editPurchase({ id: A.uid('pur'), date: inv.date || ym + '-01', supplier: inv.supplier || '', billNo: inv.billNo || '', shipTo: inv.shipTo || '', direct: !!(inv.shipTo && !/al\s*falah/i.test(inv.shipTo)), items, taxable: inv.taxable, cgst: inv.cgst, sgst: inv.sgst, igst: inv.igst, roundOff: inv.roundOff, tcs: inv.tcs || 0, total: inv.total, statedCtn: inv.statedCtn, format: inv.format, warnings: inv.warnings, fileName: f.name }, master);
        } catch (err) { console.error(err); toast(f.name + ': ' + errMsg(err), 4000); }
      }
    };
    const tot = list.reduce((a, b) => a + C.num(b.total), 0), ctn = list.reduce((a, b) => a + (b.items || []).reduce((x, it) => x + C.num(it.ctn), 0), 0);
    $('#pb').innerHTML = `<div class="stats"><div class="stat"><span>${t('Bills')}</span><b>${list.length}</b></div><div class="stat"><span>${t('Cartons')}</span><b>${fmt(ctn)}</b></div><div class="stat hl"><span>${t('Purchase total')}</span><b>${money(tot)}</b></div></div>
      <div class="card"><div class="list">${list.sort((a, b) => b.date.localeCompare(a.date)).map(b => `<div class="row" data-id="${esc(b.id)}"><div class="main"><b>${esc(b.supplier)} · ${esc(b.billNo)}</b><small>${esc(b.date)} · ${fmt((b.items || []).reduce((x, it) => x + C.num(it.ctn), 0))} ctn${b.direct ? ' · ' + t('direct dispatch') : ''}${(b.items || []).some(it => !(it.slot >= 0)) ? ` · <span class="neg">${t('column not set')}</span>` : ''}</small></div><div class="amt">${money(C.num(b.total))}</div></div>`).join('') || `<p class="empty">${t('No purchase this month')}</p>`}</div></div>
      <h3>${t('Stock this month')}</h3>${stockTable(master, list, m)}`;
    $$('#pb [data-id]').forEach(r => r.onclick = () => editPurchase(list.find(b => b.id === r.dataset.id), master, true));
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
        try { await A.call('savePurchase', { purchase: out }); close(); toast(t('Purchase saved')); S.months = {}; go('purchase', { ym: out.date.slice(0, 7) }); }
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
      <div class="card"><h3>${t('Products & rates')} · ${monthName(ym)} <span class="sp"></span><button class="btn sm primary" id="msave">${t('Save rates')}</button></h3><p class="tiny" style="margin-top:-4px">${t('These rates are for this month. A new month copies the previous month.')}</p><div id="mbox"><p class="tiny">${t('Loading…')}</p></div></div></div>`;
    mb.bind();
    $('#slang').onchange = e => { I.setLang(e.target.value); renderShell(); route(); };
    $('#exp').onclick = () => exportExcel(ym);
    if (S.user.role === 'admin') usersCard(); else $('#usersCard').remove();
    const m = await bossMonth(ym, true);
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const master = JSON.parse(JSON.stringify((m.master && m.master.master) || S.master || C.defaultMaster()));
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
          close(); toast(t('Saved')); usersCard(); const b = await A.read('boot', { ym: S.ym }, 'boot'); S.salesmen = b.salesmen; } catch (e) { $('#uerr', el).textContent = errMsg(e); }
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
      const buf = await wb.xlsx.writeBuffer();
      download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName);
      toast(t('Downloaded: {file}', { file: fileName }));
    } catch (e) { console.error(e); toast(t('Export failed: {err}', { err: errMsg(e) }), 4000); }
    finally { btn.disabled = false; btn.textContent = t('Export {month} Excel', { month: monthName(ym) }); }
  }

  /* ============================================================
     GODOWN KEEPER — loading, evening return/damage, stock
     (admin / manager see the same Return screen, with ₹)
     ============================================================ */
  const GODOWN = {};
  GODOWN.loading = BOSS.loading;
  const slotPcs = (sl, c, p) => C.num(c) * (+sl.pcs || 0) + C.num(p);
  function godownFor(m, date, sid) {
    const ops = qOps('saveGodown', p => p.date === date && p.sid === sid);
    if (ops.length) { const p = ops[ops.length - 1].payload; return { rows: p.rows || [], note: p.note || '', pending: true }; }
    return (m.godown || []).find(g => g.date === date && g.sid === sid) || null;
  }
  function loadingFor(m, date, sid) {
    const ops = qOps('saveLoading', p => p.date === date && p.sid === sid);
    if (ops.length) { const p = ops[ops.length - 1].payload; return { c: p.c || [], loose: p.loose || {} }; }
    return ((m.loading || []).find(r => r.date === date && r.sid === sid) || {}).data || null;
  }

  BOSS.returns = GODOWN.returns = async function () {
    const v = $('#view'), tok = navTok;
    const date = S.opts.date || S.date; S.date = date;
    const ym = date.slice(0, 7);
    v.innerHTML = `<div class="view"><div class="bar"><h2 style="margin:0">${t('Return')}</h2><span class="sp"></span><button class="btn sm" id="rp">‹</button><input type="date" id="rd" value="${date}" style="width:auto"><button class="btn sm" id="rn">›</button></div><div id="rb"><p class="tiny">${t('Loading…')}</p></div></div>`;
    $('#rp').onclick = () => go('returns', { date: addDays(date, -1) }); $('#rn').onclick = () => go('returns', { date: addDays(date, 1) });
    $('#rd').onchange = e => e.target.value && go('returns', { date: e.target.value });
    const m = await bossMonth(ym, true);
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    if (S.view !== 'returns' || S.date !== date) return;
    const master = (m.master && m.master.master) || S.master || C.defaultMaster();
    const sms = S.salesmen || [];
    if (!sms.length) { $('#rb').innerHTML = `<div class="banner">${t('Add salesmen first in Settings → Users.')}</div>`; return; }
    const pick = [S.opts.sid, S.retSid].find(id => id && sms.some(x => x.id === id)) || (sms.find(x => loadingFor(m, date, x.id)) || sms[0]).id;
    const sid = S.retSid = pick;
    const statusOf = id => ((m.daily || []).find(d => d.date === date && d.sid === id) || {}).status;
    const L = loadingFor(m, date, sid), G = godownFor(m, date, sid);
    const locked = statusOf(sid) === 'approved' && !isBoss();
    const boss = isBoss();
    const rs = {}; ((G && G.rows) || []).forEach(r => rs[r.slot] = { rc: r.rc || '', rp: r.rp || '', dp: r.dp || '' });
    let note = (G && G.note) || '', showAll = false;
    const loadedC = i => C.num(L && L.c && L.c[i]);
    const looseOf = g => C.num(L && L.loose && L.loose[g]);
    const slots = master.slots.map((sl, i) => ({ sl, i })).filter(x => x.sl.label && x.sl.pcs > 0);
    const picker = sms.map(x => { const g = godownFor(m, date, x.id), l = loadingFor(m, date, x.id);
      return `<button data-sid="${esc(x.id)}" class="${x.id === sid ? 'on' : ''} ${g ? 'done' : ''}">${esc(x.name)}<small>${g ? '✓ ' + t('Return done') : l ? t('Loaded') : t('No loading')}</small></button>`; }).join('');
    const looseTxt = L ? C.GROUPS.filter(g => looseOf(g.id)).map(g => `${g.name}: ${looseOf(g.id)} pcs`).join(' · ') : '';
    $('#rb').innerHTML = `<div class="smpick" id="smp">${picker}</div>
      ${locked ? `<div class="banner">${t('Approved — only the manager can change it')}</div>` : ''}
      <div class="card"><h3>${esc(smName(sid))} <span class="sp"></span><label class="tiny" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="rall" style="width:auto"> ${t('Show all products')}</label></h3>
        ${looseTxt ? `<p class="tiny" style="margin:-4px 0 6px">${t('Loose pcs loaded')}: ${esc(looseTxt)}</p>` : ''}
        <div class="rhead"><span>${t('Product')}</span><span>${t('Went')}</span><span>${t('Back ctn')}</span><span>${t('Back pcs')}</span><span>${t('Damage pcs')}</span></div>
        <div id="rlist"></div>
        <label class="f" style="margin-top:10px">${t('Note')}<input id="rnote" value="${esc(note)}" ${locked ? 'disabled' : ''} placeholder="${t('e.g. 2 packets torn')}"></label>
        <div id="rsum" class="tiny" style="margin-top:10px"></div>
        <div class="acts" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn" id="rsave" ${locked ? 'disabled' : ''}>${t('Save')}</button><button class="btn primary" id="rnext" ${locked ? 'disabled' : ''}>${t('Save & next salesman')}</button></div>
      </div>`;
    $$('#smp button').forEach(b => b.onclick = () => go('returns', { date, sid: b.dataset.sid }));
    if (G && G.pending) $('#rsum').insertAdjacentHTML('beforebegin', `<p class="tiny neg">${t('sync pending')}</p>`);
    const rowHas = i => rs[i] && (C.num(rs[i].rc) || C.num(rs[i].rp) || C.num(rs[i].dp));
    const over = x => { const r = rs[x.i]; if (!r) return false; const back = slotPcs(x.sl, r.rc, r.rp) + C.num(r.dp); return back > loadedC(x.i) * x.sl.pcs && !looseOf(x.sl.group); };
    const sum = () => {
      let rp = 0, dp = 0, rtn = 0, d7 = 0, d416 = 0, overN = 0;
      slots.forEach(x => { const r = rs[x.i]; if (!r) return; const q = slotPcs(x.sl, r.rc, r.rp), d = C.num(r.dp), rate = rateOf(master, x.i);
        rp += q; dp += d; rtn += q * rate; if (x.sl.group === 'AU') d7 += d; else if (x.sl.group === 'AS') d416 += d; else rtn += d * rate; if (over(x)) overN++; });
      $('#rsum').innerHTML = `${t('Back')}: <b>${fmt(rp)} pcs</b> · ${t('Damage')}: <b>${fmt(dp)} pcs</b>` +
        (boss ? ` · RTN <b>${money(r2(rtn))}</b>${d7 ? ` · DMG ₹7: ${fmt(d7)} pcs` : ''}${d416 ? ` · DMG ₹4.16: ${fmt(d416)} pcs` : ''}` : '') +
        (overN ? `<br><span class="neg">${t('{n} products: more came back than went out — check once.', { n: overN })}</span>` : '');
    };
    const draw = () => {
      const vis = slots.filter(x => showAll || loadedC(x.i) || rowHas(x.i));
      $('#rlist').innerHTML = vis.map(x => { const r = rs[x.i] || {};
        return `<div class="rprod ${rowHas(x.i) ? 'has' : ''} ${over(x) ? 'over' : ''}" data-i="${x.i}"><div class="nm"><b>${esc(x.sl.label)}</b><small>${x.sl.pcs} pcs/ctn</small></div><div class="gone">${fmtZ(loadedC(x.i), 1).replace(/\.0$/, '')}</div>
          <input data-f="rc" inputmode="decimal" value="${esc(r.rc || '')}" ${locked ? 'disabled' : ''} aria-label="${t('Back ctn')}"><input data-f="rp" inputmode="numeric" value="${esc(r.rp || '')}" ${locked ? 'disabled' : ''} aria-label="${t('Back pcs')}"><input data-f="dp" inputmode="numeric" value="${esc(r.dp || '')}" ${locked ? 'disabled' : ''} aria-label="${t('Damage pcs')}"></div>`; }).join('')
        || `<p class="empty">${t('No loading for this salesman on this day. Tick "Show all products" to enter a return anyway.')}</p>`;
      $$('#rlist .rprod').forEach(row => { const i = +row.dataset.i;
        $$('input', row).forEach(inp => inp.oninput = () => { rs[i] = rs[i] || { rc: '', rp: '', dp: '' }; rs[i][inp.dataset.f] = inp.value.trim(); markExpr(inp);
          const x = slots.find(y => y.i === i); row.classList.toggle('has', !!rowHas(i)); row.classList.toggle('over', over(x)); sum(); }); });
      sum();
    };
    draw();
    $('#rall').onchange = e => { showAll = e.target.checked; draw(); };
    $('#rnote').oninput = e => note = e.target.value;
    const save = next => {
      if ($$('#rlist input.bad').length) return toast(t('A number in a red box is wrong'));
      const rows = Object.keys(rs).filter(i => rowHas(i)).map(i => ({ slot: +i, rc: rs[i].rc, rp: rs[i].rp, dp: rs[i].dp }));
      A.write('saveGodown', { date, sid, rows, note }, `${t('Return')} ${smName(sid)} ${date}`);
      toast(rows.length ? t('Return saved') : t('Return cleared'));
      const idx = sms.findIndex(x => x.id === sid);
      if (next && idx < sms.length - 1) go('returns', { date, sid: sms[idx + 1].id }); else go('returns', { date, sid });
    };
    $('#rsave').onclick = () => save(false);
    $('#rnext').onclick = () => save(true);
  };

  /** product-wise stock movement for a month: received (godown) + came back − loaded */
  function stockTable(master, purchases, m) {
    const N = C.SLOT_COUNT, rec = new Array(N).fill(0), back = new Array(N).fill(0), dmg = new Array(N).fill(0), load = new Array(N).fill(0);
    (purchases || []).forEach(b => { if (b.direct) return; (b.items || []).forEach(it => { if (it.slot >= 0 && it.slot < N) rec[it.slot] += C.num(it.ctn); }); });
    (m.loading || []).forEach(r => (r.data.c || []).forEach((x, i) => { if (i < N) load[i] += C.num(x); }));
    (m.godown || []).forEach(g => (g.rows || []).forEach(r => { const sl = master.slots[r.slot]; if (!sl) return; back[r.slot] += slotPcs(sl, r.rc, r.rp) / (sl.pcs || 1); dmg[r.slot] += C.num(r.dp); }));
    const rows = master.slots.map((sl, i) => ({ sl, i })).filter(x => x.sl.label && (rec[x.i] || back[x.i] || load[x.i] || dmg[x.i]));
    if (!rows.length) return `<p class="empty">${t('No stock movement this month yet.')}</p>`;
    const f1 = v => fmt(v, Math.abs(v % 1) > 0.004 ? 2 : 0);
    const T = { rec: 0, back: 0, load: 0, left: 0, dmg: 0 };
    const body = rows.map(x => { const left = rec[x.i] + back[x.i] - load[x.i];
      T.rec += rec[x.i]; T.back += back[x.i]; T.load += load[x.i]; T.left += left; T.dmg += dmg[x.i];
      return `<tr><td class="l stick">${esc(x.sl.label)}</td><td class="n">${rec[x.i] ? f1(rec[x.i]) : ''}</td><td class="n">${back[x.i] ? f1(back[x.i]) : ''}</td><td class="n">${load[x.i] ? f1(load[x.i]) : ''}</td><td class="n ${left < -0.04 ? 'neg' : ''}"><b>${f1(left)}</b></td><td class="n">${dmg[x.i] ? fmt(dmg[x.i]) : ''}</td></tr>`; }).join('');
    return `<div class="tw" style="max-height:none"><table class="g"><thead><tr><th class="stick" style="text-align:left">${t('Product')}</th><th class="n">${t('Came in')}<br><span class="tiny">ctn</span></th><th class="n">${t('Came back')}<br><span class="tiny">ctn</span></th><th class="n">${t('Went')}<br><span class="tiny">ctn</span></th><th class="n">${t('Left')}<br><span class="tiny">ctn</span></th><th class="n">${t('Damage')}<br><span class="tiny">pcs</span></th></tr></thead>
      <tbody>${body}</tbody><tfoot><tr><td class="stick">${t('Total')}</td><td class="n">${f1(T.rec)}</td><td class="n">${f1(T.back)}</td><td class="n">${f1(T.load)}</td><td class="n">${f1(T.left)}</td><td class="n">${fmt(T.dmg)}</td></tr></tfoot></table></div>
      <p class="tiny">${t('Left = received this month + came back − went out. Stock lying in the godown before the month started is not included. Damaged pieces are not counted in Left.')}</p>`;
  }
  GODOWN.stock = async function () {
    const v = $('#view'), tok = navTok;
    const ym = S.opts.ym || S.date.slice(0, 7);
    const mb = monthBar('gs', ym, n => go('stock', { ym: n }));
    v.innerHTML = `<div class="view"><h2>${t('Stock')}</h2>${mb.html}<div id="gsb"><p class="tiny">${t('Loading…')}</p></div></div>`;
    mb.bind();
    const [list, m] = await Promise.all([A.read('purchases', { ym }, 'purch_' + ym), bossMonth(ym, true)]);
    if (tok !== navTok) return;                 // user moved to another screen meanwhile
    const master = (m.master && m.master.master) || S.master || C.defaultMaster();
    const bills = list.filter(b => !b.direct);
    $('#gsb').innerHTML = `<div class="stats"><div class="stat"><span>${t('Bills')}</span><b>${bills.length}</b></div><div class="stat"><span>${t('Cartons')}</span><b>${fmt(bills.reduce((a, b) => a + (b.items || []).reduce((x, it) => x + C.num(it.ctn), 0), 0))}</b></div></div>${stockTable(master, list, m)}`;
  };

  window.__dfdebug = { S, buildState, effective };
  start();
})();
