/* API client with an offline write-queue.
   Reads go straight to the server (and are cached); writes go into a queue that
   is flushed through the server's `sync` action whenever the phone is online.
   Every write carries a client-made id, so re-sending is safe. */
(function () {
  'use strict';
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } }
  };
  const listeners = new Set();
  const emit = () => listeners.forEach(f => { try { f(API.status()); } catch (e) { console.error(e); } });

  function apiUrl() {
    const cfg = (window.APP_CONFIG && window.APP_CONFIG.API_URL) || '';
    const own = LS.get('df_api_url', '');
    return (own || (cfg.indexOf('PASTE') === 0 ? '' : cfg)).trim();
  }
  function uid(prefix) {
    const r = (crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2));
    return (prefix ? prefix + '-' : '') + r;
  }
  /* "1,500" → "1500": the app reads commas as thousand separators, so the server gets the same number */
  const strip = v => (typeof v === 'string' ? v.replace(/,/g, '') : v);
  const stripVals = o => { if (o) Object.keys(o).forEach(k => { o[k] = strip(o[k]); }); };
  const NUMERIC = {
    saveDaily: p => stripVals(p.f),
    saveLoading: p => { if (Array.isArray(p.c)) p.c = p.c.map(strip); stripVals(p.loose); },
    saveGodown: p => (p.rows || []).forEach(r => ['rc', 'rp', 'dp'].forEach(k => { r[k] = strip(r[k]); })),
    saveBalance: p => { p.opening = strip(p.opening); (p.adj || []).forEach(a => { a.amt = strip(a.amt); }); },
    saveShop: p => { if (p.shop) p.shop.openingDue = strip(p.shop.openingDue); }
  };
  function clean(action, payload) {
    const p = JSON.parse(JSON.stringify(payload || {}));
    if (action === 'sync') (p.ops || []).forEach(o => { if (NUMERIC[o.action] && o.payload) NUMERIC[o.action](o.payload); });
    else if (NUMERIC[action]) NUMERIC[action](p);
    return p;
  }
  async function raw(action, payload, timeoutMs) {
    const url = apiUrl();
    if (!url) throw Object.assign(new Error('API link is not set'), { code: 'NOURL' });
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs || 30000);
    let res;
    try {
      res = await fetch(url, {
        method: 'POST', redirect: 'follow', signal: ctrl.signal,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },               // simple request: no CORS pre-flight
        body: JSON.stringify({ action, payload: clean(action, payload), token: LS.get('df_token', ''), device: navigator.userAgent.slice(0, 110) })
      });
    } catch (e) { throw Object.assign(new Error('No network'), { code: 'NET' }); }
    finally { clearTimeout(t); }
    let j;
    try { j = await res.json(); } catch (e) { throw Object.assign(new Error('Could not read the server reply'), { code: 'BAD' }); }
    if (!j.ok) {
      const err = Object.assign(new Error(j.error || 'Error'), { code: j.code || 'ERR' });
      if (err.code === 'AUTH') { LS.del('df_token'); emit(); window.dispatchEvent(new Event('df-auth')); }
      throw err;
    }
    return j.data;
  }

  let flushing = null;
  const API = {
    LS, uid, apiUrl,
    setApiUrl(u) { LS.set('df_api_url', String(u || '').trim()); },
    on(f) { listeners.add(f); return () => listeners.delete(f); },
    token() { return LS.get('df_token', ''); },
    user() { return LS.get('df_user', null); },
    async login(userId, pin) {
      const d = await raw('login', { userId, pin });
      LS.set('df_token', d.token); LS.set('df_user', d.user); emit();
      return d;
    },
    logout() { LS.del('df_token'); LS.del('df_user'); emit(); },
    /** read call; on network failure returns cached copy (if any) with .fromCache */
    async read(action, payload, cacheKey) {
      try {
        const d = await raw(action, payload);
        if (cacheKey) LS.set('df_c_' + cacheKey, { at: Date.now(), d });
        API.online = true; emit();
        return d;
      } catch (e) {
        if (e.code === 'NET') { API.online = false; emit(); }
        if (cacheKey && e.code === 'NET') { const c = LS.get('df_c_' + cacheKey, null); if (c) return Object.assign(c.d, { fromCache: true, cachedAt: c.at }); }
        throw e;
      }
    },
    cached(cacheKey) { const c = LS.get('df_c_' + cacheKey, null); return c ? c.d : null; },
    /** direct (online-only) write, used by admin screens */
    call: raw,
    queue() { return LS.get('df_queue', []); },
    /** queued write; label is shown in the pending list */
    write(action, payload, label) {
      const q = API.queue();
      // collapse repeated saves of the same record into one op
      const k = keyOf(action, payload);
      const i = k ? q.findIndex(o => o.k === k && !o.error) : -1;
      const op = { opId: uid('op'), action, payload, label: label || action, ts: Date.now(), k };
      if (i >= 0) q[i] = op; else q.push(op);
      LS.set('df_queue', q); emit();
      API.flush();
      return op;
    },
    dropOp(opId) { LS.set('df_queue', API.queue().filter(o => o.opId !== opId)); emit(); },
    async flush() {
      if (flushing) return flushing;
      const run = async () => {
        try {
          for (let guard = 0; guard < 20; guard++) {
            const q = API.queue().filter(o => !o.error);
            if (!q.length || !API.token()) break;
            const batch = q.slice(0, 25);
            let res;
            try { res = await raw('sync', { ops: batch.map(o => ({ opId: o.opId, action: o.action, payload: o.payload })) }, 45000); API.online = true; }
            catch (e) { if (e.code === 'NET') API.online = false; break; }
            const byId = {}; (res.results || []).forEach(r => byId[r.opId] = r);
            const now = API.queue().map(o => {
              const r = byId[o.opId];
              if (!r) return o;
              if (r.ok) return null;
              return Object.assign({}, o, { error: r.error });
            }).filter(Boolean);
            LS.set('df_queue', now); emit();
            window.dispatchEvent(new CustomEvent('df-synced', { detail: res.results }));
          }
        } finally { emit(); }
      };
      flushing = run().finally(() => { flushing = null; });   // reset only after assignment (run may finish synchronously)
      return flushing;
    },
    status() { const q = API.queue(); return { online: API.online !== false && navigator.onLine, pending: q.filter(o => !o.error).length, failed: q.filter(o => o.error).length, user: API.user() }; },
    online: true
  };
  function keyOf(action, p) {
    if (action === 'saveDaily') return 'daily|' + p.date + '|' + (p.sid || '');
    if (action === 'saveLoading') return 'load|' + p.date + '|' + p.sid;
    if (action === 'saveBill') return 'bill|' + (p.bill && p.bill.id);
    if (action === 'saveShop') return 'shop|' + (p.shop && p.shop.id);
    if (action === 'savePayment') return 'pay|' + (p.payment && p.payment.id);
    if (action === 'saveBalance') return 'bal|' + p.ym + '|' + p.sid;
    if (action === 'saveGodown') return 'gd|' + p.date + '|' + p.sid;
    if (action === 'saveStockIn') return 'in|' + (p.stockIn && p.stockIn.id);
    return null;
  }
  window.addEventListener('online', () => { API.online = true; emit(); API.flush(); });
  window.addEventListener('offline', () => { API.online = false; emit(); });
  setInterval(() => { if (API.queue().some(o => !o.error)) API.flush(); }, 30000);
  window.API = API;
})();
