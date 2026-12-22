/* Inspección diaria de EPP · Solem 1 y Solem 2 — app offline con sincronización a Google Sheets */
'use strict';
const CFG = self.EPP_CONFIG || window.EPP_CONFIG || {};
const SECS = [
  { k: 'gen', t: 'Equipo de protección personal', items: [['casco', 'Casco de seguridad'], ['lentes', 'Lentes de seguridad'], ['chaleco', 'Chaleco con reflejantes'], ['playera', 'Playera manga larga'], ['guantes_mec', 'Guantes protección mecánica'], ['pantalon', 'Pantalón en buen estado'], ['polainas', 'Polainas viboreras'], ['botas_seg', 'Botas de seguridad']] },
  { k: 'esp', t: 'EPP específico', items: [['guantes_c0', 'Guantes Clase 0 (3 capas)'], ['loto', 'Candados LOTO (2) y tarjetas'], ['tapete', 'Tapete / banqueta'], ['careta', 'Casco con careta anti arco eléctrico'], ['impermeable', 'Impermeable'], ['botas_hule', 'Botas de hule']] },
  { k: 'her', t: 'Herramientas de trabajo', items: [['caja', 'Caja de herramientas ordenada y limpia'], ['completas', 'Herramientas completas'], ['mecanica', 'Estado de herramienta mecánica'], ['electrica', 'Estado de herramienta eléctrica con aislamiento'], ['multimetro', 'Multímetro']] }
];
const ITEMS = SECS.flatMap(s => s.items);
const ITEM_NAME = Object.fromEntries(ITEMS);
const RATES = ['B', 'R', 'M', 'N/A'];
const TABLES = ['Inspecciones', 'Hallazgos', 'Seguimiento', 'Usuarios', 'Sitios', 'Mitigaciones', 'AccEmpresas', 'AccItems', 'AccDocs', 'AccEntradas'];
const PLANTAS = ['Solem 1', 'Solem 2'];
const TIEMPOS = [1, 3, 7, 15, 30];
// Clasificación y plazos del procedimiento (6.4 y 6.5)
const PRIOS = [['Alta', 'Inmediato'], ['Media', 'Máx. 10 días hábiles'], ['Baja', 'Máx. 30 días naturales'], ['Crítico', 'Riesgo significativo']];
const PRIO_DESC = Object.fromEntries(PRIOS);
const isPrio = v => !!PRIO_DESC[v];
function addBusinessDays(s, n) { const [y, m, d] = s.split('-').map(Number); const dt = new Date(y, m - 1, d); while (n > 0) { dt.setDate(dt.getDate() + 1); const w = dt.getDay(); if (w !== 0 && w !== 6) n--; } return ymd(dt); }
function plazo(fecha, p) { return p === 'Media' ? addBusinessDays(fecha, 10) : p === 'Baja' ? addDays(fecha, 30) : fecha; }
function prioChips(key, cur, attr) {
  return `<div class="dias prio ${isPrio(cur) ? '' : 'need'}"><span>Clasificación (6.5):</span>${PRIOS.map(([p, d]) => `<button class="chip sm pr-${p === 'Crítico' ? 'C' : p[0]} ${cur === p ? 'on' : ''}" data-${attr}="${key}" data-d="${p}">${p}<small>${d}</small></button>`).join('')}
    ${cur === 'Crítico' ? '<p class="crit">Riesgo significativo: aplica controles de inmediato y, si no es posible trabajar en condiciones seguras, suspende la actividad. Después del guardado registra la <b>Mitigación de Riesgo Crítico</b> desde el hallazgo.</p>' : ''}</div>`;
}
// "Equipo: Media | Otro: 7 días" → { 'Equipo': 'Media', 'Otro': '7 días' }
function parseTC(r) { const out = {}; String(r.tiempo_cierre || '').split(' | ').forEach(p => { const m = p.match(/^(.*): (Alta|Media|Baja|Crítico|\d+ días)$/); if (m) out[m[1]] = m[2]; }); return out; }
const tcTxt = v => !v ? '' : isPrio(v) ? `Prioridad ${v} (${PRIO_DESC[v].toLowerCase()})` : `Cierre estimado: ${v}`;

/* ---------------- utilidades ---------------- */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return ymd(new Date(y, m - 1, d + n)); };
const fmtD = s => { if (!s) return '—'; const [y, m, d] = String(s).slice(0, 10).split('-'); return d && m ? `${d}/${m}/${y}` : s; };
const rnd = n => Math.random().toString(36).slice(2, 2 + n).toUpperCase().padEnd(n, '0');
const uid = p => p + '-' + Date.now().toString(36).toUpperCase() + rnd(4);
const folio = p => { const d = new Date(); return `${p}-${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${rnd(4)}`; };
const nowISO = () => new Date().toISOString();
const daysBetween = (a, b) => { const A = new Date(a + 'T00:00:00'), B = new Date(b + 'T00:00:00'); return Math.round((B - A) / 864e5); };
async function sha256(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
const pinHash = (id, pin) => sha256('epp:' + id + ':' + pin);
async function pinOk(u, pin) { if (!u.pin_hash || !pin) return false; return u.pin_hash === await pinHash(u.id, pin) || u.pin_hash === await sha256(pin); }
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }, del(k) { try { localStorage.removeItem(k); } catch (e) { } } };

/* ---------------- IndexedDB ---------------- */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('epp-solem', 6);
      r.onupgradeneeded = () => {
        const d = r.result, mk = (n, k) => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: k }); };
        TABLES.forEach(t => mk(t, 'id')); mk('outbox', 'k'); mk('photos', 'id'); mk('meta', 'k'); mk('AccFotos', 'id');
      };
      r.onblocked = () => { const m = document.getElementById('main'); if (m) m.innerHTML = '<section class="view"><p class="empty">Actualizando la app… si tarda, ciérrala por completo y vuelve a abrirla.</p></section>'; };
      r.onsuccess = () => { this.db = r.result; this.db.onversionchange = () => { this.db.close(); location.reload(); }; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode); const s = t.objectStore(store); let out;
      const r = fn(s); if (r) r.onsuccess = () => out = r.result;
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
    });
  },
  get(s, k) { return this.tx(s, 'readonly', st => st.get(k)); },
  all(s) { return this.tx(s, 'readonly', st => st.getAll()); },
  put(s, v) { return this.tx(s, 'readwrite', st => st.put(v)); },
  del(s, k) { return this.tx(s, 'readwrite', st => st.delete(k)); },
  replaceAll(s, rows) { return this.tx(s, 'readwrite', st => { st.clear(); rows.forEach(r => st.put(r)); }); }
};

/* ---------------- estado ---------------- */
const S = { Inspecciones: [], Hallazgos: [], Seguimiento: [], Usuarios: [], Sitios: [], Mitigaciones: [], AccEmpresas: [], AccItems: [], AccDocs: [], AccEntradas: [], photos: {}, fotos: {}, pending: 0, me: null, pin: null, lastSync: null, syncing: false, syncErr: '', view: 'inicio', hFilter: 'pend', editId: null };
const live = t => S[t].filter(r => r.eliminado !== 'TRUE');
const isCoord = () => S.me && S.me.rol === 'coordinador';

async function loadLocal() {
  for (const t of TABLES) S[t] = await DB.all(t);
  const ph = await DB.all('photos'); S.photos = Object.fromEntries(ph.map(p => [p.id, p.data]));
  S.fotos = Object.fromEntries((await DB.all('AccFotos')).filter(f => f.eliminado !== 'TRUE').map(f => [f.id, f.foto]));
  S.pending = (await DB.all('outbox')).length;
  const m = await DB.get('meta', 'lastSync'); S.lastSync = m ? m.v : null;
}

const freshR = (t, r) => S[t].find(x => x.id === r.id) || r;
async function save(t, rec, { silent } = {}) {
  if (isVis()) { bloqueoVisita(); throw new Error('visitante'); }
  if (isLector() && t !== 'AccEntradas') { toast('El usuario Lector QR solo consulta; no puede modificar nada', true); throw new Error('lector'); }
  const prev = S[t].find(r => r.id === rec.id), k = t + ':' + rec.id;
  const ob = await DB.get('outbox', k);
  let f = null; // null = registro completo (nuevo)
  if (prev && prev !== rec && !(ob && !Array.isArray(ob.f))) {
    const ch = Object.keys(rec).filter(x => x !== 'actualizado_en' && String(rec[x] ?? '') !== String(prev[x] ?? ''));
    f = ch.length ? [...new Set([...((ob && ob.f) || []), ...ch])] : ((ob && ob.f) || null);
  }
  rec.actualizado_en = nowISO();
  await DB.put(t, rec);
  await DB.put('outbox', { k, t, id: rec.id, f });
  const i = S[t].findIndex(r => r.id === rec.id);
  if (i >= 0) S[t][i] = rec; else S[t].push(rec);
  S.pending = (await DB.all('outbox')).length;
  if (!silent) { render(); queueSync(); }
}

async function savePhoto(dataUrl) {
  const id = 'local:' + uid('F');
  await DB.put('photos', { id, data: dataUrl });
  S.photos[id] = dataUrl;
  return id;
}
const photoSrc = v => !v ? '' : String(v).startsWith('local:') ? (S.photos[v] || '') : v;

/* ---------------- sincronización ---------------- */
let syncTimer = null;
function queueSync(ms = 800) { clearTimeout(syncTimer); syncTimer = setTimeout(sync, ms); bgSync(); }
// Envío en segundo plano: el teléfono lo hace en cuanto recupera internet, aunque la app esté cerrada (Android/Chrome).
function bgSync() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.ready.then(r => r.sync && r.sync.register('epp-push')).catch(() => { });
}

async function api(method, body) {
  if (method === 'GET') {
    const r = await fetch(CFG.API + '?token=' + encodeURIComponent(CFG.TOKEN) + '&t=' + Date.now(), { cache: 'no-store' });
    return r.json();
  }
  const r = await fetch(CFG.API, { method: 'POST', body: JSON.stringify(body) });
  return r.json();
}

async function sync() {
  if (S.syncing) return;
  if (!CFG.API) { S.syncErr = 'Falta configurar la conexión con Google Sheets'; status(); return; }
  if (!navigator.onLine) { status(); return; }
  S.syncing = true; S.syncErr = ''; status();
  try {
    // 1) enviar pendientes (mismo código que usa el envío en segundo plano)
    if (S.me) await EPPSync.setSession(S.me.nombre, S.pin);
    const pr = await EPPSync.push();
    if (pr.pinError) { S.syncing = false; S.loginMsg = 'Tu PIN cambió o no es válido. Vuelve a entrar; tus capturas siguen guardadas en el teléfono.'; logout(); return; }
    if (pr.rejected.length) toast('No se guardaron ' + pr.rejected.length + ' cambio(s): ' + pr.rejected[0].why, true);
    if (pr.pushed) await loadLocal();
    // 2) traer todo
    const fd = await DB.get('meta', 'fotosDesde');
    const data = S.me && S.pin ? await api('POST', { action: 'pull', token: CFG.TOKEN, user: S.me.nombre, pin: S.pin, fotosDesde: fd ? fd.v : '' }) : await api('GET');
    if (!data || !data.ok) throw new Error(data && data.error || 'Error al descargar');
    const pend = new Set((await DB.all('outbox')).map(o => o.k));
    for (const t of TABLES) {
      const server = data[t] || [];
      const local = await DB.all(t);
      const keep = local.filter(r => pend.has(t + ':' + r.id));
      const ids = new Set(keep.map(r => r.id));
      const rows = server.filter(r => !ids.has(r.id)).concat(keep);
      await DB.replaceAll(t, rows);
      S[t] = rows;
    }
    // Fotografías para el lector QR: solo llegan las nuevas o cambiadas y se guardan en el teléfono (funcionan sin internet)
    if (data.acceso && Array.isArray(data.AccFotos)) {
      for (const f of data.AccFotos) { await DB.put('AccFotos', f); if (f.eliminado === 'TRUE') delete S.fotos[f.id]; else S.fotos[f.id] = f.foto; }
      await DB.put('meta', { k: 'fotosDesde', v: new Date(new Date(data.serverTime).getTime() - 5 * 60000).toISOString() });
    } else if (!data.acceso) { await DB.replaceAll('AccFotos', []); await DB.del('meta', 'fotosDesde'); S.fotos = {}; }
    S.lastSync = nowISO(); await DB.put('meta', { k: 'lastSync', v: S.lastSync });
    if (isCoord()) unifyNames().catch(() => { });
    // ficha abierta (sin formulario encima): se vuelve a pintar con los datos nuevos
    if (S.modalRef && !$('#modalWrap').classList.contains('hide') && !$('#mOk') && !$('#cOk')) { try { S.modalRef[0](S.modalRef[1]); } catch (e) { } }
    S.pending = (await DB.all('outbox')).length;
    if (S.me) { const u = S.Usuarios.find(x => x.id === S.me.id); if (u && (u.eliminado === 'TRUE' || u.activo === 'No') && u.rol !== 'coordinador') { S.me = null; S.pin = null; localStorage.removeItem('epp_me'); EPPSync.setSession('', ''); S.loginMsg = 'Tu usuario fue dado de baja por el coordinador.'; } else if (u) { S.me = u; ls.set('epp_me', { id: u.id, pin: S.pin }); } }
  } catch (e) {
    S.syncErr = navigator.onLine ? 'Sin respuesta del servidor; se reintentará en unos segundos.' : '';
    bgSync(); queueSync(30000);
  }
  S.syncing = false; render();
}

async function swapPhoto(localId, url) {
  for (const t of TABLES) {
    for (const r of S[t]) {
      let changed = false;
      for (const k in r) if (r[k] === localId) { r[k] = url; changed = true; }
      if (changed) await DB.put(t, r);
    }
  }
  await DB.del('photos', localId); delete S.photos[localId];
}

function status() {
  const el = $('#sync'); if (!el) return;
  const on = navigator.onLine;
  const p = S.pending;
  let txt;
  if (S.syncing) txt = 'Sincronizando…';
  else if (S.syncErr) txt = S.syncErr;
  else if (!on) txt = 'Sin conexión · ' + (p ? p + ' cambio(s) se enviarán al tener señal' : 'todo guardado en el teléfono');
  else txt = 'Sincronizado' + (S.lastSync ? ' ' + fmtD(S.lastSync.slice(0, 10)) + ' ' + hm(new Date(S.lastSync)) : '') + (p ? ' · ' + p + ' pendiente(s)' : '');
  el.innerHTML = `<span class="dot ${on ? (S.syncErr ? 'warn' : 'ok') : 'off'}"></span>${esc(txt)} · ${S.mod === 'epp' ? live('Inspecciones').length + ' inspecciones de EPP' : S.mod === 'sitio' ? live('Sitios').length + ' inspecciones de sitio' : S.mod === 'obs' ? live('Hallazgos').length + ' observaciones HSE' : S.mod === 'mrc' ? live('Mitigaciones').length + ' mitigaciones' : S.mod === 'lector' ? live('AccItems').length + ' personas / vehículos en este teléfono' : S.mod === 'acc' ? live('AccEmpresas').length + ' empresas · ' + live('AccItems').filter(i => i.tipo === 'personal').length + ' personas registradas' : live('Inspecciones').length + ' EPP · ' + live('Sitios').length + ' sitios · ' + live('Hallazgos').length + ' observaciones · ' + live('Mitigaciones').length + ' mitigaciones'} <button class="lnk" id="btnSync">Sincronizar</button>`;
  $('#btnSync').onclick = () => sync();
}

/* ---------------- login ---------------- */
function renderLogin() {
  const users = live('Usuarios').filter(u => u.activo !== 'No').sort((a, b) => a.rol === b.rol ? a.nombre.localeCompare(b.nombre) : a.rol === 'coordinador' ? -1 : 1);
  $('#nav').innerHTML = ''; $('#modbar').innerHTML = ''; document.body.dataset.mod = 'login';
  $('#who').innerHTML = '';
  $('#main').innerHTML = `<section class="view login">
    <h2>¿Quién realiza la inspección?</h2>${S.loginMsg ? `<p class="err">${esc(S.loginMsg)}</p>` : ''}
    ${users.length ? `<p class="mut">Elige tu nombre. Esta app funciona sin señal; tus registros se suben solos cuando haya internet.</p>
    <div class="ulist">${users.map(u => `<button class="ubtn" data-id="${esc(u.id)}"><b>${esc(u.nombre)}</b><span>${ROLES[u.rol] || 'Supervisor'}</span></button>`).join('')}</div>
    <div id="pinBox" class="hide"><label class="f" id="pinLbl">PIN<input id="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8"></label><div class="row"><button class="btn pri" id="pinOk">Entrar</button><button class="btn" id="pinCancel">Cancelar</button></div><p id="pinErr" class="err"></p></div>`
      : `<p class="mut">Para el primer uso conéctate a internet: la app descargará la lista de supervisores.</p><button class="btn pri" id="retry">Reintentar</button>`}
  </section>`;
  let sel = null;
  $$('.ubtn').forEach(b => b.onclick = () => {
    sel = users.find(u => u.id === b.dataset.id);
    $$('.ubtn').forEach(x => x.classList.toggle('sel', x === b));
    $('#pinErr').textContent = sel.pin_hash ? '' : 'Aún no tienes PIN. Pide al coordinador que te lo asigne en Usuarios.';
    $('#pinLbl').firstChild.textContent = 'PIN de ' + sel.nombre;
    $('#pinBox').classList.remove('hide'); $('#pin').value = ''; $('#pin').focus();
  });
  const ok = async () => {
    const pin = $('#pin').value.trim();
    if (await pinOk(sel, pin)) login(sel, pin); else $('#pinErr').textContent = sel.pin_hash ? 'PIN incorrecto' : 'Aún no tienes PIN. Pide al coordinador que te lo asigne en Usuarios.';
  };
  if ($('#pinOk')) { $('#pinOk').onclick = ok; $('#pin').onkeydown = e => { if (e.key === 'Enter') ok(); }; $('#pinCancel').onclick = () => $('#pinBox').classList.add('hide'); }
  if ($('#retry')) $('#retry').onclick = () => sync();
}
function login(u, pin) { S.loginMsg = ''; S.me = u; S.pin = pin; ls.set('epp_me', { id: u.id, pin }); EPPSync.setSession(u.nombre, pin); location.hash = '#inicio'; render(); queueSync(100); }
function logout() { S.me = null; S.pin = null; ls.del('epp_me'); render(); }

/* ---------------- router / shell ---------------- */
const MODS = { lector: '📷 Lector QR de acceso', acc: '🪪 Documentación de acceso', epp: '🦺 Inspección de EPP', sitio: '🏗️ Inspección de sitio de trabajo', obs: '👁️ Observación HSE', mrc: '⛔ Mitigación de riesgos críticos', firmas: '✍️ Firmas del Responsable de planta' };
function navItems(mod = S.mod) {
  if (!MODS[mod]) return [];
  if (isSupCt() && (mod === 'acc' || mod === 'lector')) return [];
  if (mod === 'lector') return [['escanear', 'Escanear QR'], ['entradas', 'Entradas y salidas'], ['consulta', 'Consulta']];
  if (isLector()) return [];   // el Lector QR (caseta) solo escanea y consulta
  if (mod === 'firmas') return isRP() ? [['pendientes', 'Pendientes de firma'], ['firmados', 'Firmados'], ['mifirma', 'Mi firma']] : [];
  if (mod === 'acc') { if (isVis()) return [['empresas', 'Empresas'], ['consulta', 'Consulta de acceso']]; const a = [['empresas', 'Empresas'], ['revisar', `Por revisar`], ['consulta', 'Consulta de acceso']]; if (isCoord()) a.push(['usuarios', 'Usuarios']); return a; }
  const n = mod === 'obs' ? [['nuevaobs', 'Nueva observación'], ['hallazgos', 'Observaciones']]
    : mod === 'mrc' ? [['nuevamrc', 'Nueva mitigación'], ['mitigaciones', 'Mitigaciones']]
      : [[mod === 'epp' ? 'nueva' : 'captura', 'Nueva inspección'], ['hallazgos', 'Hallazgos'], ['historial', 'Historial']];
  if (isRP()) n.shift(); // el Responsable de planta consulta y firma; no captura (no aplica a Documentación de acceso)
  if (canView() && mod !== 'mrc') n.push(['reportes', 'Reportes']);
  if (isCoord()) n.push(['usuarios', 'Usuarios']);
  return n;
}
// Hallazgos del módulo activo: EPP y sitios no se mezclan; Observación HSE los reúne todos
// Las Observaciones HSE capturadas con el peligro "EPP" también aparecen en EPP (mismo registro: avances y cierre se ven igual en ambos)
const obsEPP = h => origenH(h) === 'manual' && splitL(h.peligros).includes('EPP') && h.tipo_obs !== 'Observación positiva';
const modH = (mod = S.mod) => mod === 'obs' ? live('Hallazgos') : live('Hallazgos').filter(h => origenH(h) === mod || (mod === 'epp' && obsEPP(h)));
function render() {
  { const m = (location.hash || '').slice(1).split('/')[0]; S.mod = MODS[m] ? m : null; }
  status();
  if (!S.me) return renderLogin();
  if (isLector() && !/^#lector\//.test(location.hash)) { history.replaceState(null, '', '#lector/escanear'); }
  if (isSupCt() && /^#(acc|lector)\//.test(location.hash)) { history.replaceState(null, '', '#inicio'); }
  if (S.lectorStream && !/^#lector\/escanear/.test(location.hash)) lectorStop();
  const [m, v] = (location.hash || '#inicio').slice(1).split('/');
  S.mod = MODS[m] ? m : null;
  S.view = S.mod && navItems().length ? (navItems().some(n => n[0] === v) ? v : navItems()[0][0]) : 'inicio';
  if (!navItems().length) S.mod = null;
  document.body.dataset.mod = S.mod || 'inicio';
  const hst = S.mod ? hallStats(modH()) : null, open = hst ? hst.vencidos + hst.pend : 0;
  $('#modbar').innerHTML = S.mod ? `${isLector() ? '' : '<a href="#inicio" class="home">‹ Inicio</a>'}<span class="modname">${MODS[S.mod]}</span>` : '';
  const nav = $('#nav'); nav.innerHTML = navItems().map(([k, t]) => `<a href="#${S.mod}/${k}" class="${S.view === k ? 'on' : ''}">${t}${k === 'hallazgos' && open ? `<span class="ct">${open}</span>` : ''}${k === 'revisar' && accPendientes().length ? `<span class="ct">${accPendientes().length}</span>` : ''}</a>`).join('');
  nav.scrollLeft = 0; const on = nav.querySelector('.on'); if (on && on.offsetLeft + on.offsetWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - 20;
  $('#who').innerHTML = `${esc(S.me.nombre)} · ${ROLES[S.me.rol] || 'Supervisor'} <button class="lnk" id="logout">Cambiar usuario</button>`;
  $('#logout').onclick = logout;
  document.body.dataset.view = S.view;
  const fn = ({ escanear: renderLector, entradas: renderEntradas, empresas: renderAccEmpresas, revisar: renderAccRevisar, consulta: renderAccConsulta, inicio: renderInicio, nueva: renderForm, captura: renderSitio, nuevaobs: renderObs, nuevamrc: renderMrc, mitigaciones: renderMitigaciones, pendientes: () => renderFirmas(false), firmados: () => renderFirmas(true), mifirma: renderMiFirma, hallazgos: renderHallazgos, historial: renderHistorial, reportes: renderReportes, usuarios: renderUsuarios })[S.view];
  try { fn(); }
  catch (e) {
    console.error(e);
    if (S.view === 'nueva') { try { ls.set('epp_draft', null); localStorage.removeItem('epp_draft'); F = blankForm(); fn(); return; } catch (e2) { console.error(e2); } }
    if (S.view === 'nuevaobs') { try { localStorage.removeItem('epp_draft_obs'); OF = blankObs(); fn(); return; } catch (e2) { console.error(e2); } }
    if (S.view === 'nuevamrc') { try { localStorage.removeItem('epp_draft_mrc'); MF = blankMrc(); fn(); return; } catch (e2) { console.error(e2); } }
    if (S.view === 'captura') { try { localStorage.removeItem('epp_draft_sitio'); SF = blankSitio(); fn(); return; } catch (e2) { console.error(e2); } }
    $('#main').innerHTML = `<section class="view"><p class="empty">No se pudo mostrar esta pantalla. <button class="btn" onclick="location.reload()">Recargar</button></p></section>`;
  }
}
window.addEventListener('hashchange', () => { if (S.view === 'nueva' && formDirty()) saveDraft(); if (S.view === 'captura') saveSitioDraft(); if (S.view === 'nuevaobs') saveObsDraft(); if (S.view === 'nuevamrc') saveMrcDraft(); render(); });
window.addEventListener('online', () => { status(); queueSync(200); });
window.addEventListener('offline', status);

/* ---------------- formulario ---------------- */
let F = null;
function blankForm() {
  const d = new Date();
  return { id: null, fecha: ymd(d), hora: hm(d), trabajador: '', empresa: '', puesto: '', planta: ls.get('epp_planta', 'Solem 1'), rate: {}, obs: {}, foto: {}, dias: {}, observaciones: '', notificado: '', firma_t: '', firma_s: '', geo: null };
}
const formDirty = () => F && (Object.keys(F.rate).length || F.trabajador || F.empresa);
function saveDraft() { if (F && !F.id) ls.set('epp_draft', F); }

const norm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s*&\s*/g, ' y ').replace(/\band\b/g, 'y').replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();
function canonical(field, v) { const t = String(v || '').replace(/\s+/g, ' ').trim(); const hit = suggestions(field).find(x => norm(x) === norm(t)); return hit || t; }
function combo(inputSel, field, onPick) {
  const inp = $(inputSel), box = document.createElement('div'); box.className = 'sugg hide'; inp.after(box);
  const show = () => {
    const q = norm(inp.value); const all = suggestions(field);
    const list = all.filter(v => !q || norm(v).includes(q)).slice(0, 40);
    if (!list.length || (list.length === 1 && norm(list[0]) === q)) { box.classList.add('hide'); return; }
    box.innerHTML = list.map(v => `<button type="button" data-v="${esc(v)}">${esc(v)}</button>`).join('');
    box.classList.remove('hide');
    fitBox();
  };
  // La lista se ajusta al espacio visible (arriba de la barra de Guardar y del teclado) para poder deslizarla completa
  const fitBox = () => {
    const vv = window.visualViewport, vh = vv ? vv.height + vv.offsetTop : window.innerHeight;
    const bar = document.querySelector('body > .bar, #main ~ .bar, .bar');
    const barTop = bar && getComputedStyle(bar).position === 'fixed' ? Math.min(vh, bar.getBoundingClientRect().top) : vh;
    let room = barTop - inp.getBoundingClientRect().bottom - 8;
    if (room < 200) { window.scrollBy(0, 200 - room); room = barTop - inp.getBoundingClientRect().bottom - 8; }
    box.style.maxHeight = Math.max(140, Math.min(300, room)) + 'px';
  };
  if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { if (!box.classList.contains('hide')) fitBox(); });
  inp.addEventListener('focus', show); inp.addEventListener('input', show);
  const pick = v => { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); box.classList.add('hide'); if (onPick) onPick(v); };
  // Deslizar el dedo recorre la lista; solo un toque sin mover el dedo elige la opción.
  let pd = null, lastTouch = 0;
  const touched = () => { lastTouch = Date.now(); };
  box.addEventListener('pointerdown', e => {
    touched(); const b = e.target.closest('[data-v]');
    pd = b ? { b, x: e.clientX, y: e.clientY, st: box.scrollTop } : null;
    if (e.pointerType === 'mouse') e.preventDefault(); // con mouse no se pierde el cursor del campo
  });
  box.addEventListener('scroll', () => { touched(); if (pd && Math.abs(box.scrollTop - pd.st) > 4) pd = null; }, { passive: true });
  box.addEventListener('pointercancel', () => { pd = null; touched(); });
  box.addEventListener('pointermove', e => { if (pd && (Math.abs(e.clientX - pd.x) > 10 || Math.abs(e.clientY - pd.y) > 10)) pd = null; });
  box.addEventListener('pointerup', e => {
    touched(); if (!pd) return;
    const b = e.target.closest('[data-v]'), t = pd.b, st = pd.st; pd = null;
    if (b !== t || Math.abs(box.scrollTop - st) > 4) return;
    e.preventDefault(); pick(t.dataset.v);
  });
  box.addEventListener('click', e => e.preventDefault());
  // la lista no se cierra mientras se está deslizando; se cierra al tocar fuera
  inp.addEventListener('blur', () => setTimeout(() => { if (Date.now() - lastTouch > 600 && document.activeElement !== inp) box.classList.add('hide'); }, 200));
  document.addEventListener('pointerdown', e => { if (!box.classList.contains('hide') && e.target !== inp && !box.contains(e.target)) box.classList.add('hide'); }, true);
}
function preferredNames(field) {
  const cnt = new Map(); // norm -> Map(spelling -> {n, last})
  if (field === 'disciplina') DISCIPLINAS.forEach(v => cnt.set(norm(v), new Map([[v, { n: 0.5, last: '' }]])));
  live('Inspecciones').concat(live('Sitios'), live('Hallazgos'), live('Mitigaciones')).forEach(r => {
    const v = String(r[field] || '').replace(/\s+/g, ' ').trim(); if (!v) return;
    const k = norm(v); if (!cnt.has(k)) cnt.set(k, new Map());
    const m = cnt.get(k), e = m.get(v) || { n: 0, last: '' }; e.n++; if (String(r.creado_en) > e.last) e.last = String(r.creado_en); m.set(v, e);
  });
  const best = new Map();
  cnt.forEach((m, k) => { const [v] = [...m.entries()].sort((a, b) => b[1].n - a[1].n || b[1].last.localeCompare(a[1].last))[0]; best.set(k, v); });
  return best;
}
function suggestions(field) { return [...preferredNames(field).values()].sort((a, b) => a.localeCompare(b, 'es')); }
// El coordinador unifica en el servidor las variantes ya guardadas ("Sevico y Solar" / "Sevico & Solar" → una sola)
const UNIFY_FIELDS = ['empresa', 'trabajador', 'puesto', 'responsable', 'jefe_directo', 'disciplina', 'actividad', 'ubicacion'];
async function unifyNames() {
  if (!isCoord() || S.unifying) return 0;
  S.unifying = true; let n = 0;
  try {
    const pref = Object.fromEntries(UNIFY_FIELDS.map(f => [f, preferredNames(f)]));
    for (const t of ['Inspecciones', 'Sitios', 'Hallazgos', 'Mitigaciones']) {
      for (const r of live(t)) {
        const ch = {};
        UNIFY_FIELDS.forEach(f => { const v = r[f]; if (!v) return; const b = pref[f].get(norm(v)); if (b && b !== v) ch[f] = b; });
        if (Object.keys(ch).length) { await save(t, { ...r, ...ch }, { silent: true }); n++; }
      }
    }
  } finally { S.unifying = false; }
  if (n) queueSync(500);
  return n;
}

function renderForm() {
  if (!F) F = ls.get('epp_draft', null) || blankForm();
  F = Object.assign(blankForm(), F); for (const k of ['rate', 'obs', 'foto', 'dias']) if (!F[k] || typeof F[k] !== 'object') F[k] = {};
  const editing = !!F.id;
  $('#main').innerHTML = `<section class="view form">${isVis() ? '<div class="banner">Modo visitante: puedes ver cómo funciona este formulario, pero no se guarda nada.</div>' : ''}
    ${editing ? `<div class="banner">Editando la inspección <b>${esc(F.folio)}</b> <button class="lnk" id="cancelEdit">Cancelar edición</button></div>` : ''}
    <div class="grid">
      <label class="f">Fecha<input type="date" id="fFecha" value="${esc(F.fecha)}"></label>
      <label class="f">Hora<input type="time" id="fHora" value="${esc(F.hora)}"></label>
      <label class="f">Nombre del trabajador<span class="cwrap"><input id="fTrab" value="${esc(F.trabajador)}" autocomplete="off"></span></label>
      <label class="f">Empresa<span class="cwrap"><input id="fEmp" value="${esc(F.empresa)}" autocomplete="off"></span></label>
      <label class="f">Puesto de trabajo<span class="cwrap"><input id="fPuesto" value="${esc(F.puesto)}" autocomplete="off"></span></label>
      <label class="f">Planta<select id="fPlanta">${PLANTAS.map(p => `<option ${p === F.planta ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <label class="f full">Supervisor que realiza la inspección<input value="${esc(editing ? F.supervisor : S.me.nombre)}" readonly></label>
    </div>
    <p class="legend"><b>B</b> = Bueno · <b>R</b> = Regular · <b>M</b> = Malo · <b>N/A</b> = No aplica. Cada equipo en <b>M</b> requiere describir el daño, tomar foto y elegir su tiempo estimado de cierre; genera un hallazgo con seguimiento.</p>
    ${SECS.map((s, si) => `<div class="sec">
      <div class="sechd"><h2>${s.t}</h2><div class="row"><button class="btn sm" data-all="${s.k}" data-r="B">Todo B</button><button class="btn sm" data-all="${s.k}" data-r="N/A">No aplica</button></div></div>
      ${s.items.map(([k, n]) => itemRow(k, n, ITEMS.findIndex(x => x[0] === k) + 1)).join('')}
    </div>`).join('')}
    <div class="sec">
      <label class="f">Observaciones generales<textarea id="fObsG" rows="2">${esc(F.observaciones)}</textarea></label>
      <div class="f" style="margin-top:12px">Trabajador notificado<div class="chips">${['Sí', 'No'].map(v => `<button class="chip ${F.notificado === v ? 'on' : ''}" data-n="${v}">${v}</button>`).join('')}</div></div>
    </div>
    <div class="sec firmas">
      <div class="sechd"><h2>Firmas</h2></div>
      ${[['firma_t', 'Firma del trabajador', () => F.trabajador || 'Trabajador'], ['firma_s', 'Firma del supervisor que realiza la inspección', () => editing ? F.supervisor : S.me.nombre]].map(([k, t, who]) => `
      <div class="sig" id="box_${k}"><div class="sighd"><b>${t}</b><button class="btn sm" data-clr="${k}">Borrar</button></div>
        <div class="sigpad"><canvas id="cv_${k}"></canvas>${F[k] ? `<img src="${esc(F[k].startsWith('data:') ? F[k] : photoSrc(F[k]))}" alt="Firma guardada">` : '<span class="sighint">Firme aquí con el dedo</span>'}</div>
        <div class="signame">${esc(who())}</div></div>`).join('')}
    </div>
  </section>
  <div class="bar"><div class="wrap barin"><span id="summary"></span><div class="row"><button class="btn" id="btnClear">Limpiar</button><button class="btn pri" id="btnSave">Guardar inspección</button></div></div></div>`;
  bindForm();
  summary();
}

function itemRow(k, n, i) {
  const r = F.rate[k] || '';
  const need = r === 'M';
  const foto = F.foto[k];
  return `<div class="item" id="it_${k}">
    <div class="ihd"><span class="iname"><span class="num">${i}</span>${esc(n)}</span>
      <div class="rates">${RATES.map(x => `<button class="rt ${r === x ? 'on r' + x.replace('/', '') : ''}" data-k="${k}" data-v="${x}" aria-pressed="${r === x}">${x}</button>`).join('')}</div></div>
    <input class="obs ${need && !(F.obs[k] || '').trim() ? 'req' : ''}" data-obs="${k}" value="${esc(F.obs[k] || '')}" placeholder="${need ? 'Describe el daño o deterioro (obligatorio)' : r === 'R' ? 'Describe el desgaste (opcional)' : 'Observaciones'}">
    ${r === 'M' ? `<div class="fotorow">${foto ? `<img src="${esc(photoSrc(foto))}" alt="Foto de evidencia"><button class="btn sm" data-foto="${k}">Cambiar foto</button>` : `<button class="btn sm cam req" data-foto="${k}">📷 Tomar foto (obligatoria)</button>`}</div>
    ${prioChips(k, F.dias[k], 'dk')}` : ''}
  </div>`;
}
function parseDias(r) {
  const out = {}; const t = String(r.tiempo_cierre || '');
  if (/^\d+$/.test(t)) { ITEMS.forEach(([k]) => { if (r[k] === 'M') out[k] = t + ' días'; }); return out; }
  const m = parseTC(r); ITEMS.forEach(([k, n]) => { if (m[n]) out[k] = m[n]; });
  return out;
}
const anyM = () => Object.values(F.rate).includes('M');

function bindForm() {
  const bind = (id, key) => { const el = $(id); el.oninput = () => { F[key] = el.value; saveDraft(); }; };
  bind('#fFecha', 'fecha'); bind('#fHora', 'hora'); bind('#fTrab', 'trabajador'); bind('#fEmp', 'empresa'); bind('#fPuesto', 'puesto'); bind('#fObsG', 'observaciones');
  $('#fPlanta').onchange = e => { F.planta = e.target.value; ls.set('epp_planta', F.planta); saveDraft(); };
  $('#main').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.k) { F.rate[b.dataset.k] = F.rate[b.dataset.k] === b.dataset.v ? undefined : b.dataset.v; if (!F.rate[b.dataset.k]) delete F.rate[b.dataset.k]; redrawItem(b.dataset.k); }
    else if (b.dataset.all) { SECS.find(s => s.k === b.dataset.all).items.forEach(([k]) => { if (!F.rate[k] || b.dataset.r === 'N/A' || F.rate[k] === 'N/A') F.rate[k] = b.dataset.r; redrawItem(k); }); }
    else if (b.dataset.dk) { F.dias[b.dataset.dk] = b.dataset.d; redrawItem(b.dataset.dk); }
    else if (b.dataset.n) { F.notificado = b.dataset.n; $$('[data-n]').forEach(x => x.classList.toggle('on', x === b)); }
    else if (b.dataset.clr) { F[b.dataset.clr] = ''; const box = $('#box_' + b.dataset.clr); box.querySelector('img')?.remove(); const c = $('#cv_' + b.dataset.clr); c.getContext('2d').clearRect(0, 0, c.width, c.height); saveDraft(); return; }
    else if (b.dataset.foto) { const k = b.dataset.foto; const url = await takePhoto([ITEM_NAME[k] + ' — Malo', [fmtD(F.fecha) + ' ' + hm(new Date()), F.trabajador, F.planta].filter(Boolean).join(' · ')]); if (url) { F.foto[k] = await savePhoto(url); redrawItem(k); } }
    else return;
    saveDraft(); summary();
  };
  $('#main').oninput = e => { const k = e.target.dataset.obs; if (k) { F.obs[k] = e.target.value; e.target.classList.toggle('req', F.rate[k] === 'M' && !e.target.value.trim()); saveDraft(); } };
  combo('#fTrab', 'trabajador', v => {
    const last = live('Inspecciones').filter(r => norm(r.trabajador) === norm(v)).sort((a, b) => String(b.creado_en).localeCompare(a.creado_en))[0];
    if (last) { if (!F.empresa) { F.empresa = last.empresa; $('#fEmp').value = last.empresa; } if (!F.puesto) { F.puesto = last.puesto; $('#fPuesto').value = last.puesto; } saveDraft(); }
  });
  combo('#fEmp', 'empresa'); combo('#fPuesto', 'puesto');
  ['firma_t', 'firma_s'].forEach(k => sigPad(k));
  if (!F.id && !F.geo) getGeo().then(g => { if (F && !F.id) F.geo = g; });
  $('#btnSave').onclick = saveInspection;
  $('#btnClear').onclick = () => confirmBox('¿Limpiar el formulario? Se perderá lo capturado.', 'Limpiar', () => { F = blankForm(); ls.del('epp_draft'); renderForm(); });
  if ($('#cancelEdit')) $('#cancelEdit').onclick = () => { F = ls.get('epp_draft', null) || blankForm(); if (F.id) F = blankForm(); renderForm(); };
}
function redrawItem(k) {
  const el = $('#it_' + k); const i = ITEMS.findIndex(x => x[0] === k) + 1;
  const tmp = document.createElement('div'); tmp.innerHTML = itemRow(k, ITEM_NAME[k], i); el.replaceWith(tmp.firstElementChild);
}
function summary() {
  const c = { B: 0, R: 0, M: 0, 'N/A': 0 }; Object.values(F.rate).forEach(v => c[v]++);
  const sin = ITEMS.length - Object.keys(F.rate).length;
  $('#summary').innerHTML = `${c.B} B · ${c.R} R · ${c.M} M · ${c['N/A']} N/A · ${sin} sin calificar → <b>${c.M} hallazgo(s)</b>`;
}

function sigPad(k, target = () => F, done = saveDraft) {
  const c = $('#cv_' + k); if (!c) return;
  const pad = c.parentElement, dpr = window.devicePixelRatio || 1;
  const fit = () => { const r = pad.getBoundingClientRect(); c.width = r.width * dpr; c.height = r.height * dpr; const g = c.getContext('2d'); g.scale(dpr, dpr); g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#1d1f22'; };
  fit();
  let drawing = false, last = null, inked = false;
  const pos = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  c.onpointerdown = e => {
    e.preventDefault(); c.setPointerCapture(e.pointerId); drawing = true; last = pos(e);
    const img = pad.querySelector('img'); if (img) { img.remove(); } pad.querySelector('.sighint')?.remove();
  };
  c.onpointermove = e => { if (!drawing) return; const p = pos(e), g = c.getContext('2d'); g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke(); last = p; inked = true; };
  c.onpointerup = c.onpointercancel = () => {
    if (!drawing) return; drawing = false; if (!inked) return;
    const out = document.createElement('canvas'); out.width = c.width; out.height = c.height;
    const g = out.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height); g.drawImage(c, 0, 0);
    target()[k] = out.toDataURL('image/jpeg', 0.8); $('#box_' + k).classList.remove('bad'); done();
  };
}
function getGeo(timeout = 15000) {
  return new Promise(res => {
    if (!navigator.geolocation) return res({ estado: 'No disponible' });
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy), ts: new Date(p.timestamp).toISOString(), estado: 'OK' }),
      e => res({ estado: e.code === 1 ? 'Sin permiso' : 'No disponible' }),
      { enableHighAccuracy: true, timeout, maximumAge: 120000 });
  });
}
/* Cámara: solo fotos tomadas en el momento, con pie de foto impreso */
async function takePhoto(caption) {
  let canvas = null;
  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    const r = await cameraModal();
    if (r === 'cancel') return null;
    canvas = r;
  }
  if (!canvas) canvas = await cameraInputFallback();
  if (!canvas) return null;
  return stamp(canvas, caption);
}
function cameraModal() {
  return new Promise(async res => {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false }); }
    catch (e) { return res(null); }
    const w = document.createElement('div'); w.className = 'camview';
    w.innerHTML = `<video playsinline autoplay muted></video><canvas class="hide"></canvas>
      <div class="camb"><button class="btn" data-c="x">Cancelar</button><button class="shot" data-c="shot" aria-label="Tomar foto"></button><button class="btn hide" data-c="again">Repetir</button><button class="btn pri hide" data-c="ok">Usar foto</button></div>`;
    document.body.appendChild(w);
    const v = w.querySelector('video'), c = w.querySelector('canvas'); v.srcObject = stream;
    const end = out => { stream.getTracks().forEach(t => t.stop()); w.remove(); res(out); };
    w.onclick = e => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      const a = b.dataset.c;
      if (a === 'x') end('cancel');
      if (a === 'shot') { if (!v.videoWidth) return; c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); v.classList.add('hide'); c.classList.remove('hide'); w.querySelector('.shot').classList.add('hide'); w.querySelectorAll('[data-c=again],[data-c=ok]').forEach(x => x.classList.remove('hide')); }
      if (a === 'again') { v.classList.remove('hide'); c.classList.add('hide'); w.querySelector('.shot').classList.remove('hide'); w.querySelectorAll('[data-c=again],[data-c=ok]').forEach(x => x.classList.add('hide')); }
      if (a === 'ok') end(c);
    };
  });
}
function cameraInputFallback() {
  return new Promise(res => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.capture = 'environment';
    inp.onchange = () => {
      const f = inp.files[0]; if (!f) return res(null);
      if (Date.now() - f.lastModified > 3 * 60 * 1000) { toast('La foto debe tomarse con la cámara en este momento (no del carrete)', true); return res(null); }
      const img = new Image(), url = URL.createObjectURL(f);
      img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0); URL.revokeObjectURL(url); res(c); };
      img.onerror = () => res(null); img.src = url;
    };
    inp.click();
  });
}
function stamp(src, lines, max = 1280, q = 0.74) {
  const s = Math.min(1, max / Math.max(src.width, src.height));
  const W = Math.round(src.width * s), Hi = Math.round(src.height * s);
  const fs = Math.max(18, Math.round(W / 30)), pad = Math.round(fs * 0.6), bandH = Math.round(fs * 1.25 * lines.length + pad * 2);
  const c = document.createElement('canvas'); c.width = W; c.height = Hi + bandH;
  const g = c.getContext('2d'); g.drawImage(src, 0, 0, W, Hi);
  g.fillStyle = '#3a3a3a'; g.fillRect(0, Hi, W, bandH);
  g.fillStyle = '#be1e37'; g.fillRect(0, Hi, Math.round(fs * 0.35), bandH);
  g.fillStyle = '#fff'; g.textBaseline = 'top';
  lines.forEach((t, i) => {
    g.font = `${i === 0 ? 700 : 500} ${i === 0 ? fs : Math.round(fs * 0.85)}px Barlow, Arial, sans-serif`;
    let txt = String(t); while (g.measureText(txt).width > W - pad * 3 && txt.length > 4) txt = txt.slice(0, -2);
    if (txt !== String(t)) txt = txt.slice(0, -1) + '…';
    g.fillText(txt, pad * 1.6, Hi + pad + i * fs * 1.25);
  });
  return c.toDataURL('image/jpeg', q);
}
async function saveInspection() {
  if (bloqueoVisita()) return;
  const errs = [];
  if (!F.fecha) errs.push(['#fFecha', 'Falta la fecha']);
  if (!F.trabajador.trim()) errs.push(['#fTrab', 'Falta el nombre del trabajador']);
  if (!F.empresa.trim()) errs.push(['#fEmp', 'Falta la empresa']);
  if (!F.puesto.trim()) errs.push(['#fPuesto', 'Falta el puesto de trabajo']);
  for (const [k, n] of ITEMS) {
    const r = F.rate[k];
    if (!r) { errs.push(['#it_' + k, 'Califica: ' + n]); continue; }
    if (r === 'M' && !(F.obs[k] || '').trim()) errs.push(['#it_' + k, 'Describe el daño de: ' + n]);
    if (r === 'M' && !F.foto[k]) errs.push(['#it_' + k, 'Toma la foto de: ' + n]);
    if (r === 'M' && !isPrio(F.dias[k])) errs.push(['#it_' + k, 'Elige la clasificación (Alta, Media, Baja o Crítico) de: ' + n]);
  }
  if (!F.notificado) errs.push(['[data-n]', 'Indica si el trabajador fue notificado']);
  if (!F.firma_t) errs.push(['#box_firma_t', 'Falta la firma del trabajador']);
  if (!F.firma_s) errs.push(['#box_firma_s', 'Falta la firma del supervisor']);
  $$('.bad').forEach(x => x.classList.remove('bad'));
  if (errs.length) {
    errs.forEach(([s]) => { const el = $(s); if (el) (el.closest('.item,.sig,.sec,label') || el).classList.add('bad'); });
    const first = $(errs[0][0]); if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast(errs[0][1] + (errs.length > 1 ? ` (y ${errs.length - 1} más)` : ''), true);
    return;
  }
  const editing = !!F.id;
  $('#btnSave').disabled = true;
  if (!editing && (!F.geo || F.geo.estado !== 'OK')) F.geo = await getGeo(8000);
  $('#btnSave').disabled = false;
  const sigRef = async v => v && v.startsWith('data:') ? savePhoto(v) : v;
  const firmaT = await sigRef(F.firma_t), firmaS = await sigRef(F.firma_s);
  const prev = editing ? S.Inspecciones.find(r => r.id === F.id) : null;
  const rec = prev ? { ...prev } : { id: uid('I'), folio: folio('INS'), supervisor: S.me.nombre, creado_por: S.me.nombre, creado_en: nowISO(), eliminado: '' };
  Object.assign(rec, { fecha: F.fecha, hora: F.hora, planta: F.planta, trabajador: canonical('trabajador', F.trabajador), empresa: canonical('empresa', F.empresa), puesto: canonical('puesto', F.puesto), tiempo_cierre: ITEMS.filter(([k]) => F.rate[k] === 'M').map(([k, n]) => `${n}: ${F.dias[k]}`).join(' | '), observaciones: F.observaciones.trim(), notificado: F.notificado, firma_trabajador: firmaT, firma_supervisor: firmaS });
  if (!editing) { const g = F.geo || {}; Object.assign(rec, { lat: g.lat || '', lng: g.lng || '', precision_m: g.acc != null ? String(g.acc) : '', ubicacion_ts: g.ts || '', ubicacion_estado: g.estado || 'No disponible' }); }
  ITEMS.forEach(([k]) => { rec[k] = F.rate[k]; rec[k + '_obs'] = (F.obs[k] || '').trim(); rec[k + '_foto'] = F.rate[k] === 'M' ? (F.foto[k] || '') : ''; });
  await save('Inspecciones', rec, { silent: true });
  let nh = 0;
  const existing = live('Hallazgos').filter(h => h.inspeccion_id === rec.id);
  for (const [k, n] of ITEMS) {
    if (rec[k] !== 'M' || existing.some(h => h.equipo === n)) continue;
    await save('Hallazgos', {
      id: uid('H'), folio: folio('HAL'), inspeccion_id: rec.id, inspeccion_folio: rec.folio, fecha_deteccion: rec.fecha, planta: rec.planta,
      supervisor: rec.supervisor, trabajador: rec.trabajador, empresa: rec.empresa, equipo: n, estado: 'M', descripcion: rec[k + '_obs'],
      foto: rec[k + '_foto'], accion: 'Reemplazo', responsable: rec.supervisor, prioridad: F.dias[k], severidad: F.dias[k] === 'Baja' ? 'Bajo' : F.dias[k] === 'Media' ? 'Medio' : 'Alto', fecha_compromiso: plazo(rec.fecha, F.dias[k]), hora: rec.hora, origen: 'EPP',
      estatus: 'Abierto', fecha_cierre: '', nota_cierre: '', foto_cierre: '', verifico: '', fecha_verificacion: '', comentario_verificacion: '', creado_en: nowISO(), eliminado: ''
    }, { silent: true });
    nh++;
  }
  ls.del('epp_draft');
  F = blankForm();
  toast(`Inspección ${rec.folio} ${editing ? 'actualizada' : 'guardada'}${nh ? ' · ' + nh + ' hallazgo(s) creado(s)' : ''}${navigator.onLine ? '' : ' · se enviará al tener señal'}`);
  window.scrollTo(0, 0);
  render(); queueSync(300);
}

/* ---------------- hallazgos ---------------- */
const isVencido = h => (h.estatus === 'Abierto' || h.estatus === 'En proceso') && h.fecha_compromiso && h.fecha_compromiso < today();
function hallStats(list = live('Hallazgos')) {
  const s = { pend: 0, vencidos: 0, verif: 0, cerr: 0 };
  list.forEach(h => { if (h.estatus === 'Cerrado') s.cerr++; else if (h.estatus === 'Por verificar') s.verif++; else if (isVencido(h)) s.vencidos++; else s.pend++; });
  return s;
}
const H_FILTERS = [['pend', 'Pendientes'], ['venc', 'Vencidos'], ['verif', 'Por verificar'], ['cerr', 'Cerrados'], ['todos', 'Todos']];
function hMatch(h, f) {
  if (f === 'todos') return true;
  if (f === 'cerr') return h.estatus === 'Cerrado';
  if (f === 'verif') return h.estatus === 'Por verificar';
  if (f === 'venc') return isVencido(h);
  return (h.estatus === 'Abierto' || h.estatus === 'En proceso') && !isVencido(h);
}
function statusPill(h) {
  const v = isVencido(h);
  const cls = h.estatus === 'Cerrado' ? 'pB' : h.estatus === 'Por verificar' ? 'pV' : v ? 'pM' : h.estatus === 'En proceso' ? 'pR' : 'pA';
  return `<span class="pill ${cls}">${v ? 'Vencido · ' : ''}${esc(h.estatus)}</span>`;
}

/* ---------------- filtros por empresa / mes / rango ---------------- */
const fl = key => (S.fl = S.fl || {}, S.fl[key] = S.fl[key] || { emp: '', mes: '', desde: '', hasta: '', tipo: '' });
const empresaDe = r => r.empresa || ((S.Inspecciones.find(i => i.id === r.inspeccion_id) || {}).empresa) || '';
function empresasDe(rows) { const m = new Map(); rows.forEach(r => { const e = String(empresaDe(r)).trim(); if (e && !m.has(norm(e))) m.set(norm(e), e); }); return [...m.values()].sort((a, b) => a.localeCompare(b)); }
function passFl(f, r, fecha) {
  if (f.emp && norm(empresaDe(r)) !== norm(f.emp)) return false;
  if (f.tipo && origenH(r) !== f.tipo) return false;
  const d = String(fecha || '').slice(0, 10);
  if (f.desde && (!d || d < f.desde)) return false;
  if (f.hasta && (!d || d > f.hasta)) return false;
  return true;
}
function flBar(key, rows, dateLabel, withTipo) {
  const f = fl(key), emps = empresasDe(rows), on = f.emp || f.desde || f.hasta || f.tipo;
  return `<div class="flbar ${withTipo ? 'wt' : ''}" data-fl="${key}">
    ${withTipo ? `<label class="f">Origen<select data-k="tipo"><option value="">Todos</option><option value="epp" ${f.tipo === 'epp' ? 'selected' : ''}>Inspección de EPP</option><option value="sitio" ${f.tipo === 'sitio' ? 'selected' : ''}>Inspección de sitio</option><option value="manual" ${f.tipo === 'manual' ? 'selected' : ''}>Captura directa</option></select></label>` : ''}
    <label class="f">Empresa<select data-k="emp"><option value="">Todas</option>${emps.map(e => `<option ${norm(e) === norm(f.emp) ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select></label>
    <label class="f">Mes<input type="month" data-k="mes" value="${esc(f.mes)}"></label>
    <label class="f">Desde<input type="date" data-k="desde" value="${esc(f.desde)}"></label>
    <label class="f">Hasta<input type="date" data-k="hasta" value="${esc(f.hasta)}"></label>
    <button class="btn sm" data-flclear ${on ? '' : 'disabled'}>Limpiar filtros</button>
  </div><p class="mut sm flnote">Las fechas se aplican a la ${dateLabel}.</p>`;
}
function bindFl(key, rerender) {
  const box = $(`[data-fl="${key}"]`); if (!box) return; const f = fl(key);
  box.querySelectorAll('[data-k]').forEach(el => el.onchange = () => {
    const k = el.dataset.k, v = el.value;
    if (k === 'mes') { f.mes = v; if (v) { const [y, m] = v.split('-').map(Number); f.desde = `${v}-01`; f.hasta = `${v}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; } else { f.desde = f.hasta = ''; } }
    else if (k === 'emp' || k === 'tipo') f[k] = v;
    else { f[k] = v; f.mes = ''; if (f.desde && f.hasta && f.desde > f.hasta) { const t = f.desde; f.desde = f.hasta; f.hasta = t; } }
    rerender();
  });
  box.querySelector('[data-flclear]').onclick = () => { Object.assign(f, { emp: '', mes: '', desde: '', hasta: '', tipo: '' }); rerender(); };
}

function renderHallazgos() {
  const all = modH(), f = fl('hall_' + S.mod);
  const base = all.filter(h => passFl(f, h, h.fecha_deteccion));
  const cnt = { pend: 0, venc: 0, verif: 0, cerr: 0, todos: base.length }; for (const k of ['pend', 'venc', 'verif', 'cerr']) cnt[k] = base.filter(h => hMatch(h, k)).length;
  const q = (S.hQuery || '').toLowerCase();
  const list = base.filter(h => hMatch(h, S.hFilter))
    .filter(h => !q || [h.equipo, h.trabajador, h.folio, h.inspeccion_folio, h.empresa, h.supervisor, h.descripcion, h.peligros, h.ubicacion, h.disciplina].join(' ').toLowerCase().includes(q))
    .sort((a, b) => S.hFilter === 'cerr' ? String(b.fecha_verificacion).localeCompare(a.fecha_verificacion) : String(a.fecha_compromiso).localeCompare(b.fecha_compromiso));
  $('#main').innerHTML = `<section class="view wide">
    <div class="chips filt">${H_FILTERS.map(([k, t]) => `<button class="chip ${S.hFilter === k ? 'on' : ''} ${k === 'venc' && cnt.venc ? 'alert' : ''}" data-f="${k}">${t} <span class="n">${cnt[k]}</span></button>`).join('')}</div>
    ${flBar('hall_' + S.mod, all, 'fecha en que se detectó', S.mod === 'obs')}
    <input class="search" id="hq" placeholder="${S.mod === 'sitio' ? 'Buscar por punto, responsable, empresa, folio…' : S.mod === 'obs' ? 'Buscar por peligro, trabajador, empresa, ubicación, folio…' : 'Buscar por equipo, trabajador, folio…'}" value="${esc(S.hQuery || '')}">
    <p class="mut sm zipr">${canView() && list.length ? '<button class="btn sm pri" id="zipAll" style="float:right">⬇ Descargar todos (ZIP)</button>' : ''}${list.length} ${S.mod === 'obs' ? 'observación(es)' : 'hallazgo(s)'} en esta lista${S.mod === 'obs' ? ' · aquí aparecen automáticamente los hallazgos de EPP y de sitios de trabajo' : ''}</p>
    ${list.length ? `<div class="cards">${list.map(h => `<button class="hcard" data-h="${esc(h.id)}">
        ${h.foto ? `<img src="${esc(photoSrc(h.foto))}" alt="" loading="lazy">` : '<div class="noimg">Sin foto</div>'}
        <div class="hc"><div class="hrow"><b>${esc(h.equipo)}</b>${statusPill(h)}</div>
        <div>${S.mod === 'epp' && obsEPP(h) ? '<span class="tag tM">Observación HSE · EPP</span> ' : ''}${S.mod === 'obs' ? `<span class="tag ${origenH(h) === 'sitio' ? 'tS' : origenH(h) === 'manual' ? 'tM' : ''}">${ORIGEN_TXT[origenH(h)]}</span> ` : ''}${prioPill(h)}${h.tipo_obs === 'Observación positiva' ? '<span class="pill pB">Positiva</span>' : ''}</div>

        <div class="mut sm">${esc(h.folio)} · ${esc(h.trabajador)} · ${esc(h.planta)}</div>
        <div class="sm ${isVencido(h) ? 'red' : ''}">Compromiso: ${fmtD(h.fecha_compromiso)}${isVencido(h) ? ` (${daysBetween(h.fecha_compromiso, today())} día(s) de retraso)` : ''}</div>
        <div class="sm clamp">${esc(h.descripcion)}</div></div></button>`).join('')}</div>`
      : `<p class="empty">No hay hallazgos en esta lista.</p>`}
  </section>`;
  $$('[data-f]').forEach(b => b.onclick = () => { S.hFilter = b.dataset.f; renderHallazgos(); });
  bindFl('hall_' + S.mod, renderHallazgos);
  $('#hq').oninput = e => { S.hQuery = e.target.value; const p = e.target.selectionStart; renderHallazgos(); const n = $('#hq'); n.focus(); n.setSelectionRange(p, p); };
  $$('[data-h]').forEach(b => b.onclick = () => openHallazgo(b.dataset.h));
  if ($('#zipAll')) $('#zipAll').onclick = () => zipInformes(list, informeObs, S.mod === 'obs' ? 'Observaciones HSE' : 'Hallazgos', h => `${h.folio} - ${h.trabajador || h.equipo || ''}`);
}

function openHallazgo(id) {
  S.modalRef = [openHallazgo, id];
  const h = S.Hallazgos.find(x => x.id === id); if (!h) return;
  const seg = live('Seguimiento').filter(s => s.hallazgo_id === id).sort((a, b) => String(a.creado_en).localeCompare(b.creado_en));
  const open = h.estatus === 'Abierto' || h.estatus === 'En proceso';
  const coord = isCoord();
  const ov = obsView(h), mrc = live('Mitigaciones').find(m => m.hallazgo_id === h.id), man = origenH(h) === 'manual';
  modal(`<div class="mhd"><div><h2>${esc(h.equipo)}</h2><div class="mut sm">${esc(h.folio)} · ${man ? 'Observación HSE (captura directa)' : 'Inspección ' + esc(h.inspeccion_folio)}</div></div>${statusPill(h)}</div>
    <div>${prioPill(h)}${h.prioridad === 'Crítico' ? ' <span class="red sm">Riesgo significativo: requiere Mitigación de Riesgo Crítico</span>' : ''}</div>
    <dl class="kv">
      <dt>Origen</dt><dd>${ORIGEN_TXT[origenH(h)]}</dd>
      <dt>Clasificación</dt><dd>${isPrio(h.prioridad) ? `${esc(h.prioridad)} · ${esc(PRIO_DESC[h.prioridad])}` : h.tipo_obs === 'Observación positiva' ? 'Observación positiva' : 'Sin clasificar'}${ov.severidad ? ' · severidad ' + esc(ov.severidad) : ''}</dd>
      <dt>Tipo de peligro</dt><dd>${esc(ov.tipo || '')}${ov.peligros.length ? ' · ' + ov.peligros.map(esc).join(', ') : ''}${ov.otro ? ' (' + esc(ov.otro) + ')' : ''}${ov.casi === 'Sí' ? ' · <b>casi incidente</b>' : ''}</dd>
      ${man && h.ubicacion ? `<dt>Ubicación</dt><dd>${esc(h.ubicacion)}</dd>` : ''}
      ${mrc ? `<dt>Mitigación</dt><dd><button class="lnk" data-omrc="${esc(mrc.id)}">${esc(mrc.folio)}</button> · ${esc(mrc.estatus)}</dd>` : ''}
      <dt>Firma Resp. de planta</dt><dd>${h.firma_rp ? `${esc(h.firma_rp_nombre)} · ${fmtDT(h.firma_rp_fecha)}` : 'Pendiente'}</dd>
      <dt>${isSitioH(h) ? 'Responsable del sitio' : 'Trabajador'}</dt><dd>${esc(h.trabajador)} · ${esc(h.empresa)}</dd>
      <dt>Planta</dt><dd>${esc(h.planta)}</dd>
      <dt>Detectado</dt><dd>${fmtD(h.fecha_deteccion)} por ${esc(h.supervisor)}</dd>
      <dt>${isSitioH(h) ? 'Lo observado' : 'Descripción'}</dt><dd>${esc(h.descripcion)}</dd>
      <dt>Acción</dt><dd>${esc(h.accion)}</dd>
      <dt>Responsable</dt><dd>${esc(h.responsable)}</dd>
      <dt>Fecha compromiso</dt><dd class="${isVencido(h) ? 'red' : ''}">${fmtD(h.fecha_compromiso)}</dd>
      ${h.fecha_cierre ? `<dt>Atendido</dt><dd>${fmtD(h.fecha_cierre)} — ${esc(h.nota_cierre)}</dd>` : ''}
      ${h.verifico ? `<dt>Verificó</dt><dd>${esc(h.verifico)} · ${fmtD(h.fecha_verificacion)}${h.comentario_verificacion ? ' — ' + esc(h.comentario_verificacion) : ''}</dd>` : ''}
    </dl>
    <div class="pics">${h.foto ? `<figure><img src="${esc(photoSrc(h.foto))}" alt="Evidencia del daño"><figcaption>Evidencia</figcaption></figure>` : ''}${h.foto_cierre ? `<figure><img src="${esc(photoSrc(h.foto_cierre))}" alt="Evidencia de cierre"><figcaption>Cierre</figcaption></figure>` : ''}</div>
    <h3>Seguimiento</h3>
    ${seg.length ? `<ol class="tl">${seg.map(s => `<li><b>${fmtD(s.fecha)}</b> · ${esc(s.registro)} · <i>${esc(s.estatus)}</i><br>${esc(s.avance)}${s.foto ? `<br><img src="${esc(photoSrc(s.foto))}" alt="">` : ''}</li>`).join('')}</ol>` : '<p class="mut sm">Sin avances registrados.</p>'}
    <div class="acts">
      ${open && !soloLectura() ? `<button class="btn" data-a="avance">Registrar avance</button><button class="btn pri" data-a="atender">Marcar como atendido</button>` : ''}
      ${coord && h.estatus === 'Por verificar' ? `<button class="btn ok" data-a="cerrar">Cerrar hallazgo</button><button class="btn" data-a="regresar">Regresar a pendiente</button>` : ''}
      ${coord && h.estatus === 'Cerrado' ? `<button class="btn" data-a="regresar">Reabrir</button>` : ''}
      ${canView() ? '<button class="btn pri" data-a="pdf">Formato Observación HSE (PDF)</button>' : ''}
      ${isRP() && !h.firma_rp ? '<button class="btn ok" data-a="firmar">Firmar de enterado</button>' : ''}
      ${!mrc && h.estatus !== 'Cerrado' && h.tipo_obs !== 'Observación positiva' && !soloLectura() && (coord || h.prioridad === 'Crítico') ? `<button class="btn danger" data-a="mrc">${h.prioridad === 'Crítico' ? 'Registrar Mitigación de Riesgo Crítico' : 'Reclasificar a Mitigación de Riesgo Crítico'}</button>` : ''}
      ${coord ? `<button class="btn" data-a="editar">Editar / reclasificar</button><button class="btn danger" data-a="eliminar">Eliminar</button>` : ''}
      <button class="btn" data-a="x">Cerrar ventana</button>
    </div>`);
  $('#modal').onclick = e => {
    const om = e.target.closest('[data-omrc]'); if (om) return openMrc(om.dataset.omrc);
    const a = e.target.closest('[data-a]'); if (!a) return;
    ({ pdf: () => informeObs(h), firmar: () => firmarDocs([{ t: 'Hallazgos', r: h }]), mrc: () => mrcFromHallazgo(h), x: closeModal, avance: () => hAvance(h), atender: () => hAtender(h), cerrar: () => hCerrar(h), regresar: () => hRegresar(h), editar: () => hEditar(h), eliminar: () => hEliminar(h) })[a.dataset.a]();
  };
}
async function addSeg(h, avance, estatus, foto) {
  await save('Seguimiento', { id: uid('S'), hallazgo_id: h.id, fecha: today(), registro: S.me.nombre, avance, estatus, foto: foto || '', creado_en: nowISO(), eliminado: '' }, { silent: true });
}
let photoCaption = null;
function formModal(title, fields, onOk, okLabel = 'Guardar', caption = null) {
  photoCaption = caption;
  const fotos = {};
  modal(`<h2>${title}</h2>${fields.map(f => f.type === 'foto'
    ? `<div class="f">${f.label}<div class="fotorow" id="fr_${f.k}"><button class="btn sm cam ${f.req ? 'req' : ''}" data-ph="${f.k}">📷 Tomar foto${f.req ? ' (obligatoria)' : ''}</button></div></div>`
    : f.type === 'check' ? `<label class="chk"><input type="checkbox" id="m_${f.k}"> ${esc(f.label)}</label>`
    : f.type === 'select' ? `<label class="f">${f.label}<select id="m_${f.k}">${f.opts.map(o => `<option ${o === f.v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`
    : f.type === 'textarea' ? `<label class="f">${f.label}<textarea id="m_${f.k}" rows="3">${esc(f.v || '')}</textarea></label>`
      : `<label class="f">${f.label}<input id="m_${f.k}" type="${f.type || 'text'}" value="${esc(f.v || '')}"></label>`).join('')}
    <p class="err" id="mErr"></p><div class="acts"><button class="btn pri" id="mOk">${okLabel}</button><button class="btn" id="mCancel">Cancelar</button></div>`);
  $('#modal').onclick = async e => {
    const p = e.target.closest('[data-ph]');
    if (p) { const url = await takePhoto(photoCaption || ['Foto', fmtD(today()) + ' ' + hm(new Date())]); if (url) { fotos[p.dataset.ph] = await savePhoto(url); $('#fr_' + p.dataset.ph).innerHTML = `<img src="${url}" alt=""><button class="btn sm" data-ph="${p.dataset.ph}">Cambiar foto</button>`; } }
  };
  $('#mCancel').onclick = closeModal;
  $('#mOk').onclick = async () => {
    const v = {};
    for (const f of fields) {
      v[f.k] = f.type === 'foto' ? fotos[f.k] || '' : f.type === 'check' ? ($('#m_' + f.k).checked ? 'Sí' : '') : $('#m_' + f.k).value.trim();
      if (f.req && !v[f.k]) { $('#mErr').textContent = 'Falta: ' + f.label; return; }
    }
    if (await onOk(v) === false) return; closeModal(); render(); queueSync(300);
  };
}
function hAvance(h) {
  formModal('Registrar avance', [{ k: 'avance', label: 'Avance o acción realizada', type: 'textarea', req: true }, { k: 'foto', label: 'Foto (opcional)', type: 'foto' }], async v => {
    await addSeg(h, v.avance, 'En proceso', v.foto);
    await save('Hallazgos', { ...freshR('Hallazgos', h), estatus: 'En proceso' }, { silent: true });
    toast('Avance registrado');
  }, 'Guardar', [`Avance ${h.folio} — ${h.equipo}`, `${fmtD(today())} ${hm(new Date())} · ${S.me.nombre}`]);
}
function hAtender(h) {
  formModal('Marcar como atendido', [{ k: 'fecha', label: 'Fecha en que se atendió', type: 'date', v: today(), req: true }, { k: 'nota', label: 'Qué se hizo (nota de cierre)', type: 'textarea', req: true }, { k: 'foto', label: 'Foto de cierre', type: 'foto', req: true }], async v => {
    await save('Hallazgos', { ...freshR('Hallazgos', h), estatus: 'Por verificar', fecha_cierre: v.fecha, nota_cierre: v.nota, foto_cierre: v.foto }, { silent: true });
    await addSeg(h, 'Atendido: ' + v.nota, 'Por verificar', v.foto);
    toast('Hallazgo enviado a "Por verificar"');
  }, 'Enviar a verificación', [`Cierre ${h.folio} — ${h.equipo}`, `${fmtD(today())} ${hm(new Date())} · ${h.trabajador} · ${h.planta}`]);
}
function hCerrar(h) {
  formModal('Cerrar hallazgo', [{ k: 'com', label: 'Comentario de verificación (opcional)', type: 'textarea' }], async v => {
    await save('Hallazgos', { ...freshR('Hallazgos', h), estatus: 'Cerrado', verifico: S.me.nombre, fecha_verificacion: today(), comentario_verificacion: v.com }, { silent: true });
    await addSeg(h, 'Cierre verificado' + (v.com ? ': ' + v.com : ''), 'Cerrado');
    toast('Hallazgo cerrado');
  }, 'Cerrar definitivamente');
}
function hRegresar(h) {
  formModal(h.estatus === 'Cerrado' ? 'Reabrir hallazgo' : 'Regresar a pendiente', [{ k: 'com', label: 'Motivo', type: 'textarea', req: true }, { k: 'fc', label: 'Nueva fecha compromiso', type: 'date', v: addDays(today(), 3), req: true }], async v => {
    await save('Hallazgos', { ...freshR('Hallazgos', h), estatus: 'En proceso', fecha_compromiso: v.fc, verifico: '', fecha_verificacion: '', comentario_verificacion: v.com }, { silent: true });
    await addSeg(h, 'Regresado por el coordinador: ' + v.com, 'En proceso');
    toast('Hallazgo regresado a pendientes');
  });
}
function hEditar(h) {
  formModal('Editar / reclasificar', [
    { k: 'prioridad', label: 'Clasificación (6.4 / 6.5)', type: 'select', opts: ['Alta', 'Media', 'Baja', 'Crítico'], v: isPrio(h.prioridad) ? h.prioridad : 'Media' },
    { k: 'severidad', label: 'Severidad potencial del daño', type: 'select', opts: ['Alto', 'Medio', 'Bajo'], v: h.severidad || 'Medio' },
    { k: 'descripcion', label: 'Descripción', type: 'textarea', v: h.descripcion, req: true }, { k: 'accion', label: 'Acción', v: h.accion }, { k: 'responsable', label: 'Responsable', v: h.responsable },
    { k: 'fecha_compromiso', label: 'Fecha compromiso (si cambias la clasificación y dejas esta fecha igual, se recalcula)', type: 'date', v: h.fecha_compromiso, req: true }
  ], async v => {
    const re = v.prioridad !== h.prioridad;
    if (re && v.fecha_compromiso === h.fecha_compromiso) v.fecha_compromiso = plazo(h.fecha_deteccion, v.prioridad);
    await save('Hallazgos', { ...freshR('Hallazgos', h), ...v }, { silent: true });
    if (re) await addSeg(h, `Reclasificado de ${h.prioridad || 'sin clasificar'} a ${v.prioridad}`, h.estatus);
    toast(re ? 'Hallazgo reclasificado' : 'Hallazgo actualizado');
  });
}
function hEliminar(h) {
  confirmBox(`¿Eliminar el hallazgo ${h.folio}? Esta acción no se puede deshacer desde la app.`, 'Eliminar', async () => {
    await save('Hallazgos', { ...freshR('Hallazgos', h), eliminado: 'TRUE' }, { silent: true }); closeModal(); render(); queueSync(300); toast('Hallazgo eliminado');
  });
}

/* ---------------- historial ---------------- */
function counts(r) { const c = { B: 0, R: 0, M: 0, 'N/A': 0 }; ITEMS.forEach(([k]) => { if (c[r[k]] != null) c[r[k]]++; }); return c; }
function renderHistorial() {
  if (S.mod === 'sitio') return renderHistSitios('');
  const q = (S.iQuery || '').toLowerCase(), all = live('Inspecciones'), f = fl('hist');
  const list = all.filter(r => passFl(f, r, r.fecha)).filter(r => !q || [r.folio, r.trabajador, r.empresa, r.puesto, r.supervisor, r.planta, r.fecha].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (b.fecha + b.hora).localeCompare(a.fecha + a.hora));
  $('#main').innerHTML = `<section class="view wide">
    ${flBar('hist', all, 'fecha de la inspección')}
    <input class="search" id="iq" placeholder="Buscar por trabajador, empresa, supervisor, folio, fecha…" value="${esc(S.iQuery || '')}">
    <div class="row zipr"><span class="mut sm">${list.length} de ${all.length} inspección(es)</span>${canView() && list.length ? '<button class="btn sm pri" id="zipAll">⬇ Descargar todos (ZIP)</button>' : ''}</div>
    ${list.length ? `<div class="tbl scroll"><table><thead><tr><th>Folio</th><th>Fecha</th><th>Trabajador</th><th>Empresa</th><th>Planta</th><th>Supervisor</th><th>Resultado</th><th>Hallazgos</th>${canView() ? '<th>Informe</th>' : ''}</tr></thead><tbody>
      ${list.map(r => { const c = counts(r); const nh = live('Hallazgos').filter(h => h.inspeccion_id === r.id).length; return `<tr data-i="${esc(r.id)}" tabindex="0"><td><b>${esc(r.folio)}</b></td><td>${fmtD(r.fecha)} ${esc(r.hora)}</td><td>${esc(r.trabajador)}</td><td>${esc(r.empresa)}</td><td>${esc(r.planta)}</td><td>${esc(r.supervisor)}</td>
        <td class="nowrap"><span class="mini rB">${c.B}</span><span class="mini rR">${c.R}</span><span class="mini rM">${c.M}</span><span class="mini rNA">${c['N/A']}</span></td><td>${nh || '—'}</td>${canView() ? `<td><button class="btn sm pri" data-pdf="${esc(r.id)}">PDF</button></td>` : ''}</tr>`; }).join('')}
    </tbody></table></div>` : `<p class="empty">${all.length ? 'Ninguna inspección coincide con los filtros.' : 'Aún no hay inspecciones registradas.'}</p>`}
  </section>`;
  bindFl('hist', renderHistorial);
  $('#iq').oninput = e => { S.iQuery = e.target.value; const p = e.target.selectionStart; renderHistorial(); const n = $('#iq'); n.focus(); n.setSelectionRange(p, p); };
  $$('[data-pdf]').forEach(b => b.onclick = e => { e.stopPropagation(); informe(S.Inspecciones.find(x => x.id === b.dataset.pdf)); });
  if ($('#zipAll')) $('#zipAll').onclick = () => zipInformes(list, informe, 'Inspecciones de EPP', r => `${r.folio} - ${r.trabajador}`);
  $$('[data-i]').forEach(tr => { tr.onclick = () => openInspeccion(tr.dataset.i); tr.onkeydown = e => { if (e.key === 'Enter') openInspeccion(tr.dataset.i); }; });
}
function openInspeccion(id) {
  S.modalRef = [openInspeccion, id];
  const r = S.Inspecciones.find(x => x.id === id); if (!r) return;
  const hs = live('Hallazgos').filter(h => h.inspeccion_id === id);
  modal(`<div class="mhd"><div><h2>Inspección ${esc(r.folio)}</h2><div class="mut sm">${fmtD(r.fecha)} ${esc(r.hora)} · ${esc(r.planta)}</div></div></div>
    <dl class="kv"><dt>Trabajador</dt><dd>${esc(r.trabajador)}</dd><dt>Empresa</dt><dd>${esc(r.empresa)}</dd><dt>Puesto</dt><dd>${esc(r.puesto)}</dd><dt>Supervisor</dt><dd>${esc(r.supervisor)}</dd>
    ${r.tiempo_cierre ? `<dt>Tiempo de cierre</dt><dd>${esc(/^\d+$/.test(r.tiempo_cierre) ? r.tiempo_cierre + ' día(s)' : r.tiempo_cierre.split(' | ').join('<br>')).replace(/&lt;br&gt;/g, '<br>')}</dd>` : ''}<dt>Notificado</dt><dd>${esc(r.notificado)}</dd>${canGPS() ? `<dt>Ubicación</dt><dd>${geoTxt(r)}</dd>` : ''}<dt>Firma Resp. de planta</dt><dd>${r.firma_rp ? `${esc(r.firma_rp_nombre)} · ${fmtDT(r.firma_rp_fecha)}` : 'Pendiente'}</dd>${r.observaciones ? `<dt>Observaciones</dt><dd>${esc(r.observaciones)}</dd>` : ''}</dl>
    ${SECS.map(s => `<h3>${s.t}</h3><ul class="ilist">${s.items.map(([k, n]) => `<li><span class="mini r${String(r[k]).replace('/', '')}">${esc(r[k] || '—')}</span><span>${esc(n)}${r[k + '_obs'] ? `<br><i class="mut">${esc(r[k + '_obs'])}</i>` : ''}${r[k + '_foto'] ? `<br><img src="${esc(photoSrc(r[k + '_foto']))}" alt="">` : ''}</span></li>`).join('')}</ul>`).join('')}
    ${hs.length ? `<h3>Hallazgos generados</h3><ul class="hl">${hs.map(h => `<li><button class="lnk" data-oh="${esc(h.id)}">${esc(h.folio)} · ${esc(h.equipo)}</button> ${statusPill(h)}</li>`).join('')}</ul>` : ''}
    ${(r.firma_trabajador || r.firma_supervisor) ? `<h3>Firmas</h3><div class="pics">${r.firma_trabajador ? `<figure><img class="sigimg" src="${esc(photoSrc(r.firma_trabajador))}" alt=""><figcaption>Trabajador</figcaption></figure>` : ''}${r.firma_supervisor ? `<figure><img class="sigimg" src="${esc(photoSrc(r.firma_supervisor))}" alt=""><figcaption>Supervisor</figcaption></figure>` : ''}</div>` : ''}
    <div class="acts">${canView() ? '<button class="btn pri" data-a="pdf">Informe PDF</button>' : ''}${isRP() && !r.firma_rp ? '<button class="btn ok" data-a="firmar">Firmar de enterado</button>' : ''}${isCoord() ? '<button class="btn" data-a="edit">Editar</button><button class="btn danger" data-a="del">Eliminar</button>' : ''}<button class="btn" data-a="x">Cerrar ventana</button></div>`);
  $('#modal').onclick = e => {
    const oh = e.target.closest('[data-oh]'); if (oh) return openHallazgo(oh.dataset.oh);
    const a = e.target.closest('[data-a]'); if (!a) return;
    if (a.dataset.a === 'x') closeModal();
    if (a.dataset.a === 'pdf') informe(r);
    if (a.dataset.a === 'firmar') firmarDocs([{ t: 'Inspecciones', r }]);
    if (a.dataset.a === 'edit') { F = { id: r.id, folio: r.folio, supervisor: r.supervisor, fecha: r.fecha, hora: r.hora, trabajador: r.trabajador, empresa: r.empresa, puesto: r.puesto, planta: r.planta, rate: {}, obs: {}, foto: {}, dias: parseDias(r), observaciones: r.observaciones, notificado: r.notificado, firma_t: r.firma_trabajador || '', firma_s: r.firma_supervisor || '' }; ITEMS.forEach(([k]) => { if (r[k]) F.rate[k] = r[k]; if (r[k + '_obs']) F.obs[k] = r[k + '_obs']; if (r[k + '_foto']) F.foto[k] = r[k + '_foto']; }); closeModal(); location.hash = '#epp/nueva'; render(); }
    if (a.dataset.a === 'del') confirmBox(`¿Eliminar la inspección ${r.folio}${hs.length ? ' y sus ' + hs.length + ' hallazgo(s)' : ''}?`, 'Eliminar', async () => {
      await save('Inspecciones', { ...r, eliminado: 'TRUE' }, { silent: true });
      for (const h of hs) await save('Hallazgos', { ...freshR('Hallazgos', h), eliminado: 'TRUE' }, { silent: true });
      closeModal(); render(); queueSync(300); toast('Inspección eliminada');
    });
  };
}

/* ---------------- reportes (coordinador) ---------------- */
function renderReportes() {
  if (S.mod === 'sitio') return renderReportesSitio();
  if (S.mod === 'obs') return renderReportesObs();
  const R = S.rep || (S.rep = { desde: today().slice(0, 8) + '01', hasta: today(), planta: '', sup: '' });
  const sups = [...new Set(live('Inspecciones').map(r => r.supervisor).filter(Boolean))].sort();
  const ins = live('Inspecciones').filter(r => r.fecha >= R.desde && r.fecha <= R.hasta && (!R.planta || r.planta === R.planta) && (!R.sup || r.supervisor === R.sup));
  const hsAll = live('Hallazgos').filter(h => h.fecha_deteccion >= R.desde && h.fecha_deteccion <= R.hasta && (!R.planta || h.planta === R.planta) && (!R.sup || h.supervisor === R.sup));
  const hs = modH('epp').filter(h => h.fecha_deteccion >= R.desde && h.fecha_deteccion <= R.hasta && (!R.planta || h.planta === R.planta) && (!R.sup || h.supervisor === R.sup));
  const st = hallStats(hs);
  const tot = { B: 0, R: 0, M: 0, 'N/A': 0 }; ins.forEach(r => { const c = counts(r); for (const k in c) tot[k] += c[k]; });
  const cal = tot.B + tot.R + tot.M; const pct = cal ? Math.round(tot.B * 100 / cal) : 0;
  const closed = hs.filter(h => h.estatus === 'Cerrado' && h.fecha_verificacion);
  const avg = closed.length ? (closed.reduce((a, h) => a + daysBetween(h.fecha_deteccion, h.fecha_verificacion), 0) / closed.length).toFixed(1) : '—';
  const byItem = ITEMS.map(([k, n]) => { const c = { B: 0, R: 0, M: 0, 'N/A': 0 }; ins.forEach(r => { if (c[r[k]] != null) c[r[k]]++; }); const t = c.B + c.R + c.M; return { n, c, p: t ? Math.round(c.B * 100 / t) : null }; });
  const bySup = sups.filter(s => !R.sup || s === R.sup).map(s => { const hh = hs.filter(h => h.supervisor === s); const x = hallStats(hh); return { s, i: ins.filter(r => r.supervisor === s).length, h: hh.length, ab: x.pend + x.vencidos, v: x.vencidos }; }).filter(x => x.i || x.h);
  S.repData = { ins, hs, hsAll: hs };
  $('#main').innerHTML = `<section class="view wide rep">
    <div class="repf no-print">
      <label class="f">Desde<input type="date" id="rD" value="${R.desde}"></label>
      <label class="f">Hasta<input type="date" id="rH" value="${R.hasta}"></label>
      <label class="f">Planta<select id="rP"><option value="">Todas</option>${PLANTAS.map(p => `<option ${R.planta === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <label class="f">Supervisor<select id="rS"><option value="">Todos</option>${sups.map(s => `<option ${R.sup === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
    </div>
    <div class="row no-print"><button class="btn pri" id="xI">Descargar inspecciones (Excel)</button><button class="btn pri" id="xH">Descargar hallazgos (Excel)</button><button class="btn" id="xP">Imprimir / guardar PDF</button></div>
    <h2 class="ptitle">Reporte de inspecciones de EPP · ${fmtD(R.desde)} a ${fmtD(R.hasta)}${R.planta ? ' · ' + esc(R.planta) : ''}${R.sup ? ' · ' + esc(R.sup) : ''}</h2>
    <div class="kpis">
      <div class="kpi"><b>${ins.length}</b><span>Inspecciones</span></div>
      <div class="kpi"><b>${new Set(ins.map(r => r.trabajador.toLowerCase())).size}</b><span>Trabajadores inspeccionados</span></div>
      <div class="kpi"><b>${pct}%</b><span>Equipos en buen estado</span></div>
      <div class="kpi"><b>${hs.length}</b><span>Hallazgos generados</span></div>
      <div class="kpi"><b>${st.pend}</b><span>Pendientes</span></div>
      <div class="kpi red"><b>${st.vencidos}</b><span>Vencidos</span></div>
      <div class="kpi"><b>${st.verif}</b><span>Por verificar</span></div>
      <div class="kpi ok"><b>${st.cerr}</b><span>Cerrados</span></div>
      <div class="kpi"><b>${avg}</b><span>Días promedio de cierre</span></div>
    </div>
    <h3>Resultado por equipo</h3>
    <div class="tbl scroll"><table><thead><tr><th>Equipo</th><th>B</th><th>R</th><th>M</th><th>N/A</th><th>% bueno</th></tr></thead><tbody>
    ${byItem.map(x => `<tr><td>${esc(x.n)}</td><td>${x.c.B}</td><td>${x.c.R}</td><td class="${x.c.M ? 'red' : ''}">${x.c.M}</td><td>${x.c['N/A']}</td><td><div class="barw"><div class="barf" style="width:${x.p ?? 0}%"></div><span>${x.p == null ? '—' : x.p + '%'}</span></div></td></tr>`).join('')}
    </tbody></table></div>
    <h3>Por supervisor</h3>
    ${bySup.length ? `<div class="tbl scroll"><table><thead><tr><th>Supervisor</th><th>Inspecciones</th><th>Hallazgos</th><th>Abiertos</th><th>Vencidos</th></tr></thead><tbody>${bySup.map(x => `<tr><td>${esc(x.s)}</td><td>${x.i}</td><td>${x.h}</td><td>${x.ab}</td><td class="${x.v ? 'red' : ''}">${x.v}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">Sin datos en el periodo.</p>'}
    <h3>Hallazgos abiertos del periodo</h3>
    ${hs.filter(h => h.estatus !== 'Cerrado').length ? `<div class="tbl scroll"><table><thead><tr><th>Folio</th><th>Equipo</th><th>Trabajador</th><th>Planta</th><th>Compromiso</th><th>Estatus</th></tr></thead><tbody>${hs.filter(h => h.estatus !== 'Cerrado').sort((a, b) => a.fecha_compromiso.localeCompare(b.fecha_compromiso)).map(h => `<tr><td>${esc(h.folio)}</td><td>${esc(h.equipo)}</td><td>${esc(h.trabajador)}</td><td>${esc(h.planta)}</td><td class="${isVencido(h) ? 'red' : ''}">${fmtD(h.fecha_compromiso)}</td><td>${statusPill(h)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">No hay hallazgos abiertos en el periodo.</p>'}
  </section>`;
  const upd = () => { S.rep = { desde: $('#rD').value, hasta: $('#rH').value, planta: $('#rP').value, sup: $('#rS').value }; renderReportes(); };
  ['#rD', '#rH', '#rP', '#rS'].forEach(s => $(s).onchange = upd);
  $('#xI').onclick = () => exportCSV('inspecciones');
  $('#xH').onclick = () => exportCSV('hallazgos');
  if ($('#xS')) $('#xS').onclick = () => exportCSV('sitios');
  $('#xP').onclick = () => window.print();
}
function exportCSV(kind) {
  const { ins, hsAll: hs, sit } = S.repData;
  let head, rows;
  if (kind === 'mitigaciones') {
    head = ['Folio', 'Fecha', 'Hora identificación', 'Planta', 'Ubicación', 'Trabajador', 'Empresa', 'Puesto', 'Jefe directo', 'Supervisor HSE', 'Tipo', 'Tipo de peligro', 'Causa', 'Faltas', 'Actividad suspendida', 'Hora suspensión', 'Controles inmediatos', 'Compromiso', 'Hallazgo origen', 'Estatus', 'Fecha cierre', 'Hora cierre', 'Tiempo de atención', 'Verificó', 'Nota de cierre', 'Firma Resp. planta'];
    rows = (S.repData.mrc || []).map(m => [m.folio, m.fecha, m.hora, m.planta, m.ubicacion, m.trabajador, m.empresa, m.puesto, m.jefe_directo, m.supervisor, m.tipo_obs, m.peligros, m.causa, m.faltas, m.suspendida, m.hora_suspension, m.controles, m.compromiso, m.hallazgo_folio, m.estatus, m.fecha_cierre, m.hora_cierre, mrcHoras(m), m.verifico, m.nota_cierre, m.firma_rp ? m.firma_rp_nombre + ' ' + fmtDT(m.firma_rp_fecha) : 'Pendiente']);
  } else if (kind === 'sitios') {
    head = ['Folio', 'Fecha', 'Hora', 'Planta', 'Actividad', 'Empresa', 'Responsable', 'Supervisor', ...SQ.flatMap((q, i) => [`P${i + 1} ${q.n}`, `Comentario P${i + 1}`, `Foto P${i + 1}`]), 'Cumplen', 'No cumplen', 'N/A', 'Tiempo de cierre', 'Observaciones'];
    rows = (sit || []).map(r => { const c = sCounts(r); return [r.folio, r.fecha, r.hora, r.planta, r.actividad, r.empresa, r.responsable, r.supervisor, ...SQ.flatMap(q => [r[q.k], r[q.k + '_obs'], String(r[q.k + '_foto'] || '').startsWith('local:') ? '' : r[q.k + '_foto']]), c.ok, c.bad, c.na, r.tiempo_cierre, r.observaciones]; });
  } else if (kind === 'inspecciones') {
    head = ['Folio', 'Fecha', 'Hora', 'Planta', 'Trabajador', 'Empresa', 'Puesto', 'Supervisor', ...ITEMS.flatMap(([, n]) => [n, 'Obs ' + n]), 'Tiempo de cierre (días)', 'Observaciones', 'Trabajador notificado'];
    rows = ins.map(r => [r.folio, r.fecha, r.hora, r.planta, r.trabajador, r.empresa, r.puesto, r.supervisor, ...ITEMS.flatMap(([k]) => [r[k], r[k + '_obs']]), r.tiempo_cierre, r.observaciones, r.notificado]);
  } else {
    head = ['Origen', 'Prioridad', 'Severidad', 'Tipo', 'Tipo de peligro', 'Casi incidente', 'Firma Resp. planta', 'Folio', 'Folio inspección', 'Fecha detección', 'Planta', 'Supervisor', 'Trabajador', 'Empresa', 'Equipo', 'Descripción', 'Acción', 'Responsable', 'Fecha compromiso', 'Estatus', 'Vencido', 'Fecha atención', 'Nota de cierre', 'Verificó', 'Fecha verificación', 'Foto', 'Foto cierre'];
    rows = hs.map(h => { const v = obsView(h); return [ORIGEN_TXT[v.o], h.prioridad, v.severidad, v.tipo, v.peligros.join(', '), v.casi, h.firma_rp ? 'Firmado ' + fmtDT(h.firma_rp_fecha) : 'Pendiente', h.folio, h.inspeccion_folio, h.fecha_deteccion, h.planta, h.supervisor, h.trabajador, h.empresa, h.equipo, h.descripcion, h.accion, h.responsable, h.fecha_compromiso, h.estatus, isVencido(h) ? 'Sí' : 'No', h.fecha_cierre, h.nota_cierre, h.verifico, h.fecha_verificacion, String(h.foto).startsWith('local:') ? '' : h.foto, String(h.foto_cierre).startsWith('local:') ? '' : h.foto_cierre]; });
  }
  const csv = '﻿' + [head, ...rows].map(r => r.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `${S.mod === 'sitio' ? 'Sitios' : 'EPP'}_${kind}_${S.rep.desde}_a_${S.rep.hasta}.csv`; document.body.appendChild(a); a.click(); a.remove();
}


/* ---------------- ubicación e informe PDF (coordinador) ---------------- */
function geoTxt(r) {
  if (r.lat && r.lng) return `<a href="https://www.google.com/maps?q=${esc(r.lat)},${esc(r.lng)}" target="_blank" rel="noopener">${esc(r.lat)}, ${esc(r.lng)}</a>${r.precision_m ? ` <span class="mut sm">(±${esc(r.precision_m)} m)</span>` : ''}`;
  return `<span class="mut">${esc(r.ubicacion_estado || 'No registrada')}</span>`;
}
const FMT_NAMES = { casco: 'Casco de Seguridad', lentes: 'Lentes de seguridad', chaleco: 'Chaleco con reflejantes', playera: 'Playera manga larga', guantes_mec: 'Guantes Prot Mecánica', pantalon: 'Pantalón Buen estado', polainas: 'Polainas Viboreras', botas_seg: 'Botas de seguridad', guantes_c0: 'Guantes Clase 0 (3 capas)', loto: 'Candados LOTO (2) y tarjetas.', tapete: 'Tapete / Banqueta', careta: 'Casco con careta anti arco eléctrico', impermeable: 'Impermeable', botas_hule: 'Botas de Hule', caja: 'Caja de herramientas ordenada y limpia', completas: 'Herramientas completas', mecanica: 'Estado de herramienta mecánica', electrica: 'Estado de herramienta eléctrica con aislamiento', multimetro: 'Multímetro' };
const REPORT_CSS = `@page{size:letter;margin:14mm 16mm}
*{box-sizing:border-box}body{font:12px/1.35 Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#111;margin:0;background:#e9e9e9}
.page{background:#fff;width:216mm;min-height:279mm;margin:10px auto;padding:14mm 16mm;box-shadow:0 1px 6px rgba(0,0,0,.15)}
body>.bar{position:sticky;top:0;background:#3a3a3a;color:#fff;padding:10px;text-align:center;z-index:2}
body>.bar button{font:600 15px sans-serif;background:#be1e37;color:#fff;border:0;border-radius:6px;padding:10px 18px;cursor:pointer;margin:0 4px}
body>.bar button.g{background:#fff;color:#3a3a3a}
.hd{display:grid;grid-template-columns:120px 1fr 120px;align-items:center}
.hd img{width:110px}
.hd h1{font-size:15px;text-align:center;margin:0;line-height:1.3}
.folio{text-align:right;font-size:10px;color:#555}
.tt{text-align:center;font-size:14px;margin:14px 0 10px;text-decoration:underline}
.row{display:flex;gap:8px;margin:6px 0;font-size:12.5px}.row .l{white-space:nowrap}.row .v{flex:1;border-bottom:1px solid #222;padding:0 4px;min-height:17px}
.right{justify-content:flex-end}.right .v{flex:0 0 120px}
.stitle{text-align:center;font-weight:700;margin:12px 0 3px;font-size:12.5px}
.stitle.u{text-decoration:underline}
table.t{width:100%;border-collapse:collapse;font-size:12px}
.t th,.t td{border:1px solid #333;padding:4px 5px}
.t thead th{background:#d9d9d9;font-weight:700;text-align:center}
.t tr.sub th{padding:0;height:0;border-top:0}
.t td.no{width:28px;text-align:center;font-weight:700}.t td.eq{width:34%}
.t td.rt{width:32px;text-align:center}
.t td.rt span{display:inline-block;width:22px;height:22px;line-height:20px;border:2px solid #111;border-radius:50%;font-weight:700}
.t td.rB{background:#d7efdf}.t td.rR{background:#fde9c4}.t td.rM{background:#f6d0d2}
.t td.ob{font-size:11px}
.obs{border:1px solid #333;min-height:90px;padding:6px 8px;margin-top:14px}
.sigs{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:26px;text-align:center}
.sigs img{height:70px;max-width:100%;object-fit:contain;display:block;margin:0 auto}
.sigs .ln{border-top:1px solid #222;padding-top:4px}
.sigs .nm{font-size:11px;color:#444}
.rpwrap{display:flex;justify-content:center;margin-top:22px}.rpsig{text-align:center;min-width:46%}.rpsig img{height:64px;max-width:100%;object-fit:contain;display:block;margin:0 auto}
.rpsig .ln{border-top:1px solid #222;padding-top:3px;font-size:11px}.rpsig .ln small{font-size:9.5px;color:#444}.rpsig .nm{font-size:10.5px;color:#444}.rpsig .pend{height:60px;display:flex;align-items:flex-end;justify-content:center;color:#be1e37;font-weight:700;font-size:11px;letter-spacing:.05em}
.meta{margin-top:18px;font-size:10px;color:#555;border-top:2px solid #be1e37;padding-top:6px;display:flex;justify-content:space-between;gap:10px}
.ann h2{font-size:14px;margin:6px 0 10px;color:#be1e37}
.ann figure{display:inline-block;width:48%;margin:0 1% 8px;vertical-align:top}
.ann img{width:100%;border:1px solid #aaa}
.ann figcaption{font-size:11px}
.ann table{width:100%;border-collapse:collapse;font-size:11px;margin-bottom:6px}.ann th,.ann td{border:1px solid #333;padding:3px 5px;text-align:left;vertical-align:top}.ann thead th,.ann .kv th{background:#d9d9d9}
.ann .kv th{width:18%;font-weight:700}
.hb{border:1px solid #333;border-left:5px solid #be1e37;margin:14px 0;padding:8px 10px;break-inside:avoid}
.hbh{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px;font-size:13px}
.st{font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:10px;white-space:nowrap}
.sC{background:#d7efdf;color:#145c34}.sV{background:#dde8f6;color:#1d4e86}.sX{background:#be1e37;color:#fff}.sA{background:#fde9c4;color:#7a4a00}
.segt{font-weight:700;margin:6px 0 3px;font-size:11.5px}
.ph{margin-top:6px}.ph figure{width:31%}
.pb{break-before:page}
@media print{body{background:#fff}body>.bar{display:none}.page{box-shadow:none;margin:0;padding:0;width:auto;min-height:0}}
`;
function hBlockHtml(h, img, hFoto) {
    const seg = live('Seguimiento').filter(x => x.hallazgo_id === h.id).sort((a, b) => String(a.creado_en).localeCompare(b.creado_en));
    const venc = isVencido(h);
    const fin = h.estatus === 'Cerrado' ? h.fecha_verificacion : h.estatus === 'Por verificar' ? h.fecha_cierre : '';
    const dias = fin ? daysBetween(h.fecha_deteccion, fin) : daysBetween(h.fecha_deteccion, today());
    const aTiempo = h.fecha_cierre ? (h.fecha_cierre <= h.fecha_compromiso ? 'Sí, atendido a tiempo' : `No, atendido ${daysBetween(h.fecha_compromiso, h.fecha_cierre)} día(s) después del compromiso`) : venc ? `No, vencido hace ${daysBetween(h.fecha_compromiso, today())} día(s)` : 'En plazo';
    const stCls = h.estatus === 'Cerrado' ? 'sC' : h.estatus === 'Por verificar' ? 'sV' : venc ? 'sX' : 'sA';
    return `<div class="hb">
      <div class="hbh"><b>${esc(h.folio)} · ${esc(h.equipo)}</b><span class="st ${stCls}">${venc ? 'VENCIDO · ' : ''}${esc(h.estatus).toUpperCase()}</span></div>
      <table class="kv"><tbody>
        <tr><th>Detectado</th><td>${fmtD(h.fecha_deteccion)} por ${esc(h.supervisor)}</td><th>Fecha compromiso</th><td>${fmtD(h.fecha_compromiso)}</td></tr>
        <tr><th>${origenH(h) === 'epp' ? 'Descripción del daño' : 'Lo observado'}</th><td colspan="3">${esc(h.descripcion)}</td></tr>
        <tr><th>Acción</th><td>${esc(h.accion)}</td><th>Responsable</th><td>${esc(h.responsable)}</td></tr>
        <tr><th>Atención</th><td colspan="3">${h.fecha_cierre ? `${fmtD(h.fecha_cierre)} — ${esc(h.nota_cierre)}` : 'Pendiente'}</td></tr>
        <tr><th>Verificación / cierre</th><td colspan="3">${h.verifico ? `Cerrado por ${esc(h.verifico)} el ${fmtD(h.fecha_verificacion)}${h.comentario_verificacion ? ' — ' + esc(h.comentario_verificacion) : ''}` : h.comentario_verificacion ? `Regresado: ${esc(h.comentario_verificacion)}` : 'Pendiente'}</td></tr>
        <tr><th>Días transcurridos</th><td>${dias} día(s)${fin ? '' : ' (abierto)'}</td><th>¿Cumplió el plazo?</th><td>${aTiempo}</td></tr>
      </tbody></table>
      ${seg.length ? `<div class="segt">Seguimiento</div><table class="sg"><thead><tr><th>Fecha</th><th>Registró</th><th>Avance / acción</th><th>Estatus</th></tr></thead><tbody>${seg.map(x => `<tr><td>${fmtD(x.fecha)}</td><td>${esc(x.registro)}</td><td>${esc(x.avance)}</td><td>${esc(x.estatus)}</td></tr>`).join('')}</tbody></table>` : ''}
      <div class="ph">${hFoto(h.foto, origenH(h) === 'epp' ? '<b>Antes</b> · evidencia del daño' : '<b>Antes</b> · evidencia de lo observado')}${hFoto(h.foto_cierre, '<b>Después</b> · evidencia de cierre')}${seg.filter(x => x.foto && x.foto !== h.foto_cierre).map(x => hFoto(x.foto, `Avance ${fmtD(x.fecha)}`)).join('')}</div>
    </div>`;
  }
function resumenHtml(hs) { return hs.length ? `<table class="sg"><thead><tr><th>Hallazgo</th><th>Equipo / punto</th><th>Compromiso</th><th>Atendido</th><th>Cerrado</th><th>Estatus</th></tr></thead><tbody>${hs.map(h => `<tr><td>${esc(h.folio)}</td><td>${esc(h.equipo)}</td><td>${fmtD(h.fecha_compromiso)}</td><td>${h.fecha_cierre ? fmtD(h.fecha_cierre) : '—'}</td><td>${h.fecha_verificacion && h.estatus === 'Cerrado' ? fmtD(h.fecha_verificacion) : '—'}</td><td>${esc(h.estatus)}${isVencido(h) ? ' (vencido)' : ''}</td></tr>`).join('')}</tbody></table>` : ''; }
const REGEN = () => ({ Inspecciones: informe, Sitios: informeSitio, Hallazgos: informeObs, Mitigaciones: informeMrc });
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function openReportWindow(html) {
  const w = window.open('', '_blank');
  if (!w) { toast('Permite las ventanas emergentes para descargar el informe', true); return; }
  w.document.open(); w.document.write(html); w.document.close();
}
// El informe se muestra dentro de la app (así "Cerrar" siempre funciona, también en la app instalada)
let REP_CAPTURE = null;   // al armar el ZIP, los informes se capturan en lugar de mostrarse
function openReport(html, t, r) {
  if (REP_CAPTURE) { REP_CAPTURE(canGPS() ? html : html.replace(/<span>Ubicación del equipo:[^<]*<\/span>/g, '<span></span>')); return; }
  const old = $('#repov'); if (old) old.remove(); else { history.pushState({ rep: 1 }, ''); S.repPushed = true; }
  if (!canGPS()) html = html.replace(/<span>Ubicación del equipo:[^<]*<\/span>/g, '<span></span>');
  const canSign = isRP() && r && !r.firma_rp;
  const ov = document.createElement('div'); ov.id = 'repov'; ov.className = 'repov';
  ov.innerHTML = `<div class="repbar"><button class="btn pri" id="repPrint">Descargar / imprimir PDF</button>
    ${canSign ? '<button class="btn ok" id="repSign">✍️ Firmar</button>' : isRP() && r && r.firma_rp ? `<span class="repok">✔ Firmado ${esc(fmtDT(r.firma_rp_fecha))}</span>` : ''}
    <button class="btn" id="repClose">Cerrar</button></div><iframe id="repfr" title="Informe"></iframe>`;
  document.body.appendChild(ov); document.body.classList.add('noscroll');
  const fr = ov.querySelector('iframe');
  fr.srcdoc = html.replace('</head>', '<style>body>.bar{display:none!important}body{background:#e9e9e9}</style></head>');
  $('#repClose').onclick = () => closeReport();
  $('#repPrint').onclick = () => {
    if (isIOS()) return openReportWindow(html);
    try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { openReportWindow(html); }
  };
  if (canSign) $('#repSign').onclick = async () => {
    if (!S.me.firma) { closeReport(); return firmarDocs([]); }
    $('#repSign').disabled = true;
    await firmarDocs([{ t, r }]);
    const fresh = S[t].find(x => x.id === r.id); if (fresh) REGEN()[t](fresh);
  };
}
function closeReport(fromPop) {
  const ov = $('#repov'); if (ov) ov.remove();
  document.body.classList.remove('noscroll');
  if (S.repPushed) { S.repPushed = false; if (!fromPop) history.back(); }
}
window.addEventListener('popstate', () => { if ($('#repov')) closeReport(true); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#repov')) closeReport(); });
function informe(r) {
  if (!r) return;
  const abs = u => new URL(u, location.href).href;
  const img = v => { const s = photoSrc(v); return s ? (s.startsWith('data:') ? s : abs(s)) : ''; };
  const hs = live('Hallazgos').filter(h => h.inspeccion_id === r.id);
  const dias = parseDias(r);
  const table = (title, sec) => `${title ? `<div class="stitle">${title}</div>` : ''}<table class="t"><thead><tr><th class="no" rowspan="2">No</th><th class="eq" rowspan="2">Equipo</th><th colspan="3">Estado en que<br>se encuentra</th><th class="ob" rowspan="2">Observaciones</th></tr><tr class="sub"><th></th><th></th><th></th></tr></thead><tbody>
    ${sec.items.map(([k], i) => { const v = r[k]; const cell = x => `<td class="rt ${v === x ? 'on r' + x : ''}">${v === x ? `<span>${x}</span>` : x}</td>`; const ob = [v === 'N/A' ? 'No aplica' : '', r[k + '_obs'], v === 'M' ? tcTxt(dias[k]) : ''].filter(Boolean).join(' · '); return `<tr><td class="no">${i + 1}</td><td class="eq">${esc(FMT_NAMES[k] || ITEM_NAME[k])}</td>${cell('B')}${cell('R')}${cell('M')}<td class="ob">${esc(ob)}</td></tr>`; }).join('')}</tbody></table>`;
  const c = counts(r);
  // Historia completa de cada hallazgo: detección → avances → atención → verificación/cierre
  const hFoto = (v, cap) => v ? `<figure><img src="${esc(img(v))}" alt=""><figcaption>${cap}</figcaption></figure>` : '';
  const conHallazgo = new Set(hs.map(h => h.equipo));
  const fotosSueltas = ITEMS.filter(([k, n]) => r[k + '_foto'] && !conHallazgo.has(n)).map(([k, n]) => hFoto(r[k + '_foto'], `<b>${esc(n)}</b> (M): ${esc(r[k + '_obs'])}`)).join('');
  const hBlock = h => hBlockHtml(h, img, hFoto);
  const resumenH = resumenHtml(hs);
  const annex = (hs.length || fotosSueltas) ? `<div class="ann pb"><h2>Anexo · Seguimiento y cierre de hallazgos de la inspección ${esc(r.folio)}</h2>
    ${resumenH}${hs.map(hBlock).join('')}${fotosSueltas ? `<div class="ph">${fotosSueltas}</div>` : ''}</div>` : '';
  const obsTxt = [r.observaciones, `Trabajador notificado: ${r.notificado || '—'}.`, `Resultado: ${c.B} B · ${c.R} R · ${c.M} M · ${c['N/A']} N/A.`].filter(Boolean).map(esc).join('<br>');
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Inspección EPP ${esc(r.folio)} - ${esc(r.trabajador)}</title>
<style>
${REPORT_CSS}</style></head><body>
<div class="bar"><button onclick="print()">Descargar / imprimir PDF</button><button class="g" onclick="window.close();setTimeout(function(){if(!window.closed){document.body.innerHTML='<p style=&quot;font:16px sans-serif;padding:30px;text-align:center&quot;>Ya puedes cerrar esta pestaña y volver a la app.</p>'}},300)">Cerrar</button></div>
<div class="page">
 <div class="hd"><img src="${esc(abs('logo.jpg'))}" alt="Ortiz Construcciones y Proyectos"><h1>PLANTA SOLAR FOTOVOLTAICA<br>SOLEM 1 Y SOLEM 2</h1><div class="folio">Folio ${esc(r.folio)}<br>${esc(r.planta)}</div></div>
 <div class="tt">INSPECCION DE <b>EPP AL PERSONAL</b></div>
 <div class="row right"><b class="l">FECHA:</b><span class="v">${fmtD(r.fecha)}</span><b class="l">Hora:</b><span class="v">${esc(r.hora)}</span></div>
 <div class="row"><span class="l">Nombre del Trabajador:</span><span class="v">${esc(r.trabajador)}</span></div>
 <div class="row"><span class="l">Empresa:</span><span class="v">${esc(r.empresa)}</span></div>
 <div class="row"><span class="l">Puesto de trabajo:</span><span class="v">${esc(r.puesto)}</span></div>
 <div class="stitle u">ESTADO DEL EQUIPO E PROTECCION PERSONAL</div>
 ${table('', SECS[0])}
 ${table('Especifico', SECS[1])}
 ${table('Herramientas de trabajo', SECS[2])}
 <div class="obs"><b>Observaciones:</b><br>${obsTxt}</div>
 <div class="sigs">
  <div>${r.firma_trabajador ? `<img src="${esc(img(r.firma_trabajador))}" alt="">` : '<div style="height:70px"></div>'}<div class="ln">Firma del trabajador</div><div class="nm">${esc(r.trabajador)}</div></div>
  <div>${r.firma_supervisor ? `<img src="${esc(img(r.firma_supervisor))}" alt="">` : '<div style="height:70px"></div>'}<div class="ln">Firma del supervisor que realiza la inspección</div><div class="nm">${esc(r.supervisor)}</div></div>
 </div>
 <div class="rpwrap">${rpSigHtml(r, img)}</div>
 <div class="meta"><span>Ubicación del equipo: ${r.lat && r.lng ? `${esc(r.lat)}, ${esc(r.lng)}${r.precision_m ? ' (±' + esc(r.precision_m) + ' m)' : ''}` : esc(r.ubicacion_estado || 'No registrada')}</span><span>Generado ${fmtD(today())} ${hm(new Date())} por ${esc(S.me.nombre)}</span></div>
 ${annex}
</div></body></html>`;
  openReport(html, 'Inspecciones', r);
}

/* ---------------- inicio: elegir tipo de inspección ---------------- */

/* ---------------- inspección de sitio de trabajo ---------------- */
// [clave, pregunta del formato, respuesta que CUMPLE, nombre corto, qué pedir en el comentario]
const SQ = [
  { k: 'p1', q: '¿Se cuenta con el permiso de trabajo vigente y adecuado para la actividad que se realiza?', ok: 'Sí', n: 'Permiso de trabajo vigente y adecuado' },
  { k: 'p2', q: '¿El permiso de trabajo se encuentra autorizado por el responsable de planta, Centro de control, Supervisor de seguridad y liberado por el responsable de la actividad?', ok: 'Sí', n: 'Permiso autorizado y liberado' },
  { k: 'p3', q: '¿Falta algún registro en el permiso de trabajo? ¿Cuál?', ok: 'No', n: 'Falta algún registro en el permiso', bad: '¿Cuál registro falta? (obligatorio)' },
  { k: 'p4', q: '¿El sitio de trabajo cuenta con agua limpia y fresca, manteniendo limpio el termo para su hidratación?', ok: 'Sí', n: 'Agua limpia y fresca para hidratación' },
  { k: 'p5', q: '¿El frente de trabajo cuenta con al menos un radio con comunicación efectiva hacia el centro de control?', ok: 'Sí', n: 'Radio con comunicación al centro de control' },
  { k: 'p6', q: '¿Se observan condiciones inseguras en el sitio de trabajo?', ok: 'No', n: 'Condiciones inseguras en el sitio', bad: '¿Cuáles condiciones inseguras? (obligatorio)' },
  { k: 'p7', q: '¿Se ha detectado algún acto inseguro de los trabajadores presentes en la actividad?', ok: 'No', n: 'Actos inseguros de los trabajadores', bad: '¿Qué acto inseguro? (obligatorio)' },
  { k: 'p8', q: '¿El personal conoce las 5 reglas de oro?', ok: 'Sí', n: 'Personal conoce las 5 reglas de oro' },
  { k: 'p9', q: '¿Se está aplicando LOTO durante el trabajo que se realiza? ¿Por qué?', ok: 'Sí', n: 'Se aplica LOTO', always: '¿Por qué? (obligatorio)' },
  { k: 'p10', q: '¿Los trabajadores se encuentran capacitados para realizar los trabajos que están llevando a cabo?', ok: 'Sí', n: 'Trabajadores capacitados' },
  { k: 'p11', q: '¿Se improvisa con alguna de las herramientas para realizar algún trabajo?', ok: 'No', n: 'Se improvisa con herramientas', bad: '¿Con qué herramienta y cómo? (obligatorio)' }
];
const SQ_BY = Object.fromEntries(SQ.map(q => [q.k, q]));
const SANS = ['Sí', 'No', 'N/A'];
const isBad = (q, a) => !!a && a !== 'N/A' && a !== q.ok;
const isSitioH = h => h.origen === 'Sitio' || String(h.inspeccion_folio || '').startsWith('SIT');
function sCounts(r) { const c = { ok: 0, bad: 0, na: 0 }; SQ.forEach(q => { const a = r[q.k]; if (a === 'N/A') c.na++; else if (a) isBad(q, a) ? c.bad++ : c.ok++; }); return c; }

let SF = null;
function blankSitio() {
  const d = new Date();
  return { id: null, fecha: ymd(d), hora: hm(d), actividad: '', empresa: '', responsable: '', planta: ls.get('epp_planta', 'Solem 1'), ans: {}, obs: {}, foto: {}, dias: {}, observaciones: '', sfirma_r: '', sfirma_s: '', geo: null };
}
function saveSitioDraft() { if (SF && !SF.id) ls.set('epp_draft_sitio', SF); }

function renderSitio() {
  if (!SF) SF = ls.get('epp_draft_sitio', null) || blankSitio();
  SF = Object.assign(blankSitio(), SF); for (const k of ['ans', 'obs', 'foto', 'dias']) if (!SF[k] || typeof SF[k] !== 'object') SF[k] = {};
  const editing = !!SF.id;
  $('#main').innerHTML = `<section class="view form">
    ${editing ? `<div class="banner">Editando la inspección de sitio <b>${esc(SF.folio)}</b> <button class="lnk" id="sCancelEdit">Cancelar edición</button></div>` : ''}
    ${isVis() ? '<div class="banner">Modo visitante: puedes ver cómo funciona este formulario, pero no se guarda nada.</div>' : ''}<h2 class="ftitle">Inspección de sitio de trabajo</h2>
    <div class="grid">
      <label class="f">Fecha<input type="date" id="sFecha" value="${esc(SF.fecha)}"></label>
      <label class="f">Hora<input type="time" id="sHora" value="${esc(SF.hora)}"></label>
      <label class="f full">Nombre de la actividad<span class="cwrap"><input id="sAct" value="${esc(SF.actividad)}" autocomplete="off"></span></label>
      <label class="f">Empresa que la ejecuta<span class="cwrap"><input id="sEmp" value="${esc(SF.empresa)}" autocomplete="off"></span></label>
      <label class="f">Planta<select id="sPlanta">${PLANTAS.map(p => `<option ${p === SF.planta ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <label class="f full">Responsable de la actividad o técnico a cargo<span class="cwrap"><input id="sResp" value="${esc(SF.responsable)}" autocomplete="off"></span></label>
      <label class="f full">Supervisor que realiza la inspección<input value="${esc(editing ? SF.supervisor : S.me.nombre)}" readonly></label>
    </div>
    <p class="legend">Contesta <b>Sí</b>, <b>No</b> o <b>N/A</b> (no aplica). <b>Cada pregunta requiere foto de evidencia</b> tomada en el momento. Las respuestas en <span class="red"><b>rojo</b></span> no cumplen: requieren comentario y tiempo estimado de cierre, y generan un hallazgo con seguimiento.</p>
    <div class="sec">${SQ.map((q, i) => sqRow(q, i + 1)).join('')}</div>
    <div class="sec"><label class="f">Observaciones en general<textarea id="sObsG" rows="3">${esc(SF.observaciones)}</textarea></label></div>
    <div class="sec firmas">
      <div class="sechd"><h2>Firmas</h2></div>
      ${[['sfirma_r', 'Nombre y firma del responsable de la actividad o técnico a cargo', () => SF.responsable || 'Responsable'], ['sfirma_s', 'Supervisor que realiza la inspección', () => editing ? SF.supervisor : S.me.nombre]].map(([k, t, who]) => `
      <div class="sig" id="box_${k}"><div class="sighd"><b>${t}</b><button class="btn sm" data-sclr="${k}">Borrar</button></div>
        <div class="sigpad"><canvas id="cv_${k}"></canvas>${SF[k] ? `<img src="${esc(SF[k].startsWith('data:') ? SF[k] : photoSrc(SF[k]))}" alt="Firma guardada">` : '<span class="sighint">Firme aquí con el dedo</span>'}</div>
        <div class="signame" id="nm_${k}">${esc(who())}</div></div>`).join('')}
    </div>
  </section>
  <div class="bar"><div class="wrap barin"><span id="summary"></span><div class="row"><button class="btn" id="sClear">Limpiar</button><button class="btn pri" id="sSave">Guardar inspección</button></div></div></div>`;
  bindSitio(); sSummary();
}
function sqRow(q, i) {
  const a = SF.ans[q.k] || '', bad = isBad(q, a), foto = SF.foto[q.k];
  const needObs = bad || !!q.always;
  const ph = q.always ? q.always : bad ? (q.bad || 'Describe lo que no cumple (obligatorio)') : 'Comentario (opcional)';
  return `<div class="item sq" id="sq_${q.k}">
    <div class="sqq"><span class="num">${i}</span><span>${esc(q.q)}</span></div>
    <div class="rates">${SANS.map(x => { const cls = a !== x ? '' : x === 'N/A' ? 'on rNA' : isBad(q, x) ? 'on rM' : 'on rB'; return `<button class="rt ${cls}" data-sk="${q.k}" data-v="${x}" aria-pressed="${a === x}">${x}</button>`; }).join('')}${bad ? '<span class="nc">No cumple</span>' : ''}</div>
    <input class="obs ${needObs && !(SF.obs[q.k] || '').trim() ? 'req' : ''}" data-sobs="${q.k}" value="${esc(SF.obs[q.k] || '')}" placeholder="${esc(ph)}">
    <div class="fotorow">${foto ? `<img src="${esc(photoSrc(foto))}" alt="Foto de evidencia"><button class="btn sm" data-sfoto="${q.k}">Cambiar foto</button>` : `<button class="btn sm cam req" data-sfoto="${q.k}">📷 Tomar foto de evidencia (obligatoria)</button>`}</div>
    ${bad ? prioChips(q.k, SF.dias[q.k], 'sdk') : ''}
  </div>`;
}
function redrawSq(k) { const i = SQ.findIndex(q => q.k === k); const tmp = document.createElement('div'); tmp.innerHTML = sqRow(SQ[i], i + 1); $('#sq_' + k).replaceWith(tmp.firstElementChild); }
function sSummary() {
  const c = sCounts(SF.ans), sin = SQ.length - Object.keys(SF.ans).length, fotos = SQ.filter(q => SF.foto[q.k]).length;
  $('#summary').innerHTML = `${c.ok} cumplen · <span class="${c.bad ? 'red' : ''}">${c.bad} no cumplen</span> · ${c.na} N/A · ${sin} sin responder · ${fotos}/${SQ.length} fotos → <b>${c.bad} hallazgo(s)</b>`;
}
function bindSitio() {
  const bind = (id, key, after) => { const el = $(id); el.oninput = () => { SF[key] = el.value; if (after) after(); saveSitioDraft(); }; };
  bind('#sFecha', 'fecha'); bind('#sHora', 'hora'); bind('#sAct', 'actividad'); bind('#sEmp', 'empresa'); bind('#sObsG', 'observaciones');
  bind('#sResp', 'responsable', () => { $('#nm_sfirma_r').textContent = SF.responsable || 'Responsable'; });
  $('#sPlanta').onchange = e => { SF.planta = e.target.value; ls.set('epp_planta', SF.planta); saveSitioDraft(); };
  $('#main').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sk) { const k = b.dataset.sk; if (SF.ans[k] === b.dataset.v) delete SF.ans[k]; else SF.ans[k] = b.dataset.v; redrawSq(k); }
    else if (b.dataset.sdk) { SF.dias[b.dataset.sdk] = b.dataset.d; redrawSq(b.dataset.sdk); }
    else if (b.dataset.sclr) { const k = b.dataset.sclr; SF[k] = ''; $('#box_' + k).querySelector('img')?.remove(); const c = $('#cv_' + k); c.getContext('2d').clearRect(0, 0, c.width, c.height); saveSitioDraft(); return; }
    else if (b.dataset.sfoto) {
      const k = b.dataset.sfoto, q = SQ_BY[k], i = SQ.indexOf(q) + 1, a = SF.ans[k];
      const url = await takePhoto([`P${i} · ${q.n}${a ? ' — ' + a : ''}`, [fmtD(SF.fecha) + ' ' + hm(new Date()), SF.actividad, SF.planta].filter(Boolean).join(' · ')]);
      if (url) { SF.foto[k] = await savePhoto(url); redrawSq(k); }
    }
    else return;
    saveSitioDraft(); sSummary();
  };
  $('#main').oninput = e => { const k = e.target.dataset.sobs; if (k) { SF.obs[k] = e.target.value; const q = SQ_BY[k]; e.target.classList.toggle('req', (isBad(q, SF.ans[k]) || !!q.always) && !e.target.value.trim()); saveSitioDraft(); } };
  combo('#sAct', 'actividad', v => {
    const last = live('Sitios').filter(r => norm(r.actividad) === norm(v)).sort((a, b) => String(b.creado_en).localeCompare(a.creado_en))[0];
    if (last) { if (!SF.empresa) { SF.empresa = last.empresa; $('#sEmp').value = last.empresa; } if (!SF.responsable) { SF.responsable = last.responsable; $('#sResp').value = last.responsable; $('#nm_sfirma_r').textContent = last.responsable; } saveSitioDraft(); }
  });
  combo('#sEmp', 'empresa'); combo('#sResp', 'responsable', v => { $('#nm_sfirma_r').textContent = v; });
  ['sfirma_r', 'sfirma_s'].forEach(k => sigPad(k, () => SF, saveSitioDraft));
  if (!SF.id && !SF.geo) getGeo().then(g => { if (SF && !SF.id) SF.geo = g; });
  $('#sSave').onclick = saveSitio;
  $('#sClear').onclick = () => confirmBox('¿Limpiar el formulario? Se perderá lo capturado.', 'Limpiar', () => { SF = blankSitio(); ls.del('epp_draft_sitio'); renderSitio(); });
  if ($('#sCancelEdit')) $('#sCancelEdit').onclick = () => { SF = ls.get('epp_draft_sitio', null) || blankSitio(); if (SF.id) SF = blankSitio(); renderSitio(); };
}
async function saveSitio() {
  if (bloqueoVisita()) return;
  const errs = [];
  if (!SF.fecha) errs.push(['#sFecha', 'Falta la fecha']);
  if (!SF.actividad.trim()) errs.push(['#sAct', 'Falta el nombre de la actividad']);
  if (!SF.empresa.trim()) errs.push(['#sEmp', 'Falta la empresa que la ejecuta']);
  if (!SF.responsable.trim()) errs.push(['#sResp', 'Falta el responsable de la actividad']);
  SQ.forEach((q, i) => {
    const a = SF.ans[q.k], sel = '#sq_' + q.k, n = 'pregunta ' + (i + 1);
    if (!a) { errs.push([sel, 'Contesta la ' + n]); return; }
    if ((isBad(q, a) || q.always) && !(SF.obs[q.k] || '').trim()) errs.push([sel, 'Falta el comentario de la ' + n]);
    if (!SF.foto[q.k]) errs.push([sel, 'Falta la foto de evidencia de la ' + n]);
    if (isBad(q, a) && !isPrio(SF.dias[q.k])) errs.push([sel, 'Elige la clasificación (Alta, Media, Baja o Crítico) de la ' + n]);
  });
  if (!SF.sfirma_r) errs.push(['#box_sfirma_r', 'Falta la firma del responsable de la actividad']);
  if (!SF.sfirma_s) errs.push(['#box_sfirma_s', 'Falta la firma del supervisor']);
  $$('.bad').forEach(x => x.classList.remove('bad'));
  if (errs.length) {
    errs.forEach(([s]) => { const el = $(s); if (el) (el.closest('.item,.sig,label') || el).classList.add('bad'); });
    const first = $(errs[0][0]); if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast(errs[0][1] + (errs.length > 1 ? ` (y ${errs.length - 1} más)` : ''), true);
    return;
  }
  const editing = !!SF.id;
  $('#sSave').disabled = true;
  if (!editing && (!SF.geo || SF.geo.estado !== 'OK')) SF.geo = await getGeo(8000);
  $('#sSave').disabled = false;
  const sigRef = async v => v && v.startsWith('data:') ? savePhoto(v) : v;
  const fR = await sigRef(SF.sfirma_r), fS = await sigRef(SF.sfirma_s);
  const prev = editing ? S.Sitios.find(r => r.id === SF.id) : null;
  const rec = prev ? { ...prev } : { id: uid('W'), folio: folio('SIT'), supervisor: S.me.nombre, creado_por: S.me.nombre, creado_en: nowISO(), eliminado: '' };
  Object.assign(rec, {
    fecha: SF.fecha, hora: SF.hora, planta: SF.planta, actividad: canonical('actividad', SF.actividad), empresa: canonical('empresa', SF.empresa), responsable: canonical('responsable', SF.responsable),
    tiempo_cierre: SQ.filter(q => isBad(q, SF.ans[q.k])).map(q => `${q.n}: ${SF.dias[q.k]}`).join(' | '), observaciones: SF.observaciones.trim(), firma_responsable: fR, firma_supervisor: fS
  });
  if (!editing) { const g = SF.geo || {}; Object.assign(rec, { lat: g.lat || '', lng: g.lng || '', precision_m: g.acc != null ? String(g.acc) : '', ubicacion_ts: g.ts || '', ubicacion_estado: g.estado || 'No disponible' }); }
  SQ.forEach(q => { rec[q.k] = SF.ans[q.k]; rec[q.k + '_obs'] = (SF.obs[q.k] || '').trim(); rec[q.k + '_foto'] = SF.foto[q.k] || ''; });
  await save('Sitios', rec, { silent: true });
  let nh = 0;
  const existing = live('Hallazgos').filter(h => h.inspeccion_id === rec.id);
  for (const q of SQ) {
    if (!isBad(q, rec[q.k]) || existing.some(h => h.equipo === q.n)) continue;
    await save('Hallazgos', {
      id: uid('H'), folio: folio('HAL'), inspeccion_id: rec.id, inspeccion_folio: rec.folio, fecha_deteccion: rec.fecha, planta: rec.planta,
      supervisor: rec.supervisor, trabajador: rec.responsable, empresa: rec.empresa, equipo: q.n, estado: 'No cumple (' + rec[q.k] + ')', descripcion: rec[q.k + '_obs'],
      foto: rec[q.k + '_foto'], accion: 'Corregir la condición', responsable: rec.responsable, prioridad: SF.dias[q.k], severidad: SF.dias[q.k] === 'Baja' ? 'Bajo' : SF.dias[q.k] === 'Media' ? 'Medio' : 'Alto', fecha_compromiso: plazo(rec.fecha, SF.dias[q.k]), hora: rec.hora,
      estatus: 'Abierto', fecha_cierre: '', nota_cierre: '', foto_cierre: '', verifico: '', fecha_verificacion: '', comentario_verificacion: '', creado_en: nowISO(), eliminado: '', origen: 'Sitio'
    }, { silent: true });
    nh++;
  }
  ls.del('epp_draft_sitio'); SF = blankSitio();
  toast(`Inspección de sitio ${rec.folio} ${editing ? 'actualizada' : 'guardada'}${nh ? ' · ' + nh + ' hallazgo(s) creado(s)' : ''}${navigator.onLine ? '' : ' · se enviará al tener señal'}`);
  window.scrollTo(0, 0);
  if (editing) location.hash = '#sitio/historial';
  render(); queueSync(300);
}

/* historial de sitios */
function renderHistSitios(tabs) {
  const q = (S.sQuery || '').toLowerCase(), all = live('Sitios'), f = fl('hists');
  const list = all.filter(r => passFl(f, r, r.fecha)).filter(r => !q || [r.folio, r.actividad, r.empresa, r.responsable, r.supervisor, r.planta, r.fecha].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (b.fecha + b.hora).localeCompare(a.fecha + a.hora));
  $('#main').innerHTML = `<section class="view wide">${tabs}
    ${flBar('hists', all, 'fecha de la inspección')}
    <input class="search" id="sq" placeholder="Buscar por actividad, empresa, responsable, supervisor, folio…" value="${esc(S.sQuery || '')}">
    <div class="row zipr"><span class="mut sm">${list.length} de ${all.length} inspección(es) de sitio</span>${canView() && list.length ? '<button class="btn sm pri" id="zipAll">⬇ Descargar todos (ZIP)</button>' : ''}</div>
    ${list.length ? `<div class="tbl scroll"><table><thead><tr><th>Folio</th><th>Fecha</th><th>Actividad</th><th>Empresa</th><th>Responsable</th><th>Planta</th><th>Supervisor</th><th>Resultado</th><th>Hallazgos</th>${canView() ? '<th>Informe</th>' : ''}</tr></thead><tbody>
      ${list.map(r => { const c = sCounts(r); const nh = live('Hallazgos').filter(h => h.inspeccion_id === r.id).length; return `<tr data-si="${esc(r.id)}" tabindex="0"><td><b>${esc(r.folio)}</b></td><td>${fmtD(r.fecha)} ${esc(r.hora)}</td><td>${esc(r.actividad)}</td><td>${esc(r.empresa)}</td><td>${esc(r.responsable)}</td><td>${esc(r.planta)}</td><td>${esc(r.supervisor)}</td>
        <td class="nowrap" title="Cumplen · No cumplen · N/A"><span class="mini rB">${c.ok}</span><span class="mini rM">${c.bad}</span><span class="mini rNA">${c.na}</span></td><td>${nh || '—'}</td>${canView() ? `<td><button class="btn sm pri" data-spdf="${esc(r.id)}">PDF</button></td>` : ''}</tr>`; }).join('')}
    </tbody></table></div>` : `<p class="empty">${all.length ? 'Ninguna inspección coincide con los filtros.' : 'Aún no hay inspecciones de sitio registradas.'}</p>`}
  </section>`;
  bindFl('hists', renderHistorial);
  $('#sq').oninput = e => { S.sQuery = e.target.value; const p = e.target.selectionStart; renderHistorial(); const n = $('#sq'); n.focus(); n.setSelectionRange(p, p); };
  $$('[data-spdf]').forEach(b => b.onclick = e => { e.stopPropagation(); informeSitio(S.Sitios.find(x => x.id === b.dataset.spdf)); });
  if ($('#zipAll')) $('#zipAll').onclick = () => zipInformes(list, informeSitio, 'Inspecciones de sitio de trabajo', r => `${r.folio} - ${r.actividad}`);
  $$('[data-si]').forEach(tr => { tr.onclick = () => openSitio(tr.dataset.si); tr.onkeydown = e => { if (e.key === 'Enter') openSitio(tr.dataset.si); }; });
}

function openSitio(id) {
  S.modalRef = [openSitio, id];
  const r = S.Sitios.find(x => x.id === id); if (!r) return;
  const hs = live('Hallazgos').filter(h => h.inspeccion_id === id);
  modal(`<div class="mhd"><div><h2>Sitio de trabajo ${esc(r.folio)}</h2><div class="mut sm">${fmtD(r.fecha)} ${esc(r.hora)} · ${esc(r.planta)}</div></div></div>
    <dl class="kv"><dt>Actividad</dt><dd>${esc(r.actividad)}</dd><dt>Empresa</dt><dd>${esc(r.empresa)}</dd><dt>Responsable</dt><dd>${esc(r.responsable)}</dd><dt>Supervisor</dt><dd>${esc(r.supervisor)}</dd>
    ${r.tiempo_cierre ? `<dt>Tiempo de cierre</dt><dd>${r.tiempo_cierre.split(' | ').map(esc).join('<br>')}</dd>` : ''}${canGPS() ? `<dt>Ubicación</dt><dd>${geoTxt(r)}</dd>` : ''}<dt>Firma Resp. de planta</dt><dd>${r.firma_rp ? `${esc(r.firma_rp_nombre)} · ${fmtDT(r.firma_rp_fecha)}` : 'Pendiente'}</dd>${r.observaciones ? `<dt>Observaciones</dt><dd>${esc(r.observaciones)}</dd>` : ''}</dl>
    <ul class="ilist">${SQ.map((q, i) => { const a = r[q.k] || '—'; const cls = a === 'N/A' ? 'rNA' : isBad(q, a) ? 'rM' : 'rB'; return `<li><span class="mini ${cls}">${esc(a)}</span><span><b>${i + 1}.</b> ${esc(q.q)}${r[q.k + '_obs'] ? `<br><i class="mut">${esc(r[q.k + '_obs'])}</i>` : ''}${r[q.k + '_foto'] ? `<br><img src="${esc(photoSrc(r[q.k + '_foto']))}" alt="">` : ''}</span></li>`; }).join('')}</ul>
    ${hs.length ? `<h3>Hallazgos generados</h3><ul class="hl">${hs.map(h => `<li><button class="lnk" data-oh="${esc(h.id)}">${esc(h.folio)} · ${esc(h.equipo)}</button> ${statusPill(h)}</li>`).join('')}</ul>` : ''}
    ${(r.firma_responsable || r.firma_supervisor) ? `<h3>Firmas</h3><div class="pics">${r.firma_responsable ? `<figure><img class="sigimg" src="${esc(photoSrc(r.firma_responsable))}" alt=""><figcaption>Responsable: ${esc(r.responsable)}</figcaption></figure>` : ''}${r.firma_supervisor ? `<figure><img class="sigimg" src="${esc(photoSrc(r.firma_supervisor))}" alt=""><figcaption>Supervisor: ${esc(r.supervisor)}</figcaption></figure>` : ''}</div>` : ''}
    <div class="acts">${canView() ? '<button class="btn pri" data-a="pdf">Informe PDF</button>' : ''}${isRP() && !r.firma_rp ? '<button class="btn ok" data-a="firmar">Firmar de enterado</button>' : ''}${isCoord() ? '<button class="btn" data-a="edit">Editar</button><button class="btn danger" data-a="del">Eliminar</button>' : ''}<button class="btn" data-a="x">Cerrar ventana</button></div>`);
  $('#modal').onclick = e => {
    const oh = e.target.closest('[data-oh]'); if (oh) return openHallazgo(oh.dataset.oh);
    const a = e.target.closest('[data-a]'); if (!a) return;
    if (a.dataset.a === 'x') closeModal();
    if (a.dataset.a === 'pdf') informeSitio(r);
    if (a.dataset.a === 'firmar') firmarDocs([{ t: 'Sitios', r }]);
    if (a.dataset.a === 'edit') {
      SF = { ...blankSitio(), id: r.id, folio: r.folio, supervisor: r.supervisor, fecha: r.fecha, hora: r.hora, actividad: r.actividad, empresa: r.empresa, responsable: r.responsable, planta: r.planta, observaciones: r.observaciones, sfirma_r: r.firma_responsable || '', sfirma_s: r.firma_supervisor || '' };
      const dias = {}; { const tc = parseTC(r); SQ.forEach(q => { if (tc[q.n]) dias[q.k] = tc[q.n]; }); }
      SQ.forEach(q => { if (r[q.k]) SF.ans[q.k] = r[q.k]; if (r[q.k + '_obs']) SF.obs[q.k] = r[q.k + '_obs']; if (r[q.k + '_foto']) SF.foto[q.k] = r[q.k + '_foto']; if (dias[q.k]) SF.dias[q.k] = dias[q.k]; });
      closeModal(); location.hash = '#sitio/captura'; render();
    }
    if (a.dataset.a === 'del') confirmBox(`¿Eliminar la inspección de sitio ${r.folio}${hs.length ? ' y sus ' + hs.length + ' hallazgo(s)' : ''}?`, 'Eliminar', async () => {
      await save('Sitios', { ...r, eliminado: 'TRUE' }, { silent: true });
      for (const h of hs) await save('Hallazgos', { ...freshR('Hallazgos', h), eliminado: 'TRUE' }, { silent: true });
      closeModal(); render(); queueSync(300); toast('Inspección de sitio eliminada');
    });
  };
}

/* informe PDF del sitio de trabajo (formato "Inspección de sitio de trabajo") */
function informeSitio(r) {
  if (!r) return;
  const abs = u => new URL(u, location.href).href;
  const img = v => { const s = photoSrc(v); return s ? (s.startsWith('data:') ? s : abs(s)) : ''; };
  const hFoto = (v, cap) => v ? `<figure><img src="${esc(img(v))}" alt=""><figcaption>${cap}</figcaption></figure>` : '';
  const hs = live('Hallazgos').filter(h => h.inspeccion_id === r.id);
  const dias = {}; { const tc = parseTC(r); SQ.forEach(q => { if (tc[q.n]) dias[q.k] = tc[q.n]; }); }
  const c = sCounts(r);
  const rows = SQ.map((q, i) => {
    const a = r[q.k];
    const cell = x => { const on = a === x; const cls = !on ? '' : x === 'N/A' ? 'rN' : isBad(q, x) ? 'rM' : 'rB'; return `<td class="rt ${cls}">${on ? `<span>${x}</span>` : x}</td>`; };
    const ob = [isBad(q, a) ? 'NO CUMPLE' : '', r[q.k + '_obs'], isBad(q, a) ? tcTxt(dias[q.k]) : ''].filter(Boolean).join(' · ');
    return `<tr><td class="no">${i + 1}</td><td class="pq">${esc(q.q)}</td>${cell('Sí')}${cell('No')}${cell('N/A')}<td class="ob">${esc(ob)}</td></tr>`;
  }).join('');
  const fotos = SQ.map((q, i) => r[q.k + '_foto'] ? hFoto(r[q.k + '_foto'], `<b>${i + 1}. ${esc(q.n)}</b> — ${esc(r[q.k] || '')}${isBad(q, r[q.k]) ? ' <span class="nc">(no cumple)</span>' : ''}${r[q.k + '_obs'] ? '<br>' + esc(r[q.k + '_obs']) : ''}`) : '').join('');
  const annex = hs.length ? `<div class="ann pb"><h2>Anexo · Seguimiento y cierre de hallazgos de la inspección ${esc(r.folio)}</h2>${resumenHtml(hs)}${hs.map(h => hBlockHtml(h, img, hFoto)).join('')}</div>` : '';
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Inspección de sitio ${esc(r.folio)} - ${esc(r.actividad)}</title>
<style>${REPORT_CSS}
table.t td.pq{text-align:left}.t td.rt{width:40px}.t td.rt span{width:auto;min-width:26px;padding:0 3px;border-radius:12px}
.t td.rN{background:#e6e6e6}.res{margin-top:8px;font-size:11.5px}.nc{color:#be1e37;font-weight:700}
.ev h2{font-size:14px;margin:6px 0 10px;color:#be1e37}.ev figure{display:inline-block;width:31.3%;margin:0 1% 10px;vertical-align:top;break-inside:avoid}.ev img{width:100%;border:1px solid #aaa}.ev figcaption{font-size:10.5px;line-height:1.25}
</style></head><body>
<div class="bar"><button onclick="print()">Descargar / imprimir PDF</button><button class="g" onclick="window.close();setTimeout(function(){if(!window.closed){document.body.innerHTML='<p style=&quot;font:16px sans-serif;padding:30px;text-align:center&quot;>Ya puedes cerrar esta pestaña y volver a la app.</p>'}},300)">Cerrar</button></div>
<div class="page">
 <div class="hd"><img src="${esc(abs('logo.jpg'))}" alt="Ortiz Construcciones y Proyectos"><h1>PLANTA SOLAR FOTOVOLTAICA<br>SOLEM 1 Y SOLEM 2</h1><div class="folio">Folio ${esc(r.folio)}<br>${esc(r.planta)}</div></div>
 <div class="tt">INSPECCION DE <b>SITIO DE TRABAJO</b></div>
 <div class="row right"><b class="l">FECHA:</b><span class="v">${fmtD(r.fecha)}</span><b class="l">Hora:</b><span class="v">${esc(r.hora)}</span></div>
 <div class="row"><span class="l">Nombre de la actividad:</span><span class="v">${esc(r.actividad)}</span></div>
 <div class="row"><span class="l">Empresa que la ejecuta:</span><span class="v">${esc(r.empresa)}</span></div>
 <table class="t" style="margin-top:12px"><thead><tr><th class="no">No</th><th>Pregunta</th><th>Sí</th><th>No</th><th>N/A</th><th class="ob">Observaciones</th></tr></thead><tbody>${rows}</tbody></table>
 <div class="res">Resultado: <b>${c.ok}</b> cumplen · <b class="${c.bad ? 'nc' : ''}">${c.bad}</b> no cumplen · <b>${c.na}</b> no aplican${hs.length ? ` · ${hs.length} hallazgo(s) generado(s)` : ''}.</div>
 <div class="obs"><b>Observaciones en general:</b><br>${esc(r.observaciones || '')}</div>
 <div class="sigs">
  <div>${r.firma_responsable ? `<img src="${esc(img(r.firma_responsable))}" alt="">` : '<div style="height:70px"></div>'}<div class="ln">Nombre y firma del responsable de la actividad o técnico a cargo</div><div class="nm">${esc(r.responsable)}</div></div>
  <div>${r.firma_supervisor ? `<img src="${esc(img(r.firma_supervisor))}" alt="">` : '<div style="height:70px"></div>'}<div class="ln">Supervisor que realiza la inspección</div><div class="nm">${esc(r.supervisor)}</div></div>
 </div>
 <div class="rpwrap">${rpSigHtml(r, img)}</div>
 <div class="meta"><span>Ubicación del equipo: ${r.lat && r.lng ? `${esc(r.lat)}, ${esc(r.lng)}${r.precision_m ? ' (±' + esc(r.precision_m) + ' m)' : ''}` : esc(r.ubicacion_estado || 'No registrada')}</span><span>Generado ${fmtD(today())} ${hm(new Date())} por ${esc(S.me.nombre)}</span></div>
 ${fotos ? `<div class="ev pb"><h2>Evidencia fotográfica · ${esc(r.folio)}</h2>${fotos}</div>` : ''}
 ${annex}
</div></body></html>`;
  openReport(html, 'Sitios', r);
}

/* reportes del módulo de sitios (coordinador) */
function renderReportesSitio() {
  const R = S.rep || (S.rep = { desde: today().slice(0, 8) + '01', hasta: today(), planta: '', sup: '' });
  const sups = [...new Set(live('Sitios').map(r => r.supervisor).filter(Boolean))].sort();
  const sit = live('Sitios').filter(r => r.fecha >= R.desde && r.fecha <= R.hasta && (!R.planta || r.planta === R.planta) && (!R.sup || r.supervisor === R.sup));
  const hs = modH('sitio').filter(h => h.fecha_deteccion >= R.desde && h.fecha_deteccion <= R.hasta && (!R.planta || h.planta === R.planta) && (!R.sup || h.supervisor === R.sup));
  const st = hallStats(hs);
  const tot = { ok: 0, bad: 0, na: 0 }; sit.forEach(r => { const c = sCounts(r); tot.ok += c.ok; tot.bad += c.bad; tot.na += c.na; });
  const pct = tot.ok + tot.bad ? Math.round(tot.ok * 100 / (tot.ok + tot.bad)) : 0;
  const closed = hs.filter(h => h.estatus === 'Cerrado' && h.fecha_verificacion);
  const avg = closed.length ? (closed.reduce((a, h) => a + daysBetween(h.fecha_deteccion, h.fecha_verificacion), 0) / closed.length).toFixed(1) : '—';
  const byQ = SQ.map((q, i) => { let ok = 0, bad = 0, na = 0; sit.forEach(r => { const a = r[q.k]; if (a === 'N/A') na++; else if (a) isBad(q, a) ? bad++ : ok++; }); const t = ok + bad; return { i: i + 1, q, ok, bad, na, p: t ? Math.round(ok * 100 / t) : null }; });
  const emps = empresasDe(sit).map(e => { const rr = sit.filter(r => norm(r.empresa) === norm(e)); let ok = 0, bad = 0; rr.forEach(r => { const c = sCounts(r); ok += c.ok; bad += c.bad; }); return { e, n: rr.length, bad, p: ok + bad ? Math.round(ok * 100 / (ok + bad)) : null }; });
  S.repData = { sit, hsAll: hs };
  const abiertos = hs.filter(h => h.estatus !== 'Cerrado').sort((a, b) => a.fecha_compromiso.localeCompare(b.fecha_compromiso));
  $('#main').innerHTML = `<section class="view wide rep">
    <div class="repf no-print">
      <label class="f">Desde<input type="date" id="rD" value="${R.desde}"></label>
      <label class="f">Hasta<input type="date" id="rH" value="${R.hasta}"></label>
      <label class="f">Planta<select id="rP"><option value="">Todas</option>${PLANTAS.map(p => `<option ${R.planta === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <label class="f">Supervisor<select id="rS"><option value="">Todos</option>${sups.map(x => `<option ${R.sup === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
    </div>
    <div class="row no-print"><button class="btn pri" id="xS">Descargar inspecciones de sitio (Excel)</button><button class="btn pri" id="xH">Descargar hallazgos (Excel)</button><button class="btn" id="xP">Imprimir / guardar PDF</button></div>
    <h2 class="ptitle">Reporte de inspecciones de sitio de trabajo · ${fmtD(R.desde)} a ${fmtD(R.hasta)}${R.planta ? ' · ' + esc(R.planta) : ''}${R.sup ? ' · ' + esc(R.sup) : ''}</h2>
    <div class="kpis">
      <div class="kpi"><b>${sit.length}</b><span>Inspecciones de sitio</span></div>
      <div class="kpi"><b>${new Set(sit.map(r => norm(r.empresa))).size}</b><span>Empresas</span></div>
      <div class="kpi"><b>${pct}%</b><span>Cumplimiento</span></div>
      <div class="kpi"><b>${hs.length}</b><span>Hallazgos generados</span></div>
      <div class="kpi"><b>${st.pend}</b><span>Pendientes</span></div>
      <div class="kpi red"><b>${st.vencidos}</b><span>Vencidos</span></div>
      <div class="kpi"><b>${st.verif}</b><span>Por verificar</span></div>
      <div class="kpi ok"><b>${st.cerr}</b><span>Cerrados</span></div>
      <div class="kpi"><b>${avg}</b><span>Días promedio de cierre</span></div>
    </div>
    <h3>Cumplimiento por pregunta</h3>
    <div class="tbl scroll"><table><thead><tr><th>Pregunta</th><th>Cumple</th><th>No cumple</th><th>N/A</th><th>% cumplimiento</th></tr></thead><tbody>
    ${byQ.map(x => `<tr><td>${x.i}. ${esc(x.q.n)}</td><td>${x.ok}</td><td class="${x.bad ? 'red' : ''}">${x.bad}</td><td>${x.na}</td><td><div class="barw"><div class="barf" style="width:${x.p ?? 0}%"></div><span>${x.p == null ? '—' : x.p + '%'}</span></div></td></tr>`).join('')}
    </tbody></table></div>
    <h3>Por empresa</h3>
    ${emps.length ? `<div class="tbl scroll"><table><thead><tr><th>Empresa</th><th>Inspecciones</th><th>Puntos que no cumplen</th><th>% cumplimiento</th></tr></thead><tbody>${emps.map(x => `<tr><td>${esc(x.e)}</td><td>${x.n}</td><td class="${x.bad ? 'red' : ''}">${x.bad}</td><td>${x.p == null ? '—' : x.p + '%'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">Sin datos en el periodo.</p>'}
    <h3>Hallazgos abiertos del periodo</h3>
    ${abiertos.length ? `<div class="tbl scroll"><table><thead><tr><th>Folio</th><th>Punto</th><th>Responsable</th><th>Empresa</th><th>Compromiso</th><th>Estatus</th></tr></thead><tbody>${abiertos.map(h => `<tr><td>${esc(h.folio)}</td><td>${esc(h.equipo)}</td><td>${esc(h.trabajador)}</td><td>${esc(h.empresa)}</td><td class="${isVencido(h) ? 'red' : ''}">${fmtD(h.fecha_compromiso)}</td><td>${statusPill(h)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">No hay hallazgos abiertos en el periodo.</p>'}
  </section>`;
  const upd = () => { S.rep = { desde: $('#rD').value, hasta: $('#rH').value, planta: $('#rP').value, sup: $('#rS').value }; renderReportes(); };
  ['#rD', '#rH', '#rP', '#rS'].forEach(x => $(x).onchange = upd);
  $('#xS').onclick = () => exportCSV('sitios');
  $('#xH').onclick = () => exportCSV('hallazgos');
  $('#xP').onclick = () => window.print();
}

/* =====================================================================
   OBSERVACIÓN HSE · MITIGACIÓN DE RIESGOS CRÍTICOS · FIRMAS DEL RESPONSABLE DE PLANTA
   ===================================================================== */
const isRP = () => S.me && S.me.rol === 'responsable';
const isVis = () => S.me && S.me.rol === 'visitante';
const isLector = () => S.me && S.me.rol === 'lector';
const isSupCt = () => S.me && S.me.rol === 'supcontratista';   // supervisor de contratista: solo Supervisión HSE
const canRegAcceso = () => !!S.me && !isVis() && !isSupCt();     // registra entradas y salidas con el lector QR
const canView = () => isCoord() || isRP() || isVis();      // consultar informes y reportes
const canGPS = () => isCoord() || isRP();                  // la ubicación GPS no se muestra a visitantes
const soloLectura = () => isRP() || isVis();
function bloqueoVisita() { if (!isVis()) return false; toast('Usuario visitante: puedes recorrer la app, pero no se guarda nada.', true); return true; }
const ROLES = { coordinador: 'Coordinador', supervisor: 'Supervisor Grupo Ortiz', supcontratista: 'Supervisor de contratista', responsable: 'Responsable de planta', visitante: 'Visitante (solo consulta)', lector: 'Lector QR (caseta)' };
const RP_CARGO = 'Responsable de Operación y Mantenimiento · PSFV Solem 1 y Solem 2';
const rpNombre = () => (live('Usuarios').find(u => u.rol === 'responsable' && u.activo !== 'No') || {}).nombre || 'Ing. Leonardo Guzmán';
const fmtDT = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : `${fmtD(ymd(d))} ${hm(d)}`; };

// Tipos de peligro: los 16 del formato + los propios de una planta fotovoltaica
const PEL_FORMATO = ['Orden y limpieza', 'Estrobado', 'EPP', 'Herramientas', 'Protección anticaída', 'Equipo', 'Excavaciones', 'Incendio', 'Andamios', 'Escaleras', 'Espacio confinado', 'Permiso/proced.', 'Posición del cuerpo', 'Manejo de materiales', 'Com. de peligros', 'Trabajo en caliente'];
const PEL_PSFV = ['Riesgo eléctrico (BT/MT/AT)', 'Energías peligrosas / LOTO', 'Trabajo en alturas', 'Izaje y maniobras', 'Vehículos y maquinaria', 'Estrés térmico / exposición solar', 'Fauna nociva (víboras, alacranes, abejas)', 'Sustancias químicas / derrames', 'Ruido / polvo', 'Señalización y delimitación', 'Clima severo (tormenta eléctrica, viento)', 'Otro'];
const TIPOS_OBS = ['Acto inseguro', 'Condición insegura', 'Observación positiva'];
const DISCIPLINAS = ['Eléctrica', 'Mecánica', 'Civil', 'Limpieza de módulos', 'Control de vegetación', 'Operación', 'Mantenimiento', 'Seguridad física', 'Almacén / logística'];
const MRC_CONDS = ['El riesgo significativo fue eliminado o controlado', 'Se implementaron las acciones requeridas', 'Existe evidencia suficiente de su atención', 'El Operador verificó que existen condiciones adecuadas para continuar los trabajos'];
const TOOL_ITEMS = ['Caja de herramientas ordenada y limpia', 'Herramientas completas', 'Estado de herramienta mecánica', 'Estado de herramienta eléctrica con aislamiento', 'Multímetro'];
const ELEC_ITEMS = ['Guantes Clase 0 (3 capas)', 'Tapete / banqueta', 'Casco con careta anti arco eléctrico', 'Estado de herramienta eléctrica con aislamiento', 'Multímetro'];
const SITIO_PEL = { p1: ['Permiso/proced.'], p2: ['Permiso/proced.'], p3: ['Permiso/proced.'], p4: ['Estrés térmico / exposición solar'], p5: ['Com. de peligros'], p6: [], p7: [], p8: ['Riesgo eléctrico (BT/MT/AT)', 'Energías peligrosas / LOTO'], p9: ['Energías peligrosas / LOTO'], p10: ['Permiso/proced.'], p11: ['Herramientas'] };

const origenH = h => h.origen === 'Manual' ? 'manual' : isSitioH(h) ? 'sitio' : 'epp';
const ORIGEN_TXT = { epp: 'Inspección de EPP', sitio: 'Inspección de sitio de trabajo', manual: 'Captura directa' };
const splitL = v => String(v || '').split('|').map(x => x.trim()).filter(Boolean);
function prioPill(h) { const p = h.prioridad; if (!isPrio(p)) return ''; return `<span class="pill pr-${p === 'Crítico' ? 'C' : p[0]}">${p === 'Crítico' ? 'Riesgo crítico' : 'Prioridad ' + p}</span>`; }

// Vista normalizada de cualquier hallazgo como Observación HSE (los de EPP y sitios se completan con su inspección)
function obsView(h) {
  const o = origenH(h);
  const sevOf = p => p === 'Baja' ? 'Bajo' : p === 'Media' ? 'Medio' : p ? 'Alto' : '';
  if (o === 'manual') return {
    o, compania: h.empresa, nombre: h.trabajador, supervisor: h.supervisor, disciplina: h.disciplina, fecha: h.fecha_deteccion, hora: h.hora,
    ubicacion: [h.planta, h.ubicacion].filter(Boolean).join(' · '), casi: h.casi_incidente || 'No', tipo: h.tipo_obs, peligros: splitL(h.peligros), otro: h.peligro_otro,
    descripcion: h.descripcion, corregido: h.corregido || 'No', acciones: h.acciones_tomadas, compromiso: h.compromiso, severidad: h.severidad || sevOf(h.prioridad),
    firmaSup: h.firma_supervisor, firmaTrab: h.firma_trabajador, ref: 'Captura directa'
  };
  if (o === 'sitio') {
    const r = S.Sitios.find(x => x.id === h.inspeccion_id) || {}; const q = SQ.find(x => x.n === h.equipo) || {};
    return {
      o, compania: h.empresa, nombre: h.trabajador, supervisor: h.supervisor, disciplina: r.actividad || '', fecha: h.fecha_deteccion, hora: h.hora || r.hora || '',
      ubicacion: h.planta, casi: 'No', tipo: (q.k === 'p7' || q.k === 'p11') ? 'Acto inseguro' : 'Condición insegura', peligros: SITIO_PEL[q.k] || [], otro: '',
      descripcion: `${h.equipo}: ${h.descripcion || ''}`, corregido: 'No', acciones: h.accion, compromiso: '', severidad: h.severidad || sevOf(h.prioridad),
      firmaSup: h.firma_supervisor || r.firma_supervisor, firmaTrab: h.firma_trabajador || r.firma_responsable, ref: `Inspección de sitio de trabajo ${h.inspeccion_folio}`
    };
  }
  const r = S.Inspecciones.find(x => x.id === h.inspeccion_id) || {};
  const pel = TOOL_ITEMS.includes(h.equipo) ? ['Herramientas'] : ['EPP'];
  if (ELEC_ITEMS.includes(h.equipo)) pel.push('Riesgo eléctrico (BT/MT/AT)');
  if (/LOTO/.test(h.equipo)) pel.push('Energías peligrosas / LOTO');
  return {
    o, compania: h.empresa, nombre: h.trabajador, supervisor: h.supervisor, disciplina: r.puesto || '', fecha: h.fecha_deteccion, hora: h.hora || r.hora || '',
    ubicacion: h.planta, casi: 'No', tipo: 'Condición insegura', peligros: pel, otro: '',
    descripcion: `${h.equipo} en mal estado: ${h.descripcion || ''}`, corregido: 'No', acciones: h.accion, compromiso: '', severidad: h.severidad || sevOf(h.prioridad),
    firmaSup: h.firma_supervisor || r.firma_supervisor, firmaTrab: h.firma_trabajador || r.firma_trabajador, ref: `Inspección de EPP ${h.inspeccion_folio}`
  };
}

/* ---------- controles comunes ---------- */
const segBtns = (attr, key, opts, cur, cls = '') => `<div class="seg ${cls}">${opts.map(o => `<button type="button" class="chip ${cur === o ? 'on' : ''}" data-${attr}="${key}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
function pelGrid(attr, sel) {
  const b = p => `<button type="button" class="pchk ${sel.includes(p) ? 'on' : ''}" data-${attr}="${esc(p)}"><span class="bx">${sel.includes(p) ? '✓' : ''}</span>${esc(p)}</button>`;
  return `<div class="pgrid">${PEL_FORMATO.map(b).join('')}</div><div class="mut sm" style="margin:8px 0 4px">Peligros propios de la planta fotovoltaica</div><div class="pgrid">${PEL_PSFV.map(b).join('')}</div>`;
}
function sigBox(k, title, who, val, required) {
  return `<div class="sig" id="box_${k}"><div class="sighd"><b>${title}${required ? '' : ' <span class="mut sm">(opcional)</span>'}</b><button class="btn sm" data-xclr="${k}">Borrar</button></div>
    <div class="sigpad"><canvas id="cv_${k}"></canvas>${val ? `<img src="${esc(val.startsWith('data:') ? val : photoSrc(val))}" alt="Firma guardada">` : '<span class="sighint">Firme aquí con el dedo</span>'}</div>
    <div class="signame" id="nm_${k}">${esc(who)}</div></div>`;
}
function fotoBtn(attr, key, val, label) {
  return `<div class="fotorow" id="fw_${key}">${val ? `<img src="${esc(photoSrc(val))}" alt=""><button type="button" class="btn sm" data-${attr}="${key}">Cambiar foto</button>` : `<button type="button" class="btn sm cam req" data-${attr}="${key}">📷 ${label}</button>`}</div>`;
}
const sigRef = async v => v && v.startsWith('data:') ? savePhoto(v) : v;
function markErrs(errs) {
  $$('.bad').forEach(x => x.classList.remove('bad'));
  if (!errs.length) return false;
  errs.forEach(([s]) => { const el = $(s); if (el) (el.closest('.item,.sig,label,.blk') || el).classList.add('bad'); });
  const first = $(errs[0][0]); if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
  toast(errs[0][1] + (errs.length > 1 ? ` (y ${errs.length - 1} más)` : ''), true);
  return true;
}

/* ---------- inicio con los 4 módulos ---------- */
function renderInicio() {
  const hoy = today();
  const st = mod => { const s = hallStats(modH(mod)); return `hallazgos abiertos: <b>${s.pend + s.vencidos}</b>${s.vencidos ? ` · <em>${s.vencidos} vencido(s)</em>` : ''}`; };
  const draft = k => { const d = ls.get(k, null); return d && Object.values(d).some(v => typeof v === 'string' && v && !/^\d{4}-|^\d{2}:/.test(v) && v !== 'Solem 1' && v !== 'Solem 2'); };
  const mrcOpen = live('Mitigaciones').filter(m => m.estatus !== 'Cerrada').length;
  const card = (href, ico, title, desc, small, d) => `<a class="pcard" href="${isRP() ? href.replace(/\/(nueva|captura|nuevaobs)$/, '/hallazgos').replace('/nuevamrc', '/mitigaciones') : href}"><span class="pic">${ico}</span><b>${title}</b><span>${desc}</span><small>${small}${d ? ' · <em>captura sin terminar</em>' : ''}</small></a>`;
  const pend = pendientesFirma().length;
  const ae = document.activeElement, keepFocus = ae && ae.id === 'gq', caret = keepFocus ? ae.selectionStart : 0;
  $('#main').innerHTML = `<section class="view inicio">
    ${isRP() ? `<a class="pcard sign" href="#firmas/pendientes"><span class="pic">✍️</span><b>Documentos por firmar: ${pend}</b><span>Revisa y firma de enterado las inspecciones, observaciones y mitigaciones.</span>${S.me.firma ? '' : '<small><em>Primero registra tu firma en "Mi firma"</em></small>'}</a>` : ''}
    <div class="gsearch"><span class="gico">🔎</span><input id="gq" type="search" autocomplete="off" placeholder="Buscar trabajador o empresa en todos los registros…" value="${esc(S.gq || '')}"><button class="lnk" id="gqx" ${S.gq ? '' : 'hidden'}>Limpiar</button></div>
    <div id="gres"></div>
    <h2 class="isec">🦺 Supervisión HSE</h2>
    <div class="pick">
      ${card('#epp/nueva', '🦺', 'Inspección de EPP', 'Equipo de protección personal y herramientas del trabajador', `${live('Inspecciones').filter(r => r.fecha === hoy).length} hoy · ${st('epp')}`, draft('epp_draft'))}
      ${card('#sitio/captura', '🏗️', 'Inspección de sitio de trabajo', 'Permiso de trabajo, condiciones y actos inseguros, LOTO, comunicación…', `${live('Sitios').filter(r => r.fecha === hoy).length} hoy · ${st('sitio')}`, draft('epp_draft_sitio'))}
      ${card('#obs/nuevaobs', '👁️', 'Observación HSE', 'Riesgos no significativos · incluye todos los hallazgos de EPP y sitios', `${st('obs').replace('hallazgos abiertos', 'abiertas')}`, draft('epp_draft_obs'))}
      ${card('#mrc/nuevamrc', '⛔', 'Mitigación de riesgos críticos', 'Riesgos significativos · control inmediato y reanudación verificada', `<b>${mrcOpen}</b> abierta(s)`, draft('epp_draft_mrc'))}
    </div>
    ${isSupCt() ? '' : `<h2 class="isec">🔐 Control de acceso</h2>
    <div class="pick">
      ${(() => { const emps = live('AccEmpresas'), docs = live('AccDocs'); let aut = 0, tot = 0; live('AccItems').forEach(i => { const e = emps.find(x => x.id === i.empresa_id); if (!e || i.tipo !== 'personal') return; tot++; if (accItemStatus(docs, e, i).autorizado) aut++; }); const rv = accPendientes().length; return card('#acc/' + (canRev() || isVis() ? 'empresas' : 'consulta'), '🪪', 'Documentación de acceso', 'Cumplimiento de documentos del personal, empresas, vehículos y maquinaria · ligas para contratistas', `${emps.length} empresa(s) · personal autorizado: <b>${aut}</b> de ${tot}${rv && canRev() ? ` · <em>${rv} por revisar</em>` : ''}`, false); })()}
      ${card('#lector/escanear', '📷', 'Lector QR de acceso', 'Escanea el QR de una persona o vehículo: muestra su foto y si está autorizado · funciona sin internet', `${live('AccItems').filter(i => accEmp(i.empresa_id)).length} registrados · hoy: <b>${live('AccEntradas').filter(x => ymd(new Date(x.entrada)) === hoy).length}</b> entrada(s), ${live('AccEntradas').filter(x => !x.salida && ymd(new Date(x.entrada)) === hoy).length} en planta`, false)}
    </div>`}
    ${isCoord() && pend ? `<p class="mut sm" style="margin-top:14px">${pend} documento(s) pendientes de firma del Responsable de planta.</p>` : ''}
  </section>`;
  const q = $('#gq');
  q.oninput = () => { S.gq = q.value; $('#gqx').hidden = !q.value; clearTimeout(S.gqT); S.gqT = setTimeout(() => gSearch(), 150); };
  $('#gqx').onclick = () => { S.gq = ''; q.value = ''; $('#gqx').hidden = true; gSearch(); q.focus(); };
  if (keepFocus) { q.focus(); q.setSelectionRange(caret, caret); }
  gSearch();
}

/* ---------- buscador general: trabajadores y empresas en los 4 módulos ---------- */
function gSearch() {
  const box = $('#gres'); if (!box) return;
  const raw = (S.gq || '').trim(), q = norm(raw);
  if (q.length < 2) { box.innerHTML = raw ? '<p class="mut sm">Escribe al menos 2 letras.</p>' : ''; return; }
  const has = v => norm(v).includes(q);
  const groups = [
    { t: 'Inspecciones de EPP', rows: live('Inspecciones').filter(r => [r.trabajador, r.empresa, r.puesto, r.folio].some(has)).map(r => ({ f: r.fecha, folio: r.folio, nom: r.trabajador, emp: r.empresa, det: r.puesto, st: `${ITEMS.filter(([k]) => r[k] === 'M').length} en mal estado`, open: () => openInspeccion(r.id), pdf: () => informe(r) })) },
    { t: 'Inspecciones de sitio de trabajo', rows: live('Sitios').filter(r => [r.responsable, r.empresa, r.actividad, r.folio].some(has)).map(r => { const c = sCounts(r); return { f: r.fecha, folio: r.folio, nom: r.responsable, emp: r.empresa, det: r.actividad, st: `${c.bad} no cumplen`, open: () => openSitio(r.id), pdf: () => informeSitio(r) }; }) },
    { t: 'Hallazgos y Observaciones HSE', rows: live('Hallazgos').filter(h => [h.trabajador, h.empresa, h.responsable, h.folio].some(has)).map(h => ({ f: h.fecha_deteccion, folio: h.folio, nom: h.trabajador, emp: h.empresa, det: `${h.equipo} · ${ORIGEN_TXT[origenH(h)]}`, st: statusPill(h), html: true, open: () => openHallazgo(h.id), pdf: () => informeObs(h) })) },
    { t: 'Mitigaciones de riesgos críticos', rows: live('Mitigaciones').filter(m => [m.trabajador, m.empresa, m.jefe_directo, m.folio].some(has)).map(m => ({ f: m.fecha, folio: m.folio, nom: m.trabajador, emp: m.empresa, det: m.causa, st: mrcPill(m), html: true, open: () => openMrc(m.id), pdf: () => informeMrc(m) })) }
  ];
  groups.forEach(g => g.rows.sort((a, b) => String(b.f).localeCompare(String(a.f))));
  const total = groups.reduce((a, g) => a + g.rows.length, 0);
  const uniq = (arr) => { const m = new Map(); arr.forEach(v => { if (v && has(v) && !m.has(norm(v))) m.set(norm(v), v.trim()); }); return [...m.values()].sort((a, b) => a.localeCompare(b)); };
  const all = groups.flatMap(g => g.rows);
  const personas = uniq(all.map(r => r.nom)), empresas = uniq(all.map(r => r.emp));
  S.gRows = [];
  box.innerHTML = !total ? `<p class="empty">No hay registros que coincidan con "${esc(raw)}".</p>` : `<div class="gsum">
      <b>${total} registro(s)</b> coinciden con "${esc(raw)}".
      ${personas.length ? `<div class="gchips"><span class="mut sm">Personas:</span>${personas.slice(0, 12).map(p => `<button class="chip sm" data-gp="${esc(p)}">${esc(p)}</button>`).join('')}</div>` : ''}
      ${empresas.length ? `<div class="gchips"><span class="mut sm">Empresas:</span>${empresas.slice(0, 12).map(p => `<button class="chip sm" data-gp="${esc(p)}">${esc(p)}</button>`).join('')}</div>` : ''}
    </div>
    ${groups.filter(g => g.rows.length).map(g => `<h3 class="gh">${g.t} <span class="n">${g.rows.length}</span></h3>
      <div class="tbl scroll"><table><thead><tr><th>Fecha</th><th>Folio</th><th>Trabajador / responsable</th><th>Empresa</th><th>Detalle</th><th>Estatus</th><th></th></tr></thead><tbody>
      ${g.rows.slice(0, S.gAll ? 9999 : 30).map(r => { const i = S.gRows.push(r) - 1; return `<tr data-go="${i}" tabindex="0"><td class="nowrap">${fmtD(r.f)}</td><td><b>${esc(r.folio)}</b></td><td>${esc(r.nom)}</td><td>${esc(r.emp)}</td><td class="clampc">${esc(r.det)}</td><td>${r.html ? r.st : esc(r.st)}</td><td class="nowrap">${canView() ? `<button class="btn sm pri" data-gpdf="${i}">PDF</button>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>${g.rows.length > 30 && !S.gAll ? `<button class="lnk" data-gall>Ver los ${g.rows.length}</button>` : ''}`).join('')}`;
  box.querySelectorAll('[data-gp]').forEach(b => b.onclick = () => { S.gq = b.dataset.gp; $('#gq').value = S.gq; gSearch(); });
  box.querySelectorAll('[data-gall]').forEach(b => b.onclick = () => { S.gAll = true; gSearch(); });
  box.querySelectorAll('[data-gpdf]').forEach(b => b.onclick = e => { e.stopPropagation(); S.gRows[+b.dataset.gpdf].pdf(); });
  box.querySelectorAll('[data-go]').forEach(tr => { tr.onclick = () => S.gRows[+tr.dataset.go].open(); tr.onkeydown = e => { if (e.key === 'Enter') S.gRows[+tr.dataset.go].open(); }; });
}

/* ---------- OBSERVACIÓN HSE: captura directa ---------- */
let OF = null;
function blankObs() { const d = new Date(); return { fecha: ymd(d), hora: hm(d), planta: ls.get('epp_planta', 'Solem 1'), ubicacion: '', compania: '', nombre: '', disciplina: '', casi: 'No', tipo: '', peligros: [], otro: '', descripcion: '', foto: '', corregido: '', acciones: '', foto2: '', compromiso: '', severidad: '', prioridad: '', accion: '', responsable: '', ofirma_s: '', ofirma_t: '', geo: null }; }
function saveObsDraft() { if (OF) ls.set('epp_draft_obs', OF); }
function renderObs() {
  if (!OF) OF = ls.get('epp_draft_obs', null) || blankObs();
  OF = Object.assign(blankObs(), OF); if (!Array.isArray(OF.peligros)) OF.peligros = [];
  const pos = OF.tipo === 'Observación positiva', corr = OF.corregido === 'Sí';
  $('#main').innerHTML = `<section class="view form">
    ${isVis() ? '<div class="banner">Modo visitante: puedes ver cómo funciona este formulario, pero no se guarda nada.</div>' : ''}<h2 class="ftitle">Observación HSE</h2>
    <p class="legend">Para riesgos <b>no significativos</b> (6.4.1). Si la condición requiere <b>suspender la actividad</b>, registra una <a href="#mrc/nuevamrc">Mitigación de riesgo crítico</a>.</p>
    <div class="sec"><div class="sechd"><h2>Identificación</h2></div><div class="grid">
      <label class="f">Compañía<span class="cwrap"><input id="oComp" value="${esc(OF.compania)}" autocomplete="off"></span></label>
      <label class="f">Nombre (trabajador observado)<span class="cwrap"><input id="oNom" value="${esc(OF.nombre)}" autocomplete="off"></span></label>
      <label class="f">Disciplina<span class="cwrap"><input id="oDisc" value="${esc(OF.disciplina)}" autocomplete="off"></span></label>
      <label class="f">Supervisor<input value="${esc(S.me.nombre)}" readonly></label>
      <label class="f">Fecha<input type="date" id="oFecha" value="${esc(OF.fecha)}"></label>
      <label class="f">Hora<input type="time" id="oHora" value="${esc(OF.hora)}"></label>
      <label class="f">Planta<select id="oPlanta">${PLANTAS.map(p => `<option ${p === OF.planta ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <label class="f">Ubicación (área, bloque, inversor…)<span class="cwrap"><input id="oUbi" value="${esc(OF.ubicacion)}" autocomplete="off"></span></label>
    </div></div>
    <div class="sec blk" id="bTipo"><div class="sechd"><h2>Descripción del peligro</h2></div>
      <div class="f">¿Fue un casi incidente (near miss)?${segBtns('oseg', 'casi', ['Sí', 'No'], OF.casi)}</div>
      <div class="f">Marque solo lo que observó${segBtns('oseg', 'tipo', TIPOS_OBS, OF.tipo, 'wide')}</div>
    </div>
    <div class="sec blk" id="bPel"><div class="sechd"><h2>Tipo de peligro</h2></div>${pelGrid('opel', OF.peligros)}
      ${OF.peligros.includes('Otro') ? `<label class="f">¿Cuál otro?<input id="oOtro" value="${esc(OF.otro)}"></label>` : ''}</div>
    <div class="sec">
      <label class="f">Descripción breve del peligro<textarea id="oDesc" rows="3">${esc(OF.descripcion)}</textarea></label>
      <div class="f blk" id="bFoto">Foto de evidencia${fotoBtn('ofoto', 'foto', OF.foto, 'Tomar foto (obligatoria)')}</div>
    </div>
    ${pos ? '' : `<div class="sec blk" id="bCorr"><div class="sechd"><h2>Acción correctiva / sugerencias</h2></div>
      <div class="f">¿Pudo corregir el problema en el mismo momento?${segBtns('oseg', 'corregido', ['Sí', 'No'], OF.corregido)}</div>
      ${corr ? `<label class="f">¿Qué acciones se tomaron? (indique cómo)<textarea id="oAcc" rows="2">${esc(OF.acciones)}</textarea></label><div class="f">Foto después de corregir (opcional)${fotoBtn('ofoto', 'foto2', OF.foto2, 'Tomar foto')}</div>`
      : `<label class="f">Acción correctiva a realizar<input id="oAccion" value="${esc(OF.accion)}"></label><label class="f">Responsable de la acción<span class="cwrap"><input id="oResp" value="${esc(OF.responsable)}" autocomplete="off"></span></label>`}
    </div>`}
    <div class="sec"><label class="f">Compromiso de mejora del trabajador<textarea id="oComp2" rows="2">${esc(OF.compromiso)}</textarea></label></div>
    ${pos ? '' : `<div class="sec blk" id="bSev"><div class="sechd"><h2>Severidad potencial del daño</h2></div>${segBtns('oseg', 'severidad', ['Alto', 'Medio', 'Bajo'], OF.severidad)}</div>
    <div class="sec blk" id="bPrio"><div class="sechd"><h2>Prioridad de atención (6.4.1 y 6.5)</h2></div>
      ${segBtns('oseg', 'prioridad', ['Alta', 'Media', 'Baja'], OF.prioridad, 'wide')}
      <p class="mut sm">${OF.prioridad ? `${PRIO_DESC[OF.prioridad]} · fecha compromiso: <b>${fmtD(plazo(OF.fecha, OF.prioridad))}</b>` : 'Alta: inmediato · Media: máximo 10 días hábiles · Baja: máximo 30 días naturales.'}</p></div>`}
    <div class="sec firmas"><div class="sechd"><h2>Firmas</h2></div>
      ${sigBox('ofirma_s', 'Supervisor de Seguridad', S.me.nombre, OF.ofirma_s, true)}
      ${sigBox('ofirma_t', 'Trabajador', OF.nombre || 'Trabajador', OF.ofirma_t, false)}
      <p class="mut sm">El Responsable de planta (${esc(rpNombre())}) firma después desde su usuario.</p></div>
  </section>
  <div class="bar"><div class="wrap barin"><span id="summary">${pos ? 'Observación positiva: se registra como cerrada.' : corr ? 'Corregida en el momento: queda "Por verificar".' : 'Se registra como observación abierta con su plazo.'}</span><div class="row"><button class="btn" id="oClear">Limpiar</button><button class="btn pri" id="oSave">Guardar observación</button></div></div></div>`;
  bindObs();
}
function bindObs() {
  const b = (id, key, after) => { const el = $(id); if (el) el.oninput = () => { OF[key] = el.value; if (after) after(); saveObsDraft(); }; };
  b('#oComp', 'compania'); b('#oNom', 'nombre', () => { $('#nm_ofirma_t').textContent = OF.nombre || 'Trabajador'; }); b('#oDisc', 'disciplina'); b('#oUbi', 'ubicacion');
  b('#oFecha', 'fecha'); b('#oHora', 'hora'); b('#oDesc', 'descripcion'); b('#oAcc', 'acciones'); b('#oAccion', 'accion'); b('#oResp', 'responsable'); b('#oComp2', 'compromiso'); b('#oOtro', 'otro');
  $('#oPlanta').onchange = e => { OF.planta = e.target.value; ls.set('epp_planta', OF.planta); saveObsDraft(); };
  combo('#oComp', 'empresa'); combo('#oDisc', 'disciplina'); combo('#oUbi', 'ubicacion'); if ($('#oResp')) combo('#oResp', 'responsable');
  combo('#oNom', 'trabajador', v => {
    const last = live('Inspecciones').concat(live('Hallazgos')).filter(r => norm(r.trabajador) === norm(v)).sort((a, b) => String(b.creado_en).localeCompare(a.creado_en))[0];
    if (last && !OF.compania) { OF.compania = last.empresa; $('#oComp').value = last.empresa; }
    if (last && !OF.disciplina && last.puesto) { OF.disciplina = last.puesto; $('#oDisc').value = last.puesto; }
    $('#nm_ofirma_t').textContent = v; saveObsDraft();
  });
  $('#main').onclick = async e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.oseg) { const k = t.dataset.oseg; OF[k] = OF[k] === t.dataset.v && k !== 'casi' ? '' : t.dataset.v; saveObsDraft(); return renderObsKeep(); }
    if (t.dataset.opel) { const p = t.dataset.opel; OF.peligros = OF.peligros.includes(p) ? OF.peligros.filter(x => x !== p) : OF.peligros.concat(p); saveObsDraft(); return renderObsKeep(); }
    if (t.dataset.ofoto) { const k = t.dataset.ofoto; const url = await takePhoto([`Observación HSE — ${OF.tipo || 'evidencia'}${k === 'foto2' ? ' (después)' : ''}`, [fmtD(OF.fecha) + ' ' + hm(new Date()), OF.planta, OF.ubicacion].filter(Boolean).join(' · ')]); if (url) { OF[k] = await savePhoto(url); saveObsDraft(); renderObsKeep(); } return; }
    if (t.dataset.xclr) { const k = t.dataset.xclr; OF[k] = ''; $('#box_' + k).querySelector('img')?.remove(); const c = $('#cv_' + k); c.getContext('2d').clearRect(0, 0, c.width, c.height); saveObsDraft(); }
  };
  ['ofirma_s', 'ofirma_t'].forEach(k => sigPad(k, () => OF, saveObsDraft));
  if (!OF.geo) getGeo().then(g => { if (OF) OF.geo = g; });
  $('#oSave').onclick = saveObs;
  $('#oClear').onclick = () => confirmBox('¿Limpiar el formulario? Se perderá lo capturado.', 'Limpiar', () => { OF = blankObs(); ls.del('epp_draft_obs'); renderObs(); });
}
function renderObsKeep() { const y = window.scrollY; renderObs(); window.scrollTo(0, y); }
async function saveObs() {
  if (bloqueoVisita()) return;
  const pos = OF.tipo === 'Observación positiva', corr = OF.corregido === 'Sí', errs = [];
  if (!OF.compania.trim()) errs.push(['#oComp', 'Falta la compañía']);
  if (!pos && !OF.nombre.trim()) errs.push(['#oNom', 'Falta el nombre del trabajador observado']);
  if (!OF.fecha) errs.push(['#oFecha', 'Falta la fecha']);
  if (!OF.ubicacion.trim()) errs.push(['#oUbi', 'Falta la ubicación']);
  if (!OF.tipo) errs.push(['#bTipo', 'Marca si es acto inseguro, condición insegura u observación positiva']);
  if (!OF.peligros.length) errs.push(['#bPel', 'Marca al menos un tipo de peligro']);
  if (OF.peligros.includes('Otro') && !OF.otro.trim()) errs.push(['#bPel', 'Escribe cuál es el otro peligro']);
  if (!OF.descripcion.trim()) errs.push(['#oDesc', 'Falta la descripción breve del peligro']);
  if (!OF.foto) errs.push(['#bFoto', 'Falta la foto de evidencia']);
  if (!pos) {
    if (!OF.corregido) errs.push(['#bCorr', 'Indica si se pudo corregir en el momento']);
    if (corr && !OF.acciones.trim()) errs.push(['#oAcc', 'Describe qué acciones se tomaron']);
    if (OF.corregido === 'No' && !OF.accion.trim()) errs.push(['#oAccion', 'Falta la acción correctiva a realizar']);
    if (OF.corregido === 'No' && !OF.responsable.trim()) errs.push(['#oResp', 'Falta el responsable de la acción']);
    if (!OF.severidad) errs.push(['#bSev', 'Elige la severidad potencial del daño']);
    if (!OF.prioridad) errs.push(['#bPrio', 'Elige la prioridad de atención']);
  }
  if (!OF.ofirma_s) errs.push(['#box_ofirma_s', 'Falta la firma del supervisor de seguridad']);
  if (markErrs(errs)) return;
  $('#oSave').disabled = true;
  if (!OF.geo || OF.geo.estado !== 'OK') OF.geo = await getGeo(8000);
  const g = OF.geo || {};
  const titulo = `${OF.tipo}${OF.peligros.length ? ' · ' + (OF.peligros[0] === 'Otro' ? OF.otro : OF.peligros[0]) : ''}`;
  const h = {
    id: uid('H'), folio: folio('OBS'), inspeccion_id: '', inspeccion_folio: '', fecha_deteccion: OF.fecha, hora: OF.hora, planta: OF.planta, ubicacion: OF.ubicacion.trim(),
    supervisor: S.me.nombre, trabajador: canonical('trabajador', OF.nombre), empresa: canonical('empresa', OF.compania), disciplina: canonical('disciplina', OF.disciplina),
    equipo: titulo, estado: OF.tipo, descripcion: OF.descripcion.trim(), foto: OF.foto,
    casi_incidente: OF.casi, tipo_obs: OF.tipo, peligros: OF.peligros.join(' | '), peligro_otro: OF.otro.trim(), corregido: pos ? '' : OF.corregido,
    acciones_tomadas: corr ? OF.acciones.trim() : '', compromiso: OF.compromiso.trim(), severidad: pos ? '' : OF.severidad, prioridad: pos ? '' : OF.prioridad,
    accion: pos ? 'Reconocimiento' : corr ? 'Corregido en el momento' : OF.accion.trim(), responsable: pos ? '' : corr ? OF.nombre.trim() : canonical('responsable', OF.responsable),
    fecha_compromiso: pos ? OF.fecha : plazo(OF.fecha, OF.prioridad),
    estatus: pos ? 'Cerrado' : corr ? 'Por verificar' : 'Abierto', fecha_cierre: corr ? OF.fecha : '', nota_cierre: corr ? OF.acciones.trim() : '', foto_cierre: corr ? OF.foto2 : '',
    verifico: '', fecha_verificacion: pos ? OF.fecha : '', comentario_verificacion: pos ? 'Observación positiva' : '',
    firma_supervisor: await sigRef(OF.ofirma_s), firma_trabajador: await sigRef(OF.ofirma_t), lat: g.lat || '', lng: g.lng || '',
    creado_en: nowISO(), eliminado: '', origen: 'Manual'
  };
  await save('Hallazgos', h, { silent: true });
  if (corr) await addSeg(h, 'Corregido en el momento: ' + h.acciones_tomadas, 'Por verificar', OF.foto2);
  OF = blankObs(); ls.del('epp_draft_obs');
  $('#oSave').disabled = false;
  toast(`Observación ${h.folio} guardada${navigator.onLine ? '' : ' · se enviará al tener señal'}`);
  location.hash = '#obs/hallazgos'; render(); queueSync(300);
}

/* ---------- PDF: Formato de Observación HSE ---------- */
function informeObs(h) {
  const v = obsView(h);
  const abs = u => new URL(u, location.href).href;
  const img = x => { const s = photoSrc(x); return s ? (s.startsWith('data:') ? s : abs(s)) : ''; };
  const hFoto = (x, cap) => x ? `<figure><img src="${esc(img(x))}" alt=""><figcaption>${cap}</figcaption></figure>` : '';
  const X = on => `<td class="x">${on ? 'X' : ''}</td>`;
  const pelRows = list => { let out = ''; for (let i = 0; i < list.length; i += 2) out += `<tr><td class="pl">${esc(list[i].toUpperCase())}</td>${X(v.peligros.includes(list[i]))}<td class="pl">${list[i + 1] ? esc(list[i + 1].toUpperCase()) : ''}</td>${list[i + 1] ? X(v.peligros.includes(list[i + 1])) : '<td></td>'}</tr>`; return out; };
  const mrc = live('Mitigaciones').find(m => m.hallazgo_id === h.id);
  const sig = (val, label, nm) => `<div>${val ? `<img src="${esc(img(val))}" alt="">` : '<div style="height:60px"></div>'}<div class="ln">${label}</div><div class="nm">${esc(nm || '')}</div></div>`;
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Observación HSE ${esc(h.folio)}</title>
<style>${REPORT_CSS}
.of{width:100%;border-collapse:collapse;margin-top:10px;font-size:11.5px}.of td,.of th{border:1px solid #222;padding:3px 6px;vertical-align:top}
.of th.bar{background:#bfbfbf;text-align:center;font-weight:700;text-transform:uppercase}.of th.sub{background:#e3e3e3;text-align:center;font-weight:700}
.of td.k{width:22%;font-weight:600}.of td.x{width:7%;text-align:center;font-weight:700;color:#be1e37}.of td.pl{font-weight:700;width:36%}
.of td.txt{height:46px;white-space:pre-wrap}.of .add{background:#fff6f7}.tag2{font-size:9.5px;color:#be1e37;font-weight:700}
.sigs3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:26px;margin-top:26px;text-align:center;align-items:end}.sigs3 img{height:60px;max-width:100%;object-fit:contain}.sigs3 .ln{border-top:1px solid #222;padding-top:3px;font-size:11px}.sigs3 .nm{font-size:10px;color:#444}
</style></head><body>
<div class="bar"><button onclick="print()">Descargar / imprimir PDF</button><button class="g" onclick="window.close();setTimeout(function(){if(!window.closed){document.body.innerHTML='<p style=&quot;font:16px sans-serif;padding:30px;text-align:center&quot;>Ya puedes cerrar esta pestaña y volver a la app.</p>'}},300)">Cerrar</button></div>
<div class="page">
 <div class="hd"><img src="${esc(abs('logo.jpg'))}" alt="Ortiz"><h1>FORMATO DE<br>OBSERVACIÓN HSE</h1><div class="folio">Folio ${esc(h.folio)}<br>${esc(ORIGEN_TXT[v.o])}</div></div>
 <table class="of"><tr><th class="bar" colspan="4">Identificación</th></tr>
  <tr><td class="k">Compañía:</td><td colspan="3">${esc(v.compania)}</td></tr>
  <tr><td class="k">Nombre:</td><td colspan="3">${esc(v.nombre)}</td></tr>
  <tr><td class="k">Supervisor:</td><td colspan="3">${esc(v.supervisor)}</td></tr>
  <tr><td class="k">Disciplina:</td><td colspan="3">${esc(v.disciplina)}</td></tr>
  <tr><td class="k">Fecha:</td><td>${fmtD(v.fecha)}</td><td class="k">Hora:</td><td>${esc(v.hora)}</td></tr>
  <tr><td class="k">Ubicación:</td><td colspan="3">${esc(v.ubicacion)}</td></tr>
  <tr class="add"><td class="k">Origen:</td><td colspan="3">${esc(v.ref)}</td></tr></table>
 <table class="of"><tr><th class="bar" colspan="4">Descripción del peligro</th></tr><tr><th class="sub" colspan="4">Marque solo el peligro que observó</th></tr>
  <tr><td class="pl">CASI INCIDENTE (NEAR MISS)</td><td>SÍ ${v.casi === 'Sí' ? '<b class="tag2">X</b>' : ''}</td><td>NO ${v.casi !== 'Sí' ? '<b class="tag2">X</b>' : ''}</td><td></td></tr>
  <tr><td class="pl">ACTO INSEGURO</td>${X(v.tipo === 'Acto inseguro')}<td class="pl">CONDICIÓN INSEGURA</td>${X(v.tipo === 'Condición insegura')}</tr>
  <tr><td class="pl">OBSERVACIÓN POSITIVA</td>${X(v.tipo === 'Observación positiva')}<td colspan="2"></td></tr></table>
 <table class="of"><tr><th class="bar" colspan="4">Tipo de peligro</th></tr>${pelRows(PEL_FORMATO)}
  <tr><th class="sub add" colspan="4">Peligros propios de la planta fotovoltaica <span class="tag2">(agregado)</span></th></tr>${pelRows(PEL_PSFV)}
  ${v.otro ? `<tr><td class="k">Otro:</td><td colspan="3">${esc(v.otro)}</td></tr>` : ''}
  <tr><td colspan="4"><b>DESCRIPCIÓN BREVE DEL PELIGRO:</b><div class="txt" style="min-height:40px;white-space:pre-wrap">${esc(v.descripcion)}</div></td></tr></table>
 <table class="of"><tr><th class="bar" colspan="4">Acción correctiva / sugerencias</th></tr>
  <tr><td class="pl" style="font-weight:400">PUDO CORREGIR EL PROBLEMA EN EL MISMO MOMENTO (INDIQUE CÓMO):</td><td>SÍ ${v.corregido === 'Sí' ? '<b class="tag2">X</b>' : ''}</td><td>NO ${v.corregido !== 'Sí' && v.tipo !== 'Observación positiva' ? '<b class="tag2">X</b>' : ''}</td><td></td></tr>
  <tr><td colspan="4"><b>QUÉ ACCIONES SE TOMARON:</b><div style="min-height:34px;white-space:pre-wrap">${esc(v.acciones || '')}${h.nota_cierre && h.nota_cierre !== v.acciones ? `\nAtención: ${esc(h.nota_cierre)}` : ''}</div></td></tr>
  <tr><th class="bar" colspan="4">Compromiso de mejora del trabajador</th></tr><tr><td colspan="4" class="txt">${esc(v.compromiso || '')}</td></tr>
  <tr><th class="bar" colspan="4">Severidad potencial del daño</th></tr>
  <tr><td>ALTO ${v.severidad === 'Alto' ? '<b class="tag2">X</b>' : ''}</td><td>MEDIO ${v.severidad === 'Medio' ? '<b class="tag2">X</b>' : ''}</td><td>BAJO ${v.severidad === 'Bajo' ? '<b class="tag2">X</b>' : ''}</td><td></td></tr>
  <tr class="add"><th class="bar" colspan="4">Clasificación y plazo (procedimiento 6.4 y 6.5) <span class="tag2">(agregado)</span></th></tr>
  <tr class="add"><td class="k">Clasificación:</td><td colspan="3">${h.prioridad === 'Crítico' || mrc ? `Mitigación de Riesgo Crítico${mrc ? ' · ' + esc(mrc.folio) : ''}` : v.tipo === 'Observación positiva' ? 'Observación positiva' : 'Observación HSE (riesgo no significativo)'}</td></tr>
  <tr class="add"><td class="k">Prioridad:</td><td>${isPrio(h.prioridad) ? `${esc(h.prioridad)} · ${esc(PRIO_DESC[h.prioridad])}` : '—'}</td><td class="k">Fecha compromiso:</td><td>${fmtD(h.fecha_compromiso)}</td></tr>
  <tr class="add"><td class="k">Acción definida:</td><td>${esc(h.accion)}</td><td class="k">Responsable:</td><td>${esc(h.responsable)}</td></tr></table>
 <div class="ann"><h2>Evidencia, seguimiento y cierre</h2>${hBlockHtml(h, img, hFoto)}</div>
 <div class="sigs3">${sig(v.firmaSup, 'Supervisor de Seguridad', v.supervisor)}${sig(v.firmaTrab, 'Trabajador', v.nombre)}${rpSigHtml(h, img, 'Responsable de planta')}</div>
 <div class="meta"><span>${esc(RP_CARGO)}</span><span>Generado ${fmtD(today())} ${hm(new Date())} por ${esc(S.me.nombre)}</span></div>
</div></body></html>`;
  openReport(html, 'Hallazgos', h);
}

// Bloque de firma del Responsable de planta (va en los 4 formatos)
function rpSigHtml(r, img, label = 'Responsable de planta') {
  return `<div class="rpsig">${r.firma_rp ? `<img src="${esc(img(r.firma_rp))}" alt="">` : '<div class="pend">PENDIENTE DE FIRMA</div>'}<div class="ln">${label}<br><small>${esc(RP_CARGO)}</small></div><div class="nm">${esc(r.firma_rp_nombre || rpNombre())}${r.firma_rp_fecha ? ' · firmado ' + fmtDT(r.firma_rp_fecha) : ''}</div></div>`;
}

/* ---------- MITIGACIÓN DE RIESGOS CRÍTICOS ---------- */
let MF = null;
function blankMrc() { const d = new Date(); return { fecha: ymd(d), hora: hm(d), planta: ls.get('epp_planta', 'Solem 1'), ubicacion: '', trabajador: '', empresa: '', puesto: '', jefe_directo: '', tipo: '', peligros: [], otro: '', causa: '', faltas: '', suspendida: '', hora_suspension: '', controles: '', foto: '', compromiso: '', mfirma_s: '', mfirma_t: '', mfirma_j: '', hallazgo_id: '', hallazgo_folio: '', geo: null }; }
function saveMrcDraft() { if (MF) ls.set('epp_draft_mrc', MF); }
function mrcFromHallazgo(h) {
  const v = obsView(h);
  MF = Object.assign(blankMrc(), { hallazgo_id: h.id, hallazgo_folio: h.folio, trabajador: h.trabajador, empresa: h.empresa, planta: h.planta, ubicacion: h.ubicacion || '', puesto: v.disciplina, tipo: v.tipo === 'Acto inseguro' ? 'Acto inseguro' : 'Condición insegura', peligros: v.peligros.slice(), causa: v.descripcion, foto: h.foto });
  saveMrcDraft(); closeModal(); location.hash = '#mrc/nuevamrc'; render();
}
function renderMrc() {
  if (!MF) MF = ls.get('epp_draft_mrc', null) || blankMrc();
  MF = Object.assign(blankMrc(), MF); if (!Array.isArray(MF.peligros)) MF.peligros = [];
  $('#main').innerHTML = `<section class="view form">
    ${MF.hallazgo_id ? `<div class="banner">Reclasificación del hallazgo <b>${esc(MF.hallazgo_folio)}</b> como riesgo significativo <button class="lnk" id="mUnlink">Quitar vínculo</button></div>` : ''}
    ${isVis() ? '<div class="banner">Modo visitante: puedes ver cómo funciona este formulario, pero no se guarda nada.</div>' : ''}<h2 class="ftitle">Mitigación de riesgos críticos</h2>
    <p class="legend crit">Riesgo <b>significativo</b> (6.4.2): implementa controles de inmediato. Si no es posible mantener la actividad en condiciones seguras, <b>suspéndela</b>. Solo podrá reanudarse cuando el Operador verifique las condiciones.</p>
    <div class="sec"><div class="grid">
      <label class="f">Fecha<input type="date" id="mFecha" value="${esc(MF.fecha)}"></label>
      <label class="f">Hora de identificación<input type="time" id="mHora" value="${esc(MF.hora)}"></label>
      <label class="f">Nombre del trabajador(a)<span class="cwrap"><input id="mTrab" value="${esc(MF.trabajador)}" autocomplete="off"></span></label>
      <label class="f">Empresa<span class="cwrap"><input id="mEmp" value="${esc(MF.empresa)}" autocomplete="off"></span></label>
      <label class="f">Puesto<span class="cwrap"><input id="mPuesto" value="${esc(MF.puesto)}" autocomplete="off"></span></label>
      <label class="f">Jefe directo<span class="cwrap"><input id="mJefe" value="${esc(MF.jefe_directo)}" autocomplete="off"></span></label>
      <label class="f">Planta<select id="mPlanta">${PLANTAS.map(p => `<option ${p === MF.planta ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <label class="f">Ubicación (área, bloque, inversor…)<span class="cwrap"><input id="mUbi" value="${esc(MF.ubicacion)}" autocomplete="off"></span></label>
    </div></div>
    <div class="sec blk" id="bMTipo"><div class="f">Lo identificado es un${segBtns('mseg', 'tipo', ['Acto inseguro', 'Condición insegura'], MF.tipo)}</div></div>
    <div class="sec blk" id="bMPel"><div class="sechd"><h2>Tipo de peligro</h2></div>${pelGrid('mpel', MF.peligros)}${MF.peligros.includes('Otro') ? `<label class="f">¿Cuál otro?<input id="mOtro" value="${esc(MF.otro)}"></label>` : ''}</div>
    <div class="sec">
      <label class="f">Indique la causa del levantamiento (eliminación de actos inseguros)<textarea id="mCausa" rows="3">${esc(MF.causa)}</textarea></label>
      <label class="f">Indique la(s) falta(s) cometida(s) lo más detalladamente posible<textarea id="mFaltas" rows="3">${esc(MF.faltas)}</textarea></label>
      <div class="f blk" id="bMFoto">Foto de evidencia${fotoBtn('mfoto', 'foto', MF.foto, 'Tomar foto (obligatoria)')}</div>
    </div>
    <div class="sec blk" id="bMSusp"><div class="sechd"><h2>Control inmediato</h2></div>
      <div class="f">¿Se suspendió la actividad?${segBtns('mseg', 'suspendida', ['Sí', 'No'], MF.suspendida)}</div>
      ${MF.suspendida === 'Sí' ? `<label class="f">Hora de suspensión<input type="time" id="mHSusp" value="${esc(MF.hora_suspension)}"></label>` : ''}
      <label class="f">Controles implementados de manera inmediata<textarea id="mCtrl" rows="2">${esc(MF.controles)}</textarea></label>
    </div>
    <div class="sec"><label class="f">Compromiso de mejora<textarea id="mComp" rows="2">${esc(MF.compromiso)}</textarea></label></div>
    <div class="sec firmas"><div class="sechd"><h2>Firmas</h2></div>
      ${sigBox('mfirma_s', 'Supervisor HSE', S.me.nombre, MF.mfirma_s, true)}
      ${sigBox('mfirma_t', 'Firma del trabajador', MF.trabajador || 'Trabajador', MF.mfirma_t, true)}
      ${sigBox('mfirma_j', 'Firma del jefe inmediato', MF.jefe_directo || 'Jefe inmediato', MF.mfirma_j, false)}
      <p class="mut sm">El Responsable de planta (${esc(rpNombre())}) firma después desde su usuario.</p></div>
  </section>
  <div class="bar"><div class="wrap barin"><span id="summary">La reanudación y el cierre los registra el coordinador después de verificar.</span><div class="row"><button class="btn" id="mClear">Limpiar</button><button class="btn pri" id="mSave">Guardar mitigación</button></div></div></div>`;
  bindMrc();
}
function renderMrcKeep() { const y = window.scrollY; renderMrc(); window.scrollTo(0, y); }
function bindMrc() {
  const b = (id, key, after) => { const el = $(id); if (el) el.oninput = () => { MF[key] = el.value; if (after) after(); saveMrcDraft(); }; };
  b('#mFecha', 'fecha'); b('#mHora', 'hora'); b('#mEmp', 'empresa'); b('#mPuesto', 'puesto'); b('#mUbi', 'ubicacion'); b('#mOtro', 'otro');
  b('#mTrab', 'trabajador', () => { $('#nm_mfirma_t').textContent = MF.trabajador || 'Trabajador'; }); b('#mJefe', 'jefe_directo', () => { $('#nm_mfirma_j').textContent = MF.jefe_directo || 'Jefe inmediato'; });
  b('#mCausa', 'causa'); b('#mFaltas', 'faltas'); b('#mHSusp', 'hora_suspension'); b('#mCtrl', 'controles'); b('#mComp', 'compromiso');
  $('#mPlanta').onchange = e => { MF.planta = e.target.value; ls.set('epp_planta', MF.planta); saveMrcDraft(); };
  combo('#mTrab', 'trabajador', v => { const last = live('Inspecciones').filter(r => norm(r.trabajador) === norm(v)).sort((a, b) => String(b.creado_en).localeCompare(a.creado_en))[0]; if (last) { if (!MF.empresa) { MF.empresa = last.empresa; $('#mEmp').value = last.empresa; } if (!MF.puesto) { MF.puesto = last.puesto; $('#mPuesto').value = last.puesto; } } $('#nm_mfirma_t').textContent = v; saveMrcDraft(); });
  combo('#mEmp', 'empresa'); combo('#mPuesto', 'puesto'); combo('#mJefe', 'jefe_directo', v => { $('#nm_mfirma_j').textContent = v; }); combo('#mUbi', 'ubicacion');
  if ($('#mUnlink')) $('#mUnlink').onclick = () => { MF.hallazgo_id = ''; MF.hallazgo_folio = ''; saveMrcDraft(); renderMrc(); };
  $('#main').onclick = async e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.mseg) { const k = t.dataset.mseg; MF[k] = t.dataset.v; if (k === 'suspendida' && t.dataset.v === 'Sí' && !MF.hora_suspension) MF.hora_suspension = hm(new Date()); saveMrcDraft(); return renderMrcKeep(); }
    if (t.dataset.mpel) { const p = t.dataset.mpel; MF.peligros = MF.peligros.includes(p) ? MF.peligros.filter(x => x !== p) : MF.peligros.concat(p); saveMrcDraft(); return renderMrcKeep(); }
    if (t.dataset.mfoto) { const url = await takePhoto(['Mitigación de riesgo crítico — evidencia', [fmtD(MF.fecha) + ' ' + hm(new Date()), MF.planta, MF.ubicacion].filter(Boolean).join(' · ')]); if (url) { MF.foto = await savePhoto(url); saveMrcDraft(); renderMrcKeep(); } return; }
    if (t.dataset.xclr) { const k = t.dataset.xclr; MF[k] = ''; $('#box_' + k).querySelector('img')?.remove(); const c = $('#cv_' + k); c.getContext('2d').clearRect(0, 0, c.width, c.height); saveMrcDraft(); }
  };
  ['mfirma_s', 'mfirma_t', 'mfirma_j'].forEach(k => sigPad(k, () => MF, saveMrcDraft));
  if (!MF.geo) getGeo().then(g => { if (MF) MF.geo = g; });
  $('#mSave').onclick = saveMrc;
  $('#mClear').onclick = () => confirmBox('¿Limpiar el formulario? Se perderá lo capturado.', 'Limpiar', () => { MF = blankMrc(); ls.del('epp_draft_mrc'); renderMrc(); });
}
async function saveMrc() {
  if (bloqueoVisita()) return;
  const errs = [];
  if (!MF.fecha) errs.push(['#mFecha', 'Falta la fecha']);
  if (!MF.hora) errs.push(['#mHora', 'Falta la hora de identificación']);
  if (!MF.trabajador.trim()) errs.push(['#mTrab', 'Falta el nombre del trabajador']);
  if (!MF.empresa.trim()) errs.push(['#mEmp', 'Falta la empresa']);
  if (!MF.puesto.trim()) errs.push(['#mPuesto', 'Falta el puesto']);
  if (!MF.jefe_directo.trim()) errs.push(['#mJefe', 'Falta el jefe directo']);
  if (!MF.ubicacion.trim()) errs.push(['#mUbi', 'Falta la ubicación']);
  if (!MF.tipo) errs.push(['#bMTipo', 'Indica si es acto inseguro o condición insegura']);
  if (!MF.peligros.length) errs.push(['#bMPel', 'Marca al menos un tipo de peligro']);
  if (!MF.causa.trim()) errs.push(['#mCausa', 'Falta la causa del levantamiento']);
  if (!MF.faltas.trim()) errs.push(['#mFaltas', 'Falta describir la(s) falta(s) cometida(s)']);
  if (!MF.foto) errs.push(['#bMFoto', 'Falta la foto de evidencia']);
  if (!MF.suspendida) errs.push(['#bMSusp', 'Indica si se suspendió la actividad']);
  if (!MF.controles.trim()) errs.push(['#mCtrl', 'Describe los controles implementados de inmediato']);
  if (!MF.compromiso.trim()) errs.push(['#mComp', 'Falta el compromiso de mejora']);
  if (!MF.mfirma_s) errs.push(['#box_mfirma_s', 'Falta la firma del supervisor HSE']);
  if (!MF.mfirma_t) errs.push(['#box_mfirma_t', 'Falta la firma del trabajador']);
  if (markErrs(errs)) return;
  $('#mSave').disabled = true;
  if (!MF.geo || MF.geo.estado !== 'OK') MF.geo = await getGeo(8000);
  const g = MF.geo || {};
  const m = {
    id: uid('M'), folio: folio('MRC'), fecha: MF.fecha, hora: MF.hora, planta: MF.planta, ubicacion: MF.ubicacion.trim(),
    trabajador: canonical('trabajador', MF.trabajador), empresa: canonical('empresa', MF.empresa), puesto: canonical('puesto', MF.puesto), jefe_directo: canonical('jefe_directo', MF.jefe_directo),
    supervisor: S.me.nombre, tipo_obs: MF.tipo, peligros: MF.peligros.join(' | '), peligro_otro: MF.otro.trim(), causa: MF.causa.trim(), faltas: MF.faltas.trim(), compromiso: MF.compromiso.trim(),
    suspendida: MF.suspendida, hora_suspension: MF.suspendida === 'Sí' ? MF.hora_suspension : '', controles: MF.controles.trim(), foto: MF.foto,
    hallazgo_id: MF.hallazgo_id, hallazgo_folio: MF.hallazgo_folio, estatus: 'Abierta', cond1: '', cond2: '', cond3: '', cond4: '', fecha_cierre: '', hora_cierre: '', verifico: '', nota_cierre: '', foto_cierre: '',
    firma_supervisor: await sigRef(MF.mfirma_s), firma_trabajador: await sigRef(MF.mfirma_t), firma_jefe: await sigRef(MF.mfirma_j),
    lat: g.lat || '', lng: g.lng || '', precision_m: g.acc != null ? String(g.acc) : '', ubicacion_ts: g.ts || '', ubicacion_estado: g.estado || 'No disponible',
    creado_por: S.me.nombre, creado_en: nowISO(), eliminado: ''
  };
  await save('Mitigaciones', m, { silent: true });
  if (m.hallazgo_id) {
    const h = S.Hallazgos.find(x => x.id === m.hallazgo_id);
    if (h) { await addSeg(h, `Reclasificado como Mitigación de Riesgo Crítico ${m.folio}`, h.estatus); if (isCoord() && h.prioridad !== 'Crítico') await save('Hallazgos', { ...freshR('Hallazgos', h), prioridad: 'Crítico', severidad: 'Alto' }, { silent: true }); }
  }
  MF = blankMrc(); ls.del('epp_draft_mrc');
  toast(`Mitigación ${m.folio} guardada${navigator.onLine ? '' : ' · se enviará al tener señal'}`);
  location.hash = '#mrc/mitigaciones'; render(); queueSync(300);
}
const mrcHoras = m => { if (!m.fecha_cierre || !m.hora_cierre) return ''; const a = new Date(`${m.fecha}T${m.hora || '00:00'}`), b = new Date(`${m.fecha_cierre}T${m.hora_cierre}`); const min = Math.round((b - a) / 60000); if (isNaN(min) || min < 0) return ''; return `${Math.floor(min / 60)} h ${min % 60} min`; };
const mrcPill = m => `<span class="pill ${m.estatus === 'Cerrada' ? 'pB' : 'pM'}">${m.estatus === 'Cerrada' ? 'Cerrada' : 'Abierta'}</span>`;
const rpPill = r => r.firma_rp ? `<span class="pill pB" title="${esc(fmtDT(r.firma_rp_fecha))}">Firmado RP</span>` : '<span class="pill pA">Sin firma RP</span>';
function renderMitigaciones() {
  const all = live('Mitigaciones'), f = fl('mrc'), q = (S.mQuery || '').toLowerCase(), st = S.mFilter || 'Abierta';
  const base = all.filter(m => passFl(f, m, m.fecha));
  const list = base.filter(m => st === 'todas' || (st === 'Cerrada' ? m.estatus === 'Cerrada' : m.estatus !== 'Cerrada'))
    .filter(m => !q || [m.folio, m.trabajador, m.empresa, m.puesto, m.causa, m.faltas, m.ubicacion, m.supervisor].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (b.fecha + b.hora).localeCompare(a.fecha + a.hora));
  const c = { Abierta: base.filter(m => m.estatus !== 'Cerrada').length, Cerrada: base.filter(m => m.estatus === 'Cerrada').length, todas: base.length };
  $('#main').innerHTML = `<section class="view wide">
    <div class="chips filt">${[['Abierta', 'Abiertas'], ['Cerrada', 'Cerradas'], ['todas', 'Todas']].map(([k, t]) => `<button class="chip ${st === k ? 'on' : ''} ${k === 'Abierta' && c.Abierta ? 'alert' : ''}" data-mf="${k}">${t} <span class="n">${c[k]}</span></button>`).join('')}</div>
    ${flBar('mrc', all, 'fecha de identificación')}
    <input class="search" id="mq" placeholder="Buscar por trabajador, empresa, causa, folio…" value="${esc(S.mQuery || '')}">
    <div class="row zipr"><span class="mut sm">${list.length} mitigación(es)</span>${canView() ? '<button class="btn sm pri" id="xM">Descargar (Excel)</button>' : ''}${canView() && list.length ? '<button class="btn sm pri" id="zipAll">⬇ Descargar todos (ZIP)</button>' : ''}</div>
    ${list.length ? `<div class="tbl scroll"><table><thead><tr><th>Folio</th><th>Identificación</th><th>Trabajador</th><th>Empresa</th><th>Planta</th><th>Causa</th><th>Estatus</th><th>Tiempo de atención</th><th>Firma RP</th>${canView() ? '<th>Formato</th>' : ''}</tr></thead><tbody>
      ${list.map(m => `<tr data-mi="${esc(m.id)}" tabindex="0"><td><b>${esc(m.folio)}</b></td><td class="nowrap">${fmtD(m.fecha)} ${esc(m.hora)}</td><td>${esc(m.trabajador)}</td><td>${esc(m.empresa)}</td><td>${esc(m.planta)}</td><td class="clampc">${esc(m.causa)}</td><td>${mrcPill(m)}</td><td>${mrcHoras(m) || '—'}</td><td>${rpPill(m)}</td>${canView() ? `<td><button class="btn sm pri" data-mpdf="${esc(m.id)}">PDF</button></td>` : ''}</tr>`).join('')}
    </tbody></table></div>` : `<p class="empty">${all.length ? 'Ninguna mitigación en esta lista.' : 'Aún no hay mitigaciones registradas.'}</p>`}
  </section>`;
  $$('[data-mf]').forEach(b => b.onclick = () => { S.mFilter = b.dataset.mf; renderMitigaciones(); });
  bindFl('mrc', renderMitigaciones);
  $('#mq').oninput = e => { S.mQuery = e.target.value; const p = e.target.selectionStart; renderMitigaciones(); const n = $('#mq'); n.focus(); n.setSelectionRange(p, p); };
  $$('[data-mpdf]').forEach(b => b.onclick = e => { e.stopPropagation(); informeMrc(S.Mitigaciones.find(x => x.id === b.dataset.mpdf)); });
  if ($('#zipAll')) $('#zipAll').onclick = () => zipInformes(list, informeMrc, 'Mitigaciones de riesgos críticos', m => `${m.folio} - ${m.trabajador}`);
  $$('[data-mi]').forEach(tr => { tr.onclick = () => openMrc(tr.dataset.mi); tr.onkeydown = e => { if (e.key === 'Enter') openMrc(tr.dataset.mi); }; });
  if ($('#xM')) $('#xM').onclick = () => { S.repData = { mrc: list }; exportCSV('mitigaciones'); };
}
function openMrc(id) {
  S.modalRef = [openMrc, id];
  const m = S.Mitigaciones.find(x => x.id === id); if (!m) return;
  modal(`<div class="mhd"><div><h2>Mitigación ${esc(m.folio)}</h2><div class="mut sm">${fmtD(m.fecha)} ${esc(m.hora)} · ${esc(m.planta)} · ${esc(m.ubicacion)}</div></div>${mrcPill(m)}</div>
    <dl class="kv"><dt>Trabajador</dt><dd>${esc(m.trabajador)} · ${esc(m.puesto)}</dd><dt>Empresa</dt><dd>${esc(m.empresa)}</dd><dt>Jefe directo</dt><dd>${esc(m.jefe_directo)}</dd><dt>Supervisor HSE</dt><dd>${esc(m.supervisor)}</dd>
      ${m.hallazgo_folio ? `<dt>Hallazgo de origen</dt><dd><button class="lnk" data-oh="${esc(m.hallazgo_id)}">${esc(m.hallazgo_folio)}</button></dd>` : ''}
      <dt>Tipo</dt><dd>${esc(m.tipo_obs)} · ${splitL(m.peligros).map(esc).join(', ')}${m.peligro_otro ? ' (' + esc(m.peligro_otro) + ')' : ''}</dd>
      <dt>Causa</dt><dd>${esc(m.causa)}</dd><dt>Falta(s)</dt><dd>${esc(m.faltas)}</dd>
      <dt>Actividad suspendida</dt><dd>${esc(m.suspendida)}${m.hora_suspension ? ' a las ' + esc(m.hora_suspension) : ''}</dd><dt>Controles inmediatos</dt><dd>${esc(m.controles)}</dd>
      <dt>Compromiso de mejora</dt><dd>${esc(m.compromiso)}</dd>
      ${m.estatus === 'Cerrada' ? `<dt>Reanudación / cierre</dt><dd>${fmtD(m.fecha_cierre)} ${esc(m.hora_cierre)} · verificó ${esc(m.verifico)} · ${mrcHoras(m)}<br>${esc(m.nota_cierre)}</dd>` : ''}
      ${canGPS() ? `<dt>Ubicación GPS</dt><dd>${geoTxt(m)}</dd>` : ''}
      <dt>Firma Responsable de planta</dt><dd>${m.firma_rp ? `${esc(m.firma_rp_nombre)} · ${fmtDT(m.firma_rp_fecha)}` : 'Pendiente'}</dd></dl>
    <div class="pics">${m.foto ? `<figure><img src="${esc(photoSrc(m.foto))}" alt=""><figcaption>Evidencia</figcaption></figure>` : ''}${m.foto_cierre ? `<figure><img src="${esc(photoSrc(m.foto_cierre))}" alt=""><figcaption>Cierre</figcaption></figure>` : ''}</div>
    <div class="acts">${canView() ? '<button class="btn pri" data-a="pdf">Formato PDF</button>' : ''}${isRP() && !m.firma_rp ? '<button class="btn ok" data-a="firmar">Firmar de enterado</button>' : ''}
      ${isCoord() && m.estatus !== 'Cerrada' ? '<button class="btn ok" data-a="cerrar">Registrar reanudación y cierre</button>' : ''}${isCoord() && m.estatus === 'Cerrada' ? '<button class="btn" data-a="reabrir">Reabrir</button>' : ''}
      ${isCoord() ? '<button class="btn danger" data-a="del">Eliminar</button>' : ''}<button class="btn" data-a="x">Cerrar ventana</button></div>`);
  $('#modal').onclick = e => {
    const oh = e.target.closest('[data-oh]'); if (oh) return openHallazgo(oh.dataset.oh);
    const a = e.target.closest('[data-a]'); if (!a) return;
    const act = a.dataset.a;
    if (act === 'x') closeModal();
    if (act === 'pdf') informeMrc(m);
    if (act === 'firmar') firmarDocs([{ t: 'Mitigaciones', r: m }]);
    if (act === 'cerrar') formModal('Reanudación y cierre (6.4.2)', [
      ...MRC_CONDS.map((c, i) => ({ k: 'c' + (i + 1), label: c, type: 'check', req: true })),
      { k: 'fecha', label: 'Fecha de cierre / reanudación', type: 'date', v: today(), req: true }, { k: 'hora', label: 'Hora de cierre', type: 'time', v: hm(new Date()), req: true },
      { k: 'nota', label: 'Acciones realizadas y verificación del Operador', type: 'textarea', req: true }, { k: 'foto', label: 'Foto de evidencia de la atención', type: 'foto', req: true }
    ], async v => {
      await save('Mitigaciones', { ...freshR('Mitigaciones', m), estatus: 'Cerrada', cond1: v.c1, cond2: v.c2, cond3: v.c3, cond4: v.c4, fecha_cierre: v.fecha, hora_cierre: v.hora, nota_cierre: v.nota, foto_cierre: v.foto, verifico: S.me.nombre }, { silent: true });
      const h = m.hallazgo_id && S.Hallazgos.find(x => x.id === m.hallazgo_id && x.eliminado !== 'TRUE');
      if (h && h.estatus !== 'Cerrado') {
        await save('Hallazgos', { ...h, estatus: 'Cerrado', fecha_cierre: h.fecha_cierre || v.fecha, nota_cierre: h.nota_cierre || v.nota, foto_cierre: h.foto_cierre || v.foto, verifico: S.me.nombre, fecha_verificacion: v.fecha, comentario_verificacion: `Cerrado con la Mitigación de Riesgo Crítico ${m.folio}` }, { silent: true });
        await addSeg(h, `Cerrado con la Mitigación de Riesgo Crítico ${m.folio}: ${v.nota}`, 'Cerrado', v.foto);
      }
      toast('Mitigación cerrada: la actividad puede reanudarse');
    }, 'Cerrar mitigación', [`Cierre ${m.folio}`, `${fmtD(today())} ${hm(new Date())} · ${m.planta}`]);
    if (act === 'reabrir') confirmBox(`¿Reabrir la mitigación ${m.folio}?`, 'Reabrir', async () => { await save('Mitigaciones', { ...freshR('Mitigaciones', m), estatus: 'Abierta', cond1: '', cond2: '', cond3: '', cond4: '', fecha_cierre: '', hora_cierre: '', verifico: '' }); });
    if (act === 'del') confirmBox(`¿Eliminar la mitigación ${m.folio}?`, 'Eliminar', async () => { await save('Mitigaciones', { ...freshR('Mitigaciones', m), eliminado: 'TRUE' }, { silent: true }); render(); queueSync(300); toast('Mitigación eliminada'); });
  };
}
function informeMrc(m) {
  if (!m) return;
  const abs = u => new URL(u, location.href).href;
  const img = x => { const s = photoSrc(x); return s ? (s.startsWith('data:') ? s : abs(s)) : ''; };
  const sig = (val, label, nm) => `<div>${val ? `<img src="${esc(img(val))}" alt="">` : '<div style="height:60px"></div>'}<div class="ln">${label}</div><div class="nm">${esc(nm || '')}</div></div>`;
  const lines = t => `<div class="lns">${esc(t || '')}</div>`;
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Mitigación de riesgos críticos ${esc(m.folio)}</title>
<style>${REPORT_CSS}
.mt{font-size:12.5px}.mt .rw{display:flex;gap:18px;margin:10px 0}.mt .rw>div{flex:1}.mt .u{border-bottom:1px solid #222;display:inline-block;min-width:60%;padding:0 4px}
.mt h3{text-align:center;font-size:12.5px;font-weight:400;margin:18px 0 4px;text-transform:uppercase}.lns{border-bottom:1px solid #222;min-height:58px;white-space:pre-wrap;padding:2px 4px;background:repeating-linear-gradient(#fff 0 18px,#222 18px 19px);line-height:19px}
.add{border:1px solid #e2a0aa;background:#fff8f9;padding:6px 10px;margin-top:12px;font-size:11.5px}.add b.t{color:#be1e37}.ck{display:inline-block;width:12px;height:12px;border:1px solid #222;text-align:center;line-height:11px;font-size:10px;margin-right:6px}
.sigs4{display:grid;grid-template-columns:1fr 1fr;gap:28px 60px;margin-top:26px;text-align:center;align-items:end}.sigs4 img{height:60px;max-width:100%;object-fit:contain}.sigs4 .ln{border-top:1px solid #222;padding-top:3px}.sigs4 .nm{font-size:10.5px;color:#444}
.ccp{font-size:10.5px;margin-top:18px}.ev img{max-height:220px;max-width:48%;border:1px solid #aaa;margin-right:8px}
</style></head><body>
<div class="bar"><button onclick="print()">Descargar / imprimir PDF</button><button class="g" onclick="window.close();setTimeout(function(){if(!window.closed){document.body.innerHTML='<p style=&quot;font:16px sans-serif;padding:30px;text-align:center&quot;>Ya puedes cerrar esta pestaña y volver a la app.</p>'}},300)">Cerrar</button></div>
<div class="page mt">
 <div class="hd"><img src="${esc(abs('logo.jpg'))}" alt="Ortiz"><h1>FORMATO DE MITIGACIÓN<br>DE RIESGOS CRÍTICOS</h1><div class="folio">Folio ${esc(m.folio)}<br>${esc(m.planta)}</div></div>
 <div class="rw" style="justify-content:flex-end"><div style="flex:0 0 auto">Fecha <span class="u" style="min-width:140px">${fmtD(m.fecha)}</span> &nbsp; Hora de identificación <span class="u" style="min-width:70px">${esc(m.hora)}</span></div></div>
 <div class="rw"><div>Nombre del Trabajador(a): <span class="u">${esc(m.trabajador)}</span></div><div>Empresa: <span class="u">${esc(m.empresa)}</span></div></div>
 <div class="rw"><div>Puesto: <span class="u">${esc(m.puesto)}</span></div><div>Jefe directo: <span class="u">${esc(m.jefe_directo)}</span></div></div>
 <h3>Indique la causa del levantamiento de la eliminación de actos inseguros:</h3>${lines(m.causa)}
 <h3>Indique la(s) falta(s) cometida(s) lo más detalladamente posible:</h3>${lines(m.faltas)}
 <h3>Compromiso de mejora:</h3>${lines(m.compromiso)}
 <div class="add"><b class="t">IDENTIFICACIÓN Y CONTROL INMEDIATO (6.4.2) · agregado</b><br>
  Ubicación: ${esc(m.ubicacion)} · ${esc(m.planta)} &nbsp;|&nbsp; Tipo: ${esc(m.tipo_obs)} &nbsp;|&nbsp; Peligro: ${splitL(m.peligros).map(esc).join(', ')}${m.peligro_otro ? ' (' + esc(m.peligro_otro) + ')' : ''}<br>
  ¿Se suspendió la actividad? <b>${esc(m.suspendida)}</b>${m.hora_suspension ? ' · hora de suspensión ' + esc(m.hora_suspension) : ''}${m.hallazgo_folio ? ` &nbsp;|&nbsp; Reclasificado del hallazgo ${esc(m.hallazgo_folio)}` : ''}<br>
  Controles implementados de inmediato: ${esc(m.controles)}</div>
 <div class="add"><b class="t">REANUDACIÓN Y CIERRE · agregado</b><br>
  ${MRC_CONDS.map((c, i) => `<span class="ck">${m['cond' + (i + 1)] ? '✓' : ''}</span>${esc(c)}`).join('<br>')}<br>
  Estatus: <b>${m.estatus === 'Cerrada' ? 'CERRADA' : 'ABIERTA'}</b>${m.estatus === 'Cerrada' ? ` · cierre ${fmtD(m.fecha_cierre)} ${esc(m.hora_cierre)} · tiempo de atención ${mrcHoras(m)} · verificó ${esc(m.verifico)}<br>${esc(m.nota_cierre)}` : ''}</div>
 ${m.foto || m.foto_cierre ? `<div class="ev" style="margin-top:10px">${m.foto ? `<img src="${esc(img(m.foto))}" alt="">` : ''}${m.foto_cierre ? `<img src="${esc(img(m.foto_cierre))}" alt="">` : ''}</div>` : ''}
 <div class="sigs4">${sig(m.firma_supervisor, 'Supervisor HSE', m.supervisor)}${sig(m.firma_trabajador, 'Firma del Trabajador', m.trabajador)}${sig(m.firma_jefe, 'Firma del jefe inmediato', m.jefe_directo)}${rpSigHtml(m, img, 'Responsable de planta')}</div>
 <div class="ccp">Ccp. Expediente del Trabajador.<br>Ccp. Archivo</div>
 <div class="meta"><span>Ubicación del equipo: ${m.lat && m.lng ? `${esc(m.lat)}, ${esc(m.lng)}` : esc(m.ubicacion_estado || 'No registrada')}</span><span>Generado ${fmtD(today())} ${hm(new Date())} por ${esc(S.me.nombre)}</span></div>
</div></body></html>`;
  openReport(html, 'Mitigaciones', m);
}

/* ---------- FIRMAS DEL RESPONSABLE DE PLANTA ---------- */
function docsFirma() {
  return [
    ...live('Inspecciones').map(r => ({ t: 'Inspecciones', r, tipo: 'Inspección de EPP', folio: r.folio, fecha: r.fecha, desc: `${r.trabajador} · ${r.empresa}`, estado: 'Registrada', pdf: () => informe(r) })),
    ...live('Sitios').map(r => ({ t: 'Sitios', r, tipo: 'Inspección de sitio de trabajo', folio: r.folio, fecha: r.fecha, desc: `${r.actividad} · ${r.empresa}`, estado: 'Registrada', pdf: () => informeSitio(r) })),
    ...live('Hallazgos').map(r => ({ t: 'Hallazgos', r, tipo: 'Observación HSE', folio: r.folio, fecha: r.fecha_deteccion, desc: `${r.equipo} · ${r.trabajador}`, estado: r.estatus, pdf: () => informeObs(r) })),
    ...live('Mitigaciones').map(r => ({ t: 'Mitigaciones', r, tipo: 'Mitigación de riesgo crítico', folio: r.folio, fecha: r.fecha, desc: `${r.trabajador} · ${r.causa}`, estado: r.estatus, pdf: () => informeMrc(r) }))
  ].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
}
const pendientesFirma = () => docsFirma().filter(d => !d.r.firma_rp);
async function firmarDocs(docs) {
  if (!S.me.firma) { toast('Primero registra tu firma en "Mi firma"', true); location.hash = '#firmas/mifirma'; return; }
  if (!docs.length) return;
  const ts = nowISO();
  for (const d of docs) { const cur = S[d.t].find(x => x.id === d.r.id); if (cur && !cur.firma_rp) await save(d.t, { ...cur, firma_rp: S.me.firma, firma_rp_nombre: S.me.nombre, firma_rp_fecha: ts }, { silent: true }); }
  closeModal(); render(); queueSync(200); toast(`${docs.length} documento(s) firmado(s)`);
}
function renderFirmas(signed) {
  const tipo = S.fTipo || '';
  const all = docsFirma().filter(d => !!d.r.firma_rp === signed);
  const list = all.filter(d => !tipo || d.tipo === tipo);
  const tipos = ['Inspección de EPP', 'Inspección de sitio de trabajo', 'Observación HSE', 'Mitigación de riesgo crítico'];
  $('#main').innerHTML = `<section class="view wide">
    ${!S.me.firma && !signed ? '<div class="banner">Aún no registras tu firma. <a href="#firmas/mifirma">Regístrala aquí</a> para poder firmar.</div>' : ''}
    <div class="chips filt"><button class="chip ${!tipo ? 'on' : ''}" data-ft="">Todos <span class="n">${all.length}</span></button>${tipos.map(t => `<button class="chip ${tipo === t ? 'on' : ''}" data-ft="${t}">${t} <span class="n">${all.filter(d => d.tipo === t).length}</span></button>`).join('')}</div>
    <p class="mut sm">${signed ? 'Documentos que ya firmaste.' : 'Abre cada documento para revisarlo y fírmalo de enterado. Tu firma queda con fecha y hora en el formato PDF.'}</p>
    ${!signed && list.length && S.me.firma ? `<div class="row"><button class="btn pri" id="fAll">Firmar los ${list.length} mostrados</button></div>` : ''}
    ${list.length ? `<div class="tbl scroll"><table><thead><tr><th>Documento</th><th>Folio</th><th>Fecha</th><th>Detalle</th><th>Estatus</th><th>${signed ? 'Firmado' : ''}</th><th></th></tr></thead><tbody>
      ${list.map((d, i) => `<tr><td>${esc(d.tipo)}</td><td><b>${esc(d.folio)}</b></td><td class="nowrap">${fmtD(d.fecha)}</td><td class="clampc">${esc(d.desc)}</td><td>${esc(d.estado)}</td><td class="nowrap">${signed ? fmtDT(d.r.firma_rp_fecha) : ''}</td>
        <td class="nowrap"><button class="btn sm" data-fv="${i}">Ver PDF</button>${!signed && S.me.firma ? ` <button class="btn sm ok" data-fs="${i}">Firmar</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>` : `<p class="empty">${signed ? 'Aún no has firmado documentos.' : 'No tienes documentos pendientes de firma. ✔'}</p>`}
  </section>`;
  $$('[data-ft]').forEach(b => b.onclick = () => { S.fTipo = b.dataset.ft; render(); });
  $$('[data-fv]').forEach(b => b.onclick = () => list[+b.dataset.fv].pdf());
  $$('[data-fs]').forEach(b => b.onclick = () => firmarDocs([list[+b.dataset.fs]]));
  if ($('#fAll')) $('#fAll').onclick = () => confirmBox(`Confirmo que conozco el contenido de los ${list.length} documento(s) mostrados y los firmo de enterado como Responsable de planta.`, 'Firmar todos', () => firmarDocs(list));
}
function renderMiFirma() {
  const f = S.me.firma;
  $('#main').innerHTML = `<section class="view form">
    <h2>Mi firma</h2>
    <p class="legend">Dibuja tu firma una sola vez. La app la coloca, con fecha y hora, en cada documento que firmes de enterado como <b>${esc(RP_CARGO)}</b>.</p>
    ${f ? `<div class="sec"><div class="mut sm">Firma registrada:</div><img class="sigimg" src="${esc(photoSrc(f))}" alt="Mi firma" style="max-height:110px"></div>` : ''}
    <div class="sec firmas">${sigBox('rp_firma', f ? 'Dibujar una firma nueva' : 'Dibuja tu firma', S.me.nombre, '', true)}</div>
    <div class="row"><button class="btn pri" id="rpSave">Guardar mi firma</button></div>
  </section>`;
  const tmp = { rp_firma: '' };
  sigPad('rp_firma', () => tmp, () => { });
  $('#main').onclick = e => { const t = e.target.closest('[data-xclr]'); if (t) { tmp.rp_firma = ''; const c = $('#cv_rp_firma'); c.getContext('2d').clearRect(0, 0, c.width, c.height); } };
  $('#rpSave').onclick = async () => {
    if (!tmp.rp_firma) return toast('Dibuja tu firma primero', true);
    const ref = await savePhoto(tmp.rp_firma);
    const me = S.Usuarios.find(u => u.id === S.me.id);
    await save('Usuarios', { ...me, firma: ref }, { silent: true }); S.me = S.Usuarios.find(u => u.id === S.me.id);
    toast('Firma registrada'); render(); queueSync(200);
  };
}

/* ---------- REPORTES de Observaciones HSE ---------- */
function renderReportesObs() {
  const R = S.rep || (S.rep = { desde: today().slice(0, 8) + '01', hasta: today(), planta: '', sup: '' });
  const all = live('Hallazgos');
  const sups = [...new Set(all.map(r => r.supervisor).filter(Boolean))].sort();
  const hs = all.filter(h => h.fecha_deteccion >= R.desde && h.fecha_deteccion <= R.hasta && (!R.planta || h.planta === R.planta) && (!R.sup || h.supervisor === R.sup));
  const st = hallStats(hs), V = hs.map(obsView);
  const by = (arr, key) => { const m = {}; arr.forEach(x => { const k = key(x); (Array.isArray(k) ? k : [k]).forEach(z => { if (z) m[z] = (m[z] || 0) + 1; }); }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const pel = by(V, v => v.peligros), org = by(V, v => ORIGEN_TXT[v.o]), tip = by(V, v => v.tipo), pr = by(hs, h => isPrio(h.prioridad) ? h.prioridad : 'Sin clasificar');
  const tbl = (t, rows) => `<h3>${t}</h3>${rows.length ? `<div class="tbl"><table><tbody>${rows.map(([k, n]) => `<tr><td>${esc(k)}</td><td style="width:90px"><b>${n}</b></td><td style="width:45%"><div class="barw"><div class="barf" style="width:${Math.round(n * 100 / (rows[0][1] || 1))}%"></div></div></td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">Sin datos.</p>'}`;
  S.repData = { hsAll: hs };
  $('#main').innerHTML = `<section class="view wide rep">
    <div class="repf no-print">
      <label class="f">Desde<input type="date" id="rD" value="${R.desde}"></label><label class="f">Hasta<input type="date" id="rH" value="${R.hasta}"></label>
      <label class="f">Planta<select id="rP"><option value="">Todas</option>${PLANTAS.map(p => `<option ${R.planta === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <label class="f">Supervisor<select id="rS"><option value="">Todos</option>${sups.map(x => `<option ${R.sup === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
    </div>
    <div class="row no-print"><button class="btn pri" id="xH">Descargar observaciones (Excel)</button><button class="btn" id="xP">Imprimir / guardar PDF</button></div>
    <h2 class="ptitle">Reporte de Observaciones HSE · ${fmtD(R.desde)} a ${fmtD(R.hasta)}${R.planta ? ' · ' + esc(R.planta) : ''}${R.sup ? ' · ' + esc(R.sup) : ''}</h2>
    <div class="kpis">
      <div class="kpi"><b>${hs.length}</b><span>Observaciones</span></div>
      <div class="kpi"><b>${st.pend}</b><span>Abiertas en plazo</span></div>
      <div class="kpi red"><b>${st.vencidos}</b><span>Vencidas</span></div>
      <div class="kpi"><b>${st.verif}</b><span>Por verificar</span></div>
      <div class="kpi ok"><b>${st.cerr}</b><span>Cerradas</span></div>
      <div class="kpi"><b>${V.filter(v => v.casi === 'Sí').length}</b><span>Casi incidentes</span></div>
      <div class="kpi"><b>${live('Mitigaciones').filter(m => m.fecha >= R.desde && m.fecha <= R.hasta && (!R.planta || m.planta === R.planta)).length}</b><span>Mitigaciones de riesgo crítico</span></div>
      <div class="kpi"><b>${hs.filter(h => !h.firma_rp).length}</b><span>Sin firma del Resp. de planta</span></div>
    </div>
    <div class="cols2">${tbl('Por origen', org)}${tbl('Acto / condición / positiva', tip)}</div>
    <div class="cols2">${tbl('Por prioridad', pr)}${tbl('Por tipo de peligro', pel)}</div>
  </section>`;
  const upd = () => { S.rep = { desde: $('#rD').value, hasta: $('#rH').value, planta: $('#rP').value, sup: $('#rS').value }; renderReportes(); };
  ['#rD', '#rH', '#rP', '#rS'].forEach(x => $(x).onchange = upd);
  $('#xH').onclick = () => exportCSV('hallazgos'); $('#xP').onclick = () => window.print();
}

/* =====================================================================
   DOCUMENTACIÓN DE ACCESO (IT-GOMX-SOLEM-007)
   ===================================================================== */
const canRev = () => isCoord() || (S.me && S.me.rev_docs === 'Sí' && S.me.rol !== 'visitante' && S.me.rol !== 'lector');
const accEmp = id => live('AccEmpresas').find(e => e.id === id);
const accLink = e => CFG.API + '?k=' + encodeURIComponent(e.clave);
const ACC_PILL = { Aprobado: ['Aceptado', 'pB'], Rechazado: ['Rechazado', 'pM'], 'Por revisar': ['Por revisar', 'pV'], Falta: ['Falta', 'pA'], Vencido: ['Vencido', 'pC'], Completo: ['Completo', 'pB'], Incompleto: ['Incompleto', 'pM'], 'En revisión': ['En revisión', 'pV'] };
const accPill = s => { const p = ACC_PILL[s] || [s, 'pA']; return `<span class="pill ${p[1]}">${p[0]}</span>`; };
const reqName = (item, req) => { if (!item) { const [g, k] = String(req).split(':'); return ((ACC_REQS[g] || []).find(r => r.k === k) || {}).n || req; } return ((ACC_REQS[item.tipo] || []).find(r => r.k === req) || {}).n || req; };
function accClave() { const a = new Uint8Array(24); crypto.getRandomValues(a); return [...a].map(b => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 56]).join(''); }
function accEmpStatus(e) {
  const docs = live('AccDocs'), items = live('AccItems').filter(i => i.empresa_id === e.id);
  const g = e.tipo === 'Propia' || !ACC_DOCS_EMPRESA ? { s: 'Completo', ok: 0, total: 0, revisar: 0 } : accGroupStatus(docs, e.id, '', 'empresa', null, accOff(e));
  const pers = items.filter(i => i.tipo === 'personal' || i.tipo === 'visita');
  const aut = pers.filter(i => accItemStatus(docs, e, i).autorizado).length;
  const rev = docs.filter(d => d.empresa_id === e.id && d.estado === 'Por revisar').length;
  return { g, pers: pers.length, aut, rev, veh: items.filter(i => i.tipo === 'vehiculo').length, maq: items.filter(i => i.tipo === 'maquinaria').length };
}
const accPendientes = () => live('AccDocs').filter(d => d.estado === 'Por revisar' && accEmp(d.empresa_id));

/* ---------- empresas ---------- */
function renderAccEmpresas() {
  if (S.accEmp && accEmp(S.accEmp)) return renderAccEmpresa(accEmp(S.accEmp));
  const q = norm(S.accQ || '');
  const list = live('AccEmpresas').filter(e => !q || norm(e.nombre).includes(q)).sort((a, b) => (a.tipo === 'Propia' ? -1 : 0) - (b.tipo === 'Propia' ? -1 : 0) || a.nombre.localeCompare(b.nombre, 'es'));
  $('#main').innerHTML = `<section class="view wide">
    <div class="row"><input class="search" id="accQ" placeholder="Buscar empresa…" value="${esc(S.accQ || '')}" style="flex:1;margin:0">${canRev() ? '<button class="btn pri" id="accNew">+ Nueva empresa / contratista</button>' : ''}</div>
    <p class="mut sm">Cada empresa recibe su propia liga para subir documentos. Solo ve su información; nunca la de otras empresas.</p>
    ${list.length ? `<div class="acards">${list.map(e => { const st = accEmpStatus(e); return `<button class="acard" data-emp="${esc(e.id)}">
      <div class="hrow"><b>${esc(e.nombre)}</b>${e.tipo === 'Propia' ? '<span class="tag">Personal propio</span>' : accPill(st.g.s)}</div>
      ${e.tipo !== 'Propia' && (e.actividades || e.fecha_inicio) ? `<div class="sm">${esc(e.actividades || '')}${e.fecha_inicio ? ` · inicio <b>${fmtD(e.fecha_inicio)}</b>` : ''}</div>` : ''}
      <div class="mut sm">${e.tipo === 'Propia' || !ACC_DOCS_EMPRESA ? '' : `Documentación de empresa: ${st.g.ok}/${st.g.total} · `}Personal autorizado: <b>${st.aut}</b> de ${st.pers}${st.veh ? ` · ${st.veh} vehículo(s)` : ''}${st.maq ? ` · ${st.maq} maquinaria` : ''}</div>
      ${st.rev ? `<div class="sm"><span class="pill pV">${st.rev} por revisar</span></div>` : ''}${e.liga_activa === 'No' ? '<div class="sm red">Liga desactivada</div>' : ''}</button>`; }).join('')}</div>`
      : `<p class="empty">${live('AccEmpresas').length ? 'Ninguna empresa coincide.' : 'Aún no hay empresas. Agrega la primera con "Nueva empresa".'}</p>`}
  </section>`;
  $('#accQ').oninput = e => { S.accQ = e.target.value; const p = e.target.selectionStart; renderAccEmpresas(); const n = $('#accQ'); n.focus(); n.setSelectionRange(p, p); };
  $$('[data-emp]').forEach(b => b.onclick = () => { S.accEmp = b.dataset.emp; renderAccEmpresas(); window.scrollTo(0, 0); });
  if ($('#accNew')) $('#accNew').onclick = () => formModal('Nueva empresa / contratista', [
    { k: 'nombre', label: 'Nombre de la empresa', req: true }, { k: 'tipo', label: 'Tipo', type: 'select', opts: ['Contratista', 'Propia (Solem / Grupo Ortiz)'], v: 'Contratista' },
    { k: 'contacto', label: 'Contacto (quien subirá los documentos)' }, { k: 'telefono', label: 'Teléfono (para enviar la liga por WhatsApp)' }, { k: 'correo', label: 'Correo' },
    { k: 'actividades', label: 'Actividades que va a ejecutar (solo contratistas)', type: 'textarea' }, { k: 'fecha_inicio', label: 'Fecha de inicio de sus actividades (solo contratistas)', type: 'date' }
  ], async v => {
    const nombre = canonical('empresa', v.nombre);
    if (!v.tipo.startsWith('Propia') && (!v.actividades || !v.fecha_inicio)) { $('#mErr').textContent = 'Para contratistas indica las actividades y la fecha de inicio'; return false; }
    if (live('AccEmpresas').some(e => norm(e.nombre) === norm(nombre))) return toast('Esa empresa ya existe', true);
    const e = { id: uid('AE'), nombre, tipo: v.tipo.startsWith('Propia') ? 'Propia' : 'Contratista', contacto: v.contacto, telefono: v.telefono, correo: v.correo, actividades: v.tipo.startsWith('Propia') ? '' : v.actividades, fecha_inicio: v.tipo.startsWith('Propia') ? '' : v.fecha_inicio, req_off: '', clave: accClave(), liga_activa: 'Sí', notas: '', creado_por: S.me.nombre, creado_en: nowISO(), eliminado: '' };
    await save('AccEmpresas', e, { silent: true }); S.accEmp = e.id; toast('Empresa creada: comparte su liga para que suba documentos');
  }, 'Crear empresa');
}

function renderAccEmpresa(e) {
  const st = accEmpStatus(e), rev = canRev(), own = e.tipo === 'Propia';
  const docs = live('AccDocs'), items = live('AccItems').filter(i => i.empresa_id === e.id);
  const link = accLink(e);
  const msg = `Hola${e.contacto ? ' ' + e.contacto : ''}. Para el acceso de ${e.nombre} a la PSFV Solem 1 y Solem 2, sube aquí la documentación requerida y revisa su estado: ${link}`;
  const tel = String(e.telefono || '').replace(/\D/g, '');
  $('#main').innerHTML = `<section class="view wide">
    <button class="lnk" id="accBack">‹ Todas las empresas</button>
    <div class="hrow"><h2 style="margin:6px 0">${esc(e.nombre)}</h2>${own ? '<span class="tag">Personal propio</span>' : accPill(st.g.s)}</div>
    <div class="mut sm">${esc([e.contacto, e.telefono, e.correo].filter(Boolean).join(' · '))}</div>
    ${own ? '' : `<div class="sec actinfo"><b>Actividades:</b> ${esc(e.actividades || '—')}<br><b>Inicio de actividades:</b> ${e.fecha_inicio ? fmtD(e.fecha_inicio) : '—'}</div>`}
    <p class="sm">Personal autorizado para ingresar: <b>${st.aut}</b> de ${st.pers}${st.rev ? ` · <span class="pill pV">${st.rev} documento(s) por revisar</span>` : ''}</p>
    ${rev ? `<div class="sec liga"><div class="sechd"><h2>Liga para subir documentos</h2></div>
      ${e.liga_activa === 'No' ? '<p class="red">La liga está desactivada: nadie puede subir documentos con ella.</p>' : `<input class="lk" readonly value="${esc(link)}">`}
      <div class="row wrap">${e.liga_activa !== 'No' ? `<button class="btn pri" data-ac="copy">Copiar liga</button><a class="btn" target="_blank" rel="noopener" href="https://wa.me/${tel ? '52' + tel.slice(-10) : ''}?text=${encodeURIComponent(msg)}">Enviar por WhatsApp</a><a class="btn" href="mailto:${esc(e.correo || '')}?subject=${encodeURIComponent('Documentación de acceso · PSFV Solem')}&body=${encodeURIComponent(msg)}">Enviar por correo</a>` : ''}
        <button class="btn" data-ac="regen">Generar liga nueva</button><button class="btn" data-ac="toggle">${e.liga_activa === 'No' ? 'Activar liga' : 'Desactivar liga'}</button><button class="btn" data-ac="edit">Editar datos</button></div>
      <p class="mut sm">Con la liga, ${esc(e.nombre)} ve solo su propia información y el estado de cada documento (aceptado, rechazado con motivo o en espera de revisión). "Generar liga nueva" anula la anterior.</p></div>` : ''}
    ${own || !ACC_DOCS_EMPRESA ? '' : `<div class="sec"><div class="sechd"><h2>Documentación de la empresa</h2>${accPill(st.g.s)}${accOffBtns('empresa')}</div>${accReqRows(e, null, 'empresa')}</div>
    <div class="sec"><div class="sechd"><h2>Documentación técnica y aseguramiento de calidad</h2>${accOffBtns('tecnica')}</div>${accReqRows(e, null, 'tecnica')}</div>`}
    ${['personal', 'visita', 'vehiculo', 'maquinaria'].map(t => { const its = items.filter(i => i.tipo === t); return `<div class="sec"><div class="sechd"><h2>${ACC_TIPOS[t]} <span class="mut sm">${its.length}</span></h2>${t === 'personal' && isCoord() ? `<button class="btn sm ${accOff(e).includes('induccion') ? '' : 'ok'}" data-offind="1" title="Requisito de inducción de planta para el personal de esta empresa">${accOff(e).includes('induccion') ? 'Inducción: no requerida' : '✔ Inducción requerida'}</button>` : ''}${rev ? `<button class="btn sm" data-add="${t}">+ Agregar</button>` : ''}</div>
      ${its.length ? its.map(i => accItemHtml(e, i)).join('') : '<p class="mut sm">Sin registros.</p>'}</div>`; }).join('')}
    ${isCoord() ? '<div class="row"><button class="btn danger" data-ac="delemp">Eliminar empresa</button></div>' : ''}
  </section>`;
  $('#accBack').onclick = () => { S.accEmp = null; renderAccEmpresas(); };
  bindAccRows(e);
  const setOff = async off => { await save('AccEmpresas', { ...freshR('AccEmpresas', e), req_off: [...new Set(off)].join(',') }, { silent: true }); render(); queueSync(300); };
  $$('[data-off]').forEach(b => b.onclick = () => { const k = b.dataset.off, off = accOff(freshR('AccEmpresas', e)); setOff(off.includes(k) ? off.filter(x => x !== k) : [...off, k]); });
  $$('[data-offall]').forEach(b => b.onclick = () => { const [g, on] = b.dataset.offall.split('|'), keys = ACC_REQS[g].map(r => g + ':' + r.k), off = accOff(freshR('AccEmpresas', e)).filter(x => !keys.includes(x)); setOff(on === '1' ? off : [...off, ...keys]); });
  $$('[data-offind]').forEach(b => b.onclick = () => { const off = accOff(freshR('AccEmpresas', e)); setOff(off.includes('induccion') ? off.filter(x => x !== 'induccion') : [...off, 'induccion']); });
  $$('[data-add]').forEach(b => b.onclick = () => accItemForm(e, { tipo: b.dataset.add }));
  $$('[data-ac]').forEach(b => b.onclick = async () => {
    const a = b.dataset.ac;
    if (a === 'copy') { try { await navigator.clipboard.writeText(link); toast('Liga copiada'); } catch (x) { const i = $('.lk'); i.select(); document.execCommand('copy'); toast('Liga copiada'); } }
    if (a === 'regen') confirmBox('¿Generar una liga nueva? La liga anterior dejará de funcionar.', 'Generar', async () => { await save('AccEmpresas', { ...freshR('AccEmpresas', e), clave: accClave(), liga_activa: 'Sí' }); toast('Liga nueva generada: compártela de nuevo'); });
    if (a === 'toggle') { await save('AccEmpresas', { ...freshR('AccEmpresas', e), liga_activa: e.liga_activa === 'No' ? 'Sí' : 'No' }); }
    if (a === 'edit') formModal('Editar empresa', [{ k: 'nombre', label: 'Nombre', v: e.nombre, req: true }, { k: 'contacto', label: 'Contacto', v: e.contacto }, { k: 'telefono', label: 'Teléfono', v: e.telefono }, { k: 'correo', label: 'Correo', v: e.correo },
      ...(own ? [] : [{ k: 'actividades', label: 'Actividades que va a ejecutar', type: 'textarea', v: e.actividades, req: true }, { k: 'fecha_inicio', label: 'Fecha de inicio de sus actividades', type: 'date', v: e.fecha_inicio, req: true }])], async v => { await save('AccEmpresas', { ...freshR('AccEmpresas', e), ...v }, { silent: true }); });
    if (a === 'delemp') confirmBox(`¿Eliminar ${e.nombre} y toda su documentación de acceso? Su liga dejará de funcionar.`, 'Eliminar', async () => { await save('AccEmpresas', { ...freshR('AccEmpresas', e), eliminado: 'TRUE', liga_activa: 'No' }); S.accEmp = null; render(); });
  });
}
const accOffBtns = g => isCoord() ? `<span class="row" style="gap:6px"><button class="btn sm" data-offall="${g}|1">Habilitar todos</button><button class="btn sm" data-offall="${g}|0">Deshabilitar todos</button></span>` : '';
function accItemHtml(e, it) {
  const docs = live('AccDocs'), st = accItemStatus(docs, e, it), g = st.docs, persona = it.tipo === 'personal' || it.tipo === 'visita';
  const flags = [it.extranjero === 'Sí' && 'extranjero', it.conductor === 'Sí' && 'conductor', it.especifico === 'Sí' && 'trabajo específico (DC-3)'].filter(Boolean);
  return `<details class="aitem" ${S.accOpen === it.id ? 'open' : ''} data-it="${esc(it.id)}"><summary>${S.fotos[it.id] ? `<img class="athumb" src="${S.fotos[it.id]}" alt="">` : ''}<div class="anm"><b>${esc(it.nombre)}</b><div class="mut sm">${esc(it.detalle || '')}${flags.length ? ' · ' + flags.join(', ') : ''}${it.tipo === 'personal' ? (accOff(e).includes('induccion') ? ' · inducción no requerida' : !it.induccion ? ' · <span class="red">sin inducción</span>' : accIndVence(it) < today() ? ` · <span class="red">inducción vencida (${fmtD(accIndVence(it))})</span>` : ` · inducción ${fmtD(it.induccion)} (vigente hasta ${fmtD(accIndVence(it))})`) : ''}</div></div>
    ${persona ? (st.autorizado ? '<span class="pill pB">Autorizado</span>' : '<span class="pill pM">No autorizado</span>') : accPill(g.s)}</summary>
    <div class="abody">${it.tipo === 'personal' ? `<p class="sm"><b>Actividades que realizará:</b> ${it.actividades ? esc(it.actividades) : '<span class="red">sin capturar</span>'}</p>` : ''}${accReqRows(e, it, it.tipo)}
      ${!st.autorizado && persona ? `<p class="sm red">Falta para autorizar: ${st.motivos.map(esc).join(' · ')}</p>` : ''}
      ${g.s === 'Completo' && !isVis() ? `<div class="row wrap"><button class="btn sm pri" data-qr="${esc(it.id)}">QR de acceso</button><span class="mut sm">Documentación completa: descarga el QR para el lector de caseta.</span></div>` : ''}
      ${canRev() ? `<div class="row wrap">${it.tipo === 'personal' ? `<button class="btn sm" data-ind="${esc(it.id)}">${it.induccion ? 'Cambiar fecha de inducción' : 'Registrar inducción'}</button>` : ''}<button class="btn sm" data-ied="${esc(it.id)}">Editar datos</button><button class="btn sm danger" data-idel="${esc(it.id)}">Quitar</button></div>` : ''}
    </div></details>`;
}
function accReqRows(e, it, grupo) {
  const docs = live('AccDocs'), rev = canRev(), off = accOff(e);
  return accReqsFor(grupo, it).map(r => {
    const key = it ? r.k : grupo + ':' + r.k, st = accDocState(docs, e.id, it ? it.id : '', key), d = st.d;
    if (!it && off.includes(key)) return `<div class="areq off"><div class="t">${esc(r.n)}</div><div class="a"><span class="pill pA">No requerido</span>${isCoord() ? `<button class="btn sm" data-off="${esc(key)}">Habilitar</button>` : ''}</div></div>`;
    const mx = accReqMax(r), nf = d ? (String(d.archivo || '').split(',').filter(String).length || 1) : 0;
    return `<div class="areq"><div class="t">${esc(r.n)}${r.opt ? ' <span class="mut sm">(opcional / si aplica)</span>' : ''}${mx > 1 ? ` <span class="mut sm">(hasta ${mx} archivos)</span>` : ''}
        ${d ? `<div class="mut sm">${esc(d.nombre_archivo)} · ${esc(d.subido_por)} · ${fmtDT(d.subido_en)}${d.vence_dec ? ` · vigencia indicada: <b>${vigTxt(d.vence_dec)}</b>` : ''}${d.vence ? ` · aceptado hasta ${fmtD(d.vence)}` : ''}${d.revisor ? ` · revisó ${esc(d.revisor)}` : ''}</div>` : ''}
        ${st.s === 'Rechazado' && d.motivo ? `<div class="sm red">Motivo: ${esc(d.motivo)}</div>` : ''}</div>
      <div class="a">${r.opt && st.s === 'Falta' ? '<span class="pill pA">Opcional</span>' : accPill(st.s)}
        ${d && rev ? `<button class="btn sm" data-dv="${esc(d.id)}">${nf > 1 ? `Ver (${nf})` : 'Ver'}</button>` : ''}
        ${d && rev && d.estado !== 'Aprobado' ? `<button class="btn sm ok" data-dok="${esc(d.id)}">Aceptar</button>` : ''}
        ${d && rev && d.estado !== 'Rechazado' ? `<button class="btn sm danger" data-dno="${esc(d.id)}">Rechazar</button>` : ''}
        ${!it && isCoord() ? `<button class="btn sm" data-off="${esc(key)}" title="La empresa ya no tendrá que entregar este documento">Deshabilitar</button>` : ''}
        ${rev && r.foto ? `<button class="btn sm pri" data-cam="${esc(key)}" data-ui="${esc(it ? it.id : '')}" data-ue="${esc(e.id)}">📷 Tomar foto</button>` : ''}
        ${rev ? `<label class="btn sm">${d ? 'Subir otro' : 'Subir'}<input type="file" hidden${mx > 1 ? ' multiple' : ''} accept="${r.foto ? 'image/*' : 'application/pdf,image/*'}" data-up="${esc(key)}" data-ui="${esc(it ? it.id : '')}" data-ue="${esc(e.id)}"></label>` : ''}</div></div>`;
  }).join('');
}
function bindAccRows(e) {
  $$('details.aitem').forEach(d => d.ontoggle = () => { if (d.open) S.accOpen = d.dataset.it; });
  $$('[data-dv]').forEach(b => b.onclick = () => accVer(b.dataset.dv));
  $$('[data-dok]').forEach(b => b.onclick = () => accAceptar(b.dataset.dok));
  $$('[data-dno]').forEach(b => b.onclick = () => accRechazar(b.dataset.dno));
  $$('[data-qr]').forEach(b => b.onclick = () => accQrModal(b.dataset.qr));
  $$('[data-up]').forEach(inp => inp.onchange = () => { const fs = [...inp.files]; inp.value = ''; if (fs.length) accSubir(inp.dataset.ue, inp.dataset.ui, inp.dataset.up, fs); });
  // Fotografía tomada en el momento con la cámara (teléfono o cámara de la PC)
  $$('[data-cam]').forEach(b => b.onclick = async () => {
    let c = await cameraModal(); if (c === 'cancel') return; if (!c) c = await cameraInputFallback(); if (!c || c === 'cancel') return;
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
    accSubir(b.dataset.ue, b.dataset.ui, b.dataset.cam, new File([blob], 'foto_' + today() + '.jpg', { type: 'image/jpeg' }));
  });
  $$('[data-ind]').forEach(b => b.onclick = () => { const it = freshR('AccItems', { id: b.dataset.ind }); formModal('Inducción de planta', [{ k: 'f', label: 'Fecha en que asistió a la inducción (y se anotó en el listado de asistencia) · vigencia: 12 meses', type: 'date', v: it.induccion || today(), req: true }], async v => { await save('AccItems', { ...it, induccion: v.f, induccion_por: S.me.nombre }, { silent: true }); toast('Inducción registrada'); }, 'Guardar'); });
  $$('[data-ied]').forEach(b => b.onclick = () => accItemForm(e, freshR('AccItems', { id: b.dataset.ied })));
  $$('[data-idel]').forEach(b => b.onclick = () => { const it = freshR('AccItems', { id: b.dataset.idel }); confirmBox(`¿Quitar a "${it.nombre}" de ${e.nombre}?`, 'Quitar', async () => { await save('AccItems', { ...it, eliminado: 'TRUE' }); }); });
}
function accItemForm(e, it) {
  const t = it.tipo, p = t === 'personal', v = t === 'visita';
  const f = [{ k: 'nombre', label: p || v ? 'Nombre completo' : t === 'vehiculo' ? 'Marca, modelo y color' : 'Equipo / maquinaria', v: it.nombre, req: true },
  { k: 'detalle', label: p ? 'Puesto' : v ? 'Motivo de la visita' : t === 'vehiculo' ? 'Placas' : 'Número de serie', v: it.detalle }];
  if (p) f.push({ k: 'actividades', label: 'Actividades que realizará el trabajador (sirve para determinar si requiere DC-3 y de qué)', type: 'textarea', v: it.actividades, req: true });
  if (p || v) f.push({ k: 'extranjero', label: '¿Es extranjero(a)?', type: 'select', opts: ['No', 'Sí'], v: it.extranjero || 'No' });
  if (p) f.push({ k: 'conductor', label: '¿Conducirá un vehículo?', type: 'select', opts: ['No', 'Sí'], v: it.conductor || 'No' }, { k: 'especifico', label: '¿Realizará un trabajo específico que requiere DC-3?', type: 'select', opts: ['No', 'Sí'], v: it.especifico || 'No' });
  formModal(it.id ? 'Editar' : 'Agregar ' + ACC_TIPO1[t].toLowerCase(), f, async val => {
    const rec = it.id ? { ...freshR('AccItems', it), ...val } : { id: uid('AI'), empresa_id: e.id, tipo: t, extranjero: 'No', conductor: 'No', especifico: 'No', induccion: '', induccion_por: '', creado_por: S.me.nombre, creado_en: nowISO(), eliminado: '', qr: accClave().slice(0, 20), ...val };
    if (p || v) rec.nombre = canonical('trabajador', rec.nombre);
    await save('AccItems', rec, { silent: true }); S.accOpen = rec.id;
  }, 'Guardar');
}
function fileToData(file) {
  return new Promise(res => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); return; }
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => { const s = Math.min(1, 2200 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); res(c.toDataURL('image/jpeg', 0.85)); };
    img.onerror = () => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); };
    img.src = u;
  });
}
const vigTxt = v => v === 'Sin vencimiento' ? 'sin vencimiento' : fmtD(v);
// Miniatura para el lector QR (cabe en una celda de la hoja y viaja a todos los teléfonos)
function fotoThumb(file) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => { let q = 0.72, out = ''; const s = Math.min(1, 360 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); do { out = c.toDataURL('image/jpeg', q); q -= 0.12; } while (out.length > 46000 && q > 0.2); res(out); };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('img')); };
    img.src = u;
  });
}
function accPedirVigencia(nombre) {
  return new Promise(res => {
    formModal('Vigencia del documento', [
      { k: 'f', label: `¿Hasta qué fecha es vigente "${esc(nombre)}"? (fecha de vencimiento que aparece en el documento)`, type: 'date' },
      { k: 'sv', label: 'Este documento no tiene fecha de vencimiento', type: 'check' }
    ], v => {
      if (v.sv) { res('Sin vencimiento'); return; }
      if (!v.f) { $('#mErr').textContent = 'Indica la fecha de vencimiento o marca que no tiene vencimiento'; return false; }
      if (v.f < today()) { $('#mErr').textContent = 'Esa fecha ya pasó: el documento está vencido. Sube la versión vigente.'; return false; }
      res(v.f);
    }, 'Continuar y subir');
    $('#mCancel').onclick = () => { closeModal(); res(null); };
  });
}
async function accSubir(empId, itemId, req, files) {
  files = Array.isArray(files) ? files : [files];
  if (!navigator.onLine) return toast('Para subir documentos se necesita internet', true);
  const it = itemId ? live('AccItems').find(i => i.id === itemId) : null, rq = it ? (ACC_REQS[it.tipo] || []).find(r => r.k === req) : null, esFoto = !!(rq && rq.foto), mx = accReqMax(rq);
  if (files.length > mx) return toast(mx > 1 ? `En este requisito puedes subir hasta ${mx} archivos (seleccionaste ${files.length})` : 'Selecciona un solo archivo', true);
  if (files.some(f => f.size > 20 * 1024 * 1024)) return toast('Un archivo pesa más de 20 MB', true);
  if (esFoto && !/^image\//.test(files[0].type)) return toast('La fotografía debe ser una imagen', true);
  const vence_dec = esFoto ? '' : await accPedirVigencia(reqName(it, req));
  if (vence_dec === null) return;
  toast(files.length > 1 ? `Subiendo ${files.length} archivos…` : 'Subiendo ' + files[0].name + '…');
  try {
    const data = []; for (const f of files) data.push(await fileToData(f));
    const thumb = esFoto ? await fotoThumb(files[0]) : '';
    const r = await api('POST', { action: 'accSubir', token: CFG.TOKEN, user: S.me.nombre, pin: S.pin, empresa_id: empId, item_id: itemId, req, nombre: files.length > 1 ? files.map(f => f.name) : files[0].name, data: files.length > 1 ? data : data[0], vence_dec, thumb });
    if (r.ok && esFoto) { S.fotos[itemId] = thumb; await DB.put('AccFotos', { id: itemId, empresa_id: empId, foto: thumb, actualizado_en: nowISO(), eliminado: '' }); }
    if (!r.ok) return toast(r.error === 'pin' ? 'Vuelve a entrar con tu PIN' : r.error, true);
    await DB.put('AccDocs', r.rec); S.AccDocs.push(r.rec); toast(files.length > 1 ? `${files.length} archivos subidos: quedan por revisar` : 'Documento subido: queda por revisar'); render();
  } catch (e) { toast('No se pudo subir, intenta de nuevo', true); }
}
async function accVer(docId, idx) {
  if (!navigator.onLine) return toast('Para ver el archivo se necesita internet', true);
  toast('Abriendo documento…');
  const r = await api('POST', { action: 'accArchivo', token: CFG.TOKEN, user: S.me.nombre, pin: S.pin, id: docId, idx: idx || 0 }).catch(() => null);
  if (!r || !r.ok) return toast((r && r.error) || 'No se pudo abrir el archivo', true);
  const bin = atob(r.data), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([u8], { type: r.mime }));
  const d = live('AccDocs').find(x => x.id === docId) || {};
  const isPdf = /pdf/.test(r.mime), mobile = matchMedia('(pointer:coarse)').matches;
  const old = $('#repov'); if (old) old.remove(); else { history.pushState({ rep: 1 }, ''); S.repPushed = true; }
  const ov = document.createElement('div'); ov.id = 'repov'; ov.className = 'repov';
  ov.innerHTML = `<div class="repbar">${r.n > 1 ? `<button class="btn" id="vPrev" ${r.idx ? '' : 'disabled'}>◀</button><b class="vnum">Archivo ${r.idx + 1} de ${r.n}</b><button class="btn" id="vNext" ${r.idx < r.n - 1 ? '' : 'disabled'}>▶</button>` : ''}<a class="btn pri" href="${url}" download="${esc(r.nombre || 'documento')}">Descargar</a>
    ${canRev() && d.estado !== 'Aprobado' ? '<button class="btn ok" id="vOk">Aceptar</button>' : ''}${canRev() && d.estado !== 'Rechazado' ? '<button class="btn danger" id="vNo">Rechazar</button>' : ''}
    <button class="btn" id="repClose">Cerrar</button></div>
    ${isPdf && mobile ? `<div class="vpdf"><p>${esc(r.nombre)}</p><a class="btn pri" href="${url}" target="_blank" rel="noopener">Abrir PDF</a></div>` : isPdf ? `<iframe src="${url}" title="Documento"></iframe>` : `<div class="vimg"><img src="${url}" alt=""></div>`}`;
  document.body.appendChild(ov); document.body.classList.add('noscroll');
  $('#repClose').onclick = () => { closeReport(); URL.revokeObjectURL(url); };
  if ($('#vPrev')) $('#vPrev').onclick = () => { URL.revokeObjectURL(url); accVer(docId, r.idx - 1); };
  if ($('#vNext')) $('#vNext').onclick = () => { URL.revokeObjectURL(url); accVer(docId, r.idx + 1); };
  if ($('#vOk')) $('#vOk').onclick = () => { closeReport(); accAceptar(docId); };
  if ($('#vNo')) $('#vNo').onclick = () => { closeReport(); accRechazar(docId); };
}
function finMes(n) { const d = new Date(); return ymd(new Date(d.getFullYear(), d.getMonth() + 1 + n, 0)); }
function accAceptar(docId) {
  const d = freshR('AccDocs', { id: docId });
  const dec = d.vence_dec && d.vence_dec !== 'Sin vencimiento' ? d.vence_dec : '';
  const DEC = d.vence_dec ? `La indicada por la empresa (${vigTxt(d.vence_dec)})` : null;
  const VIG = { ...(DEC ? { [DEC]: dec } : {}), 'Sin vencimiento': '', 'Fin de este mes': finMes(0), 'Fin del próximo mes': finMes(1), '6 meses': addDays(today(), 182), '1 año': addDays(today(), 365), 'Otra fecha (abajo)': null };
  formModal('Aceptar documento', [
    { k: 'vig', label: `Vigencia${DEC ? ' (verifica que coincida con el documento)' : ''}`, type: 'select', opts: Object.keys(VIG), v: DEC || (/sua|op_|pago|imss/.test(d.req) ? 'Fin del próximo mes' : 'Sin vencimiento') },
    { k: 'f', label: 'Otra fecha de vencimiento', type: 'date' }
  ], async v => {
    if (VIG[v.vig] === null && !v.f) { $('#mErr').textContent = 'Indica la otra fecha de vencimiento'; return false; }
    const vence = VIG[v.vig] === null ? v.f : VIG[v.vig];
    await save('AccDocs', { ...d, estado: 'Aprobado', motivo: '', vence: vence || '', revisor: S.me.nombre, revisado_en: nowISO() }, { silent: true }); toast('Documento aceptado');
  }, 'Aceptar');
}
function accRechazar(docId) {
  const d = freshR('AccDocs', { id: docId });
  formModal('Rechazar documento', [{ k: 'm', label: 'Motivo (lo verá la empresa en su liga)', type: 'textarea', req: true }], async v => {
    await save('AccDocs', { ...d, estado: 'Rechazado', motivo: v.m, vence: '', revisor: S.me.nombre, revisado_en: nowISO() }, { silent: true }); toast('Documento rechazado');
  }, 'Rechazar');
}

/* ---------- por revisar ---------- */
function renderAccRevisar() {
  const list = accPendientes().sort((a, b) => String(a.subido_en).localeCompare(String(b.subido_en)));
  $('#main').innerHTML = `<section class="view wide">
    <p class="mut sm">Documentos que subieron las empresas (o el personal desde la app) y esperan revisión. Al aceptar se registra la vigencia; al rechazar, la empresa ve el motivo en su liga.</p>
    ${list.length ? `<div class="tbl scroll"><table><thead><tr><th>Subido</th><th>Empresa</th><th>Persona / vehículo</th><th>Documento</th><th>Vigencia indicada</th><th></th></tr></thead><tbody>
      ${list.map(d => { const e = accEmp(d.empresa_id), it = d.item_id ? live('AccItems').find(i => i.id === d.item_id) : null; return `<tr><td class="nowrap">${fmtDT(d.subido_en)}</td><td>${esc(e.nombre)}</td><td>${it ? esc(it.nombre) + ` <span class="mut sm">${ACC_TIPO1[it.tipo]}</span>` : '<span class="mut">Empresa</span>'}</td><td>${esc(reqName(it, d.req))}</td><td class="nowrap">${d.vence_dec ? vigTxt(d.vence_dec) : '—'}</td>
        <td class="nowrap">${canRev() ? `<button class="btn sm" data-dv="${esc(d.id)}">Ver</button> <button class="btn sm ok" data-dok="${esc(d.id)}">Aceptar</button> <button class="btn sm danger" data-dno="${esc(d.id)}">Rechazar</button>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div>` : '<p class="empty">No hay documentos por revisar. ✔</p>'}
  </section>`;
  $$('[data-dv]').forEach(b => b.onclick = () => accVer(b.dataset.dv));
  $$('[data-dok]').forEach(b => b.onclick = () => accAceptar(b.dataset.dok));
  $$('[data-dno]').forEach(b => b.onclick = () => accRechazar(b.dataset.dno));
}

/* ---------- consulta de acceso (caseta / supervisores) ---------- */
function renderAccConsulta() {
  const ae = document.activeElement, keep = ae && ae.id === 'acQ', caret = keep ? ae.selectionStart : 0;
  const q = norm(S.acQ || ''), docs = live('AccDocs');
  const rows = live('AccItems').filter(i => { const e = accEmp(i.empresa_id); return e && (!q || norm(i.nombre + ' ' + i.detalle + ' ' + e.nombre).includes(q)); })
    .map(i => { const e = accEmp(i.empresa_id); return { i, e, st: accItemStatus(docs, e, i) }; })
    .sort((a, b) => a.e.nombre.localeCompare(b.e.nombre, 'es') || a.i.nombre.localeCompare(b.i.nombre, 'es'));
  const aut = rows.filter(r => (r.i.tipo === 'personal' || r.i.tipo === 'visita') && r.st.autorizado).length;
  $('#main').innerHTML = `<section class="view wide">
    <div class="gsearch"><span class="gico">🔎</span><input id="acQ" type="search" autocomplete="off" placeholder="Nombre de la persona, placas o empresa…" value="${esc(S.acQ || '')}"></div>
    <p class="mut sm">${rows.length} registro(s) · ${aut} persona(s) autorizada(s) para ingresar</p>
    ${rows.length ? `<div class="tbl scroll"><table><thead><tr><th>Nombre</th><th>Tipo</th><th>Empresa</th><th>Acceso</th><th>Falta</th></tr></thead><tbody>
      ${rows.map(({ i, e, st }) => { const pers = i.tipo === 'personal' || i.tipo === 'visita', ok = pers ? st.autorizado : st.docs.s === 'Completo'; return `<tr data-goemp="${esc(e.id)}" data-goit="${esc(i.id)}"><td><b>${esc(i.nombre)}</b><div class="mut sm">${esc(i.detalle || '')}</div></td><td>${ACC_TIPO1[i.tipo]}</td><td>${esc(e.nombre)}</td>
        <td>${ok ? `<span class="pill pB">${pers ? 'AUTORIZADO' : 'DOCUMENTOS COMPLETOS'}</span>` : `<span class="pill pM">${pers ? 'NO AUTORIZADO' : 'INCOMPLETO'}</span>`}</td><td class="sm">${ok ? '' : esc((pers ? st.motivos : st.docs.falta).join(' · '))}</td></tr>`; }).join('')}
    </tbody></table></div>` : `<p class="empty">${live('AccItems').length ? 'Sin coincidencias.' : 'Aún no hay personal registrado.'}</p>`}
  </section>`;
  const inp = $('#acQ');
  inp.oninput = () => { S.acQ = inp.value; clearTimeout(S.acT); S.acT = setTimeout(renderAccConsulta, 150); };
  if (keep) { inp.focus(); inp.setSelectionRange(caret, caret); }
  $$('[data-goemp]').forEach(tr => tr.onclick = () => { if (S.mod === 'lector') return lectorResultado(live('AccItems').find(i => i.id === tr.dataset.goit), true); S.accEmp = tr.dataset.goemp; S.accOpen = tr.dataset.goit; location.hash = '#acc/empresas'; render(); });
}

/* =====================================================================
   LECTOR QR DE ACCESO (caseta) — funciona sin internet con lo guardado en el teléfono
   ===================================================================== */
const PAGES = location.origin + location.pathname.replace(/[^/]*$/, '');
function accQrModal(id) {
  let it = live('AccItems').find(i => i.id === id); const e = it && accEmp(it.empresa_id);
  if (!it || !e) return;
  if (!it.qr) {
    if (!canRev()) return toast('Este QR aún no está disponible; sincroniza con internet', true);
    it = { ...freshR('AccItems', it), qr: accClave().slice(0, 20) }; save('AccItems', it, { silent: true }).then(() => queueSync(300));
  }
  const o = { t: accQrText(it), n: it.nombre, d: it.detalle || '', e: e.nombre, k: ACC_TIPO1[it.tipo] };
  const url = accQrCanvas(o).toDataURL('image/png'), fname = ('QR acceso - ' + it.nombre).replace(/[\\/:*?"<>|]/g, ' ') + '.png';
  modal(`<h2>QR de acceso</h2><img class="qrimg" src="${url}" alt="QR de acceso">
    <p class="mut sm">El QR no cambia: si después vence o se rechaza un documento, el lector mostrará "NO AUTORIZADO".</p>
    <div class="acts"><a class="btn pri" href="${url}" download="${esc(fname)}">Descargar imagen</a>${navigator.share ? '<button class="btn" id="qShare">Compartir</button>' : ''}<button class="btn" id="mCancel">Cerrar</button></div>`);
  $('#mCancel').onclick = closeModal;
  if ($('#qShare')) $('#qShare').onclick = async () => { try { const b = await (await fetch(url)).blob(); const f = new File([b], fname, { type: 'image/png' }); if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: 'QR de acceso' }); else await navigator.share({ title: 'QR de acceso', url: accQrLink(PAGES, it, e.nombre) }); } catch (x) { } };
}

function renderLector() {
  const old = !S.lastSync || (Date.now() - new Date(S.lastSync).getTime()) > 24 * 36e5;
  $('#main').innerHTML = `<section class="view lector">
    <div class="lcam"><video id="lvid" playsinline muted></video><div class="lframe"></div><p id="lmsg">Toca <b>Abrir cámara</b> y apunta al código QR</p></div>
    <div class="row wrap lacts"><button class="btn pri" id="lStart">📷 Abrir cámara</button><label class="btn">Leer desde una foto<input type="file" accept="image/*" hidden id="lFile"></label></div>
    <p class="sm ${old ? 'red' : 'mut'}">Funciona sin internet con la información guardada en este teléfono · actualizada: <b>${S.lastSync ? fmtDT(S.lastSync) : 'nunca'}</b>${old ? ' · conéctate a internet para actualizarla' : ''}</p>
    ${isLector() ? '<p class="mut sm">Usuario de solo consulta: no puede modificar ningún registro.</p>' : ''}
  </section>`;
  $('#lStart').onclick = lectorStart;
  $('#lFile').onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    const img = new Image(), u = URL.createObjectURL(f);
    img.onload = () => { const s = Math.min(1, 1200 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); const g = c.getContext('2d'); g.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); const d = g.getImageData(0, 0, c.width, c.height), r = jsQR(d.data, c.width, c.height); if (r && r.data) lectorResultado(r.data); else toast('No se encontró un código QR en la foto', true); };
    img.src = u;
  };
  if (S.lectorAuto) { S.lectorAuto = false; lectorStart(); }
}
async function lectorStart() {
  const v = $('#lvid'), msg = $('#lmsg'); if (!v) return;
  lectorStop();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg.innerHTML = 'Este teléfono no permite usar la cámara aquí. Usa "Leer desde una foto".'; return; }
  try { S.lectorStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false }); }
  catch (e) { msg.innerHTML = 'No se pudo abrir la cámara. Revisa que la app tenga permiso de cámara, o usa "Leer desde una foto".'; return; }
  v.srcObject = S.lectorStream; v.setAttribute('playsinline', ''); try { await v.play(); } catch (e) { }
  document.querySelector('.lcam').classList.add('on'); msg.textContent = 'Apunta al código QR…';
  let det = null;
  try { if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) det = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { det = null; }
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  const tick = async () => {
    if (!S.lectorStream) return;
    let txt = null;
    try {
      if (v.readyState >= 2 && v.videoWidth) {
        if (det) { const r = await det.detect(v); if (r.length) txt = r[0].rawValue; }
        else { const s = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight)); c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s); g.drawImage(v, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height), r = jsQR(d.data, c.width, c.height, { inversionAttempts: 'dontInvert' }); if (r && r.data) txt = r.data; }
      }
    } catch (e) { det = null; }
    if (txt) { lectorStop(); lectorResultado(txt); return; }
    S.lectorT = setTimeout(tick, 120);
  };
  tick();
}
function lectorStop() {
  clearTimeout(S.lectorT);
  if (S.lectorStream) { S.lectorStream.getTracks().forEach(t => t.stop()); S.lectorStream = null; }
  const v = $('#lvid'); if (v) v.srcObject = null; const cam = document.querySelector('.lcam'); if (cam) cam.classList.remove('on');
}
// x: texto leído del QR, o el registro elegido en la consulta (directo)
function lectorResultado(x, directo) {
  let it = null, e = null, st = null, why = '';
  if (directo) it = x;
  else {
    const p = accQrParse(x);
    if (!p) why = 'El código no es un QR de acceso de la PSFV Solem';
    else {
      it = S.AccItems.find(i => i.id === p.id);
      if (!it) why = 'No se encontró en este teléfono. Si se registró recientemente, conéctate a internet para actualizar.';
      else if (it.eliminado === 'TRUE') why = 'Fue dado de baja de la documentación de acceso';
      else if (!it.qr || it.qr !== p.qr) why = 'QR no válido o reemplazado';
    }
  }
  if (it && !why) { e = accEmp(it.empresa_id); if (!e) why = 'La empresa fue dada de baja'; else st = accItemStatus(live('AccDocs'), e, it); }
  const ok = !why && st && st.autorizado, motivos = why ? [why] : (st ? [...st.motivos] : []);
  const foto = it && S.fotos[it.id];
  // Entrada a planta: se registra al escanear un QR AUTORIZADO (funciona sin internet; se sincroniza después)
  // Entrada abierta: entró en las últimas 24 h y no tiene salida (cubre turnos nocturnos)
  let accTxt = '', abierta = null, dup = false;
  if (it) abierta = live('AccEntradas').filter(x => x.item_id === it.id && !x.salida && Date.now() - new Date(x.entrada).getTime() < 864e5).sort((a, b) => b.entrada.localeCompare(a.entrada))[0] || null;
  if (ok && !directo && canRegAcceso()) {
    if (abierta) {
      // Un mismo QR no puede ingresar dos veces sin registrar antes su salida (evita que se use para dos personas)
      dup = true;
      const f = new Date(abierta.entrada), cuando = (ymd(f) === today() ? 'hoy' : fmtD(ymd(f))) + ' a las ' + hm(f);
      motivos.push(`Este QR ya registró una entrada ${cuando} y no tiene salida.`, 'Compara a la persona con la fotografía. Si es quien va saliendo, registra primero su salida.');
      accTxt = `En planta desde ${cuando}${abierta.registro_por ? ' · registró ' + esc(abierta.registro_por) : ''}`;
    } else { abierta = { id: uid('AX'), item_id: it.id, empresa_id: e.id, nombre: it.nombre, puesto: it.detalle || '', empresa: e.nombre, tipo: ACC_TIPO1[it.tipo] || it.tipo, entrada: new Date().toISOString(), salida: '', registro_por: S.me.nombre, salida_por: '', eliminado: '' };
      save('AccEntradas', abierta, { silent: true }).then(() => queueSync(500)).catch(() => { }); accTxt = `✔ Entrada registrada a las <b>${hm(new Date(abierta.entrada))}</b>`; }
  } else if (abierta) accTxt = `En planta desde las <b>${hm(new Date(abierta.entrada))}</b>`;
  const pasa = ok && !dup;
  try { navigator.vibrate && navigator.vibrate(pasa ? 120 : [120, 90, 120, 90, 120]); } catch (z) { }
  const old = $('#lres'); if (old) old.remove();
  const ov = document.createElement('div'); ov.id = 'lres'; ov.className = 'lres ' + (pasa ? 'ok' : 'no');
  ov.innerHTML = `<div class="lcard">
    <div class="lphoto">${foto ? `<img src="${foto}" alt="Fotografía">` : '<div class="nofoto">Sin fotografía</div>'}</div>
    ${it ? `<h2>${esc(it.nombre)}</h2><p class="mut">${esc([ACC_TIPO1[it.tipo], it.detalle].filter(Boolean).join(' · '))}</p>${e ? `<p><b>${esc(e.nombre)}</b></p>` : ''}` : ''}
    <div class="lst">${pasa ? 'AUTORIZADO' : dup ? 'YA INGRESÓ · NO PERMITIR' : 'NO AUTORIZADO'}</div>
    ${!pasa && motivos.length ? `<ul class="lmot">${motivos.map(m => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
    ${accTxt ? `<p class="lacc">${accTxt}</p>` : ''}
    <p class="mut sm">Verificado ${fmtD(today())} ${hm(new Date())} · información del teléfono al ${S.lastSync ? fmtDT(S.lastSync) : '—'}</p>
    <div class="row wrap" style="justify-content:center">${directo ? '' : '<button class="btn pri" id="lOtro">Escanear otro</button>'}${abierta && canRegAcceso() ? `<button class="btn${dup ? ' pri' : ''}" id="lSalida">Registrar salida</button>` : ''}<button class="btn" id="lCerrar">Cerrar</button></div></div>`;
  document.body.appendChild(ov); document.body.classList.add('noscroll');
  const close = () => { ov.remove(); document.body.classList.remove('noscroll'); };
  $('#lCerrar').onclick = close;
  if ($('#lSalida')) $('#lSalida').onclick = async () => { await accSalida(abierta.id); close(); };
  if ($('#lOtro')) $('#lOtro').onclick = () => { close(); lectorStart(); };
}

/* ---- Entradas y salidas de planta ---- */
async function accSalida(id) {
  const x = freshR('AccEntradas', { id }); if (!x || x.salida) return;
  await save('AccEntradas', { ...x, salida: new Date().toISOString(), salida_por: S.me.nombre }, { silent: true });
  toast(`Salida registrada: ${x.nombre} · ${hm(new Date())}`); queueSync(500); if (S.mod === 'lector') render();
}
// Periodo: día, semana (lunes a domingo) o mes que contiene la fecha
function accPeriodo(per, f) {
  let d = f, h;
  if (per === 'semana') { const [y, m, dd] = f.split('-').map(Number), w = (new Date(y, m - 1, dd).getDay() + 6) % 7; d = addDays(f, -w); h = addDays(d, 7); }
  else if (per === 'mes') { d = f.slice(0, 8) + '01'; const [y, m] = f.split('-').map(Number); h = ymd(new Date(y, m, 1)); }
  else h = addDays(f, 1);
  const iso = s => { const [y, m, dd] = s.split('-').map(Number); return new Date(y, m - 1, dd).toISOString(); };
  return { d, h, desde: iso(d), hasta: iso(h), txt: per === 'dia' ? fmtD(d) : `${fmtD(d)} al ${fmtD(addDays(h, -1))}` };
}
function renderEntradas() {
  S.entPer = S.entPer || 'dia'; S.entF = S.entF || today();
  const P = accPeriodo(S.entPer, S.entF), q = norm(S.entQ || '');
  const rows = live('AccEntradas').filter(x => x.entrada >= P.desde && x.entrada < P.hasta && (!q || norm([x.nombre, x.puesto, x.empresa].join(' ')).includes(q))).sort((a, b) => b.entrada.localeCompare(a.entrada));
  const dentro = rows.filter(x => !x.salida).length, reg = canRegAcceso(), varios = S.entPer !== 'dia';
  const t = iso => { const d = new Date(iso); return varios ? `${fmtD(ymd(d))} ${hm(d)}` : hm(d); };
  $('#main').innerHTML = `<section class="view wide">
    <div class="row wrap entbar"><div class="seg">${[['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']].map(([k, l]) => `<button class="${S.entPer === k ? 'on' : ''}" data-per="${k}">${l}</button>`).join('')}</div>
      <input type="date" id="entF" value="${S.entF}"><input class="search" id="entQ" placeholder="Buscar nombre, puesto o empresa…" value="${esc(S.entQ || '')}" style="flex:1;min-width:180px;margin:0">
      ${isCoord() ? '<button class="btn pri" id="entDl">⬇ Descargar lista</button>' : ''}</div>
    <p class="sm"><b>${P.txt}</b> · entradas: <b>${rows.length}</b> · en planta ahora: <b>${dentro}</b></p>
    ${rows.length ? `<div class="tbl scroll"><table class="ent"><thead><tr><th>Nombre</th><th>Puesto</th><th>Empresa</th><th>Entrada</th><th>Salida</th></tr></thead><tbody>
      ${rows.map(x => `<tr class="${x.salida ? '' : 'dentro'}"><td class="en"><b>${esc(x.nombre)}</b>${x.tipo && x.tipo !== 'Persona' ? ` <span class="mut sm">(${esc(x.tipo)})</span>` : ''}</td><td class="ep">${esc(x.puesto || '—')}</td><td class="ee">${esc(x.empresa)}</td><td class="nowrap ei" data-l="Entrada">${t(x.entrada)}</td>
        <td class="nowrap eo" data-l="Salida">${x.salida ? t(x.salida) : reg ? `<button class="btn sm pri" data-sal="${esc(x.id)}">Registrar salida</button>` : '<span class="pill pV">En planta</span>'}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="mut">No hay entradas registradas en este periodo.</p>'}
    <p class="mut sm">Las entradas se registran al escanear un QR con resultado AUTORIZADO. En este teléfono se guardan los últimos 45 días${isCoord() ? '; la descarga trae la lista completa desde el servidor' : ''}.</p>
  </section>`;
  $$('[data-per]').forEach(b => b.onclick = () => { S.entPer = b.dataset.per; render(); });
  $('#entF').onchange = ev => { S.entF = ev.target.value || today(); render(); };
  $('#entQ').oninput = ev => { S.entQ = ev.target.value; clearTimeout(S.entT); S.entT = setTimeout(() => { render(); const i = $('#entQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
  $$('[data-sal]').forEach(b => b.onclick = () => accSalida(b.dataset.sal));
  if ($('#entDl')) $('#entDl').onclick = () => accDescargarEntradas(P);
}
async function accDescargarEntradas(P) {
  let rows = null;
  if (navigator.onLine) { try { const r = await api('POST', { action: 'accEntradas', token: CFG.TOKEN, user: S.me.nombre, pin: S.pin, desde: P.desde, hasta: P.hasta }); if (r.ok) rows = r.rows; } catch (e) { } }
  if (!rows) { rows = live('AccEntradas').filter(x => x.entrada >= P.desde && x.entrada < P.hasta); toast('Sin conexión: se descarga lo guardado en este teléfono'); }
  rows = rows.filter(x => x.eliminado !== 'TRUE').sort((a, b) => a.entrada.localeCompare(b.entrada));
  const f = iso => { if (!iso) return ['', '']; const d = new Date(iso); return [fmtD(ymd(d)), hm(d)]; };
  const cell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const out = [['Fecha', 'Hora de entrada', 'Fecha de salida', 'Hora de salida', 'Nombre', 'Puesto / detalle', 'Empresa', 'Tipo', 'Registró entrada', 'Registró salida']]
    .concat(rows.map(x => { const [fe, he] = f(x.entrada), [fs, hs] = f(x.salida); return [fe, he, fs, hs || 'En planta / sin salida registrada', x.nombre, x.puesto, x.empresa, x.tipo, x.registro_por, x.salida_por]; }));
  const csv = '\ufeff' + out.map(r => r.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `Accesos PSFV Solem ${P.d}${P.d === addDays(P.h, -1) ? '' : ' al ' + addDays(P.h, -1)}.csv`; document.body.appendChild(a); a.click(); a.remove();
  toast(`Lista descargada: ${rows.length} registro(s)`);
}

/* ---------------- Descarga de todos los informes en un ZIP ---------------- */
// Cada informe se arma con el mismo formato que el PDF individual, se convierte a PDF aquí mismo y se agrega al ZIP.
const loadScript = src => new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const t = document.createElement('script'); t.src = src; t.onload = ok; t.onerror = no; document.head.appendChild(t); });
async function zipLibs() { await loadScript('html2canvas.min.js'); await loadScript('jspdf.umd.min.js'); await loadScript('jszip.min.js'); }
const DRIVE_RX = /https:\/\/drive\.google\.com\/thumbnail\?id=([\w-]+)(?:&amp;|&)sz=w\d+/g;
async function inlineFotos(html) {
  S.fotoCache = S.fotoCache || {};
  const ids = [...new Set([...html.matchAll(DRIVE_RX)].map(m => m[1]))].filter(id => !(id in S.fotoCache));
  for (let i = 0; i < ids.length; i += 12) {
    const part = ids.slice(i, i + 12);
    try { const r = await api('POST', { action: 'fotosB64', token: CFG.TOKEN, user: S.me.nombre, pin: S.pin, ids: part }); part.forEach(id => S.fotoCache[id] = (r.ok && r.fotos[id]) || ''); }
    catch (e) { part.forEach(id => S.fotoCache[id] = ''); S.zipSinFoto = true; }
  }
  return html.replace(DRIVE_RX, (m, id) => S.fotoCache[id] || m);
}
async function htmlAPdf(html) {
  const fr = document.createElement('iframe');
  fr.style.cssText = 'position:fixed;left:-12000px;top:0;width:860px;height:1100px;border:0;visibility:hidden';
  document.body.appendChild(fr);
  try {
    await new Promise(r => { fr.onload = r; fr.srcdoc = html.replace('</head>', '<style>body>.bar{display:none!important}html,body{background:#fff!important}.page{margin:0!important;box-shadow:none!important;padding:0!important;width:184mm!important;min-height:0!important}</style></head>'); });
    const d = fr.contentDocument, w = fr.contentWindow;
    await Promise.all([...d.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
    try { await d.fonts.ready; } catch (e) { }
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'letter', compress: true });
    let first = true;
    for (const pg of [...d.querySelectorAll('.page')]) {
      const R = pg.getBoundingClientRect(), top = R.top + w.scrollY, H = R.height, pxmm = R.width / 184, pageH = 251.4 * pxmm;
      // Dónde se puede cortar: entre renglones, nunca a la mitad de una fila, foto, firma o renglón de texto
      const atom = [...pg.querySelectorAll('tr,img,figure,.row,h1,h2,h3,.stitle,.tt,.hd,.sigs>div,.meta,li,p,.rpwrap>*')].map(e => { const b = e.getBoundingClientRect(); return [b.top - R.top, b.bottom - R.top]; });
      const forced = [...pg.querySelectorAll('.pb')].map(e => e.getBoundingClientRect().top - R.top).filter(y => y > 5);
      const cand = [...new Set([...pg.querySelectorAll('*')].map(e => Math.round(e.getBoundingClientRect().bottom - R.top)))].sort((a, b) => a - b);
      const ok = y => !atom.some(([a, b]) => a < y - 1 && b > y + 1);
      const cuts = []; let y = 0;
      while (y < H - 2) {
        const lim = y + pageH, f = forced.find(v => v > y + 5 && v <= lim);
        let c = f != null ? f : lim >= H ? H : (cand.filter(v => v > y + pageH * 0.3 && v <= lim && ok(v)).pop() || lim);
        cuts.push([y, c]); y = c;
      }
      for (const [a, b] of cuts) {
        const cv = await html2canvas(pg, { scale: 1.7, backgroundColor: '#ffffff', useCORS: true, logging: false, x: R.left, y: top + a, width: R.width, height: b - a, windowWidth: d.documentElement.scrollWidth, windowHeight: d.documentElement.scrollHeight });
        if (!first) pdf.addPage(); first = false;
        pdf.addImage(cv.toDataURL('image/jpeg', 0.88), 'JPEG', 16, 14, 184, (b - a) / pxmm);
      }
    }
    return pdf.output('blob');
  } finally { fr.remove(); }
}
async function zipInformes(list, fn, nombre, fname) {
  if (S.zipBusy || !list.length) return;
  if (!navigator.onLine && !confirm('Sin internet las fotografías guardadas en el servidor no se podrán incluir. ¿Continuar?')) return;
  S.zipBusy = true; S.zipCancel = false; S.zipSinFoto = false;
  const ov = document.createElement('div'); ov.className = 'zipov';
  ov.innerHTML = `<div class="zipbox"><h3>Preparando ZIP · ${esc(nombre)}</h3><div class="zipbar"><i style="width:0%"></i></div><p id="zipMsg">Cargando…</p><button class="btn" id="zipNo">Cancelar</button></div>`;
  document.body.appendChild(ov); $('#zipNo').onclick = () => { S.zipCancel = true; $('#zipMsg').textContent = 'Cancelando…'; };
  const msg = (t, k) => { $('#zipMsg').textContent = t; ov.querySelector('.zipbar i').style.width = Math.round(k * 100) + '%'; };
  try {
    await zipLibs();
    const zip = new JSZip(), used = new Set(); let n = 0, fallas = 0;
    for (const r of list) {
      if (S.zipCancel) break;
      msg(`Generando ${n + 1} de ${list.length}: ${r.folio || ''}`, n / list.length);
      let html = null; REP_CAPTURE = h => { html = h; };
      try { fn(r); } catch (e) { } finally { REP_CAPTURE = null; }
      if (!html) { fallas++; n++; continue; }
      try {
        const blob = await htmlAPdf(await inlineFotos(html));
        let base = String(fname(r) || r.folio || 'informe').replace(/[\\/:*?"<>|#&']+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90), nm = base, i = 2;
        while (used.has(nm)) nm = `${base} (${i++})`; used.add(nm);
        zip.file(nm + '.pdf', blob);
      } catch (e) { fallas++; }
      n++;
    }
    if (S.zipCancel) { toast('Descarga cancelada'); return; }
    msg('Comprimiendo…', 1);
    const out = await zip.generateAsync({ type: 'blob' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(out); a.download = `${nombre} ${today()}.zip`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast(`ZIP descargado: ${n - fallas} informe(s)${fallas ? ` · ${fallas} no se pudieron generar` : ''}${S.zipSinFoto ? ' · algunas fotos no se incluyeron (sin conexión)' : ''}`, !!fallas);
  } catch (e) { toast('No se pudo preparar el ZIP. Intenta de nuevo.', true); }
  finally { S.zipBusy = false; REP_CAPTURE = null; ov.remove(); }
}

/* ---------------- usuarios (coordinador) ---------------- */
function renderUsuarios() {
  const us = live('Usuarios').sort((a, b) => a.rol === b.rol ? a.nombre.localeCompare(b.nombre) : a.rol === 'coordinador' ? -1 : 1);
  $('#main').innerHTML = `<section class="view">
    <h2>Usuarios de la app</h2>
    <p class="mut">Cada persona entra eligiendo su nombre y escribiendo su PIN. El coordinador es el único que cierra hallazgos y edita o elimina registros. El <b>Responsable de planta</b> consulta todo, ve reportes y firma de enterado cada documento.</p>
    <div class="adduser"><input id="uNew" placeholder="Nombre (ej. Ing. Leonardo Guzmán)"><select id="uRol"><option value="supervisor">Supervisor Grupo Ortiz</option><option value="supcontratista">Supervisor de contratista (solo Supervisión HSE)</option><option value="responsable">Responsable de planta (firma documentos)</option><option value="visitante">Visitante (solo consulta, no guarda nada)</option><option value="lector">Lector QR (caseta: solo escanea y consulta el acceso)</option></select><input id="uPin" class="pinin" inputmode="numeric" maxlength="8" placeholder="PIN (4-8 dígitos)"><button class="btn pri" id="uAdd">Agregar usuario</button></div>
    <ul class="ulist2">${us.map(u => `<li><div><b>${esc(u.nombre)}</b><span class="mut sm"> · ${ROLES[u.rol] || 'Supervisor'}${u.rol === 'responsable' ? (u.firma ? ' · firma registrada' : ' · <span class="red">sin firma registrada</span>') : ''}${u.activo === 'No' ? ' · inactivo' : ''}</span></div>
      <div class="row">${u.rol === 'coordinador' ? (u.id === S.me.id ? '<button class="btn sm" data-pin="1">Cambiar mi PIN</button>' : '') : `<span class="sm ${u.pin_hash ? 'mut' : 'red'}">${u.pin_hash ? 'Con PIN' : 'Sin PIN'}</span><button class="btn sm" data-setpin="${esc(u.id)}">${u.pin_hash ? 'Cambiar PIN' : 'Asignar PIN'}</button>${u.rol === 'supervisor' || u.rol === 'responsable' ? `<button class="btn sm ${u.rev_docs === 'Sí' ? 'ok' : ''}" data-rev="${esc(u.id)}" title="Puede aceptar o rechazar documentos de acceso">${u.rev_docs === 'Sí' ? '✔ Revisa documentos' : 'Revisa documentos: No'}</button>` : ''}<select class="sm rolsel" data-rol="${esc(u.id)}" title="Cambiar el puesto / rol">${['supervisor', 'supcontratista', 'responsable', 'visitante', 'lector'].map(r => `<option value="${r}" ${u.rol === r ? 'selected' : ''}>${ROLES[r]}</option>`).join('')}</select><button class="btn sm" data-tog="${esc(u.id)}">${u.activo === 'No' ? 'Activar' : 'Desactivar'}</button><button class="btn sm danger" data-del="${esc(u.id)}">Eliminar</button>`}</div></li>`).join('')}</ul>
  </section>`;
  $('#uAdd').onclick = async () => {
    const n = $('#uNew').value.trim(), pin = $('#uPin').value.trim(); if (!n) return toast('Escribe el nombre', true);
    if (!/^\d{4,8}$/.test(pin)) return toast('El PIN debe tener de 4 a 8 dígitos', true);
    if (us.some(u => u.nombre.toLowerCase() === n.toLowerCase())) return toast('Ese nombre ya existe', true);
    const id = uid('U'), rol = $('#uRol').value;
    await save('Usuarios', { id, nombre: n, rol, activo: 'Sí', pin_hash: await pinHash(id, pin), firma: '', eliminado: '' }); toast(`${ROLES[rol]} agregado. Su PIN es ${pin}: compártelo solo con esa persona.`);
  };
  $$('[data-rol]').forEach(sel => sel.onchange = async () => { const u = freshR('Usuarios', { id: sel.dataset.rol }); await save('Usuarios', { ...u, rol: sel.value, ...(['supervisor', 'responsable'].includes(sel.value) ? {} : { rev_docs: '' }) }, { silent: true }); toast(`${u.nombre}: ahora es ${ROLES[sel.value]}`); render(); queueSync(300); });
  $$('[data-setpin]').forEach(b => b.onclick = () => {
    const u = S.Usuarios.find(x => x.id === b.dataset.setpin);
    formModal('PIN de ' + esc(u.nombre), [{ k: 'p1', label: 'Nuevo PIN (4 a 8 dígitos)', type: 'tel', req: true }], async v => {
      if (!/^\d{4,8}$/.test(v.p1)) { toast('El PIN debe tener de 4 a 8 dígitos', true); throw new Error('pin'); }
      await save('Usuarios', { ...u, pin_hash: await pinHash(u.id, v.p1) }, { silent: true }); toast(`PIN de ${u.nombre} actualizado: ${v.p1}`);
    });
  });
  $$('[data-del]').forEach(b => b.onclick = () => {
    const u = S.Usuarios.find(x => x.id === b.dataset.del); if (!u || u.rol === 'coordinador') return;
    confirmBox(`¿Eliminar a ${u.nombre} de la lista de usuarios? Ya no podrá entrar a la app. Sus inspecciones y hallazgos registrados se conservan.`, 'Eliminar', async () => {
      await save('Usuarios', { ...u, activo: 'No', eliminado: 'TRUE' }, { silent: true }); render(); queueSync(200); toast(`${u.nombre} fue eliminado de la lista`);
    });
  });
  $$('[data-rev]').forEach(b => b.onclick = async () => { const u = S.Usuarios.find(x => x.id === b.dataset.rev); await save('Usuarios', { ...u, rev_docs: u.rev_docs === 'Sí' ? 'No' : 'Sí' }); toast(u.rev_docs === 'Sí' ? `${u.nombre} ya no revisa documentos de acceso` : `${u.nombre} ahora puede revisar documentos de acceso`); });
  $$('[data-tog]').forEach(b => b.onclick = async () => { const u = S.Usuarios.find(x => x.id === b.dataset.tog); await save('Usuarios', { ...u, activo: u.activo === 'No' ? 'Sí' : 'No' }); });
  if ($('[data-pin]')) $('[data-pin]').onclick = () => formModal('Cambiar mi PIN', [{ k: 'p1', label: 'Nuevo PIN (4 a 8 dígitos)', type: 'password', req: true }, { k: 'p2', label: 'Repite el PIN', type: 'password', req: true }], async v => {
    if (v.p1 !== v.p2 || !/^\d{4,8}$/.test(v.p1)) { toast('El PIN no coincide o no tiene 4 a 8 dígitos', true); throw new Error('pin'); }
    // se envía con el PIN anterior (S.pin) para que el servidor autorice; luego se actualiza la sesión
    await save('Usuarios', { ...S.me, pin_hash: await pinHash(S.me.id, v.p1) }, { silent: true });
    await sync(); S.pin = v.p1; ls.set('epp_me', { id: S.me.id, pin: v.p1 }); toast('PIN actualizado');
  });
}

/* ---------------- modal / toast ---------------- */
function modal(html) { $('#modal').innerHTML = `<div class="mbox" role="dialog" aria-modal="true">${html}</div>`; $('#modalWrap').classList.remove('hide'); document.body.classList.add('noscroll'); $('#modal').scrollTop = 0; }
function closeModal() { S.modalRef = null; $('#modalWrap').classList.add('hide'); $('#modal').innerHTML = ''; document.body.classList.remove('noscroll'); }
function confirmBox(msg, ok, fn) {
  modal(`<p class="big">${esc(msg)}</p><div class="acts"><button class="btn danger" id="cOk">${esc(ok)}</button><button class="btn" id="cNo">Cancelar</button></div>`);
  $('#cOk').onclick = async () => { closeModal(); await fn(); }; $('#cNo').onclick = closeModal;
}
let toastT;
function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => t.className = 'toast', 4200); }

/* ---------------- arranque ---------------- */
(async function init() {
  document.addEventListener('error', e => { if (e.target.tagName === 'IMG') { e.target.classList.add('broken'); e.target.title = 'La foto se verá cuando haya señal'; } }, true);
  $('#modalWrap').onclick = e => { if (e.target.id === 'modalWrap') closeModal(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modalWrap').classList.contains('hide')) closeModal(); });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => { });
  await DB.open();
  await loadLocal();
  const sess = ls.get('epp_me', null);
  if (sess) { const u = S.Usuarios.find(x => x.id === sess.id); if (u) { S.me = u; S.pin = sess.pin || null; } }
  if (S.me && !S.pin) { S.me = null; S.loginMsg = 'Por seguridad, confirma tu PIN. Lo que tengas pendiente se enviará al entrar.'; }
  if (S.me) await EPPSync.setSession(S.me.nombre, S.pin);
  render();
  sync();
  // pendientes: reintenta cada 20 s; sin pendientes: actualiza lo de los demás cada 2 min
  let tick = 0;
  setInterval(() => { tick++; if (S.syncing) return; if (S.pending > 0 || (!document.hidden && tick % 2 === 0) || tick % 6 === 0) sync(); }, 20000);
  // al cambiar de pantalla, traer cambios si la última descarga tiene más de 20 s
  window.addEventListener('hashchange', () => { if (!S.syncing && (!S.lastSync || Date.now() - new Date(S.lastSync) > 20000)) queueSync(200); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'epp-pushed') { loadLocal().then(() => { render(); sync(); }); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) queueSync(300); });
})();
