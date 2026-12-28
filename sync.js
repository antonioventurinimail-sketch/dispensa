'use strict';
/* Sincronizzazione condivisa (Firebase: accesso email/password + Firestore).
   Opzionale: senza configurazione l'app resta solo locale. Gli script si caricano dopo app.js. */

const COLS = ['pantries', 'products', 'items', 'shopping', 'cats'];
const SYNC = { cfg: null, user: null, hid: null, live: false, err: '', snap: {}, ready: {}, ids: {}, unsubs: [], hasBase: false, remoteWins: false, mergeLocal: false };
let au = null, fs = null, pushT = null;
const FBURL = 'https://www.gstatic.com/firebasejs/10.12.2/';

const SYNC_ERR = {
  'auth/invalid-credential': 'Email o password errate',
  'auth/wrong-password': 'Email o password errate',
  'auth/user-not-found': 'Account inesistente: usa «Crea account»',
  'auth/email-already-in-use': 'Email già registrata: usa «Accedi»',
  'auth/weak-password': 'Password troppo corta (minimo 6 caratteri)',
  'auth/invalid-email': 'Email non valida',
  'auth/network-request-failed': 'Nessuna connessione',
  'auth/operation-not-allowed': 'Accesso con email non attivato nel progetto Firebase',
  'permission-denied': 'Permesso negato: controlla le regole di Firestore'
};
const errMsg = e => SYNC_ERR[e && e.code] || (e && e.message) || 'errore';
function fail(e) { SYNC.err = errMsg(e); toast(SYNC.err); setStatus(); refreshSheet(); }

function fbConfig() {
  if (window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.apiKey) return window.FIREBASE_CONFIG;
  try { const c = JSON.parse(localStorage.getItem('pantry.fbcfg')); if (c && c.apiKey) return c; } catch (e) { /* assente */ }
  return null;
}
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src;
    s.onload = res; s.onerror = () => rej(new Error('rete non raggiungibile'));
    document.head.appendChild(s);
  });
}
async function loadFirebase() {
  if (window.firebase) return;
  for (const f of ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js']) await loadScript(FBURL + f);
}
async function initSync() {
  SYNC.cfg = fbConfig();
  if (!SYNC.cfg) return;
  try {
    await loadFirebase();
    if (!firebase.apps.length) firebase.initializeApp(SYNC.cfg);
    au = firebase.auth(); fs = firebase.firestore();
    try { await fs.enablePersistence({ synchronizeTabs: true }); } catch (e) { /* senza cache offline */ }
    au.onAuthStateChanged(onAuth);
  } catch (e) { SYNC.err = errMsg(e); setStatus(); }
}

const hhRef = hid => fs.collection('households').doc(hid);
const colRef = (hid, c) => hhRef(hid).collection(c);

async function onAuth(u) {
  SYNC.user = u; SYNC.err = '';
  stopSync(); SYNC.hid = null;
  if (u) {
    try {
      const s = await fs.collection('users').doc(u.uid).get();
      const hid = s.exists ? s.data().hid : null;
      if (hid) { SYNC.hid = hid; prepareJoin(); startSync(hid); }
    } catch (e) { SYNC.err = errMsg(e); }
  }
  setStatus(); refreshSheet();
}
/* Un dispositivo ancora vuoto prende le dispense dal server invece di quelle predefinite. */
function prepareJoin() {
  if (!db.products.length && !db.items.length && !db.shopping.length) { db.pantries = []; saveLocal(); }
}

/* Impronta breve di un record: serve a capire se è cambiato senza tenere due copie dei dati. */
const hs = o => { const t = JSON.stringify(o); let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return h.toString(36) + ':' + t.length; };
const baseKey = hid => 'pantry.sync.' + hid;
/* "Base" = ultimo stato noto come allineato con il server, salvato sul dispositivo.
   Serve a distinguere un record cancellato altrove da uno nuovo creato qui. */
function loadBase(hid) {
  SYNC.hasBase = false;
  COLS.forEach(c => { SYNC.snap[c] = new Map(); });
  try {
    const o = JSON.parse(localStorage.getItem(baseKey(hid)));
    if (o && o.v === 1) { COLS.forEach(c => { SYNC.snap[c] = new Map(o.c[c] || []); }); SYNC.hasBase = true; }
  } catch (e) { /* nessuna base */ }
}
function saveBase() {
  if (!SYNC.hid || !SYNC.snap.items) return;
  try {
    const c = {}; COLS.forEach(k => { c[k] = [...SYNC.snap[k]]; });
    localStorage.setItem(baseKey(SYNC.hid), JSON.stringify({ v: 1, c })); SYNC.hasBase = true;
  } catch (e) { /* spazio esaurito */ }
}

function stopSync() {
  SYNC.unsubs.forEach(f => { try { f(); } catch (e) { /* già chiusa */ } });
  SYNC.unsubs = []; SYNC.live = false; SYNC.snap = {}; SYNC.ready = {}; SYNC.ids = {};
  SYNC.gen = (SYNC.gen || 0) + 1; clearTimeout(SYNC.retry);
  clearTimeout(pushT);
}
function startSync(hid) {
  stopSync();
  loadBase(hid);
  // senza base e con dati già sul server, in caso di conflitto sullo stesso record vince il server
  SYNC.remoteWins = !SYNC.hasBase && !SYNC.mergeLocal;
  const gen = SYNC.gen;
  COLS.forEach(c => {
    SYNC.unsubs.push(colRef(hid, c).onSnapshot(s => {
      let changed = false;
      s.docChanges().forEach(ch => {
        if (ch.doc.metadata.hasPendingWrites) return;
        if (applyRemote(c, ch.doc.id, ch.doc.data(), ch.type === 'removed')) changed = true;
      });
      saveLocal();
      if (SYNC.live) saveBase();
      if (changed) softRender();
    }, e => { SYNC.err = errMsg(e); setStatus(); }));
  });
  initialSync(hid, gen);
}
/* Primo allineamento: legge lo stato confermato dal server (non dalla cache) e solo dopo inizia a inviare. */
async function initialSync(hid, gen) {
  try {
    const snaps = await Promise.all(COLS.map(c => colRef(hid, c).get({ source: 'server' })));
    if (gen !== SYNC.gen) return;
    COLS.forEach((c, k) => {
      SYNC.ids[c] = new Set(snaps[k].docs.map(d => d.id));
      snaps[k].docs.forEach(d => applyRemote(c, d.id, d.data(), false));
    });
    reconcile();
    SYNC.live = true; SYNC.err = '';
    saveLocal(); saveBase(); setStatus(); softRender();
    syncPush(); uploadMissingPhotos();
  } catch (e) {
    if (gen !== SYNC.gen) return;
    SYNC.err = (e && (e.code === 'unavailable' || e.code === 'failed-precondition') || !navigator.onLine) ? '' : errMsg(e);
    setStatus();
    SYNC.retry = setTimeout(() => initialSync(hid, gen), 10000); // senza rete si riprova da solo
  }
}
/* Primo allineamento con il server: elimina in locale ciò che altrove è stato cancellato
   e lascia da inviare solo ciò che è davvero nuovo. */
function reconcile() {
  COLS.forEach(c => {
    const snap = SYNC.snap[c], remote = SYNC.ids[c];
    db[c] = db[c].filter(rec => {
      if (remote.has(rec.id)) return true;
      if (snap.has(rec.id)) { snap.delete(rec.id); return false; } // cancellato altrove
      return true; // nuovo in locale: verrà inviato
    });
    [...snap.keys()].forEach(id => { if (!remote.has(id) && !db[c].some(r => r.id === id)) snap.delete(id); });
  });
  SYNC.mergeLocal = false; SYNC.remoteWins = false;
  saveLocal();
}
/* Applica una modifica arrivata dal server. Le modifiche locali non ancora inviate hanno la precedenza. */
function applyRemote(c, id, data, removed) {
  const arr = db[c], snap = SYNC.snap[c], i = arr.findIndex(x => x.id === id);
  if (removed) { if (i >= 0) arr.splice(i, 1); snap.delete(id); return true; }
  if (i >= 0) {
    const base = snap.get(id);
    if (hs(arr[i]) !== base && !(base === undefined && SYNC.remoteWins)) return false;
    const rec = Object.assign({}, data); arr[i] = rec; snap.set(id, hs(rec)); return true;
  }
  if (snap.has(id)) return false; // cancellata in locale, in attesa di invio
  const rec = Object.assign({}, data); arr.push(rec); snap.set(id, hs(rec)); return true;
}

function syncSchedule() {
  if (!SYNC.live) return;
  clearTimeout(pushT); pushT = setTimeout(syncPush, 400);
}
async function syncPush() {
  if (!SYNC.live || !SYNC.hid) return;
  const ops = [];
  COLS.forEach(c => {
    const snap = SYNC.snap[c], ids = new Set();
    db[c].forEach(rec => {
      ids.add(rec.id);
      const h = hs(rec);
      if (snap.get(rec.id) !== h) { ops.push({ c, id: rec.id, data: JSON.parse(JSON.stringify(rec)), h }); snap.set(rec.id, h); }
    });
    [...snap.keys()].forEach(id => { if (!ids.has(id)) { ops.push({ c, id }); snap.delete(id); } });
  });
  if (!ops.length) return;
  saveBase();
  try {
    for (let k = 0; k < ops.length; k += 400) {
      const b = fs.batch();
      ops.slice(k, k + 400).forEach(o => {
        const r = colRef(SYNC.hid, o.c).doc(o.id);
        if (o.data) b.set(r, o.data); else b.delete(r);
      });
      await b.commit();
    }
    if (SYNC.err) { SYNC.err = ''; setStatus(); }
  } catch (e) {
    // si ritenta al prossimo salvataggio: le modifiche tornano "da inviare", le cancellazioni restano segnate
    ops.forEach(o => { if (SYNC.snap[o.c]) { if (o.data) SYNC.snap[o.c].delete(o.id); else SYNC.snap[o.c].set(o.id, 'x'); } });
    saveBase();
    SYNC.err = errMsg(e); setStatus();
  }
}

/* ---------- foto grandi ---------- */
const upKey = () => 'pantry.photosUp.' + SYNC.hid;
const upSet = () => { try { return new Set(JSON.parse(localStorage.getItem(upKey()) || '[]')); } catch (e) { return new Set(); } };
const upMark = pid => { try { const s = upSet(); s.add(pid); localStorage.setItem(upKey(), JSON.stringify([...s])); } catch (e) { /* non segnata */ } };
const upUnmark = pid => { try { const s = upSet(); s.delete(pid); localStorage.setItem(upKey(), JSON.stringify([...s])); } catch (e) { /* ignora */ } };
async function photoRemoteUp(pid, data, thumb) {
  if (!SYNC.live || !SYNC.hid) { if (SYNC.hid) upUnmark(pid); return false; } // da ricaricare appena possibile
  try { await colRef(SYNC.hid, 'photos').doc(pid).set({ d: data, t: thumb || '' }); upMark(pid); return true; } catch (e) { upUnmark(pid); return false; }
}
/* Foto grandi presenti su questo dispositivo ma non ancora online (scattate prima della sincronizzazione, offline o appena cambiate). */
async function uploadMissingPhotos() {
  const done = upSet();
  for (const p of db.products) {
    const keys = [[p.id, p.thumb]].concat((p.prev || []).map(h => [p.id + '_' + h.id, h.thumb]));
    for (const [key, th] of keys) {
      if (!th || done.has(key)) continue;
      try { const f = await photoGet(key, th); if (f) await photoRemoteUp(key, f, th); } catch (e) { /* si riprova al prossimo avvio */ }
    }
  }
}
async function photoRemoteGet(pid, thumb) {
  if (!SYNC.live || !SYNC.hid) return '';
  try {
    const s = await colRef(SYNC.hid, 'photos').doc(pid).get();
    if (!s.exists) return '';
    const o = s.data();
    return (!thumb || !o.t || o.t === thumb) ? o.d : ''; // foto di un'altra versione: ignorata
  } catch (e) { return ''; }
}
function photoRemoteDel(pid) {
  if (!SYNC.live || !SYNC.hid) return;
  colRef(SYNC.hid, 'photos').doc(pid).delete().catch(() => { /* nessuna foto */ });
}

/* ---------- interfaccia ---------- */
function softRender() {
  const a = document.activeElement;
  const busy = !$('#sheet').classList.contains('hidden') || stream || (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && $('#view').contains(a));
  if (busy) { dirtyView = true; return; }
  render();
}
function setStatus() {
  const el = $('#syncst'); if (!el) return;
  el.textContent = SYNC.err ? '⚠️' : (SYNC.live ? '☁️' : (SYNC.hid ? '⏳' : ''));
  el.title = SYNC.err || (SYNC.live ? 'Sincronizzato' : (SYNC.hid ? 'In attesa del server…' : ''));
}
function refreshSheet() {
  if (!$('#sheet').classList.contains('hidden') && $('#sheet-body [data-sync]')) settingsSheet();
}
function syncSection() {
  let h = '<h3>Account e sincronizzazione</h3><div data-sync>';
  const err = SYNC.err ? `<p class="muted" style="color:var(--exp)">${esc(SYNC.err)}</p>` : '';
  if (!SYNC.cfg) {
    h += `<p class="muted">Per condividere la dispensa tra più dispositivi e persone incolla la configurazione Firebase del progetto (una volta per dispositivo).</p>
      <form data-form="fbcfg"><textarea name="cfg" rows="5" placeholder="const firebaseConfig = { apiKey: &quot;…&quot;, … };"></textarea><button class="btn wide">Salva configurazione</button></form>${err}`;
  } else if (!SYNC.user) {
    h += `<form data-form="signin"><label>Email<input name="email" type="email" autocomplete="username" required></label>
      <label>Password<input name="pw" type="password" minlength="6" autocomplete="current-password" required></label>
      <div class="row-btns"><button type="button" class="btn primary" data-act="signIn">Accedi</button><button type="button" class="btn" data-act="signUp">Crea account</button></div></form>${err}`;
  } else if (!SYNC.hid) {
    h += `<p>Accesso come <b>${esc(SYNC.user.email)}</b>. Non sei ancora collegato a una dispensa condivisa.</p>
      <button class="btn primary wide" data-act="hhCreate">Crea una dispensa condivisa</button>
      <form data-form="hhJoin" class="inline" style="margin-top:12px"><input name="code" placeholder="Codice invito ricevuto" autocomplete="off"><button class="btn">Unisciti</button></form>
      <button class="btn wide" data-act="signOut">Esci dall'account</button>${err}`;
  } else {
    h += `<p>Accesso come <b>${esc(SYNC.user.email)}</b> · ${SYNC.live ? '☁️ sincronizzato' : 'connessione in corso…'}</p>
      <label>Codice invito (da dare a chi vuole unirsi)<input readonly value="${esc(SYNC.hid)}" onclick="this.select()"></label>
      <div class="row-btns"><button class="btn" data-act="copyCode">Copia codice</button><button class="btn" data-act="resync">Risincronizza</button></div>
      <div class="row-btns"><button class="btn danger" data-act="hhLeave">Lascia dispensa</button><button class="btn" data-act="signOut">Esci</button></div>${err}`;
  }
  return h + '</div>';
}

async function doAuth(mode, email, pw) {
  try {
    SYNC.err = '';
    if (mode === 'up') await au.createUserWithEmailAndPassword(email, pw);
    else await au.signInWithEmailAndPassword(email, pw);
  } catch (e) { fail(e); }
}
async function setUserHid(hid) { await fs.collection('users').doc(SYNC.user.uid).set({ hid }); }

Object.assign(actions, {
  signIn() { const fd = new FormData($('#sheet-body form[data-form=signin]')); doAuth('in', (fd.get('email') || '').trim(), fd.get('pw') || ''); },
  signUp() { const fd = new FormData($('#sheet-body form[data-form=signin]')); doAuth('up', (fd.get('email') || '').trim(), fd.get('pw') || ''); },
  async signOut() { try { await au.signOut(); } catch (e) { fail(e); } },
  async hhCreate() {
    try {
      const ref = fs.collection('households').doc();
      await ref.set({ members: [SYNC.user.uid], name: 'Dispensa', created: Date.now() });
      await setUserHid(ref.id);
      SYNC.hid = ref.id; startSync(ref.id); refreshSheet(); toast('Dispensa condivisa creata');
    } catch (e) { fail(e); }
  },
  async hhLeave() {
    if (!confirm('Lasciare la dispensa condivisa? I dati restano su questo telefono ma non si sincronizzano più.')) return;
    try {
      await hhRef(SYNC.hid).update({ members: firebase.firestore.FieldValue.arrayRemove(SYNC.user.uid) });
      await setUserHid(null);
      stopSync(); SYNC.hid = null; setStatus(); refreshSheet();
    } catch (e) { fail(e); }
  },
  copyCode() {
    const ok = () => toast('Codice copiato');
    if (navigator.clipboard) navigator.clipboard.writeText(SYNC.hid).then(ok).catch(() => toast('Copia a mano il codice'));
    else toast('Copia a mano il codice');
  },
  resync() { if (!SYNC.hid) return; SYNC.err = ''; startSync(SYNC.hid); toast('Risincronizzazione…'); }
});
Object.assign(forms, {
  signin(f, fd) { doAuth('in', (fd.get('email') || '').trim(), fd.get('pw') || ''); },
  async hhJoin(f, fd) {
    const code = (fd.get('code') || '').trim(); if (!code) return;
    try {
      const ref = hhRef(code), s = await ref.get();
      if (!s.exists) return toast('Codice non valido');
      const empty = !db.products.length && !db.items.length && !db.shopping.length;
      if (!empty && !confirm('I dati di questo telefono verranno uniti a quelli della dispensa condivisa. Continuare?')) return;
      await ref.update({ members: firebase.firestore.FieldValue.arrayUnion(SYNC.user.uid) });
      await setUserHid(code);
      prepareJoin(); SYNC.mergeLocal = !empty; SYNC.hid = code; startSync(code); refreshSheet(); toast('Collegato alla dispensa condivisa');
    } catch (e) { fail(e); }
  },
  fbcfg(f, fd) {
    const o = {};
    for (const m of String(fd.get('cfg') || '').matchAll(/["']?(\w+)["']?\s*:\s*["']([^"']*)["']/g)) o[m[1]] = m[2];
    if (!o.apiKey || !o.projectId || !o.appId) return toast('Configurazione non valida: servono apiKey, projectId e appId');
    localStorage.setItem('pantry.fbcfg', JSON.stringify(o));
    toast('Configurazione salvata'); setTimeout(() => location.reload(), 700);
  }
});

window.addEventListener('online', () => { if (SYNC.hid && !SYNC.live) { clearTimeout(SYNC.retry); initialSync(SYNC.hid, SYNC.gen); } });
initSync();
