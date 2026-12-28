'use strict';
/* Dispensa — PWA per la gestione della dispensa. Dati salvati sul telefono (localStorage). */

const KEY = 'pantry.v1';
const UNITS = ['pz', 'conf', 'g', 'kg', 'ml', 'l'];
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

/* ---------- dati ---------- */
function defaults() {
  return {
    pantries: [{ id: 'p1', name: 'Dispensa' }, { id: 'p2', name: 'Frigo' }, { id: 'p3', name: 'Freezer' }],
    products: [], // {id,name,barcode,category,unit,shelfDays,minStock}
    items: [],    // {id,productId,pantryId,qty,expiry}
    shopping: [], // {id,name,qty,done,productId}
    cats: [],     // {id,name,e,h} stile personalizzato di una categoria (emoji e tinta)
    settings: { warnDays: 3, notify: false, lastNotify: '', lastPantry: 'p1' }
  };
}
let db = load();
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && d.pantries) return Object.assign(defaults(), d, { settings: Object.assign(defaults().settings, d.settings) });
  } catch (e) { /* dati assenti o corrotti */ }
  return defaults();
}
function saveLocal() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { toast('Impossibile salvare i dati'); } }
function save() { saveLocal(); if (typeof syncSchedule === 'function') syncSchedule(); }

/* ---------- date e helper ---------- */
const pad = n => String(n).padStart(2, '0');
const dstr = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const todayStr = () => dstr(new Date());
const addDaysFrom = (s, n) => { const d = new Date((s || todayStr()) + 'T00:00:00'); d.setDate(d.getDate() + n); return dstr(d); };
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5);
const money = n => (n || n === 0) && n !== '' ? '€ ' + (+n).toFixed(2).replace('.', ',') : '';
/* Durate tipiche (giorni) per parole chiave: sono stime, usate solo se il prodotto non ha una durata nel catalogo. */
const SHELF = [
  [/surgelat|gelato/, 180], [/latte.*fresco|panna fresca/, 6], [/latte|panna/, 90], [/yogurt/, 25], [/uov[ao]/, 28],
  [/mozzarella/, 10], [/stracchino|ricotta|burrata|mascarpone/, 7], [/parmigiano|grana|pecorino/, 180], [/formagg/, 30], [/burro/, 60],
  [/prosciutto|salame|mortadella|affettat|bresaola/, 20], [/carne|pollo|bistecca|macinato|salsiccia|hamburger/, 3],
  [/pesce|salmone|gamber|orata|branzino|calamar/, 2], [/insalata|rucola|spinaci/, 5],
  [/frutta|mel[ae]\b|per[ae]\b|banan|aranc|limon|uva|fragol|pesch/, 7], [/verdur|pomodor|zucchin|carot|peperon|melanzan|patat/, 7],
  [/pane|panino|focaccia/, 4], [/biscott|cracker|fette biscottate|cereali|grissini/, 270], [/merendin|snack|cioccolat|wafer/, 180],
  [/pasta|spaghetti|penne|fusilli|rigatoni|riso|farina|zucchero|\bsale\b|lenticchie|ceci|fagioli/, 730],
  [/passata|pelati|polpa|tonno|scatol|conserva|sugo/, 730], [/olio/, 540], [/aceto/, 1095], [/caff[eè]/, 365],
  [/tisana|infuso|camomilla|th[eè]\b/, 540], [/succo|bibita|acqua|aranciata|cola/, 270], [/birra/, 270]
];
function estimateShelf(name, category) {
  const t = (String(name || '') + ' ' + String(category || '')).toLowerCase();
  const r = SHELF.find(x => x[0].test(t)); return r ? r[1] : 0;
}
/* Scadenza = data di acquisto + durata del prodotto (dal catalogo, altrimenti stima per tipo di prodotto). */
function calcExpiry(p, name, category, bought) {
  const n = (p && p.shelfDays) || estimateShelf(name, category);
  return n ? addDaysFrom(bought || todayStr(), n) : '';
}
const addDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return dstr(d); };
const daysTo = s => s ? Math.round((new Date(s + 'T00:00:00') - new Date(todayStr() + 'T00:00:00')) / 864e5) : null;
const fmtDate = s => s ? s.split('-').reverse().join('/') : '';
const fmtQty = n => String(Number((+n).toFixed(2)));
const pName = id => (db.pantries.find(p => p.id === id) || {}).name || '?';
const prod = id => db.products.find(p => p.id === id);
const shopProd = s => prod(s.productId) || db.products.find(p => p.name.toLowerCase() === s.name.toLowerCase());
const LOOKS = [
  [/surgelat|freezer|gelato/, '🧊', 210], [/birra|\blager\b|\bipa\b/, '🍺', 42], [/\bauto\b|automobil|autovettur|ricambi auto/, '🚘', 215], [/motorin|scooter|\bmoto\b|motociclett|ciclomotor/, '🛵', 22],
  [/farmac|medicin|parafarmac|cerott/, '⚕️', 145], [/\bape\b|\bapi\b|apicolt|\bmiele\b/, '🐝', 48],
  [/dolc|biscott|cioccolat|merendin|torta|snack|caramell|nutella|marmellata/, '🍪', 25], [/latte|yogurt|panna|kefir/, '🥛', 200],
  [/formagg|mozzarella|ricotta|parmigiano|grana|pecorino|burro|latticin/, '🧀', 45], [/pasta|spaghetti|penne|riso|farina|cereali|couscous|polenta/, '🍝', 35],
  [/pane|panino|focaccia|grissini|cracker|piadina|fette/, '🍞', 30], [/salum|prosciutto|salame|mortadella|bresaola|affettat/, '🥓', 350],
  [/carne|pollo|manzo|maiale|salsiccia|bistecca|macinato|hamburger/, '🥩', 5], [/pesce|salmone|tonno|gamber|merluzzo|orata|branzino|calamar/, '🐟', 195],
  [/uov/, '🥚', 40], [/frutta|mela|mele|pera|pere|banan|aranc|limon|fragol|\buva\b|pesch/, '🍎', 8],
  [/verdur|insalata|pomodor|zucchin|carot|spinaci|patat|cipoll|peperon|melanzan|legum|fagioli|ceci|lenticch/, '🥦', 130],
  [/acqua|succo|bibita|cola|aranciata|bevand|\bt[eè]\b|tisana/, '🥤', 185], [/caff/, '☕', 22],
  [/olio|aceto|\bsale\b|spezie|salsa|sugo|passata|pelati|condiment|maionese|ketchup/, '🫒', 85],
  [/detersiv|sapone|igiene|shampoo|carta|pulizia|dentifric/, '🧴', 265], [/fertilizz|pianta|giardin/, '🌱', 110], [/animal|\bcane\b|gatto|crocchett/, '🐾', 280]
];
const catId = n => 'c_' + (String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x');
const WINE_STRONG = /vino|\bvini\b|\bdoc\b|docg|\bigt\b|\bigp\b|spumante|prosecco|champagne|franciacorta|lambrusco|bollicin|chianti|barolo|brunello|montepulciano|morellino|amarone|valpolicella|bardolino|sagrantino|vitigno|cantina/;
/* Vini e liquori: il bicchiere cambia colore in base al tipo (rosso, rosato, bianco, bollicine, liquore). */
function wineLook(p) {
  if (!p) return null;
  const t = ((p.category || '') + ' ' + (p.name || '') + ' ' + (p.grape || '')).toLowerCase();
  if (/liquor|\bamaro\b|grappa|whisk|vodka|\bgin\b|\brum\b|cognac|brandy|limoncello|sambuca|digestiv|distillat/.test(t)) return { e: 'liquore', h: 25 };
  if (!(p.grape || WINE_STRONG.test(t))) return null;
  if (/spumante|prosecco|bollicin|champagne|franciacorta|\bbrut\b|metodo classico|lambrusco|frizzante|\bcava\b|\bglera\b/.test(t)) return { e: 'bollicine', h: 45 };
  if (/rosat|ros[eé]\b|cerasuolo|chiaretto/.test(t)) return { e: 'vino-rosato', h: 325 };
  if (/bianc|pecorino|trebbiano|vermentino|chardonnay|sauvignon|falanghina|fiano|\bgreco\b|verdicchio|pinot grigio|gewurz|riesling|moscato|passerina|soave|orvieto|vernaccia|malvasia|ribolla|friulano|garganega/.test(t)) return { e: 'vino-bianco', h: 62 };
  return { e: 'vino-rosso', h: 350 };
}
const GLASS = { 'vino-rosso': ['#a4183a', 'Vino rosso'], 'vino-rosato': ['#f58aa8', 'Vino rosato'], 'vino-bianco': ['#f1dc7a', 'Vino bianco'], 'bollicine': ['#f5cf5d', 'Bollicine'], 'liquore': ['#c9741b', 'Liquori'] };
function glassSvg(k) {
  const c = GLASS[k][0], st = '#6b5646';
  const foot = `<rect x="11.4" y="13" width="1.2" height="6.4" fill="${st}"/><ellipse cx="12" cy="20.4" rx="4.2" ry="1.1" fill="${st}"/>`;
  let b;
  if (k === 'liquore') b = `<path d="M5.5 4.5h13l-1.4 14.7c-.1.9-.8 1.5-1.7 1.5H8.6c-.9 0-1.6-.6-1.7-1.5z" fill="#fff" fill-opacity=".55" stroke="${st}" stroke-width="1.1"/><path d="M6.5 10h11l-.9 9.1c-.1.7-.6 1.1-1.3 1.1H8.7c-.7 0-1.2-.4-1.3-1.1z" fill="${c}"/><rect x="9" y="11.5" width="3.6" height="3.6" rx=".6" fill="#fff" fill-opacity=".65" transform="rotate(-10 11 13)"/>`;
  else if (k === 'bollicine') b = `<path d="M9 2.2h6l-.5 9.2c-.1 1.4-1.1 2.3-2.5 2.3s-2.4-.9-2.5-2.3z" fill="#fff" fill-opacity=".55" stroke="${st}" stroke-width="1.1"/><path d="M9.3 5.5h5.4l-.3 5.9c-.1 1.2-.9 2-2.4 2s-2.3-.8-2.4-2z" fill="${c}"/><circle cx="11" cy="9" r=".6" fill="#fff"/><circle cx="13" cy="11" r=".5" fill="#fff"/><circle cx="12.2" cy="7.2" r=".45" fill="#fff"/><circle cx="13.4" cy="8.4" r=".35" fill="#fff"/>${foot}`;
  else b = `<path d="M6.5 2.5h11c.1 5.2-1.6 8.6-5.5 8.6S6.4 7.7 6.5 2.5z" fill="#fff" fill-opacity=".55" stroke="${st}" stroke-width="1.1"/><path d="M6.9 6.2h10.2c-.4 3.2-2 4.9-5.1 4.9s-4.7-1.7-5.1-4.9z" fill="${c}"/><path d="M8.6 3.8c-.1 1.4.2 2.4.7 3" stroke="#fff" stroke-opacity=".8" stroke-width=".9" fill="none" stroke-linecap="round"/><rect x="11.4" y="11" width="1.2" height="8.4" fill="${st}"/><ellipse cx="12" cy="20.4" rx="4.2" ry="1.1" fill="${st}"/>`;
  return `<svg class="glass" viewBox="0 0 24 24" role="img" aria-label="${GLASS[k][1]}">${b}</svg>`;
}
const emoHtml = e => GLASS[e] ? glassSvg(e) : esc(e);
const emoName = e => GLASS[e] ? GLASS[e][1] : e;
function autoLook(p) {
  const w = wineLook(p); if (w) return w;
  const t = p ? ((p.category || '') + ' ' + (p.name || '')).toLowerCase() : '';
  const r = LOOKS.find(x => x[0].test(t));
  return { e: r ? r[1] : '📦', h: r ? r[2] : 150 };
}
/* Icona e tinta di un prodotto: prima lo stile scelto per la sua categoria, altrimenti quello automatico. */
function catLook(p) {
  const l = autoLook(p), cs = p && p.category ? (db.cats || []).find(c => c.id === catId(p.category)) : null;
  if (cs) { if (cs.e) l.e = cs.e; if (cs.h !== '' && cs.h != null) l.h = cs.h; }
  return l;
}
const rowH = p => `style="--h:${catLook(p).h}"`;
const PEMO = [[/carrello.*bar|bar.*carrello/, '🍸'], [/mobile.*bar|\bbar\b|bottigliera/, '🍾'], [/ghiacciaia/, '🧊'], [/freezer|congelator/, '🥶'], [/frigo/, '❄️'], [/cantina/, '🍷'],
  [/garage|box auto/, '🚗'], [/credenza/, '🗄️'], [/cassettiera|cassetti/, '🗃️'], [/lavello|lavandino|acquaio/, '🚰'], [/lavanderia|lavatrice/, '🧺'], [/cucina/, '🍳'], [/\bletto\b|camera/, '🛏️'],
  [/dispensa/, '🥫'], [/bagno/, '🛁'], [/giardin|ripostiglio/, '🧰']];
const PANTRY_PICK = [['🚗', 'Garage'], ['🍸', 'Carrello bar'], ['🍾', 'Mobile bar'], ['🧊', 'Antica ghiacciaia'], ['🗄️', 'Credenza'], ['🗃️', 'Cassettiera'], ['🚰', 'Lavello'], ['🧺', 'Lavanderia'], ['🍳', 'Cucina'], ['🛏️', 'Letto'],
  ['🥫', 'Dispensa'], ['❄️', 'Frigo'], ['🥶', 'Freezer'], ['🍷', 'Cantina'], ['🛁', 'Bagno'], ['🧰', 'Ripostiglio'], ['🏠', 'Casa']];
const pantryLook = p => ({ e: (p && p.e) || pantryEmoji(p ? p.name : ''), h: p && p.h !== undefined && p.h !== '' && p.h !== null ? p.h : null });
const pStyle = p => { const l = pantryLook(p); return l.h === null ? '' : ` style="--h:${l.h}"`; };
const pLabel = id => { const p = db.pantries.find(x => x.id === id); return p ? pantryLook(p).e + ' ' + p.name : '?'; };
const pantryEmoji = n => { const r = PEMO.find(x => x[0].test(String(n).toLowerCase())); return r ? r[1] : '🏠'; };
const thumb = (p, cls = '') => p && p.thumb ? `<img class="th ${cls}" alt="" data-act="zoom" data-pid="${p.id}" src="${esc(p.thumb)}">` : `<span class="th ph ${cls}" style="--h:${catLook(p).h}">${emoHtml(catLook(p).e)}</span>`;
/* Piccola esplosione di emoji per festeggiare. */
function pop(e = '⭐', n = 7) {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('span'); s.className = 'pop'; s.textContent = e;
    s.style.left = (20 + Math.random() * 60) + '%'; s.style.animationDelay = (i * 60) + 'ms'; s.style.setProperty('--dx', (Math.random() * 120 - 60) + 'px');
    document.body.appendChild(s); setTimeout(() => s.remove(), 1700);
  }
}

/* ---------- gioco anti-spreco ---------- */
const LEVELS = [[0, 'Apprendista dispensiere', '🥄'], [100, 'Cuoco di casa', '🍳'], [300, 'Chef anti-spreco', '👨‍🍳'], [700, 'Maestro della dispensa', '🏅'], [1500, 'Leggenda anti-spreco', '👑']];
const BADGES = {
  first: ['🌱', 'Primo salvataggio', 'Consuma un prodotto prima della scadenza'],
  last: ['🦸', 'All\'ultimo minuto', 'Consuma un prodotto che scade oggi o domani'],
  t10: ['🍽️', 'Dieci in tempo', 'Consuma 10 prodotti prima della scadenza'],
  t50: ['🏆', 'Cinquanta in tempo', 'Consuma 50 prodotti prima della scadenza'],
  s3: ['🔥', 'Tre giorni di fila', 'Tre giorni senza prodotti scaduti'],
  s7: ['⚡', 'Una settimana pulita', 'Sette giorni senza prodotti scaduti'],
  s30: ['🌟', 'Un mese perfetto', 'Trenta giorni senza prodotti scaduti'],
  clean: ['🧹', 'Dispensa in ordine', 'Almeno 10 prodotti con scadenza e nessuno scaduto']
};
function G() { if (!db.game) db.game = { points: 0, streak: 0, best: 0, day: '', onTime: 0, wasted: 0, badges: {} }; return db.game; }
const levelIdx = pts => LEVELS.reduce((a, l, i) => pts >= l[0] ? i : a, 0);
function award(g, k) { if (g.badges[k]) return ''; g.badges[k] = todayStr(); return ` · Medaglia: ${BADGES[k][0]} ${BADGES[k][1]}`; }
/* Va chiamata PRIMA di scalare la quantità: assegna i punti per un prodotto consumato e restituisce il messaggio. */
function gameConsume(it) {
  const g = G(), d = it.expiry ? daysTo(it.expiry) : null, before = levelIdx(g.points);
  if (d !== null && d < 0) { g.wasted++; return 'Era scaduto: niente punti, capita! Il prossimo lo salvi.'; }
  let pts = d === null ? 3 : 10, extra = '';
  g.onTime++;
  if (d !== null && d <= 1) { pts += 20; extra += ' · Salvato all\'ultimo! 🦸'; extra += award(g, 'last'); }
  g.points += pts;
  extra += award(g, 'first');
  if (g.onTime >= 10) extra += award(g, 't10');
  if (g.onTime >= 50) extra += award(g, 't50');
  const after = levelIdx(g.points);
  if (after > before) extra += ` · Nuovo livello: ${LEVELS[after][2]} ${LEVELS[after][1]}!`;
  pop(extra ? '🎉' : '⭐', extra ? 12 : 5);
  return `+${pts} punti ⭐${extra}`;
}
/* Una volta al giorno: aggiorna la serie di giorni senza prodotti scaduti. */
function gameTick() {
  const g = G(), t = todayStr(); if (g.day === t) return;
  const gap = g.day ? Math.max(1, daysBetween(g.day, t)) : 1;
  const expired = db.items.some(i => i.expiry && daysTo(i.expiry) < 0);
  let msg = '';
  if (db.items.length && !expired) {
    const add = Math.min(gap, 7); g.streak += add; g.points += 5 * add;
    if (g.streak >= 3) msg += award(g, 's3'); if (g.streak >= 7) msg += award(g, 's7'); if (g.streak >= 30) msg += award(g, 's30');
    if (db.items.filter(i => i.expiry).length >= 10) msg += award(g, 'clean');
  } else if (expired) g.streak = 0;
  g.best = Math.max(g.best, g.streak); g.day = t; saveLocal();
  if (msg) { toast('🎉' + msg.replace(/^ · /, ' ')); pop('🎉', 10); }
}
function gameStrip() {
  const g = G(), l = LEVELS[levelIdx(g.points)];
  return `<button class="strip" data-act="trophy"><span>🔥 ${g.streak} ${g.streak === 1 ? 'giorno' : 'giorni'}</span><span>⭐ ${g.points}</span><span>${l[2]} ${esc(l[1])}</span></button>`;
}
function trophySheet() {
  const g = G(), i = levelIdx(g.points), l = LEVELS[i], nx = LEVELS[i + 1];
  const pct = nx ? Math.round((g.points - l[0]) * 100 / (nx[0] - l[0])) : 100;
  openSheet(`<h2>🏆 I tuoi traguardi</h2>
    <div class="gcard"><div class="gem">${l[2]}</div><b>${esc(l[1])}</b><small>${g.points} punti${nx ? ` · ne mancano ${nx[0] - g.points} per «${esc(nx[1])}»` : ' · livello massimo!'}</small>
    <div class="gbar"><i style="width:${pct}%"></i></div></div>
    <div class="sum"><div><b>🔥 ${g.streak}</b><small>giorni di fila</small></div><div><b>✅ ${g.onTime}</b><small>in tempo</small></div><div><b>🗑️ ${g.wasted}</b><small>scaduti</small></div></div>
    <p class="muted">Record: ${g.best} giorni senza scaduti.</p>
    <h3>Medaglie</h3>
    <div class="medals">${Object.entries(BADGES).map(([k, b]) => `<div class="medal ${g.badges[k] ? 'on' : ''}"><span>${b[0]}</span><b>${esc(b[1])}</b><small>${esc(b[2])}</small></div>`).join('')}</div>
    <h3>Come si guadagnano i punti</h3>
    <p class="muted">+10 se consumi un prodotto prima della scadenza (+3 se non ha scadenza), +20 se lo salvi quando scade oggi o domani, +5 per ogni giorno senza prodotti scaduti. Il punteggio resta su questo dispositivo.</p>`);
}
const stockOf = pid => db.items.filter(i => i.productId === pid).reduce((a, i) => a + i.qty, 0);
const sentence = s => { s = s.toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };

function expTag(expiry) {
  const d = daysTo(expiry);
  if (d == null) return '';
  let t, c;
  if (d < 0) { t = `scaduto da ${-d} g`; c = 'exp'; }
  else if (d === 0) { t = 'scade oggi'; c = 'exp'; }
  else if (d <= db.settings.warnDays) { t = `tra ${d} g`; c = 'soon'; }
  else { t = fmtDate(expiry); c = 'ok'; }
  return `<span class="tag ${c}">${t}</span>`;
}
function counts() {
  let exp = 0, soon = 0;
  for (const i of db.items) {
    const d = daysTo(i.expiry);
    if (d == null) continue;
    if (d < 0) exp++; else if (d <= db.settings.warnDays) soon++;
  }
  return { exp, soon };
}

/* ---------- operazioni sulle scorte ---------- */
const lvl = i => i.level || 100;
function addStockItem(productId, pantryId, qty, expiry, bought, level) {
  expiry = expiry || ''; level = level && level < 100 ? level : 100;
  const ex = db.items.find(i => i.productId === productId && i.pantryId === pantryId && (i.expiry || '') === expiry && lvl(i) === level);
  if (ex) { ex.qty += qty; ex.ts = Date.now(); if (bought && !ex.bought) ex.bought = bought; }
  else { const it = { id: uid(), productId, pantryId, qty, expiry, ts: Date.now() }; if (bought) it.bought = bought; if (level < 100) it.level = level; db.items.push(it); }
}
/* Ricorda sul prodotto l'ultimo acquisto (data, e se noti prezzo e negozio). */
function noteBuy(p, bought, price, shop) {
  if (!bought || (p.lastBuy && bought < p.lastBuy)) return;
  p.lastBuy = bought;
  if (price !== undefined && price !== '' && !isNaN(+price)) p.lastPrice = +(+price).toFixed(2);
  if (shop) p.lastShop = shop;
}
function takeStock(item, qty) {
  item.qty = Math.max(0, +(item.qty - qty).toFixed(4));
  if (item.qty <= 0) db.items = db.items.filter(i => i.id !== item.id);
  return item.qty <= 0;
}
function addShop(name, qty, productId) {
  const ex = db.shopping.find(s => !s.done && ((productId && s.productId === productId) || s.name.toLowerCase() === name.toLowerCase()));
  if (ex) ex.qty += qty; else db.shopping.push({ id: uid(), name, qty, done: false, productId: productId || '' });
}
/* Dopo una modifica al prodotto, la lista spesa si allinea: collega le voci e ne aggiorna il nome. */
function syncShopping(p, oldName) {
  db.shopping.forEach(s => {
    if (s.productId === p.id || (!s.productId && s.name.toLowerCase() === String(oldName).toLowerCase())) { s.productId = p.id; s.name = p.name; }
  });
}
/* ---------- riconoscimento prodotti (scontrino) ---------- */
const STOPW = new Set(['di', 'del', 'della', 'dei', 'delle', 'da', 'al', 'alla', 'con', 'in', 'il', 'lo', 'la', 'le', 'gli', 'un', 'una', 'per']);
function nameTokens(x) {
  return String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\d+[.,]?\d*\s?(kg|gr|g|lt|l|ml|cl|pz|pezzi)\b/g, ' ').replace(/\d+/g, ' ').replace(/[^a-z\s]/g, ' ')
    .split(/\s+/).filter(t => t.length >= 2 && !STOPW.has(t));
}
const nameKey = x => nameTokens(x).join(' ');
function tokMatch(a, b) { return a === b || (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))); }
/* Cerca nel catalogo il prodotto che corrisponde al nome letto: 'known' (nome uguale o già associato), 'likely' (molto simile) oppure nessuno; in più l'elenco ordinato per somiglianza. */
function matchProduct(name) {
  const key = nameKey(name), A = key ? key.split(' ') : [];
  const known = db.products.find(p => key && (nameKey(p.name) === key || (p.aliases || []).includes(key)));
  const ranked = db.products.map(p => {
    const B = nameTokens(p.name), m = A.filter(t => B.some(u => tokMatch(t, u))).length;
    return { p, m, score: A.length && B.length ? m / Math.min(A.length, B.length) : 0 };
  }).sort((x, y) => y.score - x.score || y.m - x.m || x.p.name.localeCompare(y.p.name));
  let sel = null, kind = '';
  if (known) { sel = known; kind = 'known'; }
  else if (ranked[0] && ranked[0].score >= 0.67 && ranked[0].m >= 1 && !(ranked[1] && ranked[1].score === ranked[0].score && ranked[1].m === ranked[0].m)) { sel = ranked[0].p; kind = 'likely'; }
  return { sel, kind, ranked: ranked.filter(r => r.score > 0).slice(0, 5).map(r => r.p) };
}
function learnAlias(p, name) {
  const k = nameKey(name);
  if (!k || k === nameKey(p.name)) return;
  p.aliases = p.aliases || [];
  if (!p.aliases.includes(k)) { p.aliases.push(k); if (p.aliases.length > 10) p.aliases.shift(); }
}
function ensureProduct({ name, barcode, category, unit }) {
  let p = db.products.find(x => (barcode && x.barcode === barcode) || x.name.toLowerCase() === name.toLowerCase());
  if (!p) {
    p = { id: uid(), name, barcode: barcode || '', category: category || '', unit: unit || 'pz', shelfDays: 0, minStock: 0, ts: Date.now() };
    db.products.push(p);
  }
  return p;
}

/* ---------- interfaccia ---------- */
const ui = { fopen: false, cfopen: false, cat: '', ccat: '', sort: 'exp', csort: 'name', rimg: '', rstat: '', tab: 'home', pantry: 'all', q: '', cq: '', mq: '', addMode: 'scan', rtext: '' };
let dirtyView = false; // modifiche arrivate dal server mentre l'utente stava scrivendo
const TITLES = { home: '🏺 La mia dispensa', inv: '🥫 Dispense', add: '➕ Aggiungi', exp: '⏰ Scadenze', cat: '📦 Catalogo', shop: '🛒 Lista spesa' };

function toast(msg, label, fn) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${label ? '<button id="toast-act">' + esc(label) + '</button>' : ''}`;
  t.classList.remove('hidden');
  if (label) $('#toast-act').onclick = () => { t.classList.add('hidden'); fn(); };
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), label ? 6000 : 2600);
}
function openSheet(html) { if (ui.tab === 'home' && !sheetHPushed) { try { history.pushState({ s: 'sheetH' }, ''); sheetHPushed = true; } catch (e) { /* ok */ } } $('#sheet-body').innerHTML = '<button type="button" class="sheetx" data-act="close" aria-label="Chiudi">✕</button>' + html; $('#sheet').classList.remove('hidden'); scanPaused = true; }
/* Cronologia: [base] = Home; entrando in una sezione si aggiunge una voce, così il tasto indietro del telefono torna alla Home e, dalla Home, esce dall'app. */
let sheetHPushed = false, ignorePop = false;
function hideSheet() { $('#sheet').classList.add('hidden'); scanPaused = false; if (dirtyView) render(); }
function closeSheet() {
  hideSheet();
  if (sheetHPushed) { sheetHPushed = false; ignorePop = true; try { history.back(); } catch (e) { ignorePop = false; } }
}
function navHome() {
  if (ui.tab === 'home') return;
  if (history.state && history.state.s === 'sec') history.back(); else { ui.tab = 'home'; render(); window.scrollTo(0, 0); }
}
function closeTopLayer() {
  const z = $('#zoom'); if (z) { z.remove(); return true; }
  const sh = $('#shot'); if (sh) { const c = sh.querySelector('[data-x=cancel]'); if (c) c.click(); else sh.remove(); return true; }
  if (!$('#sheet').classList.contains('hidden')) { hideSheet(); return true; }
  return false;
}
window.addEventListener('popstate', () => {
  if (ignorePop) { ignorePop = false; return; }
  const atHome = ui.tab === 'home';
  if (closeTopLayer()) { if (atHome) sheetHPushed = false; else history.pushState({ s: 'sec' }, ''); return; }
  if (!atHome) { ui.tab = 'home'; render(); window.scrollTo(0, 0); return; }
  history.back(); // voce superflua della cronologia: si salta
});
try { history.replaceState({ s: 'base' }, ''); } catch (e) { /* cronologia non disponibile */ }

const unitSel = (sel, name = 'unit') => `<select name="${name}">${UNITS.map(u => `<option ${u === sel ? 'selected' : ''}>${u}</option>`).join('')}</select>`;
const pantrySel = (sel, name = 'pantry', skip) => `<select name="${name}">${db.pantries.filter(p => p.id !== skip).map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(pantryLook(p).e + ' ' + p.name)}</option>`).join('')}</select>`;

function render() {
  dirtyView = false;
  if (!(ui.tab === 'add' && ui.addMode === 'scan')) stopCamera();
  $('#title').textContent = TITLES[ui.tab];
  document.body.classList.toggle('is-home', ui.tab === 'home');
  const hb = $('#homebtn'); if (hb) hb.classList.toggle('hidden', ui.tab === 'home');
  const hd = document.querySelector('header'); if (hd && hd.offsetHeight) document.documentElement.style.setProperty('--hdr', hd.offsetHeight + 'px');
  $('#view').innerHTML = views[ui.tab]();
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === ui.tab));
  const c = counts(), n = c.exp + c.soon, bd = $('#badge');
  bd.textContent = n; bd.classList.toggle('hidden', !n);
}

const HOME_SVG = `<svg class="homebg" viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="hw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6a4626"/><stop offset="1" stop-color="#2c1a0c"/></linearGradient><linearGradient id="hd" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8a5a2d"/><stop offset="1" stop-color="#b07a42"/></linearGradient><linearGradient id="hdr" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#8a5a2d"/><stop offset="1" stop-color="#b07a42"/></linearGradient><linearGradient id="hi" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b0e06"/><stop offset="1" stop-color="#40250f"/></linearGradient><linearGradient id="hf" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#a8743f"/><stop offset=".5" stop-color="#c58d52"/><stop offset="1" stop-color="#a8743f"/></linearGradient><radialGradient id="hv" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></radialGradient><pattern id="hp" width="26" height="26" patternUnits="userSpaceOnUse"><path d="M13 5l3 8-3 8-3-8z" fill="#fff" fill-opacity=".05"/></pattern></defs><rect width="400" height="800" fill="url(#hw)"/><rect width="400" height="800" fill="url(#hp)"/><rect y="748" width="400" height="52" fill="#24150a"/><path d="M0 748h400" stroke="#6b4423" stroke-width="3"/><rect x="30" y="760" width="340" height="40" fill="#000" fill-opacity=".25"/><rect x="40" y="4" width="320" height="30" rx="4" fill="#7a4c22"/><rect x="40" y="4" width="320" height="6" rx="3" fill="#a8743f"/><rect x="46" y="24" width="10" height="9" fill="#5d3a18"/><rect x="63" y="24" width="10" height="9" fill="#5d3a18"/><rect x="80" y="24" width="10" height="9" fill="#5d3a18"/><rect x="97" y="24" width="10" height="9" fill="#5d3a18"/><rect x="114" y="24" width="10" height="9" fill="#5d3a18"/><rect x="131" y="24" width="10" height="9" fill="#5d3a18"/><rect x="148" y="24" width="10" height="9" fill="#5d3a18"/><rect x="165" y="24" width="10" height="9" fill="#5d3a18"/><rect x="182" y="24" width="10" height="9" fill="#5d3a18"/><rect x="199" y="24" width="10" height="9" fill="#5d3a18"/><rect x="216" y="24" width="10" height="9" fill="#5d3a18"/><rect x="233" y="24" width="10" height="9" fill="#5d3a18"/><rect x="250" y="24" width="10" height="9" fill="#5d3a18"/><rect x="267" y="24" width="10" height="9" fill="#5d3a18"/><rect x="284" y="24" width="10" height="9" fill="#5d3a18"/><rect x="301" y="24" width="10" height="9" fill="#5d3a18"/><rect x="318" y="24" width="10" height="9" fill="#5d3a18"/><rect x="335" y="24" width="10" height="9" fill="#5d3a18"/><rect x="46" y="30" width="308" height="718" rx="8" fill="url(#hf)" stroke="#4a2c12" stroke-width="3"/><rect x="64" y="46" width="272" height="676" fill="url(#hi)"/><path d="M98 46v676" stroke="#000" stroke-opacity=".25"/><path d="M132 46v676" stroke="#000" stroke-opacity=".25"/><path d="M166 46v676" stroke="#000" stroke-opacity=".25"/><path d="M200 46v676" stroke="#000" stroke-opacity=".25"/><path d="M234 46v676" stroke="#000" stroke-opacity=".25"/><path d="M268 46v676" stroke="#000" stroke-opacity=".25"/><path d="M302 46v676" stroke="#000" stroke-opacity=".25"/><rect x="64" y="232" width="272" height="16" fill="#b07a42"/><rect x="64" y="232" width="272" height="4" fill="#d6a468"/><rect x="68" y="248" width="264" height="10" fill="#000" fill-opacity=".35"/><rect x="64" y="428" width="272" height="16" fill="#b07a42"/><rect x="64" y="428" width="272" height="4" fill="#d6a468"/><rect x="68" y="444" width="264" height="10" fill="#000" fill-opacity=".35"/><rect x="64" y="624" width="272" height="16" fill="#b07a42"/><rect x="64" y="624" width="272" height="4" fill="#d6a468"/><rect x="68" y="640" width="264" height="10" fill="#000" fill-opacity=".35"/><rect x="84" y="186" width="34" height="46" rx="5" fill="#b3262d"/><rect x="86" y="180" width="30" height="8" rx="2" fill="#6b4a2a"/><rect x="88" y="192" width="4" height="32" rx="2" fill="#fff" fill-opacity=".22"/><rect x="89" y="204" width="24" height="14" rx="2" fill="#f4e6c3"/><rect x="126" y="174" width="30" height="58" rx="5" fill="#d98c1f"/><rect x="128" y="168" width="26" height="8" rx="2" fill="#6b4a2a"/><rect x="130" y="180" width="4" height="44" rx="2" fill="#fff" fill-opacity=".22"/><rect x="131" y="197" width="20" height="17" rx="2" fill="#f4e6c3"/><rect x="162" y="192" width="36" height="40" rx="5" fill="#5a8f3c"/><rect x="164" y="186" width="32" height="8" rx="2" fill="#6b4a2a"/><rect x="166" y="198" width="4" height="26" rx="2" fill="#fff" fill-opacity=".22"/><rect x="206" y="168" width="28" height="64" rx="5" fill="#c9a35a"/><rect x="208" y="162" width="24" height="8" rx="2" fill="#6b4a2a"/><rect x="210" y="174" width="4" height="50" rx="2" fill="#fff" fill-opacity=".22"/><rect x="211" y="194" width="18" height="19" rx="2" fill="#f4e6c3"/><rect x="242" y="184" width="32" height="48" rx="5" fill="#8a3b6b"/><rect x="244" y="178" width="28" height="8" rx="2" fill="#6b4a2a"/><rect x="246" y="190" width="4" height="34" rx="2" fill="#fff" fill-opacity=".22"/><rect x="282" y="190" width="36" height="42" rx="5" fill="#e0b43c"/><rect x="284" y="184" width="32" height="8" rx="2" fill="#6b4a2a"/><rect x="286" y="196" width="4" height="28" rx="2" fill="#fff" fill-opacity=".22"/><rect x="287" y="207" width="26" height="13" rx="2" fill="#f4e6c3"/><rect x="86" y="379" width="24" height="49" rx="4" fill="#2f5d34"/><rect x="94" y="358" width="8" height="27" rx="2" fill="#2f5d34"/><rect x="93" y="354" width="10" height="6" rx="2" fill="#d9b27a"/><rect x="89" y="393" width="18" height="18" rx="2" fill="#f4e6c3" fill-opacity=".9"/><rect x="89" y="382" width="3" height="35" rx="1.5" fill="#fff" fill-opacity=".2"/><rect x="118" y="372" width="26" height="56" rx="4" fill="#5a3418"/><rect x="127" y="348" width="9" height="30" rx="2" fill="#5a3418"/><rect x="126" y="344" width="11" height="6" rx="2" fill="#d9b27a"/><rect x="121" y="388" width="20" height="20" rx="2" fill="#f4e6c3" fill-opacity=".9"/><rect x="121" y="376" width="3" height="40" rx="1.5" fill="#fff" fill-opacity=".2"/><rect x="152" y="382" width="24" height="46" rx="4" fill="#b9751e"/><rect x="160" y="362" width="8" height="25" rx="2" fill="#b9751e"/><rect x="159" y="358" width="10" height="6" rx="2" fill="#d9b27a"/><rect x="155" y="395" width="18" height="16" rx="2" fill="#f4e6c3" fill-opacity=".9"/><rect x="155" y="385" width="3" height="33" rx="1.5" fill="#fff" fill-opacity=".2"/><rect x="184" y="373" width="22" height="55" rx="4" fill="#2f5d34"/><rect x="191" y="350" width="7" height="30" rx="2" fill="#2f5d34"/><rect x="190" y="346" width="9" height="6" rx="2" fill="#d9b27a"/><rect x="187" y="389" width="16" height="20" rx="2" fill="#f4e6c3" fill-opacity=".9"/><rect x="187" y="377" width="3" height="39" rx="1.5" fill="#fff" fill-opacity=".2"/><rect x="222" y="394" width="26" height="34" rx="3" fill="#c0392b"/><rect x="222" y="398" width="26" height="3" fill="#fff" fill-opacity=".35"/><rect x="222" y="421" width="26" height="3" fill="#000" fill-opacity=".2"/><rect x="225" y="404" width="20" height="10" fill="#f4e6c3" fill-opacity=".85"/><rect x="222" y="360" width="26" height="34" rx="3" fill="#d98c1f"/><rect x="222" y="364" width="26" height="3" fill="#fff" fill-opacity=".35"/><rect x="222" y="387" width="26" height="3" fill="#000" fill-opacity=".2"/><rect x="225" y="370" width="20" height="10" fill="#f4e6c3" fill-opacity=".85"/><rect x="254" y="394" width="26" height="34" rx="3" fill="#4a7c59"/><rect x="254" y="398" width="26" height="3" fill="#fff" fill-opacity=".35"/><rect x="254" y="421" width="26" height="3" fill="#000" fill-opacity=".2"/><rect x="257" y="404" width="20" height="10" fill="#f4e6c3" fill-opacity=".85"/><rect x="254" y="360" width="26" height="34" rx="3" fill="#c0392b"/><rect x="254" y="364" width="26" height="3" fill="#fff" fill-opacity=".35"/><rect x="254" y="387" width="26" height="3" fill="#000" fill-opacity=".2"/><rect x="257" y="370" width="20" height="10" fill="#f4e6c3" fill-opacity=".85"/><rect x="286" y="394" width="26" height="34" rx="3" fill="#d98c1f"/><rect x="286" y="398" width="26" height="3" fill="#fff" fill-opacity=".35"/><rect x="286" y="421" width="26" height="3" fill="#000" fill-opacity=".2"/><rect x="289" y="404" width="20" height="10" fill="#f4e6c3" fill-opacity=".85"/><rect x="312" y="386" width="22" height="42" rx="4" fill="#7a2230"/><rect x="319" y="368" width="7" height="23" rx="2" fill="#7a2230"/><rect x="318" y="364" width="9" height="6" rx="2" fill="#d9b27a"/><rect x="315" y="398" width="16" height="15" rx="2" fill="#f4e6c3" fill-opacity=".9"/><rect x="315" y="389" width="3" height="30" rx="1.5" fill="#fff" fill-opacity=".2"/><rect x="84" y="580" width="70" height="44" rx="8" fill="#b98545"/><path d="M87 589h64" stroke="#7a4f22" stroke-width="2" stroke-opacity=".7"/><path d="M87 598h64" stroke="#7a4f22" stroke-width="2" stroke-opacity=".7"/><path d="M87 606h64" stroke="#7a4f22" stroke-width="2" stroke-opacity=".7"/><path d="M87 615h64" stroke="#7a4f22" stroke-width="2" stroke-opacity=".7"/><path d="M96 582v40" stroke="#7a4f22" stroke-width="1.5" stroke-opacity=".45"/><path d="M107 582v40" stroke="#7a4f22" stroke-width="1.5" stroke-opacity=".45"/><path d="M119 582v40" stroke="#7a4f22" stroke-width="1.5" stroke-opacity=".45"/><path d="M131 582v40" stroke="#7a4f22" stroke-width="1.5" stroke-opacity=".45"/><path d="M142 582v40" stroke="#7a4f22" stroke-width="1.5" stroke-opacity=".45"/><ellipse cx="119.0" cy="580" rx="35.0" ry="5" fill="#d3a15d"/><circle cx="110" cy="574" r="7" fill="#c0392b"/><path d="M110 567v-3" stroke="#3a5a1c" stroke-width="1.5"/><circle cx="125" cy="572" r="7" fill="#d4492f"/><path d="M125 565v-3" stroke="#3a5a1c" stroke-width="1.5"/><circle cx="118" cy="566" r="7" fill="#e0b72a"/><path d="M118 559v-3" stroke="#3a5a1c" stroke-width="1.5"/><circle cx="131" cy="579" r="7" fill="#c0392b"/><path d="M131 572v-3" stroke="#3a5a1c" stroke-width="1.5"/><path d="M170 624 q-3 -30 4 -48 l-1 -12 h40 l-1 12 q7 18 4 48z" fill="#e8d8b0"/><path d="M174 568h38" stroke="#a88f5a" stroke-width="2"/><text x="193.0" y="600" font-size="9" text-anchor="middle" fill="#8a6b30" font-family="serif" font-weight="bold">FARINA</text><rect x="228" y="588" width="56" height="36" rx="8" fill="#b98545"/><path d="M231 595h50" stroke="#7a4f22" stroke-width="2" stroke-opacity=".7"/><path d="M231 602h50" stroke="#7a4f22" stroke-width="2" stroke-opacity=".7"/><path d="M231 610h50" stroke="#7a4f22" stroke-width="2" stroke-opacity=".7"/><path d="M231 617h50" stroke="#7a4f22" stroke-width="2" stroke-opacity=".7"/><path d="M237 590v32" stroke="#7a4f22" stroke-width="1.5" stroke-opacity=".45"/><path d="M247 590v32" stroke="#7a4f22" stroke-width="1.5" stroke-opacity=".45"/><path d="M256 590v32" stroke="#7a4f22" stroke-width="1.5" stroke-opacity=".45"/><path d="M265 590v32" stroke="#7a4f22" stroke-width="1.5" stroke-opacity=".45"/><path d="M275 590v32" stroke="#7a4f22" stroke-width="1.5" stroke-opacity=".45"/><ellipse cx="256.0" cy="588" rx="28.0" ry="5" fill="#d3a15d"/><rect x="292" y="590" width="9" height="34" rx="2" fill="#b3262d" transform="rotate(0 292 624)"/><rect x="296" y="588" width="30" height="36" rx="3" fill="#9a6a3a"/><path d="M296 600h30M296 612h30" stroke="#5b3a18" stroke-width="2"/><path d="M120 46q0 24 8 34" stroke="#8a6a30" stroke-width="2" fill="none"/><circle cx="130" cy="84" r="7" fill="#e8e1c9"/><circle cx="121" cy="94" r="6" fill="#efe9d4"/><circle cx="133" cy="98" r="6" fill="#e3dcc2"/><path d="M250 46v22" stroke="#6b4423" stroke-width="2"/><rect x="236" y="68" width="28" height="30" rx="6" fill="#d9a441" stroke="#6b4423"/><path d="M243 76h14" stroke="#fff" stroke-opacity=".5" stroke-width="3"/><rect x="64" y="722" width="272" height="20" fill="#7a4c22"/><polygon points="46,30 -16,2 -16,790 46,748" fill="url(#hd)" stroke="#4a2c12" stroke-width="3"/><polygon points="26,60 -2,40 -2,750 26,722" fill="none" stroke="#5d3a18" stroke-width="3"/><polygon points="26,150 -2,134 -2,640 26,610" fill="#000" fill-opacity=".12"/><rect x="38" y="120" width="6" height="26" rx="2" fill="#2a1a0d"/><rect x="38" y="640" width="6" height="26" rx="2" fill="#2a1a0d"/><circle cx="4" cy="400" r="7" fill="#e0b250" stroke="#6b4423" stroke-width="2"/><polygon points="354,30 416,2 416,790 354,748" fill="url(#hdr)" stroke="#4a2c12" stroke-width="3"/><polygon points="374,60 402,40 402,750 374,722" fill="none" stroke="#5d3a18" stroke-width="3"/><polygon points="374,150 402,134 402,640 374,610" fill="#000" fill-opacity=".12"/><rect x="356" y="120" width="6" height="26" rx="2" fill="#2a1a0d"/><rect x="356" y="640" width="6" height="26" rx="2" fill="#2a1a0d"/><circle cx="396" cy="400" r="7" fill="#e0b250" stroke="#6b4423" stroke-width="2"/><rect width="400" height="800" fill="url(#hv)"/></svg>`;
const views = {
  /* --- Home: dispensa antica con le ante aperte --- */
  home() {
    const c = counts(), n = c.exp + c.soon, open = db.shopping.filter(x => !x.done).length;
    const tile = (t, e, name, info, extra = '') => `<button class="tile ${extra}" data-act="go" data-t="${t}"><span class="te">${e}</span><b>${name}</b><small>${info}</small></button>`;
    return `<div class="home">${HOME_SVG}<div class="tiles">
      ${tile('inv', '🏠', 'Dispense', `${db.items.length} ${db.items.length === 1 ? 'voce' : 'voci'}`)}
      ${tile('add', '➕', 'Aggiungi', 'scansiona, etichetta, scontrino…')}
      ${tile('exp', '⏰', 'Scadenze', n ? `${n} da controllare` : 'tutto in ordine', n ? 'alert' : '')}
      ${tile('cat', '📦', 'Catalogo', `${db.products.length} prodotti`)}
      ${tile('shop', '🛒', 'Spesa', open ? `${open} da comprare` : 'lista vuota', 'wide')}
    </div></div>`;
  },
  /* --- Inventario --- */
  inv() {
    const opts = [['all', '🏠 Tutte le dispense · ' + db.items.length]].concat(db.pantries.map(p => [p.id, pantryLook(p).e + ' ' + p.name + ' · ' + db.items.filter(i => i.pantryId === p.id).length]));
    return `${gameStrip()}<div class="topbar"><select id="psel" aria-label="Dispensa">${opts.map(([id, l]) => `<option value="${esc(id)}" ${ui.pantry === id ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${filtBtn('inv')}</div>
      ${srchRow('q', 'Cerca: nome, codice, data…', ui.q)}
      ${filtPanel('inv')}
      <div id="list" style="margin-top:10px">${invList()}</div>`;
  },
  /* --- Aggiungi --- */
  add() {
    const modes = { scan: 'Scansiona', label: 'Etichetta', manual: 'Manuale', receipt: 'Scontrino', list: 'Lista spesa' };
    const seg = `<div class="seg">${Object.entries(modes).map(([k, v]) => `<button class="chip ${ui.addMode === k ? 'on' : ''}" data-act="mode" data-m="${k}">${v}</button>`).join('')}</div>`;
    let body = '';
    if (ui.addMode === 'scan') {
      body = `<div class="cam"><video id="cam" playsinline muted></video><div class="reticle"></div></div>
        <div class="row-btns"><button class="btn primary" data-act="camStart">Avvia fotocamera</button><button class="btn" data-act="camStop">Stop</button></div>
        <input type="file" id="pfile2" accept="image/*" class="hidden">
        <button class="btn wide" style="margin-top:0" data-act="pickPhotoG">🖼️ Dalla galleria</button>
        <form data-form="code" class="inline"><input name="code" inputmode="numeric" placeholder="Oppure scrivi il codice a barre"><button class="btn">Cerca</button></form>
        <p class="muted">Legge codici a barre (EAN/UPC) e QR. I prodotti già nel catalogo sono riconosciuti subito; gli altri vengono cercati su Open Food Facts. Un QR può contenere anche un JSON come {"name":"Pasta","expiry":"2026-12-31"}.</p>`;
    } else if (ui.addMode === 'label') {
      body = `<input type="file" id="lfile" accept="image/*" capture="environment" class="hidden">
        <input type="file" id="lfile2" accept="image/*" class="hidden">
        <div class="row-btns" style="margin-top:0"><button class="btn primary" data-act="pickLabel">📷 Fotografa l'etichetta</button><button class="btn" data-act="pickLabelG">🖼️ Dalla galleria</button></div>
        <div id="lprev"></div><p class="muted" id="lstat">${esc(ui.lstat || '')}</p>
        <p class="muted">Leggo il testo dell'etichetta sul telefono e propongo nome, annata e categoria. Inquadra l'etichetta frontale, dritta, a fuoco e ben illuminata. Il risultato va sempre controllato: il nome si corregge prima di salvare. La prima volta serve internet per scaricare il lettore di testo.</p>`;
    } else if (ui.addMode === 'manual') {
      body = `<button class="btn primary wide" style="margin-top:0" data-act="newItem">Nuovo prodotto</button>
        <h3>Oppure scegli dal catalogo</h3>
        ${srchRow('mq', 'Cerca: nome, produttore…', ui.mq)}
        <div id="mres" style="margin-top:10px">${manualRes()}</div>`;
    } else if (ui.addMode === 'receipt') {
      body = `<input type="file" id="rfile" accept="image/*" capture="environment" class="hidden">
        <input type="file" id="rfile2" accept="image/*" class="hidden">
        <div class="row-btns" style="margin-top:0"><button class="btn primary" data-act="pickReceipt">📷 Fotografa scontrino</button><button class="btn" data-act="pickReceiptG">🖼️ Dalla galleria</button></div>
        <div id="rprev">${ui.rimg ? `<img class="rprev" alt="" src="${ui.rimg}">` : ''}</div>
        ${ui.rfile ? '<button class="btn wide" style="margin-top:0" data-act="rotRec">↻ Ruota la foto e rileggi</button>' : ''}
        <p id="rstat" class="muted">${esc(ui.rstat || '')}</p>
        <p class="muted">Il riconoscimento del testo avviene sul telefono e richiede connessione la prima volta. Controlla sempre il testo: gli scontrini sono spesso letti in modo imperfetto. Puoi anche incollare o correggere il testo a mano.</p>
        <textarea id="rtext" rows="9" placeholder="Righe dello scontrino, una per prodotto, ad esempio:&#10;LATTE PARZ SCREM 1L 1,29&#10;2 x PASTA PENNE 0,89">${esc(ui.rtext)}</textarea>
        <button class="btn wide" data-act="parseReceipt">Analizza testo</button>`;
    } else {
      const n = db.shopping.length, d = db.shopping.filter(s => s.done).length;
      body = n
        ? `<p>Hai ${n} voci in lista spesa, ${d} segnate come acquistate.</p>
           <button class="btn primary wide" data-act="shopToStock">Metti in dispensa dalla lista</button>
           <p class="muted">Si apre l'elenco: spunta cosa hai comprato, scegli la dispensa e, se vuoi, la scadenza.</p>`
        : `<div class="empty">La lista spesa è vuota.</div>`;
    }
    return seg + body;
  },
  /* --- Scadenze --- */
  exp() {
    const w = db.settings.warnDays, rows = db.items.filter(i => i.expiry).sort((a, b) => a.expiry.localeCompare(b.expiry));
    const g = { exp: [], soon: [], month: [] };
    for (const i of rows) { const d = daysTo(i.expiry); if (d < 0) g.exp.push(i); else if (d <= w) g.soon.push(i); else if (d <= 30) g.month.push(i); }
    const sec = (t, a) => a.length ? `<h3>${t} (${a.length})</h3>${a.map(itemRow).join('')}` : '';
    const noDate = db.items.filter(i => !i.expiry).length;
    const notif = ('Notification' in window && !db.settings.notify) ? `<button class="btn wide" data-act="notif">🔔 Attiva avvisi sulle scadenze</button>` : '';
    return `<div class="sum"><div><b style="color:var(--exp)">${g.exp.length}</b><small>scaduti</small></div><div><b style="color:var(--soon)">${g.soon.length}</b><small>entro ${w} g</small></div><div><b>${g.month.length}</b><small>entro 30 g</small></div></div>
      ${sec('Scaduti', g.exp)}${sec('In scadenza', g.soon)}${sec('Nei prossimi 30 giorni', g.month)}
      ${!g.exp.length && !g.soon.length && !g.month.length ? '<div class="empty">Nessuna scadenza imminente 🎉</div>' : ''}
      ${noDate ? `<p class="muted">${noDate} prodotti non hanno una data di scadenza.</p>` : ''}${notif}`;
  },
  /* --- Catalogo --- */
  cat() {
    return `<button class="btn primary wide" style="margin-top:0" data-act="newProduct">Nuovo prodotto</button>
      <div class="row-btns"><button class="btn" data-act="importList">⬆️ Importa lista</button><button class="btn" data-act="cats">🎨 Categorie</button></div>
      <div style="margin-top:10px">${srchRow('cq', 'Cerca: nome, produttore, codice…', ui.cq)}</div>
      <div style="margin-top:8px">${filtBtn('cat')}</div>${filtPanel('cat')}
      <div id="clist" style="margin-top:10px">${catList()}</div>`;
  },
  /* --- Lista spesa --- */
  shop() {
    const open = db.shopping.filter(s => !s.done), done = db.shopping.filter(s => s.done);
    const line = s => `<div class="row ${s.done ? 'done' : ''}"><label class="chk" style="margin:0;color:inherit;font-size:16px;flex:1"><input type="checkbox" data-act="shopDone" data-id="${s.id}" ${s.done ? 'checked' : ''}>${thumb(shopProd(s))}<span class="main"><b>${esc((shopProd(s) || s).name)}</b><small>${fmtQty(s.qty)}${shopProd(s) ? ' ' + esc(shopProd(s).unit) : ''}</small></span></label><button class="icon" data-act="shopDel" data-id="${s.id}" aria-label="Elimina">🗑️</button></div>`;
    return `<form data-form="shopAdd" class="inline"><input name="name" placeholder="Aggiungi alla lista…" required><input name="qty" type="number" step="any" min="0.01" value="1" style="width:76px"><button class="btn primary">+</button></form>
      <div class="row-btns"><button class="btn" data-act="shopLow">Aggiungi mancanti</button><button class="btn" data-act="shopToStock" ${done.length ? '' : 'disabled'}>In dispensa (${done.length})</button></div>
      ${open.map(line).join('')}${done.length ? '<h3>Acquistati</h3>' + done.map(line).join('') + '<button class="btn wide" data-act="shopClear">Svuota acquistati</button>' : ''}
      ${!db.shopping.length ? '<div class="empty">Lista vuota. «Aggiungi mancanti» inserisce i prodotti sotto la scorta minima impostata nel catalogo.</div>' : ''}`;
  }
};

const levelBar = i => lvl(i) < 100 ? `<span class="lvl l${lvl(i)}" title="Aperto, ${lvl(i)}%"><i style="width:${lvl(i)}%"></i></span>` : '';
function setLevel(id, v) {
  const it = db.items.find(i => i.id === id); if (!it || lvl(it) === v) return;
  let t = it;
  if (it.qty > 1) { it.qty -= 1; t = { id: uid(), productId: it.productId, pantryId: it.pantryId, qty: 1, expiry: it.expiry, ts: Date.now() }; if (it.bought) t.bought = it.bought; db.items.push(t); }
  if (v >= 100) delete t.level; else t.level = v;
  const twin = db.items.find(i => i !== t && i.productId === t.productId && i.pantryId === t.pantryId && (i.expiry || '') === (t.expiry || '') && lvl(i) === lvl(t));
  if (twin) { twin.qty += t.qty; db.items = db.items.filter(i => i !== t); }
  save(); closeSheet(); render();
  toast(v >= 100 ? 'Segnato come chiuso' : `Segnato come aperto: ${v}% rimasto`);
}
/* ---------- ricerca su qualsiasi attributo, filtri, ordinamento ---------- */
const nrm = x => String(x == null ? '' : x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const SKIPF = { id: 1, thumb: 1, prev: 1, ts: 1 };
function hayP(p) {
  const out = [];
  for (const k in p) {
    if (SKIPF[k]) continue;
    const v = p[k];
    if (v === '' || v == null) continue;
    if (Array.isArray(v)) out.push(v.join(' '));
    else { out.push(String(v)); if (typeof v === 'number') out.push(String(v).replace('.', ',')); }
    if (/^\d{4}-\d\d-\d\d$/.test(String(v))) out.push(fmtDate(v));
  }
  return nrm(out.join(' '));
}
function hayI(i) {
  const p = prod(i.productId) || {}, pa = db.pantries.find(x => x.id === i.pantryId);
  const out = [hayP(p), nrm(pa ? pa.name : ''), String(i.qty), nrm(p.unit)];
  if (i.expiry) out.push(i.expiry, fmtDate(i.expiry));
  if (i.bought) out.push(i.bought, fmtDate(i.bought));
  if (lvl(i) < 100) out.push('aperto aperta ' + lvl(i) + '%');
  return out.join(' ');
}
const qTokens = q => nrm(q).split(/\s+/).filter(Boolean);
const qMatch = (hay, toks) => toks.every(t => hay.includes(t));
const catKey = p => p && p.category ? catId(p.category) : '_none';
const tsOf = (arr, x) => [x.ts || 0, arr.indexOf(x)];
const byRecent = arr => (x, y) => { const a = tsOf(arr, x), b = tsOf(arr, y); return b[0] - a[0] || b[1] - a[1]; };

function srchRow(id, ph, val) {
  return `<div class="srch"><input id="${id}" type="search" placeholder="${esc(ph)}" value="${esc(val)}" autocomplete="off">
    <button type="button" class="mic" data-act="mic" data-for="${id}" aria-label="Cerca con la voce">🎤</button>
    <button type="button" class="mic" data-act="camSearch" data-for="${id}" aria-label="Cerca con la fotocamera">📷</button></div>
    <p class="muted sst" id="sst-${id}"></p>`;
}
function sortSel(id, cur, opts) {
  return `<div class="srt"><span>Ordina per</span><select id="${id}">${opts.map(([k, l]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
}
function catChips(w) {
  const base = w === 'inv' ? db.items.filter(i => ui.pantry === 'all' || i.pantryId === ui.pantry).map(i => prod(i.productId) || {}) : db.products;
  const cnt = new Map();
  base.forEach(p => { const k = catKey(p); cnt.set(k, (cnt.get(k) || 0) + 1); });
  const cur = w === 'inv' ? ui.cat : ui.ccat;
  const list = allCats().filter(c => cnt.has(c.id)).map(c => [c.id, c.name, catLook({ category: c.name }), cnt.get(c.id)]);
  if (cnt.has('_none')) list.push(['_none', 'Senza categoria', { e: '🏷️', h: 200 }, cnt.get('_none')]);
  if (list.length < 2) return '';
  return `<div class="chips nw">${list.map(([id, n, l, c]) => `<button type="button" class="chip ${cur === id ? 'on' : ''}" style="--h:${l.h}" data-act="catf" data-w="${w}" data-id="${id}">${emoHtml(l.e)} ${esc(n)} · ${c}</button>`).join('')}</div>`;
}
const filtN = w => w === 'inv' ? (ui.cat ? 1 : 0) + (ui.sort !== 'exp' ? 1 : 0) : (ui.ccat ? 1 : 0) + (ui.csort !== 'name' ? 1 : 0);
function filtBtn(w) {
  const n = filtN(w), open = w === 'inv' ? ui.fopen : ui.cfopen;
  return `<button type="button" class="btn filt ${open || n ? 'on' : ''}" data-act="ftoggle" data-w="${w}">🎚️ Filtri${n ? ' · ' + n : ''} ${open ? '▴' : '▾'}</button>`;
}
function filtPanel(w) {
  if (!(w === 'inv' ? ui.fopen : ui.cfopen)) return '';
  const srt = w === 'inv' ? sortSel('sort', ui.sort, [['exp', 'Scadenza più vicina'], ['name', 'Nome A–Z'], ['recent', 'Aggiunti di recente']]) : sortSel('csort', ui.csort, [['name', 'Nome A–Z'], ['recent', 'Aggiunti di recente'], ['cat', 'Per categoria']]);
  return `<div class="fpanel"><b>Categoria</b>${catChips(w) || '<p class="muted" style="margin:6px 0">Una sola categoria presente.</p>'}${srt}${filtN(w) ? `<button type="button" class="btn wide" data-act="freset" data-w="${w}">Azzera filtri</button>` : ''}</div>`;
}
function itemRow(i) {
  const p = prod(i.productId) || { name: '?', unit: '' };
  return `<button class="row" ${rowH(p)} data-act="item" data-id="${i.id}"><span class="lead">${thumb(p)}<span class="main"><b>${esc(p.name)}</b><small>${esc(pLabel(i.pantryId))}${p.category ? ' · ' + esc(p.category) : ''}</small></span></span><span class="side"><span>${fmtQty(i.qty)} ${esc(p.unit)}</span>${levelBar(i)}${expTag(i.expiry)}</span></button>`;
}
function invList() {
  const toks = qTokens(ui.q), all = db.items;
  let items = all.filter(i => (ui.pantry === 'all' || i.pantryId === ui.pantry) && (!ui.cat || catKey(prod(i.productId)) === ui.cat) && (!toks.length || qMatch(hayI(i), toks)));
  const nm = i => nrm((prod(i.productId) || {}).name);
  if (ui.sort === 'name') items.sort((a, b) => nm(a).localeCompare(nm(b)));
  else if (ui.sort === 'recent') items.sort(byRecent(all));
  else items.sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999'));
  if (!items.length) return `<div class="empty">${all.length ? 'Nessun risultato.' : 'Nessun prodotto ancora.<br>Vai su «Aggiungi» per iniziare.'}</div>`;
  const cntTxt = (toks.length || ui.cat) ? `<p class="muted" style="margin:0 0 6px">${items.length} ${items.length === 1 ? 'risultato' : 'risultati'}</p>` : '';
  if (ui.pantry !== 'all') return cntTxt + items.map(itemRow).join('');
  return cntTxt + db.pantries.map(p => {
    const a = items.filter(i => i.pantryId === p.id);
    return a.length ? `<h3${pStyle(p)}>${pantryLook(p).e} ${esc(p.name)}</h3>${a.map(itemRow).join('')}` : '';
  }).join('');
}
function catList() {
  const toks = qTokens(ui.cq);
  const a = db.products.filter(p => (!ui.ccat || catKey(p) === ui.ccat) && (!toks.length || qMatch(hayP(p), toks)));
  if (ui.csort === 'recent') a.sort(byRecent(db.products));
  else if (ui.csort === 'cat') a.sort((x, y) => nrm(x.category || 'zzz').localeCompare(nrm(y.category || 'zzz')) || x.name.localeCompare(y.name));
  else a.sort((x, y) => x.name.localeCompare(y.name));
  if (!a.length) return `<div class="empty">${db.products.length ? 'Nessun risultato.' : 'Nessun prodotto nel catalogo.'}</div>`;
  const cntTxt = (toks.length || ui.ccat) ? `<p class="muted" style="margin:0 0 6px">${a.length} ${a.length === 1 ? 'risultato' : 'risultati'}</p>` : '';
  return cntTxt + a.map(p => {
    const s = stockOf(p.id), low = p.minStock && s < p.minStock;
    const img = thumb(p);
    return `<button class="row" ${rowH(p)} data-act="product" data-id="${p.id}"><span class="lead">${img}<span class="main"><b>${esc(p.name)}</b><small>${esc([p.category || 'senza categoria', p.producer, p.region, p.barcode].filter(Boolean).join(' · '))}${p.estPrice ? ' · ~' + money(p.estPrice) : ''}</small></span></span><span class="side"><span>${fmtQty(s)} ${esc(p.unit)}</span>${low ? '<span class="tag soon">sotto scorta</span>' : ''}</span></button>`;
  }).join('');
}
function manualRes() {
  const toks = qTokens(ui.mq);
  const a = db.products.filter(p => !toks.length || qMatch(hayP(p), toks)).sort((x, y) => x.name.localeCompare(y.name));
  return a.length ? `<p class="muted" style="margin:0 0 6px">${a.length} ${a.length === 1 ? 'prodotto' : 'prodotti'}</p>` + a.map(p => `<button class="row" ${rowH(p)} data-act="addProd" data-id="${p.id}"><span class="lead">${thumb(p)}<span class="main"><b>${esc(p.name)}</b><small>${esc(p.category || '')}</small></span></span><span class="side">${fmtQty(stockOf(p.id))} ${esc(p.unit)}</span></button>`).join('') : `<div class="empty">${db.products.length ? 'Nessun risultato.' : 'Il catalogo è vuoto: crea il primo prodotto.'}</div>`;
}

/* Applica un testo a una casella di ricerca (q, cq, mq) e aggiorna l'elenco senza ridisegnare la pagina. */
function applySearch(id, text) {
  const inp = $('#' + id); if (inp) inp.value = text;
  if (id === 'q') { ui.q = text; $('#list').innerHTML = invList(); }
  else if (id === 'cq') { ui.cq = text; $('#clist').innerHTML = catList(); }
  else if (id === 'mq') { ui.mq = text; $('#mres').innerHTML = manualRes(); }
}
const sstat = (id, msg) => { const el = $('#sst-' + id); if (el) el.textContent = msg || ''; };

/* Ricerca vocale (dettatura del browser, italiano). */
let recog = null;
function voiceInto(id, btn) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast('Ricerca vocale non supportata da questo browser: usa il microfono della tastiera');
  if (recog) { try { recog.stop(); } catch (e) { /* già fermo */ } return; }
  const r = new SR(); r.lang = 'it-IT'; r.interimResults = true; r.maxAlternatives = 1; r.continuous = false;
  recog = r; btn.classList.add('rec'); sstat(id, '🎤 Parla ora…');
  let got = false;
  r.onresult = e => { let t = ''; for (let k = 0; k < e.results.length; k++) t += e.results[k][0].transcript; t = t.replace(/[.,;!?]+$/, '').trim(); if (t) { got = true; applySearch(id, t); } };
  r.onerror = e => { const m = { 'not-allowed': 'Microfono non consentito: abilitalo nelle impostazioni del sito', 'service-not-allowed': 'Microfono non consentito: abilitalo nelle impostazioni del sito', 'no-speech': 'Non ho sentito nulla, riprova', network: 'Serve internet per la ricerca vocale', 'audio-capture': 'Microfono non disponibile' }[e.error]; if (m) toast(m); };
  r.onend = () => { recog = null; btn.classList.remove('rec'); sstat(id, got ? '' : ''); };
  try { r.start(); } catch (e) { recog = null; btn.classList.remove('rec'); sstat(id, ''); }
}

/* Ricerca con la fotocamera: codice a barre / QR in tempo reale, oppure lettura dell'etichetta. */
async function searchFromFile(file, id) {
  try {
    sstat(id, 'Cerco un codice a barre o QR nella foto…');
    const code = await barcodeFromFile(file);
    if (code) { applySearch(id, code); sstat(id, ''); return toast('Codice letto: ' + code); }
    sstat(id, 'Nessun codice: leggo l\'etichetta…');
    const r = await labelOcr(file);
    let q = (r && r.name) || '';
    if (!q && r && r.hint) { const hs = db.products.map(hayP); q = r.hint.split(/[\s·]+/).filter(w => w.length > 2 && hs.some(h => h.includes(nrm(w)))).slice(0, 3).join(' '); }
    sstat(id, '');
    if (!q) return toast('Non riesco a leggere né un codice né il testo: riprova più vicino e a fuoco');
    applySearch(id, q); toast('Cerco: ' + q);
  } catch (e) { sstat(id, ''); toast('Lettura non riuscita: ' + (e.message || e)); }
}
async function camSearch(id) {
  const gal = () => { let f = $('#sfile'); if (!f) { f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.id = 'sfile'; f.className = 'hidden'; document.body.appendChild(f); } f.onchange = () => { const x = f.files && f.files[0]; f.value = ''; if (x) searchFromFile(x, id); }; f.click(); };
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return gal();
  stopCamera();
  let st;
  try { st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
  catch (e) { toast('Fotocamera non disponibile: ' + (e.message || e.name)); return gal(); }
  scanPaused = true;
  const o = document.createElement('div'); o.id = 'shot';
  o.innerHTML = '<video playsinline muted autoplay></video><p class="shint">Inquadra un codice a barre o un QR: lo leggo da solo.<br>Per un\'etichetta senza codice premi «Leggi etichetta».</p><div class="bar3"><button type="button" class="btn" data-x="cancel">Annulla</button><button type="button" class="btn" data-x="gal">🖼️ Galleria</button><button type="button" class="btn primary" data-x="snap">📸 Leggi etichetta</button></div>';
  document.body.appendChild(o);
  const v = o.querySelector('video'); v.srcObject = st;
  try { await v.play(); } catch (e) { /* parte da sola */ }
  let alive = true, det = null;
  try { det = await getDetector(); } catch (e) { det = null; }
  const end = () => { alive = false; st.getTracks().forEach(t => t.stop()); o.remove(); scanPaused = false; };
  const loop = async () => {
    if (!alive) return;
    try {
      if (det && v.videoWidth) { const r = await det.detect(v); if (r && r.length && alive) { const code = r[0].rawValue; end(); applySearch(id, code); return toast('Codice letto: ' + code); } }
    } catch (e) { /* fotogramma non leggibile */ }
    setTimeout(loop, 350);
  };
  loop();
  o.querySelector('[data-x=cancel]').onclick = end;
  o.querySelector('[data-x=gal]').onclick = () => { end(); gal(); };
  o.querySelector('[data-x=snap]').onclick = async () => {
    let blob = null;
    try {
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0);
      blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
    } catch (e) { toast('Scatto non riuscito'); }
    end();
    if (blob) searchFromFile(new File([blob], 'foto.jpg', { type: blob.type || 'image/jpeg' }), id);
  };
}

/* ---------- scansione ---------- */
let stream = null, scanTimer = null, scanPaused = false, detector = null, lastCode = '', lastAt = 0;

async function getDetector() {
  if (!('BarcodeDetector' in window)) return null;
  if (!detector) {
    const want = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code', 'data_matrix'];
    const sup = await BarcodeDetector.getSupportedFormats();
    detector = new BarcodeDetector({ formats: want.filter(f => sup.includes(f)) });
  }
  return detector;
}
/* Da una foto o un fotogramma video: miniatura quadrata (96 px, nei dati) e foto grande (max 900 px, in IndexedDB). */
const fullPending = new Map(); // miniatura -> foto grande, in attesa che il prodotto venga salvato
async function makeShots(src) {
  const isBlob = src instanceof Blob;
  const bmp = isBlob ? await createImageBitmap(src) : src;
  const w = isBlob ? bmp.width : src.videoWidth, h = isBlob ? bmp.height : src.videoHeight;
  const mk = (sx, sy, sw, sh, dw, dh, q) => {
    const c = document.createElement('canvas'); c.width = dw; c.height = dh;
    c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, dw, dh);
    return c.toDataURL('image/jpeg', q);
  };
  const s = Math.min(w, h), k = Math.min(1, 900 / Math.max(w, h));
  const out = { thumb: mk((w - s) / 2, (h - s) / 2, s, s, 96, 96, 0.7), full: mk(0, 0, w, h, Math.round(w * k), Math.round(h * k), 0.8) };
  if (isBlob && bmp.close) bmp.close();
  return out;
}
async function makeThumb(src) {
  const s = await makeShots(src);
  fullPending.set(s.thumb, s.full);
  if (fullPending.size > 6) fullPending.delete(fullPending.keys().next().value);
  return s.thumb;
}
/* Foto grandi in IndexedDB (localStorage è troppo piccolo). */
const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open('dispensa-photos', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('p');
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
async function photoPut(id, data, thumb) { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('p', 'readwrite'); t.objectStore('p').put(thumb ? { d: data, t: thumb } : data, id); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
async function photoGet(id, thumb) {
  const d = await idb();
  const v = await new Promise((res, rej) => { const q = d.transaction('p').objectStore('p').get(id); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  if (v && typeof v === 'object') return (!thumb || v.t === thumb) ? v.d : null; // foto di un'altra versione: ignorata
  return v || null; // formato precedente: testo semplice
}
async function photoDel(id) { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('p', 'readwrite'); t.objectStore('p').delete(id); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
const photoKey = (pid, hid) => pid + '_' + hid;
function dropPhoto(key) {
  photoDel(key).catch(() => { /* nessuna foto */ });
  if (typeof photoRemoteDel === 'function') photoRemoteDel(key);
}
function pushFull(key, data, thumb) {
  photoPut(key, data, thumb).catch(() => { /* senza foto grande */ });
  if (typeof photoRemoteUp === 'function') photoRemoteUp(key, data, thumb);
}
function keepFull(pid, th) {
  const f = fullPending.get(th); if (!f) return;
  pushFull(pid, f, th);
}
/* Nuova foto principale: la precedente resta tra le "foto precedenti" (massimo 3). */
function setMainPhoto(pr, newThumb) {
  const oldThumb = pr.thumb, newFull = fullPending.get(newThumb);
  let hid = '';
  if (oldThumb) {
    hid = uid();
    pr.prev = [{ id: hid, thumb: oldThumb }].concat(pr.prev || []);
    while (pr.prev.length > 3) dropPhoto(photoKey(pr.id, pr.prev.pop().id));
  }
  pr.thumb = newThumb;
  (async () => {
    const oldFull = oldThumb ? await photoGet(pr.id, oldThumb).catch(() => null) : null;
    if (hid && oldFull) pushFull(photoKey(pr.id, hid), oldFull, oldThumb);
    if (newFull) pushFull(pr.id, newFull, newThumb); else dropPhoto(pr.id);
  })();
}
/* Una foto precedente diventa principale e la principale attuale prende il suo posto. */
async function replaceMain(pid, hid) {
  const p = prod(pid); if (!p) return;
  const i = (p.prev || []).findIndex(x => x.id === hid); if (i < 0) return;
  const chosen = p.prev[i], key = photoKey(pid, hid), oldThumb = p.thumb;
  const [fMain, fChosen] = await Promise.all([oldThumb ? photoGet(pid, oldThumb).catch(() => null) : null, photoGet(key, chosen.thumb).catch(() => null)]);
  if (oldThumb) p.prev[i] = { id: hid, thumb: oldThumb }; else p.prev.splice(i, 1);
  p.thumb = chosen.thumb;
  if (fChosen) pushFull(pid, fChosen, chosen.thumb); else dropPhoto(pid);
  if (oldThumb && fMain) pushFull(key, fMain, oldThumb); else dropPhoto(key);
  save(); closeZoom(); refreshPhotos(pid); render(); toast('Foto principale sostituita');
}
function deletePrev(pid, hid) {
  const p = prod(pid); if (!p) return;
  if (!confirm('Eliminare questa foto?')) return;
  p.prev = (p.prev || []).filter(x => x.id !== hid);
  dropPhoto(photoKey(pid, hid));
  save(); closeZoom(); refreshPhotos(pid); render();
}
function closeZoom() { const z = $('#zoom'); if (z) z.remove(); }
/* Foto principale + foto precedenti (a destra) nella scheda prodotto. */
function photosHtml(p) {
  const main = p.thumb ? thumb(p, 'big').replace('<img ', '<img id="thumbimg" ') : '<img class="th big hidden" id="thumbimg" alt="">';
  const hist = (p.prev || []).map(h => `<img class="th" alt="" data-act="zoomPrev" data-pid="${p.id}" data-hid="${h.id}" src="${esc(h.thumb)}">`).join('');
  return main + (hist ? `<span class="hist" title="Foto precedenti">${hist}</span>` : '');
}
function refreshPhotos(pid) {
  const el = $('#photos'), p = prod(pid);
  if (el && p) el.innerHTML = photosHtml(p);
}
async function zoomPhoto(pid, hid) {
  const p = prod(pid); if (!p) return;
  const h = hid ? (p.prev || []).find(x => x.id === hid) : null;
  if (hid ? !h : !p.thumb) return;
  const key = hid ? photoKey(pid, hid) : pid, th = hid ? h.thumb : p.thumb;
  let src = th;
  try {
    let full = await photoGet(key, th);
    if (!full && typeof photoRemoteGet === 'function') { full = await photoRemoteGet(key, th); if (full) photoPut(key, full, th).catch(() => { /* cache locale non scritta */ }); }
    src = full || src;
  } catch (e) { /* si usa la miniatura */ }
  closeZoom();
  const z = document.createElement('div'); z.id = 'zoom';
  const im = document.createElement('img'); im.src = src; im.alt = '';
  const cap = document.createElement('p'); cap.textContent = p.name + (hid ? ' · foto precedente' : '');
  z.append(im, cap);
  if (hid) {
    const bar = document.createElement('div'); bar.className = 'bar';
    const del = document.createElement('button'); del.type = 'button'; del.className = 'btn danger'; del.textContent = '🗑️ Elimina';
    const rep = document.createElement('button'); rep.type = 'button'; rep.className = 'btn primary'; rep.textContent = '⭐ Sostituisci la foto principale';
    const cl = document.createElement('button'); cl.type = 'button'; cl.className = 'btn'; cl.textContent = 'Chiudi';
    del.onclick = () => deletePrev(pid, hid); rep.onclick = () => replaceMain(pid, hid); cl.onclick = closeZoom;
    bar.append(del, rep, cl); z.append(bar);
  }
  z.onclick = e => { if (e.target === z || e.target.tagName === 'IMG') z.remove(); };
  document.body.appendChild(z);
}
/* Fotocamera integrata: mostra l'anteprima nell'app, scatta e consegna il file. Se non disponibile usa il selettore del sistema. */
async function capturePhoto(cb, fallbackId) {
  const fallback = () => { const el = $('#' + fallbackId); if (el) el.click(); };
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return fallback();
  stopCamera();
  let st;
  try {
    st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false });
  } catch (e) { toast('Fotocamera non disponibile: ' + (e.message || e.name)); return fallback(); }
  scanPaused = true;
  const o = document.createElement('div'); o.id = 'shot';
  o.innerHTML = '<video playsinline muted autoplay></video><div class="bar"><button type="button" class="btn" data-x="cancel">Annulla</button><button type="button" class="btn primary" data-x="snap">📸 Scatta</button></div>';
  document.body.appendChild(o);
  const v = o.querySelector('video'); v.srcObject = st;
  try { await v.play(); } catch (e) { /* parte da sola */ }
  const end = () => { st.getTracks().forEach(t => t.stop()); o.remove(); scanPaused = false; };
  o.querySelector('[data-x=cancel]').onclick = end;
  o.querySelector('[data-x=snap]').onclick = async () => {
    let blob = null;
    try {
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0);
      blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
    } catch (e) { toast('Scatto non riuscito'); }
    end();
    if (blob) cb(new File([blob], 'foto.jpg', { type: blob.type || 'image/jpeg' }));
  };
}
function setThumbFile(f) {
  makeThumb(f).then(t => { $('#thumbval').value = t; const im = $('#thumbimg'); im.src = t; im.removeAttribute('data-act'); im.classList.remove('hidden'); }).catch(() => toast('Foto non leggibile'));
  readCodeFromPhoto(f);
}
/* Se nella foto del prodotto c'è un codice a barre o un QR, lo inserisce nel campo codice quando è vuoto. */
async function readCodeFromPhoto(f) {
  try {
    const code = await barcodeFromFile(f); if (!code) return;
    const form = document.querySelector('#sheet-body form[data-form=product]'), inp = form && form.elements.barcode;
    if (!inp || inp.value.trim()) return;
    const other = db.products.find(p => p.barcode === code && p.id !== form.dataset.id);
    if (other) return toast(`Codice ${code} già associato a «${other.name}»: non lo inserisco`);
    inp.value = code; toast('Codice letto dalla foto e inserito: ' + code);
  } catch (e) { /* nessun codice leggibile */ }
}
/* Cerca un codice a barre/QR in una foto: prima il lettore del browser, poi ZXing (caricato al bisogno). */
async function barcodeFromFile(file) {
  try {
    const det = await getDetector();
    if (det) {
      const bmp = await createImageBitmap(file);
      const r = await det.detect(bmp);
      if (bmp.close) bmp.close();
      if (r.length) return r[0].rawValue;
    }
  } catch (e) { /* si prova ZXing */ }
  const url = URL.createObjectURL(file);
  try {
    if (!window.ZXing) {
      await new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
        s.onload = res; s.onerror = () => rej(new Error('libreria non raggiungibile'));
        document.head.appendChild(s);
      });
    }
    return (await new window.ZXing.BrowserMultiFormatReader().decodeFromImageUrl(url)).getText();
  } catch (e) { return ''; } finally { URL.revokeObjectURL(url); }
}
async function scanPhoto(file) {
  if (!file) return;
  toast('Leggo la foto…');
  let thumb = ''; try { thumb = await makeThumb(file); } catch (e) { /* senza miniatura */ }
  const code = await barcodeFromFile(file);
  if (!code) return toast('Nessun codice trovato: inquadra meglio, a fuoco e ben illuminato, o scrivilo a mano');
  if (navigator.vibrate) navigator.vibrate(60);
  handleCode(code, thumb);
}

async function startCamera() {
  if (!('BarcodeDetector' in window)) { toast('Scansione dal vivo non supportata: usa «Scatta una foto» o il campo codice'); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('Fotocamera non disponibile (serve HTTPS)'); return; }
  try {
    await getDetector();
    stopCamera();
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
    const v = $('#cam');
    if (!v) { stopCamera(); return; }
    v.srcObject = stream; await v.play();
    scanTimer = setInterval(async () => {
      const el = $('#cam');
      if (!el || scanPaused || el.readyState < 2) return;
      try {
        const r = await detector.detect(el);
        if (!r.length) return;
        const c = r[0].rawValue, now = Date.now();
        if (c === lastCode && now - lastAt < 4000) return;
        lastCode = c; lastAt = now;
        if (navigator.vibrate) navigator.vibrate(60);
        let th = ''; try { th = await makeThumb(el); } catch (e) { /* senza miniatura */ }
        handleCode(c, th);
      } catch (e) { /* frame non leggibile */ }
    }, 250);
  } catch (e) { toast('Fotocamera non disponibile: ' + (e.message || e.name)); }
}
function stopCamera() {
  clearInterval(scanTimer); scanTimer = null;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null;
}
async function lookupOFF(code) {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_it,brands,categories_tags`, { signal: ctl.signal });
    clearTimeout(t);
    const j = await r.json();
    if (j.status !== 1 || !j.product) return {};
    const p = j.product, n = (p.product_name_it || p.product_name || '').trim();
    return { name: n ? n + (p.brands ? ' – ' + p.brands.split(',')[0].trim() : '') : '' };
  } catch (e) { return {}; }
}
async function handleCode(raw, thumb = '') {
  raw = String(raw).trim();
  if (!raw) return;
  try {
    const j = JSON.parse(raw);
    if (j && typeof j === 'object' && j.name) return openAdd({ name: String(j.name), barcode: j.barcode ? String(j.barcode) : '', category: j.category || '', unit: UNITS.includes(j.unit) ? j.unit : 'pz', qty: +j.qty || 1, expiry: j.expiry || '', thumb });
  } catch (e) { /* non è JSON */ }
  const p = db.products.find(x => x.barcode === raw);
  if (p) return openAdd({ productId: p.id, thumb });
  if (/^\d{6,14}$/.test(raw)) {
    toast('Cerco il prodotto…');
    const info = await lookupOFF(raw);
    if (!info.name) toast('Prodotto non trovato online: inserisci il nome');
    return openAdd(Object.assign({ barcode: raw, thumb }, info));
  }
  openAdd({ barcode: raw, name: /^https?:/i.test(raw) ? '' : raw, thumb });
}

/* ---------- schede (sheet) ---------- */
function openAdd(pf) {
  const p = pf.productId ? prod(pf.productId) : null;
  const d = {
    name: pf.name ?? (p ? p.name : ''), barcode: pf.barcode ?? (p ? p.barcode : ''),
    category: pf.category ?? (p ? p.category : ''), unit: pf.unit ?? (p ? p.unit : 'pz'),
    qty: pf.qty ?? 1, pid: p ? p.id : '', bought: pf.bought || todayStr()
  };
  d.expiry = pf.expiry || calcExpiry(p, d.name, d.category, d.bought);
  const auto = !pf.expiry && d.expiry;
  const cats = [...new Set(db.products.map(x => x.category).filter(Boolean))];
  openSheet(`<h2>${p ? 'Aggiungi alla dispensa' : 'Nuovo prodotto'}</h2>
    <form data-form="addStock">
      <input type="hidden" name="pid" value="${esc(d.pid)}"><input type="hidden" name="barcode" value="${esc(d.barcode)}"><input type="hidden" name="thumb" value="${esc(pf.thumb || '')}">
      ${pf.thumb ? `<img class="th big" alt="" src="${esc(pf.thumb)}">` : ''}
      <label>Nome<input name="name" required value="${esc(d.name)}" ${p ? '' : 'autofocus'}></label>
      ${pf.hint ? `<p class="muted">Testo letto: ${esc(pf.hint)}</p>` : ''}
      <div class="two"><label>Quantità<input name="qty" type="number" step="any" min="0.01" required value="${esc(d.qty)}"></label><label>Unità${unitSel(d.unit)}</label></div>
      <label>Data di acquisto<input name="bought" id="buy" type="date" value="${esc(d.bought)}"></label>
      <label>Scadenza<input name="expiry" id="exp" type="date" value="${esc(d.expiry)}" ${auto ? 'data-auto="1"' : ''}></label>
      <p class="muted" id="expnote">${auto ? 'Scadenza calcolata dalla data di acquisto' + (p && p.shelfDays ? ' + durata del catalogo.' : ' + durata tipica stimata: controllala.') : ''}</p>
      <div class="chips">${[3, 7, 14, 30, 90, 365].map(n => `<button type="button" class="chip" data-act="addDays" data-d="${n}">+${n} g</button>`).join('')}</div>
      <label>Dispensa${pantrySel(db.settings.lastPantry)}</label>
      <label>Livello<select name="level"><option value="100">Chiuso (100%)</option><option value="75">Aperto, 75%</option><option value="50">Aperto, 50%</option><option value="25">Aperto, 25%</option></select></label>
      <label>Categoria<input name="category" list="cats" value="${esc(d.category)}"></label><datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      ${d.barcode ? `<p class="muted">Codice: ${esc(d.barcode)}</p>` : ''}
      <button class="btn primary wide">Aggiungi</button>
    </form>`);
}

function sheetItem(id) {
  const it = db.items.find(i => i.id === id); if (!it) return;
  const p = prod(it.productId);
  openSheet(`<div class="lead" style="margin-bottom:8px">${thumb(p, 'big')}<h2 style="margin:0">${esc(p.name)}</h2></div>
    <p class="muted">${fmtQty(it.qty)} ${esc(p.unit)} · ${esc(pName(it.pantryId))}${it.expiry ? ' · scad. ' + fmtDate(it.expiry) : ''}</p>
    ${(it.bought || p.lastPrice || p.lastShop) ? `<p class="muted">Acquisto${it.bought ? ' del ' + fmtDate(it.bought) : ''}${p.lastPrice ? ' · ' + money(p.lastPrice) : ''}${p.lastShop ? ' · ' + esc(p.lastShop) : ''}</p>` : ''}
    <div class="lvlpick">${[25, 50, 75, 100].map(v => `<button type="button" class="${lvl(it) === v ? 'on' : ''}" data-act="level" data-id="${id}" data-v="${v}">${v === 100 ? 'Chiuso 100%' : v + '%'}</button>`).join('')}</div>
    <p class="muted">${lvl(it) < 100 ? 'Aperto: ' + lvl(it) + '% rimasto.' : 'Chiuso.'}${it.qty > 1 ? ' Il livello si imposta su 1 unità.' : ''}</p>
    <div class="grid">
      <button class="btn" data-act="use1" data-id="${id}">− 1 usato</button>
      <button class="btn" data-act="removeForm" data-id="${id}">Rimuovi…</button>
      <button class="btn" data-act="moveForm" data-id="${id}" ${db.pantries.length < 2 ? 'disabled' : ''}>Sposta…</button>
      <button class="btn" data-act="editForm" data-id="${id}">Modifica</button>
    </div>
    <button class="btn wide" data-act="close">Chiudi</button>`);
}
function sheetRemove(id) {
  const it = db.items.find(i => i.id === id), p = prod(it.productId);
  openSheet(`<h2>Rimuovi ${esc(p.name)}</h2>
    <form data-form="remove" data-id="${id}">
      <label>Quantità da rimuovere (${esc(p.unit)})<input name="qty" type="number" step="any" min="0.01" max="${it.qty}" value="${it.qty}" required></label>
      <label class="chk" style="color:inherit;font-size:16px"><input type="checkbox" name="shop" checked style="width:22px;height:22px">Aggiungi alla lista spesa se finisce</label>
      <button class="btn danger wide">Rimuovi</button>
    </form>`);
}
function sheetMove(id) {
  const it = db.items.find(i => i.id === id), p = prod(it.productId);
  openSheet(`<h2>Sposta ${esc(p.name)}</h2>
    <form data-form="move" data-id="${id}">
      <p class="muted">Ora in: ${esc(pName(it.pantryId))}</p>
      <label>Destinazione${pantrySel('', 'to', it.pantryId)}</label>
      <label>Quantità (${esc(p.unit)})<input name="qty" type="number" step="any" min="0.01" max="${it.qty}" value="${it.qty}" required></label>
      <button class="btn primary wide">Sposta</button>
    </form>`);
}
function sheetEdit(id) {
  const it = db.items.find(i => i.id === id), p = prod(it.productId);
  openSheet(`<h2>Modifica ${esc(p.name)}</h2>
    <form data-form="editItem" data-id="${id}">
      <div class="two"><label>Quantità (${esc(p.unit)})<input name="qty" type="number" step="any" min="0.01" value="${it.qty}" required></label><label>Dispensa${pantrySel(it.pantryId)}</label></div>
      <label>Scadenza<input name="expiry" type="date" value="${esc(it.expiry || '')}"></label>
      <button class="btn primary wide">Salva</button>
      <button type="button" class="btn danger wide" data-act="delItem" data-id="${id}">Elimina senza lista spesa</button>
    </form>`);
}
function sheetProduct(id) {
  const p = id ? prod(id) : { id: '', name: '', barcode: '', category: '', unit: 'pz', shelfDays: 0, minStock: 0 };
  openSheet(`<h2>${id ? 'Prodotto' : 'Nuovo prodotto'}</h2>
    <form data-form="product" data-id="${id || ''}">
      <input type="hidden" name="thumb" id="thumbval" value="">
      <div id="photos" class="photos">${photosHtml(p)}</div>
      <button type="button" class="btn" style="margin-bottom:6px" data-act="pickThumb">📷 ${p.thumb ? 'Cambia foto' : 'Aggiungi foto'}</button>
      ${(p.prev || []).length ? '<p class="muted" style="margin:0 0 6px">A destra le foto precedenti: toccane una per ingrandirla, eliminarla o usarla come principale.</p>' : ''}
      <div id="tchoice" class="hidden" style="display:none;gap:6px;margin-bottom:8px"><button type="button" class="btn primary" style="flex:1" data-act="thumbCam">📸 Scatta una foto</button><button type="button" class="btn" style="flex:1" data-act="thumbGal">🖼️ Carica dalla galleria</button></div>
      <input type="file" id="tfile" accept="image/*" class="hidden">
      <label>Nome<input name="name" required value="${esc(p.name)}"></label>
      <div class="two"><label>Unità${unitSel(p.unit)}</label><label>Categoria<input name="category" value="${esc(p.category)}"></label></div>
      <label>Codice a barre / QR<input name="barcode" value="${esc(p.barcode)}"></label>
      <div class="two"><label>Durata tipica (giorni)<input name="shelfDays" type="number" min="0" value="${p.shelfDays || 0}"></label><label>Scorta minima<input name="minStock" type="number" step="any" min="0" value="${p.minStock || 0}"></label></div>
      <div class="two"><label>Produttore<input name="producer" value="${esc(p.producer || '')}"></label><label>Regione<input name="region" value="${esc(p.region || '')}"></label></div>
      <div class="two"><label>Vitigno<input name="grape" value="${esc(p.grape || '')}"></label><label>Annata<input name="vintage" value="${esc(p.vintage || '')}"></label></div>
      <label>Prezzo stimato (€)<input name="estPrice" type="number" step="0.01" min="0" value="${p.estPrice ?? ''}"></label>
      <div class="two"><label>Ultimo prezzo (€)<input name="lastPrice" type="number" step="0.01" min="0" value="${p.lastPrice ?? ''}"></label><label>Data ultimo acquisto<input name="lastBuy" type="date" value="${esc(p.lastBuy || '')}"></label></div>
      <label>Negozio<input name="lastShop" value="${esc(p.lastShop || '')}"></label>
      <label>Nomi sugli scontrini (separati da ;)<input name="aliases" value="${esc((p.aliases || []).join('; '))}"></label>
      <button class="btn primary wide">Salva</button>
      ${id ? `<button type="button" class="btn wide" data-act="prodToShop" data-id="${id}">Aggiungi alla lista spesa</button><button type="button" class="btn danger wide" data-act="prodDel" data-id="${id}">Elimina prodotto</button>` : ''}
    </form>`);
}

function matchSelect(i, name) {
  const m = matchProduct(name), top = new Set(m.ranked.map(p => p.id));
  const opt = (p, pre) => `<option value="${p.id}" ${m.sel && m.sel.id === p.id ? 'selected' : ''}>${pre}${esc(p.name)}${m.sel && m.sel.id === p.id ? (m.kind === 'known' ? ' (già in catalogo)' : ' (probabile)') : ''}</option>`;
  const rest = db.products.filter(p => !top.has(p.id)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 400);
  return `<select name="m${i}"><option value="">＋ Nuovo prodotto</option>${m.ranked.map(p => opt(p, m.sel && m.sel.id === p.id ? (m.kind === 'known' ? '✔ ' : '≈ ') : '★ ')).join('')}${rest.length ? '<optgroup label="Altri prodotti">' + rest.map(p => opt(p, '')).join('') + '</optgroup>' : ''}</select>`;
}
let bulkCtx = null;
function sheetBulk(rows, title, source, meta = {}) {
  bulkCtx = { rows, source };
  const rc = source === 'receipt';
  openSheet(`<h2>${esc(title)}</h2>
    <form data-form="bulk">
      <label>Dispensa${pantrySel(db.settings.lastPantry)}</label>
      ${rc ? `<label>Negozio<input name="shop" value="${esc(meta.shop || '')}"></label>` : ''}
      <label>Data di acquisto${rc && !meta.date ? ' (non letta dallo scontrino: uso oggi)' : ''}<input name="bought" type="date" value="${esc(meta.date || todayStr())}"></label>
      <label>Scadenza per tutti (facoltativa)<input name="expiry" type="date"></label>
      <p class="muted">Se vuota, la scadenza è data di acquisto + durata del catalogo; se manca, una stima per tipo di prodotto.</p>
      ${rc ? '<p class="muted">Nome · quantità · prezzo unitario (€)</p>' : ''}
      ${rows.map((r, i) => `<div class="bulk ${rc ? 'rc' : ''}"><input type="checkbox" name="c${i}" ${r.checked ? 'checked' : ''}><input name="n${i}" value="${esc(r.name)}"><input name="q${i}" type="number" step="any" min="0.01" value="${esc(r.qty)}">${rc ? `<input name="p${i}" type="number" step="0.01" min="0" value="${esc(r.price ?? '')}">${matchSelect(i, r.name)}` : ''}</div>`).join('')}
      <button class="btn primary wide">Aggiungi selezionati</button>
    </form>`);
}

/* ---------- importazione di liste (tabella incollata, CSV, TSV) ---------- */
const NOVAL = /^(n\.?\s?d\.?|n\/d|nd|da verificare|-+|—|\?)$/i;
const cleanCell = c => { c = String(c ?? '').replace(/\\?\*+/g, '').replace(/\s+/g, ' ').trim(); if (NOVAL.test(c)) return ''; return c.replace(/\s*\?$/, '').trim(); };
function splitRow(line, delim) {
  if (delim === '|') return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(x => x.trim());
  const out = []; let cur = '', q = false;
  for (const ch of line) {
    if (ch === '"') q = !q; else if (ch === delim && !q) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim()); return out;
}
const LISTCOLS = {
  name: /^(vino|nome|prodotto|name|descrizione|articolo)/, vintage: /^(annata|anno|vintage)/, producer: /^(produttore|cantina|azienda|marca|brand)/,
  region: /^(regione|origine|provenienza|zona)/, grape: /^(vitigno|vitigni|uvaggio|uve)/, price: /^(prezzo|costo|price)/, category: /^(categoria|tipo)/
};
function parseList(text) {
  const lines = String(text).split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(l));
  if (!lines.length) return { rows: [], wine: false };
  const f = lines[0], delim = f.includes('|') ? '|' : f.includes('\t') ? '\t' : (f.split(';').length > f.split(',').length ? ';' : ',');
  const grid = lines.map(l => splitRow(l, delim));
  const norm = c => c.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, '').trim();
  const idx = {}; grid[0].forEach((c, i) => { const n = norm(c); for (const k in LISTCOLS) if (idx[k] === undefined && LISTCOLS[k].test(n)) idx[k] = i; });
  let body = grid;
  if (idx.name !== undefined) body = grid.slice(1);
  else { const first = grid[0].findIndex(c => !/^\d+\.?$/.test(c.trim()) && c.trim()); idx.name = first < 0 ? 0 : first; }
  const rows = body.map(r => {
    const g = k => idx[k] === undefined ? '' : cleanCell(r[idx[k]]);
    let name = g('name'); if (!name) return null;
    const vm = g('vintage').match(/\b(19|20)\d{2}\b/), pm = g('price').match(/\d+(?:[.,]\d+)?/);
    return { name, vintage: vm ? vm[0] : '', producer: g('producer'), region: g('region'), grape: g('grape'), category: g('category'), estPrice: pm ? +pm[0].replace(',', '.') : '', checked: true };
  }).filter(Boolean);
  return { rows, wine: idx.grape !== undefined || idx.vintage !== undefined };
}
const importName = r => r.vintage && !r.name.includes(r.vintage) ? r.name + ' ' + r.vintage : r.name;
let importCtx = null;
function sheetImport() {
  openSheet(`<h2>Importa lista nel catalogo</h2>
    <p class="muted">Incolla una tabella (anche con le barre | di un documento), un CSV o un elenco di nomi, oppure scegli un file. Riconosco le colonne dall'intestazione: Vino/Nome, Annata, Produttore, Regione, Vitigno, Prezzo, Categoria.</p>
    <textarea id="itext" rows="8" placeholder="Incolla qui la lista…">${esc(ui.itext || '')}</textarea>
    <input type="file" id="itfile" accept=".csv,.tsv,.txt,.md,text/*" class="hidden">
    <div class="row-btns"><button type="button" class="btn" data-act="importFilePick">📄 Scegli un file</button><button type="button" class="btn primary" data-act="parseImport">Leggi la lista</button></div>`);
}
function sheetImportPreview(rows, wine) {
  importCtx = { rows };
  openSheet(`<h2>Controlla la lista (${rows.length})</h2>
    <form data-form="importList">
      <label>Categoria per tutti (se la riga non la indica)<input name="category" value="${wine ? 'Vino' : ''}"></label>
      <p class="muted">Vengono aggiunti al catalogo, non alle dispense. I prodotti già presenti sono deselezionati.</p>
      ${rows.map((r, i) => `<div class="imp"><div class="bulk"><input type="checkbox" name="c${i}" ${r.checked ? 'checked' : ''}><input name="n${i}" value="${esc(importName(r))}"></div>
        <small class="muted">${esc([r.producer, r.region, r.grape, r.estPrice !== '' ? '~' + money(r.estPrice) : ''].filter(Boolean).join(' · ') || 'nessun dettaglio')}${r.dup ? ' · <b>già in catalogo</b>' : ''}</small></div>`).join('')}
      <button class="btn primary wide">Aggiungi al catalogo</button>
    </form>`);
}

/* ---------- categorie: icona e colore ---------- */
const EMOJIS = ['🍷', '🍺', '🥛', '🧀', '🍝', '🍞', '🥩', '🥓', '🐟', '🥚', '🍎', '🥦', '🥕', '🍪', '🍫', '🥤', '☕', '🫒', '🧂', '🧴', '🧊', '🌱', '🐾', '🍕', '🍅', '🌶️', '🍯', '🥜', '🍿', '🧁', '🥫', '🛒'];
const CAT_PICK = [['vino-rosso', 'Vino rosso'], ['vino-rosato', 'Vino rosato'], ['vino-bianco', 'Vino bianco'], ['bollicine', 'Bollicine'], ['liquore', 'Liquori'], ['🚘', 'Auto'], ['🛵', 'Motorini'], ['⚕️', 'Farmacia'], ['🐝', 'Ape']].concat(EMOJIS);
const emoGrid = list => `<div class="emos">${list.map(it => { const [e, l] = Array.isArray(it) ? it : [it, '']; return `<button type="button" class="${l ? 'cap' : ''}" data-act="catEmo" data-e="${esc(e)}" title="${esc(l || emoName(e))}">${emoHtml(e)}${l ? `<small>${esc(l)}</small>` : ''}</button>`; }).join('')}</div>`;
const HUES = [0, 25, 45, 70, 130, 165, 195, 215, 260, 300, 330, 345];
function allCats() {
  const m = new Map();
  db.products.forEach(p => { if (p.category) m.set(catId(p.category), p.category); });
  (db.cats || []).forEach(c => m.set(c.id, c.name));
  return [...m.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}
function sheetCats() {
  const list = allCats();
  openSheet(`<h2>🎨 Categorie</h2>
    <p class="muted">Tocca una categoria per scegliere icona e colore: vale per tutti i prodotti di quella categoria, in tutte le schermate.</p>
    ${list.map(c => { const l = catLook({ category: c.name }), custom = (db.cats || []).some(x => x.id === c.id), n = db.products.filter(p => catId(p.category) === c.id && p.category).length;
      return `<button class="row" style="--h:${l.h}" data-act="catEdit" data-id="${esc(c.id)}" data-name="${esc(c.name)}"><span class="lead"><span class="th ph" style="--h:${l.h}">${emoHtml(l.e)}</span><span class="main"><b>${esc(c.name)}</b><small>${n} prodotti · ${custom ? 'personalizzata' : 'automatica'}</small></span></span><span>›</span></button>`; }).join('') || '<div class="empty">Nessuna categoria: aggiungine una qui sotto.</div>'}
    <form data-form="catNew" class="inline"><input name="name" placeholder="Nuova categoria…" required><button class="btn primary">+</button></form>`);
}
function styleForm(form, id, name, curE, autoE, h, hasH, resetAct, backAct, backLabel, pick) {
  return `<h2>${esc(name)}</h2>
    <form data-form="${form}" data-id="${esc(id)}" data-name="${esc(name)}" data-auto="${esc(autoE)}" data-hue="${h}">
      <div style="text-align:center"><span class="th ph big" id="cprev" style="--h:${h};font-size:38px;width:84px;height:84px;margin:0 auto 6px">${emoHtml(curE || autoE)}</span></div>
      <label>Icona (scrivi o scegli un'emoji)<input name="e" id="cemo" maxlength="14" value="${esc(curE || '')}" placeholder="automatica: ${esc(emoName(autoE))}"></label>
      ${emoGrid(pick)}
      <label>Colore</label>
      <div class="hues">${HUES.map(x => `<button type="button" data-act="catHue" data-h="${x}" style="background:hsl(${x} 65% 52%)" aria-label="colore"></button>`).join('')}</div>
      <input type="range" name="h" id="chue" min="0" max="359" value="${h}" style="padding:0">
      <input type="hidden" name="hset" id="chueset" value="${hasH ? 1 : 0}">
      <button class="btn primary wide">Salva</button>
      <button type="button" class="btn wide" data-act="${resetAct}" data-id="${esc(id)}" data-name="${esc(name)}">Ripristina automatico</button>
      <button type="button" class="btn wide" data-act="${backAct}">${backLabel}</button>
    </form>`;
}
function sheetCatEdit(id, name) {
  const cs = (db.cats || []).find(c => c.id === id), l = catLook({ category: name }), hasH = !!(cs && cs.h !== '' && cs.h != null);
  openSheet(styleForm('catStyle', id, name, cs && cs.e || '', autoLook({ category: name }).e, l.h, hasH, 'catReset', 'cats', '← Tutte le categorie', CAT_PICK));
}
function sheetPantryEdit(id) {
  const p = db.pantries.find(x => x.id === id); if (!p) return;
  const l = pantryLook(p), hasH = l.h !== null;
  openSheet(styleForm('pantryStyle', id, p.name, p.e || '', pantryEmoji(p.name), hasH ? l.h : 150, hasH, 'pReset', 'settings', '← Impostazioni', PANTRY_PICK));
}
function catPrev() {
  const pv = $('#cprev'); if (!pv) return;
  const f = pv.closest('form'), e = ($('#cemo').value || '').trim();
  pv.innerHTML = emoHtml(e || f.dataset.auto);
  pv.style.setProperty('--h', $('#chueset').value === '1' ? $('#chue').value : f.dataset.hue);
}

function settingsSheet() {
  openSheet(`<button type="button" class="btn" data-act="home" style="margin-bottom:10px">← Torna alla Home</button>
    <h2>Impostazioni</h2>
    <form data-form="settings">
      <label>Avvisa quando mancano (giorni) alla scadenza<input name="warn" type="number" min="1" max="60" value="${db.settings.warnDays}"></label>
      <button class="btn primary wide">Salva</button>
    </form>
    ${typeof syncSection === 'function' ? syncSection() : ''}
    <h3>Dispense</h3>
    ${db.pantries.map(p => `<div class="row" ${p.h !== undefined && p.h !== '' ? `style="--h:${p.h}"` : ''}><span class="lead"><span class="th ph" ${pStyle(p)}>${esc(pantryLook(p).e)}</span><span class="main"><b>${esc(p.name)}</b><small>${db.items.filter(i => i.pantryId === p.id).length} voci</small></span></span><span><button class="btn" data-act="pStyle" data-id="${p.id}" aria-label="Icona e colore">🎨</button> <button class="btn" data-act="pRename" data-id="${p.id}">Rinomina</button> <button class="btn danger" data-act="pDel" data-id="${p.id}">✕</button></span></div>`).join('')}
    <button class="btn wide" data-act="pAdd">+ Nuova dispensa</button>
    <h3>Categorie</h3>
    <button class="btn wide" data-act="cats">🎨 Icona e colore delle categorie</button>
    <h3>Avvisi</h3>
    <button class="btn wide" data-act="notif">${db.settings.notify ? '🔔 Avvisi attivi (tocca per ricontrollare)' : '🔔 Attiva avvisi sulle scadenze'}</button>
    <p class="muted">Gli avvisi compaiono quando apri l'app. Un'app web non può inviarli a telefono chiuso senza un server.</p>
    <h3>Backup</h3>
    <div class="row-btns"><button class="btn" data-act="export">Esporta</button><button class="btn" data-act="importPick">Importa</button></div>
    <input type="file" id="ifile" accept="application/json,.json" class="hidden">
    <p class="muted">Esporta un backup ogni tanto: è una copia di sicurezza dei tuoi dati.</p>
    <button class="btn primary wide" data-act="home">← Torna alla Home</button>`);
}

/* ---------- scontrino ---------- */
function parseReceipt(text, loose = false) {
  const skip = /(totale|subtotale|\biva\b|resto|contanti|bancomat|\bvisa\b|mastercard|pagamento|scontrino|documento|commerciale|arrotond|sconto|punti|\bcassa\b|\btel\b|p\.?\s?iva|cod\.?\s?fisc|importo|\beuro\b|\beur\b|grazie|arrivederci|operatore|\b(data|ora)\b|\bcarta fedelt)/i;
  const price = /\d+\s?[.,]\s?\d{2}\b/;
  const out = [];
  for (let l of String(text).split(/\r?\n/)) {
    l = l.replace(/€/g, ' ').trim();
    if (!l || skip.test(l)) continue;
    if (!loose && !price.test(l)) continue;
    let s = l;
    const pm = l.match(/\d+\s?[.,]\s?\d{2}\b/g);
    const lineTot = pm ? +pm[pm.length - 1].replace(/\s/g, '').replace(',', '.') : '';
    for (let i = 0; i < 2; i++) s = s.replace(/\s+-?\d+\s?[.,]\s?\d{2}\s*[A-Za-z]?\s*$/, '');
    let q = 1;
    const m = s.match(/^(\d{1,2})\s*[xX*]\s*(.+)$/);
    if (m) { q = +m[1]; s = m[2]; }
    s = s.replace(/[^\p{L}\p{N}\s.'%\/-]/gu, ' ').replace(/\s+/g, ' ').trim();
    if ((s.match(/\p{L}/gu) || []).length < 3) continue;
    out.push({ name: sentence(s), qty: q, price: lineTot !== '' && lineTot < 1000 ? +(lineTot / q).toFixed(2) : '', checked: !loose });
  }
  return out;
}
/* Negozio (intestazione) e data di acquisto letti dal testo dello scontrino. */
function parseReceiptMeta(text) {
  const lines = String(text).split(/\r?\n/).map(x => x.replace(/€/g, ' ').trim()).filter(Boolean);
  let shop = '';
  const bad = /(\bvia\b|viale|piazza|corso|strada|\bloc\b|localit|\btel\b|p\.?\s?iva|cod\.?\s?fisc|scontrino|documento|commerciale|\bcap\b|\d{5}|\d+\s?[.,]\s?\d{2}\b|www\.|@)/i;
  for (const l of lines.slice(0, 8)) {
    const letters = (l.match(/\p{L}/gu) || []).length, chars = l.replace(/\s/g, '').length;
    if (letters >= 3 && letters / chars >= 0.6 && !bad.test(l)) {
      shop = l.replace(/[^\p{L}\p{N}\s.'&-]/gu, ' ').replace(/\s+/g, ' ').trim().split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
      break;
    }
  }
  let date = '';
  const m = String(text).match(/\b(\d{1,2})\s?[\/.\-]\s?(\d{1,2})\s?[\/.\-]\s?(\d{4}|\d{2})\b/);
  if (m) {
    let y = +m[3]; if (y < 100) y += 2000;
    const mo = +m[2], dd = +m[1];
    if (mo >= 1 && mo <= 12 && dd >= 1 && dd <= 31 && y >= 2000) {
      const cand = y + '-' + pad(mo) + '-' + pad(dd);
      if (cand <= todayStr()) date = cand;
    }
  }
  return { shop, date };
}
/* Scala, porta in grigi e aumenta il contrasto: gli scontrini fotografati si leggono molto meglio. */
async function prepOcr(file, rot = 0, invert = false) {
  const bmp = await createImageBitmap(file);
  const turn = rot % 180 !== 0, w0 = turn ? bmp.height : bmp.width, h0 = turn ? bmp.width : bmp.height;
  let k = Math.min(2.5, Math.max(0.3, 1600 / w0));
  if (h0 * k > 5000) k = 5000 / h0;
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.save(); x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 180);
  x.drawImage(bmp, -bmp.width * k / 2, -bmp.height * k / 2, bmp.width * k, bmp.height * k);
  x.restore();
  if (bmp.close) bmp.close();
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data, hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) { const g = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) | 0; d[i] = d[i + 1] = d[i + 2] = g; hist[g]++; }
  const n = c.width * c.height; let lo = 0, hi = 255, acc = 0;
  while (lo < 255 && (acc += hist[lo]) < n * 0.01) lo++;
  acc = 0; while (hi > 0 && (acc += hist[hi]) < n * 0.01) hi--;
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) { let v = Math.max(0, Math.min(255, ((d[i] - lo) * 255 / span) | 0)); if (invert) v = 255 - v; d[i] = d[i + 1] = d[i + 2] = v; }
  x.putImageData(im, 0, 0);
  return c;
}
async function loadTesseract() {
  if (window.Tesseract) return;
  await new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    s.onload = res; s.onerror = () => rej(new Error('libreria OCR non raggiungibile'));
    document.head.appendChild(s);
  });
}
const linesOf = data => {
  if (data.lines && data.lines.length) return data.lines;
  const out = []; (data.blocks || []).forEach(b => (b.paragraphs || []).forEach(p => (p.lines || []).forEach(l => out.push(l)))); return out;
};
/* Quanto testo sicuro c'è nel risultato (lettere nelle righe affidabili): serve a scegliere l'orientamento giusto. */
const labelScore = data => {
  const ls = linesOf(data);
  if (!ls.length) return Math.floor(((data.text || '').match(/\p{L}/gu) || []).length / 2);
  return ls.filter(l => l.confidence > 50).reduce((a, l) => a + (String(l.text).match(/\p{L}/gu) || []).length, 0);
};
function labelStatus(msg) { ui.lstat = msg; const el = $('#lstat'); if (el) el.textContent = msg; document.querySelectorAll('.sst').forEach(x => { if (x.textContent) x.textContent = msg; }); }
/* Legge il testo di un'etichetta: foto ridotta e a contrasto, testo sparso, e se serve ruotata o a colori invertiti (scritte chiare su fondo scuro). */
async function labelOcr(file) {
  let worker = null, best = null, cur = '';
  try {
    labelStatus('Preparo la foto…');
    await loadTesseract();
    labelStatus('Scarico il lettore di testo (solo la prima volta)…');
    worker = await window.Tesseract.createWorker('ita+eng', 1, {
      logger: m => { if (m.status === 'recognizing text') labelStatus(`${cur}Lettura in corso… ${Math.round(m.progress * 100)}%`); }
    });
    try { await worker.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' }); } catch (e) { /* parametri non supportati */ }
    for (const [rot, inv] of [[0, false], [0, true], [90, false], [270, false], [180, false]]) {
      cur = best ? 'Poco testo, provo un altro orientamento. ' : '';
      const img = await prepOcr(file, rot, inv).catch(() => file);
      try {
        const pc = document.createElement('canvas'), q = Math.min(1, 600 / Math.max(img.width, img.height));
        pc.width = Math.round(img.width * q); pc.height = Math.round(img.height * q);
        pc.getContext('2d').drawImage(img, 0, 0, pc.width, pc.height);
        const pv = $('#lprev'); if (pv) pv.innerHTML = `<img class="rprev" alt="" src="${pc.toDataURL('image/jpeg', 0.6)}">`;
      } catch (e) { /* senza anteprima */ }
      const { data } = await worker.recognize(img);
      const sc = labelScore(data);
      if (!best || sc > best.sc) best = { data, sc };
      if (sc >= 12) break;
    }
    const r = parseLabel(best.data);
    labelStatus(best.sc >= 6 ? 'Testo letto: controlla il nome prima di salvare.' : 'Testo poco leggibile: avvicinati, tieni l\'etichetta dritta, a fuoco e senza riflessi.');
    return r;
  } catch (e) {
    labelStatus('Lettura non riuscita: ' + (e && e.message ? e.message : 'errore') + '. Controlla la connessione.');
    return { name: '', category: '', hint: '' };
  } finally { if (worker) worker.terminate().catch(() => { /* già chiuso */ }); }
}
/* Estrae nome, annata e categoria dal risultato OCR di un'etichetta. */
function parseLabel(data) {
  const text = data.text || '';
  let raw = linesOf(data);
  if (!raw.length) raw = text.split(/\r?\n/).map((t, k) => ({ text: t, bbox: { y0: k * 10, y1: k * 10 + 1 }, confidence: 100 }));
  const lines = raw.map(l => ({
    t: String(l.text || '').replace(/[^\p{L}\p{N}\s.'&-]/gu, ' ').replace(/\s+/g, ' ').trim(),
    h: l.bbox.y1 - l.bbox.y0, y: l.bbox.y0, c: l.confidence
  })).filter(l => l.c > 40 && (l.t.match(/\p{L}/gu) || []).length >= 3);
  // le scritte più grandi sono di solito produttore e nome del prodotto
  const top = lines.sort((a, b) => b.h - a.h).slice(0, 2).sort((a, b) => a.y - b.y);
  let name = top.map(l => l.t).join(' ').split(' ').filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  const year = (text.match(/\b(19[5-9]\d|20[0-3]\d)\b/) || [])[0];
  const wine = /\b(vino|doc|docg|igt|igp|rosso|bianco|rosato|riserva|cantina|vitigno|spumante|barolo|chianti|prosecco|brunello|vol)\b/i.test(text);
  if (name && year && wine) name += ' ' + year;
  const hint = text.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 6).join(' · ').slice(0, 200);
  return { name, category: wine ? 'Vino' : '', hint };
}
async function labelPhoto(file) {
  if (!file) return;
  toast('Leggo l\'etichetta… può richiedere qualche secondo');
  let thumb = ''; try { thumb = await makeThumb(file); } catch (e) { /* senza miniatura */ }
  // 1) se nella foto c'è un codice a barre lo catturo
  const code = await barcodeFromFile(file);
  if (code) {
    const known = db.products.find(x => x.barcode === code);
    if (known) return openAdd({ productId: known.id, thumb });
  }
  // 2) nome da Open Food Facts, altrimenti OCR dell'etichetta
  let r = { name: '', category: '', hint: '' };
  if (code && /^\d{6,14}$/.test(code)) r.name = (await lookupOFF(code)).name || '';
  if (!r.name) {
    r = await labelOcr(file);
  }
  if (!r.name) toast('Etichetta poco leggibile: inserisci il nome a mano');
  openAdd({ name: r.name, barcode: code || '', category: r.category, hint: r.hint, unit: 'pz', thumb });
}
function ocrStatus(msg) {
  ui.rstat = msg;
  const el = $('#rstat'); if (el) el.textContent = msg;
}
/* Legge lo scontrino. Con rot = null prova da sola gli orientamenti (0°, 90°, 270°, 180°) finché trova dei prodotti:
   le foto scattate in app possono arrivare ruotate rispetto a quelle della galleria. */
async function ocr(file, rot = null) {
  if (!file) return;
  ui.rfile = file;
  const rots = rot === null ? [0, 90, 270, 180] : [rot];
  let worker = null, best = null, cur = '';
  try {
    ocrStatus('Preparo la foto…');
    await loadTesseract();
    ocrStatus('Scarico il lettore di testo (solo la prima volta)…');
    worker = await window.Tesseract.createWorker('ita', 1, {
      logger: m => { if (m.status === 'recognizing text') ocrStatus(`${cur}Lettura in corso… ${Math.round(m.progress * 100)}%`); }
    });
    try { await worker.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1' }); } catch (e) { /* parametri non supportati */ }
    for (const r of rots) {
      cur = r === 0 ? '' : 'Nessun prodotto trovato, provo a ruotare la foto. ';
      const img = await prepOcr(file, r).catch(() => file);
      let preview = '';
      try { // anteprima = ciò che il lettore vede davvero (grigi, contrasto, orientamento)
        const pc = document.createElement('canvas'), q = Math.min(1, 800 / Math.max(img.width, img.height));
        pc.width = Math.round(img.width * q); pc.height = Math.round(img.height * q);
        pc.getContext('2d').drawImage(img, 0, 0, pc.width, pc.height);
        preview = pc.toDataURL('image/jpeg', 0.6);
        ui.rimg = preview; const pv = $('#rprev'); if (pv) pv.innerHTML = `<img class="rprev" alt="" src="${preview}">`;
      } catch (e) { /* senza anteprima */ }
      const { data } = await worker.recognize(img);
      const text = (data.text || '').trim();
      const score = parseReceipt(text).length, letters = (text.match(/\p{L}/gu) || []).length;
      if (!best || score > best.score || (score === best.score && letters > best.letters)) best = { text, score, letters, rot: r, preview };
      if (score >= 2) break;
    }
    ui.rtext = best.text; ui.rrot = best.rot; ui.rimg = best.preview;
    const righe = best.text ? best.text.split(/\r?\n/).filter(x => x.trim()).length : 0;
    const gir = best.rot ? ` (foto ruotata di ${best.rot}°)` : '';
    ocrStatus(best.score ? `Letto: ${righe} righe, ${best.score} prodotti riconosciuti${gir}. Controlla il testo e premi «Analizza testo».`
      : best.letters > 15 ? `Letto: ${righe} righe ma nessun prezzo riconosciuto${gir}. Correggi il testo o premi «Analizza testo» per sceglierle tu.`
      : 'Nessun testo riconosciuto: scatta più vicino, con lo scontrino disteso, a fuoco e con buona luce.');
    render();
  } catch (e) {
    ocrStatus('Lettura non riuscita: ' + (e && e.message ? e.message : 'errore') + '. Controlla la connessione, oppure incolla il testo a mano.');
  } finally { if (worker) worker.terminate().catch(() => { /* già chiuso */ }); }
}

/* ---------- azioni (click) ---------- */
const actions = {
  tab(d) { ui.tab = d.t; render(); },
  go(d) { if (ui.tab === 'home') { try { history.pushState({ s: 'sec' }, ''); } catch (e) { /* ok */ } } ui.tab = d.t; render(); window.scrollTo(0, 0); },
  goHome() { navHome(); },
  close() { closeSheet(); },
  home() { closeSheet(); navHome(); },
  settings() { settingsSheet(); },
  trophy() { trophySheet(); },
  pantry(d) { ui.pantry = d.id; ui.cat = ''; render(); },
  ftoggle(d) { const k = d.w === 'inv' ? 'fopen' : 'cfopen'; ui[k] = !ui[k]; render(); },
  freset(d) { if (d.w === 'inv') { ui.cat = ''; ui.sort = 'exp'; } else { ui.ccat = ''; ui.csort = 'name'; } render(); },
  catf(d) { const k = d.w === 'inv' ? 'cat' : 'ccat'; ui[k] = ui[k] === d.id ? '' : d.id; render(); },
  mic(d, b) { voiceInto(d.for, b); },
  camSearch(d) { camSearch(d.for); },
  mode(d) { ui.addMode = d.m; render(); },
  camStart() { startCamera(); },
  camStop() { stopCamera(); },
  pickPhotoG() { stopCamera(); $('#pfile2').click(); },
  pickLabel() { capturePhoto(labelPhoto, 'lfile'); },
  pickLabelG() { $('#lfile2').click(); },
  pickThumb() { const c = $('#tchoice'); c.classList.remove('hidden'); c.style.display = c.style.display === 'flex' ? 'none' : 'flex'; },
  thumbCam() { $('#tchoice').style.display = 'none'; capturePhoto(setThumbFile, 'tfile'); },
  thumbGal() { $('#tchoice').style.display = 'none'; $('#tfile').click(); },
  zoom(d, b, e) { e.preventDefault(); zoomPhoto(d.pid); },
  zoomPrev(d, b, e) { e.preventDefault(); zoomPhoto(d.pid, d.hid); },
  newItem() { openAdd({}); },
  addProd(d) { openAdd({ productId: d.id }); },
  addDays(d) { const e = $('#exp'); if (e) { e.value = addDays(+d.d); e.dataset.auto = ''; } },
  rotRec() { if (ui.rfile) ocr(ui.rfile, ((ui.rrot || 0) + 90) % 360); },
  pickReceipt() { capturePhoto(ocr, 'rfile'); },
  pickReceiptG() { $('#rfile2').click(); },
  parseReceipt() {
    let rows = parseReceipt(ui.rtext);
    if (!rows.length) {
      rows = parseReceipt(ui.rtext, true);
      if (!rows.length) return toast('Nessuna riga utilizzabile: controlla o correggi il testo');
      toast('Non ho trovato prezzi: spunta tu le righe che sono prodotti');
    }
    sheetBulk(rows, 'Prodotti dallo scontrino', 'receipt', parseReceiptMeta(ui.rtext));
  },
  shopToStock() {
    if (!db.shopping.length) return toast('La lista spesa è vuota');
    const any = db.shopping.some(s => s.done);
    sheetBulk(db.shopping.map(s => ({ name: s.name, qty: s.qty, checked: any ? s.done : true, shopId: s.id, productId: s.productId })), 'Dalla lista spesa', 'shop');
  },
  item(d) { sheetItem(d.id); },
  use1(d) {
    const it = db.items.find(i => i.id === d.id); if (!it) return;
    const p = prod(it.productId), gm = gameConsume(it), gone = takeStock(it, Math.min(1, it.qty));
    save(); closeSheet(); render();
    if (gone) toast(`${p.name} finito · ${gm}`, 'Aggiungi alla spesa', () => { addShop(p.name, 1, p.id); save(); render(); });
    else toast(gm);
  },
  removeForm(d) { sheetRemove(d.id); },
  moveForm(d) { sheetMove(d.id); },
  editForm(d) { sheetEdit(d.id); },
  delItem(d) { db.items = db.items.filter(i => i.id !== d.id); save(); closeSheet(); render(); },
  product(d) { sheetProduct(d.id); },
  newProduct() { sheetProduct(''); },
  cats() { sheetCats(); },
  pStyle(d) { sheetPantryEdit(d.id); },
  pReset(d) { const p = db.pantries.find(x => x.id === d.id); if (p) { delete p.e; delete p.h; save(); render(); settingsSheet(); toast('Dispensa tornata automatica'); } },
  catEdit(d) { sheetCatEdit(d.id, d.name); },
  catEmo(d) { $('#cemo').value = d.e; catPrev(); },
  catHue(d) { $('#chue').value = d.h; $('#chueset').value = 1; catPrev(); },
  catReset(d) { db.cats = (db.cats || []).filter(c => c.id !== d.id); save(); render(); sheetCats(); toast('Categoria tornata automatica'); },
  level(d) { setLevel(d.id, +d.v); },
  importList() { sheetImport(); },
  importFilePick() { $('#itfile').click(); },
  parseImport() {
    const { rows, wine } = parseList($('#itext').value);
    if (!rows.length) return toast('Nessuna riga riconosciuta: controlla il testo');
    rows.forEach(r => { r.dup = matchProduct(importName(r)).kind === 'known'; if (r.dup) r.checked = false; });
    sheetImportPreview(rows, wine);
  },
  prodToShop(d) { const p = prod(d.id); addShop(p.name, 1, p.id); save(); closeSheet(); toast('Aggiunto alla lista spesa'); render(); },
  prodDel(d) {
    const n = db.items.filter(i => i.productId === d.id).length;
    if (!confirm(n ? `Il prodotto ha ${n} voci in dispensa: verranno eliminate. Continuare?` : 'Eliminare il prodotto?')) return;
    const gone = prod(d.id);
    db.items = db.items.filter(i => i.productId !== d.id);
    db.products = db.products.filter(p => p.id !== d.id);
    dropPhoto(d.id);
    if (gone) (gone.prev || []).forEach(h => dropPhoto(photoKey(d.id, h.id)));
    save(); closeSheet(); render();
  },
  shopDone(d) { const s = db.shopping.find(x => x.id === d.id); if (s) { s.done = !s.done; save(); render(); } },
  shopDel(d) { db.shopping = db.shopping.filter(s => s.id !== d.id); save(); render(); },
  shopClear() { db.shopping = db.shopping.filter(s => !s.done); save(); render(); },
  shopLow() {
    let n = 0;
    for (const p of db.products) {
      if (!p.minStock) continue;
      const missing = p.minStock - stockOf(p.id);
      if (missing > 0 && !db.shopping.some(s => !s.done && s.productId === p.id)) { addShop(p.name, +missing.toFixed(2), p.id); n++; }
    }
    save(); render(); toast(n ? `${n} prodotti aggiunti` : 'Nessun prodotto sotto scorta (imposta la scorta minima nel catalogo)');
  },
  async notif() {
    if (!('Notification' in window)) return toast('Notifiche non supportate');
    const r = await Notification.requestPermission();
    db.settings.notify = r === 'granted'; save();
    toast(r === 'granted' ? 'Avvisi attivi' : 'Permesso negato');
    closeSheet(); render(); notifyExpiring(true);
  },
  pAdd() { const n = (prompt('Nome della nuova dispensa') || '').trim(); if (n) { db.pantries.push({ id: uid(), name: n }); save(); settingsSheet(); render(); } },
  pRename(d) { const p = db.pantries.find(x => x.id === d.id); const n = (prompt('Nuovo nome', p.name) || '').trim(); if (n) { p.name = n; save(); settingsSheet(); render(); } },
  pDel(d) {
    if (db.pantries.length < 2) return toast('Serve almeno una dispensa');
    if (db.items.some(i => i.pantryId === d.id)) return toast('Sposta o rimuovi prima i prodotti contenuti');
    if (!confirm('Eliminare la dispensa?')) return;
    db.pantries = db.pantries.filter(p => p.id !== d.id);
    if (ui.pantry === d.id) ui.pantry = 'all';
    if (db.settings.lastPantry === d.id) db.settings.lastPantry = db.pantries[0].id;
    save(); settingsSheet(); render();
  },
  export() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }));
    a.download = `dispensa-backup-${todayStr()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
  },
  importPick() { $('#ifile').click(); }
};

/* ---------- invio moduli ---------- */
const forms = {
  code(f, fd) { const c = (fd.get('code') || '').trim(); if (c) handleCode(c); f.reset(); },
  addStock(f, fd) {
    const name = fd.get('name').trim(); if (!name) return;
    const existing = fd.get('pid') ? prod(fd.get('pid')) : null;
    const cat = fd.get('category').trim();
    const p = existing || ensureProduct({ name, barcode: fd.get('barcode'), category: cat, unit: fd.get('unit') });
    if (fd.get('barcode') && !p.barcode) p.barcode = fd.get('barcode');
    if (fd.get('thumb') && !p.thumb) { p.thumb = fd.get('thumb'); keepFull(p.id, p.thumb); }
    if (cat) p.category = cat;
    if (existing) { const old = p.name; p.name = name; syncShopping(p, old); }
    const exp = fd.get('expiry');
    const bought = fd.get('bought') || todayStr();
    if (exp && !p.shelfDays) { const d = daysBetween(bought, exp); if (d > 0) p.shelfDays = d; }
    noteBuy(p, bought);
    const pantry = fd.get('pantry');
    addStockItem(p.id, pantry, +fd.get('qty'), exp, bought, +fd.get('level') || 100);
    db.settings.lastPantry = pantry; save(); closeSheet(); render();
    toast(`${name} aggiunto in ${pName(pantry)}`);
  },
  remove(f, fd) {
    const it = db.items.find(i => i.id === f.dataset.id); if (!it) return;
    const p = prod(it.productId), qty = Math.min(+fd.get('qty'), it.qty);
    const gm = gameConsume(it), gone = takeStock(it, qty);
    if (gone && fd.get('shop')) addShop(p.name, 1, p.id);
    save(); closeSheet(); render(); toast(gm);
  },
  move(f, fd) {
    const it = db.items.find(i => i.id === f.dataset.id); if (!it) return;
    const to = fd.get('to'), qty = Math.min(+fd.get('qty'), it.qty), exp = it.expiry, pid = it.productId;
    const bt = it.bought, lv = it.level; takeStock(it, qty); addStockItem(pid, to, qty, exp, bt, lv);
    save(); closeSheet(); render(); toast(`Spostato in ${pName(to)}`);
  },
  editItem(f, fd) {
    const it = db.items.find(i => i.id === f.dataset.id); if (!it) return;
    db.items = db.items.filter(i => i.id !== it.id);
    addStockItem(it.productId, fd.get('pantry'), +fd.get('qty'), fd.get('expiry'), it.bought, it.level);
    save(); closeSheet(); render();
  },
  product(f, fd) {
    const id = f.dataset.id;
    const v = { name: fd.get('name').trim(), barcode: fd.get('barcode').trim(), category: fd.get('category').trim(), unit: fd.get('unit'), shelfDays: +fd.get('shelfDays') || 0, minStock: +fd.get('minStock') || 0 };
    if (!v.name) return;
    const lp = fd.get('lastPrice');
    v.lastPrice = lp !== '' && !isNaN(+lp) ? +(+lp).toFixed(2) : ''; const ep = fd.get('estPrice'); v.estPrice = ep !== '' && !isNaN(+ep) ? +(+ep).toFixed(2) : '';
    v.producer = (fd.get('producer') || '').trim(); v.region = (fd.get('region') || '').trim(); v.grape = (fd.get('grape') || '').trim(); v.vintage = (fd.get('vintage') || '').trim();
    v.aliases = [...new Set((fd.get('aliases') || '').split(';').map(nameKey).filter(Boolean))].slice(0, 10); v.lastShop = (fd.get('lastShop') || '').trim(); v.lastBuy = fd.get('lastBuy') || '';
    const newThumb = fd.get('thumb');
    let pr, oldName = '';
    if (id) {
      pr = prod(id); oldName = pr.name; Object.assign(pr, v);
      if (newThumb && newThumb !== pr.thumb) setMainPhoto(pr, newThumb);
    } else {
      if (newThumb) v.thumb = newThumb;
      pr = Object.assign({ id: uid(), ts: Date.now() }, v); db.products.push(pr);
      if (newThumb) keepFull(pr.id, newThumb);
    }
    if (id) syncShopping(pr, oldName);
    save(); closeSheet(); render();
  },
  shopAdd(f, fd) { addShop(fd.get('name').trim(), +fd.get('qty') || 1, ''); save(); render(); },
  bulk(f, fd) {
    const { rows, source } = bulkCtx, pantry = fd.get('pantry'), common = fd.get('expiry'), bought = fd.get('bought') || todayStr(), shop = (fd.get('shop') || '').trim();
    let n = 0;
    rows.forEach((r, i) => {
      if (!fd.get('c' + i)) return;
      const name = (fd.get('n' + i) || '').trim(), qty = +fd.get('q' + i) || 1;
      if (!name) return;
      const sel = source === 'receipt' ? fd.get('m' + i) : '';
      const p = r.productId && prod(r.productId) ? prod(r.productId) : (sel && prod(sel)) ? prod(sel) : ensureProduct({ name, unit: 'pz' });
      if (sel && prod(sel)) learnAlias(p, name);
      noteBuy(p, bought, source === 'receipt' ? fd.get('p' + i) : undefined, source === 'receipt' ? shop : '');
      addStockItem(p.id, pantry, qty, common || calcExpiry(p, name, p.category, bought), bought);
      if (source === 'shop' && r.shopId) db.shopping = db.shopping.filter(s => s.id !== r.shopId);
      n++;
    });
    db.settings.lastPantry = pantry; save(); closeSheet();
    if (source === 'receipt') { ui.rtext = ''; ui.rimg = ''; ui.rstat = ''; ui.rfile = null; }
    ui.tab = 'inv'; ui.pantry = 'all'; render(); toast(`${n} prodotti aggiunti`);
  },
  importList(f, fd) {
    const { rows } = importCtx, cat = (fd.get('category') || '').trim();
    let added = 0, upd = 0;
    rows.forEach((r, i) => {
      if (!fd.get('c' + i)) return;
      const name = (fd.get('n' + i) || '').trim(); if (!name) return;
      const ex = matchProduct(name), p0 = ex.kind === 'known' ? ex.sel : null;
      const extra = { vintage: r.vintage, producer: r.producer, region: r.region, grape: r.grape, estPrice: r.estPrice };
      if (p0) { for (const k in extra) if (extra[k] !== '' && !p0[k]) p0[k] = extra[k]; if (!p0.category && (r.category || cat)) p0.category = r.category || cat; upd++; return; }
      const p = { id: uid(), name, barcode: '', category: r.category || cat, unit: 'pz', shelfDays: 0, minStock: 0, ts: Date.now() };
      for (const k in extra) if (extra[k] !== '') p[k] = extra[k];
      p.ts = Date.now(); db.products.push(p); added++;
    });
    save(); closeSheet(); ui.tab = 'cat'; ui.cq = ''; render();
    toast(`${added} prodotti aggiunti al catalogo${upd ? `, ${upd} aggiornati` : ''}`);
  },
  pantryStyle(f, fd) {
    const p = db.pantries.find(x => x.id === f.dataset.id); if (!p) return;
    const e = (fd.get('e') || '').trim();
    if (e) p.e = e; else delete p.e;
    if (fd.get('hset') === '1') p.h = +fd.get('h'); else delete p.h;
    save(); render(); settingsSheet();
  },
  catNew(f, fd) {
    const n = (fd.get('name') || '').trim(); if (n) sheetCatEdit(catId(n), n);
  },
  catStyle(f, fd) {
    const id = f.dataset.id, name = f.dataset.name, e = (fd.get('e') || '').trim(), h = fd.get('hset') === '1' ? +fd.get('h') : '';
    db.cats = (db.cats || []).filter(c => c.id !== id);
    if (e || h !== '') db.cats.push({ id, name, e, h });
    save(); render(); sheetCats();
  },
  settings(f, fd) { db.settings.warnDays = Math.max(1, +fd.get('warn') || 3); save(); closeSheet(); render(); }
};

function importFile(file) {
  if (!file) return;
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const d = JSON.parse(rd.result);
      if (!d.pantries || !d.products || !d.items) throw new Error('formato non valido');
      if (!confirm('Sostituire tutti i dati attuali con il backup?')) return;
      db = Object.assign(defaults(), d); save(); closeSheet(); render(); toast('Backup importato');
    } catch (e) { toast('File non valido: ' + e.message); }
  };
  rd.readAsText(file);
}

/* ---------- avvisi ---------- */
async function notifyExpiring(force) {
  if (!db.settings.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  if (!force && db.settings.lastNotify === todayStr()) return;
  const c = counts(); if (!c.exp && !c.soon) return;
  const body = [c.exp ? `${c.exp} scaduti` : '', c.soon ? `${c.soon} in scadenza entro ${db.settings.warnDays} giorni` : ''].filter(Boolean).join(' · ');
  db.settings.lastNotify = todayStr(); save();
  try {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.ready;
    if (reg) reg.showNotification('Dispensa', { body, icon: 'icon-192.png', tag: 'expiry' });
    else new Notification('Dispensa', { body });
  } catch (e) { /* notifica non disponibile */ }
}

/* ---------- eventi globali ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && actions[b.dataset.act]) actions[b.dataset.act](b.dataset, b, e);
});
document.addEventListener('submit', e => {
  const f = e.target;
  if (f.dataset.form && forms[f.dataset.form]) { e.preventDefault(); forms[f.dataset.form](f, new FormData(f)); }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q') { ui.q = t.value; $('#list').innerHTML = invList(); }
  else if (t.id === 'cq') { ui.cq = t.value; $('#clist').innerHTML = catList(); }
  else if (t.id === 'mq') { ui.mq = t.value; $('#mres').innerHTML = manualRes(); }
  else if (t.id === 'psel') { ui.pantry = t.value; ui.cat = ''; render(); }
  else if (t.id === 'sort') { ui.sort = t.value; $('#list').innerHTML = invList(); }
  else if (t.id === 'csort') { ui.csort = t.value; $('#clist').innerHTML = catList(); }
  else if (t.id === 'rtext') ui.rtext = t.value;
  else if (t.id === 'itext') ui.itext = t.value;
  else if (t.id === 'cemo') catPrev();
  else if (t.id === 'chue') { $('#chueset').value = 1; catPrev(); }
  else if (t.id === 'exp') t.dataset.auto = '';
});
document.addEventListener('change', e => {
  if (e.target.id === 'buy') {
    const x = $('#exp'), f = e.target.form;
    if (x && x.dataset.auto === '1' && f) {
      const pid = f.elements.pid && f.elements.pid.value, pr = pid ? prod(pid) : null;
      x.value = calcExpiry(pr, f.elements.name.value, f.elements.category.value, e.target.value);
    }
  }
  if (e.target.id === 'pfile2') { scanPhoto(e.target.files[0]); e.target.value = ''; }
  if (e.target.id === 'tfile') {
    const f = e.target.files[0]; e.target.value = '';
    if (f) setThumbFile(f);
  }
  if (e.target.id === 'lfile' || e.target.id === 'lfile2') { labelPhoto(e.target.files[0]); e.target.value = ''; }
  if (e.target.id === 'rfile' || e.target.id === 'rfile2') { ocr(e.target.files[0]); e.target.value = ''; }
  if (e.target.id === 'ifile') importFile(e.target.files[0]);
  if (e.target.id === 'itfile') {
    const f = e.target.files[0]; e.target.value = '';
    if (f) f.text().then(t => { ui.itext = t; $('#itext').value = t; }).catch(() => toast('File non leggibile'));
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCamera(); else { gameTick(); render(); notifyExpiring(); }
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
gameTick();
render();
notifyExpiring();
