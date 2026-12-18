/* Envío de pendientes a Google Sheets. Lo usan la app y el service worker (envío en segundo plano). */
self.EPPSync = (() => {
  const TABLES = ['Inspecciones', 'Hallazgos', 'Seguimiento', 'Usuarios', 'Sitios', 'Mitigaciones', 'AccEmpresas', 'AccItems', 'AccDocs', 'AccEntradas'];
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('epp-solem', 6);
      r.onupgradeneeded = () => {
        const d = r.result, mk = (n, k) => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: k }); };
        TABLES.forEach(t => mk(t, 'id')); mk('outbox', 'k'); mk('photos', 'id'); mk('meta', 'k'); mk('AccFotos', 'id');
      };
      r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); dbp = null; }; res(d); };
      r.onerror = () => { dbp = null; rej(r.error); };
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode), s = t.objectStore(store); let out;
      const r = fn(s); if (r) r.onsuccess = () => out = r.result;
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
    });
  }
  const get = (s, k) => tx(s, 'readonly', st => st.get(k));
  const all = s => tx(s, 'readonly', st => st.getAll());
  const put = (s, v) => tx(s, 'readwrite', st => st.put(v));
  const del = (s, k) => tx(s, 'readwrite', st => st.delete(k));

  async function swapPhoto(localId, url) {
    for (const t of TABLES) {
      for (const r of await all(t)) {
        let ch = false;
        for (const k in r) if (r[k] === localId) { r[k] = url; ch = true; }
        if (ch) await put(t, r);
      }
    }
    await del('photos', localId);
  }

  // Un solo envío a la vez (app y segundo plano) para no duplicar fotos.
  function locked(fn) {
    if (self.navigator && navigator.locks && navigator.locks.request) return navigator.locks.request('epp-push', fn);
    return fn();
  }

  /** Envía todo lo pendiente. Devuelve {pushed, rejected[], pinError}. Lanza error si no hay red. */
  function push() {
    return locked(async () => {
      const cfg = self.EPP_CONFIG || {};
      const ses = await get('meta', 'session');
      const result = { pushed: 0, rejected: [], pinError: false };
      if (!cfg.API || !ses || !ses.user) return result;
      for (let guard = 0; guard < 50; guard++) {
        const out = await all('outbox');
        if (!out.length) break;
        const batch = [], photos = {}; let size = 0;
        for (const o of out) {
          const r = await get(o.t, o.id);
          if (!r) { await del('outbox', o.k); continue; }
          for (const v of Object.values(r)) {
            if (typeof v === 'string' && v.startsWith('local:') && !photos[v]) {
              const p = await get('photos', v); if (p) { photos[v] = p.data; size += p.data.length; }
            }
          }
          batch.push({ t: o.t, r, k: o.k, ua: r.actualizado_en, f: Array.isArray(o.f) ? o.f : null });
          if (size > 3.5e6 || batch.length >= 25) break;
        }
        if (!batch.length) break;
        const resp = await fetch(cfg.API, { method: 'POST', body: JSON.stringify({ token: cfg.TOKEN, user: ses.user, pin: ses.pin || '', ops: batch.map(b => ({ t: b.t, r: b.r, f: b.f })), photos }) });
        const res = await resp.json();
        if (res && res.error === 'pin') { result.pinError = true; return result; }
        if (!res || !res.ok) throw new Error((res && res.error) || 'Error del servidor');
        for (const [l, url] of Object.entries(res.photoMap || {})) await swapPhoto(l, url);
        for (const b of batch) {
          const cur = await get(b.t, b.r.id);
          if (!cur || cur.actualizado_en === b.ua) await del('outbox', b.k);
        }
        result.pushed += batch.length;
        result.rejected.push(...(res.rejected || []));
      }
      return result;
    });
  }
  async function pending() { return (await all('outbox')).length; }
  async function setSession(user, pin) { if (user) await put('meta', { k: 'session', user, pin: pin || '' }); else await del('meta', 'session'); }
  return { push, pending, setSession };
})();
