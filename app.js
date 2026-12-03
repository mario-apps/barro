/* =========================================================
   Barro Ana Lucía — pedidos, muestras, inventario y catálogo
   Datos en el teléfono: textos en localStorage, fotos en IndexedDB.
   ========================================================= */
'use strict';

const STORE_KEY = 'barro-app-v1';
const EST_MUESTRA = ['Por enviar', 'Enviada', 'Aprobada', 'Rechazada'];
const EST_PEDIDO = ['Cotizado', 'Confirmado', 'En producción', 'Listo', 'Entregado', 'Cancelado'];
const CERRADOS = ['Entregado', 'Cancelado', 'Rechazada'];

/* ---------- Utilidades ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const parseD = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fmtD = (s) => (s ? parseD(s).toLocaleDateString('es-GT', { day: 'numeric', month: 'short', year: parseD(s).getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }) : '—');
const fmtLong = (s) => cap(parseD(s).toLocaleDateString('es-GT', { weekday: 'long', day: 'numeric', month: 'long' }));
const money = (n) => 'Q' + Number(n || 0).toLocaleString('es-GT', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? 0 : n; };
const daysTo = (s) => Math.round((parseD(s) - parseD(today())) / 86400000);

/* ---------- Fotos (IndexedDB) ---------- */
let dbp;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('barro-fotos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('fotos');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('fotos', mode);
    const req = fn(tx.objectStore('fotos'));
    tx.oncomplete = () => res(req && req.result);
    tx.onerror = () => rej(tx.error);
  });
}
const fotoPut = (id, blob) => idb('readwrite', (s) => s.put(blob, id));
const fotoGet = (id) => idb('readonly', (s) => s.get(id));
const fotoDel = (id) => idb('readwrite', (s) => s.delete(id));
const fotoKeys = () => idb('readonly', (s) => s.getAllKeys());
const urlCache = new Map();
async function fotoURL(id) {
  if (!id) return null;
  if (urlCache.has(id)) return urlCache.get(id);
  try {
    const b = await fotoGet(id);
    if (!b) return null;
    const u = URL.createObjectURL(b);
    urlCache.set(id, u);
    return u;
  } catch (e) { return null; }
}
/* Reduce la foto a máx. 1280 px para que no llene el teléfono */
function comprimir(file, max = 1280, q = 0.82) {
  return new Promise((res, rej) => {
    const img = new Image();
    const u = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(u);
      c.toBlob((b) => (b ? res(b) : rej(new Error('foto'))), 'image/jpeg', q);
    };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('foto')); };
    img.src = u;
  });
}
async function guardarFoto(file) {
  const blob = await comprimir(file);
  const id = 'f_' + uid();
  await fotoPut(id, blob);
  return id;
}
/* Pone las fotos en las <img data-foto> o <div data-fotobg> después de dibujar */
function hidratar(root = document) {
  $$('[data-foto]', root).forEach(async (el) => {
    const u = await fotoURL(el.dataset.foto);
    if (!u) return;
    if (el.tagName === 'IMG') el.src = u;
    else el.innerHTML = `<img src="${u}" alt="">`;
  });
}
const fotoBox = (id, emoji = '🏺', cls = 'thumb') => (id ? `<div class="${cls}" data-foto="${id}">${emoji}</div>` : `<div class="${cls}">${emoji}</div>`);

/* ---------- Estado ---------- */
let state;
let ui = { tab: 'inicio', filtroPed: 'activos', qPed: '', qProd: '', catProd: 'Todas', qCli: '' };

function defaultState() {
  return {
    settings: { name: 'Barro Ana Lucía', owner: 'Ana Lucía', phone: '', phoneCode: '502', lowStock: 3 },
    productos: [], clientes: [], pedidos: [],
    meta: { seqP: 0, seqM: 0 },
  };
}
function load() {
  try { const raw = localStorage.getItem(STORE_KEY); state = raw ? JSON.parse(raw) : null; } catch (e) { state = null; }
  const fresh = !state;
  if (fresh) state = defaultState();
  state.settings = { ...defaultState().settings, ...state.settings };
  state.meta = { ...defaultState().meta, ...state.meta };
  return fresh;
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
  catch (e) { toast('No se pudo guardar en el teléfono'); }
}
const prod = (id) => state.productos.find((p) => p.id === id);
const cli = (id) => state.clientes.find((c) => c.id === id);
const ped = (id) => state.pedidos.find((p) => p.id === id);
const subtotal = (it) => num(it.cantidad) * num(it.precio);
const total = (p) => p.items.reduce((t, it) => t + subtotal(it), 0);
const pagado = (p) => (p.pagos || []).reduce((t, x) => t + num(x.monto), 0);
const saldo = (p) => Math.max(0, total(p) - pagado(p));
const activo = (p) => !CERRADOS.includes(p.estado) && !(p.tipo === 'muestra' && p.convertidaA);
const stockTotal = (pr) => pr.medidas.reduce((t, m) => t + num(m.stock), 0);
const desde = (pr) => { const ps = pr.medidas.map((m) => num(m.precio)).filter((x) => x > 0); return ps.length ? Math.min(...ps) : 0; };
const categorias = () => [...new Set(state.productos.map((p) => p.categoria).filter(Boolean))].sort();
const primeraFoto = (p) => (p.items.find((i) => i.fotoId) || {}).fotoId || (p.items.map((i) => prod(i.productoId)?.fotoId).find(Boolean));

function fotoEnUso(id) {
  return state.productos.some((p) => p.fotoId === id) ||
    state.pedidos.some((p) => p.items.some((i) => i.fotoId === id) || (p.comentarios || []).some((c) => c.fotoId === id));
}
async function limpiarFotos(ids) {
  for (const id of ids) if (id && !fotoEnUso(id)) { try { await fotoDel(id); urlCache.delete(id); } catch (e) {} }
}

/* ---------- Datos de ejemplo (con dibujos de barro) ---------- */
function dibujo(tipo, tono) {
  const c = document.createElement('canvas'); c.width = 800; c.height = 800;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, 800); bg.addColorStop(0, '#f7efe7'); bg.addColorStop(1, '#e9dacb');
  g.fillStyle = bg; g.fillRect(0, 0, 800, 800);
  g.fillStyle = 'rgba(0,0,0,.08)'; g.beginPath(); g.ellipse(400, 690, 250, 34, 0, 0, Math.PI * 2); g.fill();
  const body = g.createLinearGradient(150, 0, 650, 0);
  body.addColorStop(0, shade(tono, -35)); body.addColorStop(0.45, shade(tono, 18)); body.addColorStop(1, shade(tono, -45));
  g.fillStyle = body; g.strokeStyle = shade(tono, -60); g.lineWidth = 4;
  g.beginPath();
  if (tipo === 'maceta') { g.moveTo(190, 250); g.lineTo(610, 250); g.lineTo(540, 680); g.lineTo(260, 680); g.closePath(); g.fill(); g.stroke(); g.fillStyle = shade(tono, -20); g.fillRect(170, 220, 460, 60); g.strokeRect(170, 220, 460, 60); }
  else if (tipo === 'jarron') { g.moveTo(330, 140); g.bezierCurveTo(330, 260, 160, 320, 190, 500); g.bezierCurveTo(215, 640, 300, 680, 400, 680); g.bezierCurveTo(500, 680, 585, 640, 610, 500); g.bezierCurveTo(640, 320, 470, 260, 470, 140); g.closePath(); g.fill(); g.stroke(); g.fillStyle = shade(tono, -25); g.fillRect(310, 120, 180, 34); }
  else if (tipo === 'plato') { g.ellipse(400, 470, 300, 150, 0, 0, Math.PI * 2); g.fill(); g.stroke(); g.fillStyle = shade(tono, -18); g.beginPath(); g.ellipse(400, 470, 190, 90, 0, 0, Math.PI * 2); g.fill(); }
  else if (tipo === 'olla') { g.ellipse(400, 470, 250, 210, 0, 0, Math.PI * 2); g.fill(); g.stroke(); g.fillStyle = shade(tono, -30); g.fillRect(270, 240, 260, 40); g.beginPath(); g.ellipse(160, 420, 40, 26, 0, 0, Math.PI * 2); g.ellipse(640, 420, 40, 26, 0, 0, Math.PI * 2); g.fill(); }
  else if (tipo === 'taza') { g.moveTo(240, 300); g.lineTo(520, 300); g.lineTo(500, 640); g.lineTo(260, 640); g.closePath(); g.fill(); g.stroke(); g.lineWidth = 34; g.strokeStyle = shade(tono, -20); g.beginPath(); g.arc(545, 460, 80, -1.2, 1.2); g.stroke(); }
  else { g.ellipse(400, 420, 290, 120, 0, 0, Math.PI * 2); g.fill(); g.stroke(); g.fillStyle = shade(tono, -35); g.beginPath(); g.ellipse(400, 410, 220, 75, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = body; g.fillRect(340, 500, 120, 170); }
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 6; g.beginPath(); g.moveTo(300, 380); g.lineTo(500, 380); g.stroke();
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}
function shade(hex, p) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + (p / 100) * 255)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
async function seedDemo() {
  const P = async (nombre, categoria, tipo, tono, medidas, notas = '') => {
    const id = uid(); const fotoId = 'f_' + uid();
    await fotoPut(fotoId, await dibujo(tipo, tono));
    return { id, nombre, categoria, fotoId, notas, medidas: medidas.map(([medida, precio, costo, stock]) => ({ id: uid(), medida, precio, costo, stock })) };
  };
  state.productos = [
    await P('Maceta redonda', 'Macetas', 'maceta', '#b5532a', [['15 cm diámetro', 35, 15, 24], ['25 cm diámetro', 65, 28, 12], ['40 cm diámetro', 140, 60, 2]]),
    await P('Jarrón decorativo', 'Decoración', 'jarron', '#a8572f', [['30 cm alto', 120, 50, 6], ['50 cm alto', 250, 110, 1]], 'Acabado bruñido'),
    await P('Plato llano', 'Vajilla', 'plato', '#9c4a24', [['20 cm', 25, 10, 60], ['27 cm', 38, 15, 40], ['32 cm', 50, 20, 8]]),
    await P('Olla tradicional', 'Cocina', 'olla', '#8f4321', [['2 litros', 60, 25, 10], ['5 litros', 110, 45, 4]]),
    await P('Taza', 'Vajilla', 'taza', '#b86a3d', [['250 ml', 30, 12, 36], ['350 ml', 38, 15, 18]]),
    await P('Lavamanos de barro', 'Baño', 'lavamanos', '#a0502a', [['40 cm', 380, 170, 2], ['50 cm', 480, 210, 0]], 'Para sobreponer, con agujero de desagüe'),
  ];
  const C = (nombre, contacto, telefono) => ({ id: uid(), nombre, contacto, telefono, notas: '', created: Date.now() });
  state.clientes = [
    C('Hotel Las Bugambilias', 'Lic. Carolina Ruiz (compras)', '55102030'),
    C('Hotel Posada del Lago', 'Don Ernesto Paz', '44556677'),
    C('Restaurante El Fogón', 'Chef Mónica', '30987654'),
  ];
  const [maceta, jarron, plato, olla, taza, lav] = state.productos;
  const it = (p, mi, cantidad, extra = {}) => ({ id: uid(), productoId: p.id, nombre: p.nombre, medida: p.medidas[mi].medida, cantidad, precio: p.medidas[mi].precio, fotoId: p.fotoId, nota: '', ...extra });
  const d = (n) => ymd(addDays(new Date(), n));
  const mk = (tipo, ci, estado, fecha, entrega, items, extra = {}) => {
    const n = tipo === 'muestra' ? ++state.meta.seqM : ++state.meta.seqP;
    return { id: uid(), tipo, numero: (tipo === 'muestra' ? 'M-' : 'P-') + String(n).padStart(4, '0'), clienteId: state.clientes[ci].id, estado, fecha, entrega, items, pagos: [], comentarios: [], notas: '', created: Date.now(), ...extra };
  };
  const m1 = mk('muestra', 0, 'Enviada', d(-5), '', [it(lav, 0, 1, { nota: 'Color natural, sin esmalte' }), it(plato, 1, 1)]);
  m1.comentarios = [
    { id: uid(), fecha: d(-5), texto: 'Se dejó la muestra en recepción con la Lic. Ruiz.' },
    { id: uid(), fecha: d(-2), texto: 'Les gustó el lavamanos. Piden el borde un poco más grueso y un tono más oscuro. El plato lo quieren de 30 cm.' },
  ];
  const m2 = mk('muestra', 2, 'Aprobada', d(-30), '', [it(olla, 0, 1)]);
  m2.comentarios = [{ id: uid(), fecha: d(-27), texto: 'La chef aprobó la olla de 2 L. Quiere 20 para la cocina.' }];
  const p1 = mk('pedido', 2, 'Entregado', d(-26), d(-12), [it(olla, 0, 20)], { origen: m2.id, stockAplicado: true });
  p1.pagos = [{ id: uid(), fecha: d(-26), monto: 600, nota: 'Anticipo 50%' }, { id: uid(), fecha: d(-12), monto: 600, nota: 'Saldo' }];
  m2.convertidaA = p1.id;
  const p2 = mk('pedido', 1, 'En producción', d(-8), d(6), [it(maceta, 1, 30, { nota: 'Con agujero de drenaje' }), it(maceta, 2, 10)]);
  p2.pagos = [{ id: uid(), fecha: d(-8), monto: 1500, nota: 'Anticipo' }];
  p2.comentarios = [{ id: uid(), fecha: d(-8), texto: 'Las macetas grandes van para el jardín de la entrada. Entregar antes del fin de semana.' }];
  const p3 = mk('pedido', 0, 'Entregado', d(-45), d(-35), [it(taza, 0, 48), it(plato, 0, 48), it(plato, 1, 48)], { stockAplicado: true });
  p3.pagos = [{ id: uid(), fecha: d(-35), monto: 2500, nota: 'Abono' }];
  p3.comentarios = [{ id: uid(), fecha: d(-34), texto: 'Muy contentos con la vajilla. Posible segundo pedido para el restaurante del hotel.' }];
  const p4 = mk('pedido', 1, 'Cotizado', d(-1), d(20), [it(jarron, 0, 8), it(jarron, 1, 2)]);
  state.pedidos = [m1, m2, p1, p2, p3, p4];
  save();
}

/* ---------- Cabecera y navegación ---------- */
function applyHeader() {
  $('#bizName').textContent = state.settings.name;
  document.title = state.settings.name;
  $('#todayLabel').textContent = fmtLong(today());
}
function go(tab) {
  ui.tab = tab;
  $$('.bottom-nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('#fab').style.display = tab === 'mas' ? 'none' : '';
  render(); window.scrollTo(0, 0);
}
function render() {
  const views = { inicio: vInicio, pedidos: vPedidos, productos: vProductos, clientes: vClientes, mas: vMas };
  $('#view').innerHTML = views[ui.tab]();
  bindView(); hidratar($('#view'));
}

/* ---------- Tarjetas ---------- */
function pill(p) {
  const e = p.estado;
  let cls = '';
  if (['Entregado', 'Aprobada'].includes(e)) cls = 'ok';
  else if (['Cancelado', 'Rechazada'].includes(e)) cls = 'bad';
  else if (['En producción', 'Enviada', 'Listo'].includes(e)) cls = 'warn';
  return `<span class="pill ${cls}">${esc(e)}</span>`;
}
function pedCard(p) {
  const c = cli(p.clienteId) || { nombre: 'Cliente eliminado' };
  const s = saldo(p);
  const ent = p.entrega && activo(p) ? daysTo(p.entrega) : null;
  const entTxt = ent === null ? '' : ent < 0 ? `<span class="pill bad">Atrasado ${-ent} d</span>` : ent === 0 ? '<span class="pill warn">Entrega hoy</span>' : ent <= 7 ? `<span class="pill warn">Entrega en ${ent} d</span>` : '';
  return `<div class="card row" data-ped="${p.id}" style="cursor:pointer">
    ${fotoBox(primeraFoto(p), p.tipo === 'muestra' ? '🧪' : '📦')}
    <div class="grow">
      <div class="muted">${p.tipo === 'muestra' ? '🧪 Muestra' : '📦 Pedido'} ${esc(p.numero)} · ${fmtD(p.fecha)}</div>
      <b>${esc(c.nombre)}</b>
      <div class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${p.items.map((i) => `${i.cantidad}× ${esc(i.nombre)} ${esc(i.medida)}`).join(' · ') || 'Sin artículos'}</div>
      <div class="meta" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${pill(p)}${entTxt}${p.convertidaA ? '<span class="pill ok">Pasó a pedido</span>' : ''}<span class="price">${money(total(p))}</span>${s > 0 && p.tipo === 'pedido' && p.estado !== 'Cancelado' ? `<span class="pill bad">Debe ${money(s)}</span>` : ''}</div>
    </div></div>`;
}

/* ---------- Vista: Inicio ---------- */
function vInicio() {
  const act = state.pedidos.filter((p) => p.tipo === 'pedido' && activo(p));
  const mues = state.pedidos.filter((p) => p.tipo === 'muestra' && activo(p));
  const porCobrar = state.pedidos.filter((p) => p.tipo === 'pedido' && p.estado !== 'Cancelado').reduce((t, p) => t + saldo(p), 0);
  const mes = today().slice(0, 7);
  const ventasMes = state.pedidos.filter((p) => p.tipo === 'pedido' && p.estado === 'Entregado' && (p.entrega || p.fecha).slice(0, 7) === mes).reduce((t, p) => t + total(p), 0);
  const prox = act.filter((p) => p.entrega && daysTo(p.entrega) <= 14).sort((a, b) => a.entrega.localeCompare(b.entrega));
  const bajos = [];
  state.productos.forEach((pr) => pr.medidas.forEach((m) => { if (num(m.stock) <= num(state.settings.lowStock)) bajos.push({ pr, m }); }));
  return `<div class="card" style="background:linear-gradient(135deg,var(--brand-soft),#fff)">
      <div class="muted">¡Hola, ${esc(state.settings.owner)}! 👋</div>
      <b style="font-size:18px">${act.length ? `Tienes ${act.length} pedido${act.length > 1 ? 's' : ''} en curso` : 'No hay pedidos en curso'}${mues.length ? ` y ${mues.length} muestra${mues.length > 1 ? 's' : ''} esperando respuesta` : ''}.</b>
    </div>
    <div class="stats" style="grid-template-columns:1fr 1fr">
      <div class="stat"><b>${money(ventasMes)}</b><span>Entregado este mes</span></div>
      <div class="stat"><b style="color:${porCobrar ? 'var(--bad)' : 'var(--brand)'}">${money(porCobrar)}</b><span>Por cobrar</span></div>
    </div>
    <h2 class="section">Entregas próximas</h2>
    ${prox.map(pedCard).join('') || '<div class="card muted">Sin entregas en las próximas 2 semanas.</div>'}
    <h2 class="section">Muestras esperando respuesta</h2>
    ${mues.map(pedCard).join('') || '<div class="card muted">No hay muestras pendientes.</div>'}
    ${bajos.length ? `<h2 class="section">Poco inventario</h2><div class="card">${bajos.slice(0, 8).map(({ pr, m }) => `<div class="item" data-prod="${pr.id}" style="cursor:pointer">${fotoBox(pr.fotoId)}<div class="grow"><b>${esc(pr.nombre)}</b><span class="muted">${esc(m.medida)}</span></div><span class="pill ${num(m.stock) <= 0 ? 'bad' : 'warn'}">${num(m.stock)} en bodega</span></div>`).join('')}</div>` : ''}`;
}

/* ---------- Vista: Pedidos ---------- */
function vPedidos() {
  const F = {
    activos: ['En curso', (p) => activo(p)],
    muestras: ['Muestras', (p) => p.tipo === 'muestra'],
    produccion: ['En producción', (p) => p.estado === 'En producción'],
    cobrar: ['Por cobrar', (p) => p.tipo === 'pedido' && p.estado !== 'Cancelado' && saldo(p) > 0],
    entregados: ['Entregados', (p) => p.estado === 'Entregado'],
    todos: ['Todos', () => true],
  };
  const q = ui.qPed.toLowerCase();
  const list = state.pedidos.filter(F[ui.filtroPed][1]).filter((p) => !q || (cli(p.clienteId)?.nombre || '').toLowerCase().includes(q) || p.numero.toLowerCase().includes(q) || p.items.some((i) => (i.nombre + ' ' + i.medida).toLowerCase().includes(q)))
    .sort((a, b) => (b.fecha + b.created).localeCompare(a.fecha + a.created));
  return `<input class="search" id="qPed" placeholder="🔍 Buscar cliente, número o artículo" value="${esc(ui.qPed)}">
    <div class="chipbar">${Object.entries(F).map(([k, [l]]) => `<button class="chip ${ui.filtroPed === k ? 'on' : ''}" data-fped="${k}">${l}</button>`).join('')}</div>
    ${list.map(pedCard).join('') || '<div class="empty"><span class="big">📋</span>No hay pedidos aquí.<br>Toca <b>＋</b> para crear una muestra o un pedido.</div>'}`;
}

/* ---------- Vista: Productos ---------- */
function vProductos() {
  const q = ui.qProd.toLowerCase();
  const cats = ['Todas', ...categorias()];
  const list = state.productos.filter((p) => (ui.catProd === 'Todas' || p.categoria === ui.catProd) && (!q || (p.nombre + ' ' + p.categoria + ' ' + p.medidas.map((m) => m.medida).join(' ')).toLowerCase().includes(q)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  return `<input class="search" id="qProd" placeholder="🔍 Buscar artículo o medida" value="${esc(ui.qProd)}">
    <div class="chipbar">${cats.map((c) => `<button class="chip ${ui.catProd === c ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <div class="grid2">${list.map((p) => `<div class="pcard" data-prod="${p.id}">
      ${fotoBox(p.fotoId, '🏺', 'ph')}
      <div class="bd"><b>${esc(p.nombre)}</b><small>${p.medidas.length} medida${p.medidas.length === 1 ? '' : 's'} · desde ${money(desde(p))}</small><br><small>${stockTotal(p)} en bodega</small></div></div>`).join('')}</div>
    ${list.length ? '' : '<div class="empty"><span class="big">🏺</span>No hay artículos. Toca <b>＋</b> para agregar uno con su foto.</div>'}`;
}

/* ---------- Vista: Clientes ---------- */
function cliStats(c) {
  const ps = state.pedidos.filter((p) => p.clienteId === c.id);
  const comprado = ps.filter((p) => p.tipo === 'pedido' && p.estado === 'Entregado').reduce((t, p) => t + total(p), 0);
  const debe = ps.filter((p) => p.tipo === 'pedido' && p.estado !== 'Cancelado').reduce((t, p) => t + saldo(p), 0);
  return { ps, comprado, debe };
}
function waLink(phone, text) {
  const d = String(phone || '').replace(/\D/g, '');
  const full = d.length <= 8 ? state.settings.phoneCode + d : d;
  return `https://wa.me/${full}?text=${encodeURIComponent(text || '')}`;
}
function vClientes() {
  const q = ui.qCli.toLowerCase();
  const list = state.clientes.filter((c) => !q || (c.nombre + ' ' + c.contacto + ' ' + c.telefono).toLowerCase().includes(q)).sort((a, b) => a.nombre.localeCompare(b.nombre));
  return `<input class="search" id="qCli" placeholder="🔍 Buscar hotel, contacto o teléfono" value="${esc(ui.qCli)}">
    ${list.map((c) => { const s = cliStats(c); return `<div class="card row" data-cli="${c.id}" style="cursor:pointer">
      <div class="avatar">🏨</div>
      <div class="grow"><b>${esc(c.nombre)}</b><div class="muted">${esc(c.contacto || '')}</div>
      <div class="muted">${s.ps.length} pedido${s.ps.length === 1 ? '' : 's'}/muestra${s.ps.length === 1 ? '' : 's'} · comprado ${money(s.comprado)}</div></div>
      ${s.debe > 0 ? `<span class="pill bad">Debe ${money(s.debe)}</span>` : ''}</div>`; }).join('') || '<div class="empty"><span class="big">🏨</span>Sin clientes todavía.</div>'}`;
}

/* ---------- Vista: Más ---------- */
function vMas() {
  return `<div class="menu-list">
    <div class="card" id="mCat"><div class="ic">📤</div><div class="grow"><b>Catálogo por WhatsApp</b><div class="muted">Elige artículos y envía fotos con medidas y precios</div></div></div>
    <div class="card" id="mRep"><div class="ic">📊</div><div class="grow"><b>Reportes</b><div class="muted">Ventas por mes, lo más vendido, por cobrar</div></div></div>
    <div class="card" id="mAju"><div class="ic">⚙️</div><div class="grow"><b>Ajustes</b><div class="muted">Nombre del negocio, teléfono, alerta de inventario</div></div></div>
    <div class="card" id="mBak"><div class="ic">💾</div><div class="grow"><b>Respaldo</b><div class="muted">Guardar o recuperar todo, con fotos</div></div></div>
  </div>
  <p class="muted" style="text-align:center;margin:24px 0">${esc(state.settings.name)} · v1.0<br>Los datos y fotos se guardan en este teléfono</p>`;
}

/* ---------- Eventos ---------- */
function bindView() {
  $$('[data-ped]').forEach((el) => el.onclick = () => openPedido(el.dataset.ped));
  $$('[data-prod]').forEach((el) => el.onclick = () => openProducto(el.dataset.prod));
  $$('[data-cli]').forEach((el) => el.onclick = () => openCliente(el.dataset.cli));
  $$('[data-fped]').forEach((el) => el.onclick = () => { ui.filtroPed = el.dataset.fped; render(); });
  $$('[data-cat]').forEach((el) => el.onclick = () => { ui.catProd = el.dataset.cat; render(); });
  const live = (id, key) => { const i = $('#' + id); if (i) i.oninput = () => { ui[key] = i.value; const pos = i.selectionStart; render(); const n = $('#' + id); n.focus(); n.setSelectionRange(pos, pos); }; };
  live('qPed', 'qPed'); live('qProd', 'qProd'); live('qCli', 'qCli');
  const on = (id, fn) => { const e = $('#' + id); if (e) e.onclick = fn; };
  on('mCat', openCatalogo); on('mRep', openReportes); on('mAju', openAjustes); on('mBak', openRespaldo);
}

/* ---------- Hoja inferior ---------- */
function openSheet(html, onBind) {
  const sh = $('#sheet');
  sh.innerHTML = '<div class="grab"></div>' + html;
  sh.scrollTop = 0;
  sh.classList.add('open'); $('#backdrop').classList.add('open');
  document.body.style.overflow = 'hidden';
  if (onBind) onBind(sh);
  hidratar(sh);
}
function closeSheet() { $('#sheet').classList.remove('open'); $('#backdrop').classList.remove('open'); document.body.style.overflow = ''; }
function confirmSheet(title, text, ok, fn, danger) {
  openSheet(`<h3>${esc(title)}</h3><p class="muted" style="font-size:15px">${esc(text)}</p>
    <div class="btn-row"><button class="btn ghost" id="cNo">Cancelar</button><button class="btn ${danger ? 'danger' : ''}" id="cYes">${esc(ok)}</button></div>`, () => {
    $('#cNo').onclick = closeSheet; $('#cYes').onclick = () => { closeSheet(); fn(); };
  });
}
const later = (fn) => setTimeout(fn, 230);

/* Selector de foto reutilizable: cámara o galería */
function photoPicker(idPrefix, fotoId, emoji = '📷') {
  return `<div class="photo-pick">
    <div class="thumb" id="${idPrefix}Prev" ${fotoId ? `data-foto="${fotoId}"` : ''}>${emoji}</div>
    <div class="btns">
      <label>📸 Tomar foto<input type="file" accept="image/*" capture="environment" id="${idPrefix}Cam" hidden></label>
      <label>🖼️ Elegir de galería<input type="file" accept="image/*" id="${idPrefix}Gal" hidden></label>
    </div></div>`;
}
function bindPhoto(sh, idPrefix, onId) {
  const handle = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const prev = $('#' + idPrefix + 'Prev', sh);
    prev.innerHTML = '⏳';
    try {
      const id = await guardarFoto(f);
      prev.innerHTML = `<img src="${await fotoURL(id)}" alt="">`;
      onId(id);
    } catch (err) { prev.innerHTML = '⚠️'; toast('No se pudo leer la foto'); }
  };
  $('#' + idPrefix + 'Cam', sh).onchange = handle;
  $('#' + idPrefix + 'Gal', sh).onchange = handle;
}

/* ---------- Producto: detalle ---------- */
function historialProducto(pr) {
  const rows = [];
  state.pedidos.forEach((p) => p.items.forEach((i) => { if (i.productoId === pr.id) rows.push({ p, i }); }));
  return rows.sort((a, b) => b.p.fecha.localeCompare(a.p.fecha));
}
function openProducto(id) {
  const pr = prod(id); if (!pr) return;
  const hist = historialProducto(pr);
  const vendidas = hist.filter(({ p }) => p.tipo === 'pedido' && p.estado === 'Entregado').reduce((t, { i }) => t + num(i.cantidad), 0);
  openSheet(`${pr.fotoId ? `<div class="hero" data-foto="${pr.fotoId}">🏺</div>` : '<div class="hero">🏺</div>'}
    <h3 style="margin-bottom:4px">${esc(pr.nombre)}</h3>
    <div class="muted" style="margin-bottom:10px">${esc(pr.categoria || 'Sin categoría')}${pr.notas ? ' · ' + esc(pr.notas) : ''}</div>
    <table class="mtable"><tr><th>Medida</th><th>Precio</th><th>Bodega</th></tr>
      ${pr.medidas.map((m) => `<tr><td>${esc(m.medida)}</td><td><b>${money(m.precio)}</b>${num(m.costo) ? `<br><small class="muted">costo ${money(m.costo)}</small>` : ''}</td>
        <td><div class="stockctl"><button data-st="${m.id}" data-d="-1">−</button><b>${num(m.stock)}</b><button data-st="${m.id}" data-d="1">+</button></div></td></tr>`).join('')}
    </table>
    <div class="link-row"><button id="pShare">📤 Enviar por WhatsApp</button><button id="pEdit">✏️ Editar</button></div>
    <h2 class="section">Historial (${hist.length}) · ${vendidas} vendidas</h2>
    ${hist.map(({ p, i }) => { const c = cli(p.clienteId); const last = (p.comentarios || []).slice(-1)[0]; return `<div class="card" data-hped="${p.id}" style="cursor:pointer">
      <div class="row">${fotoBox(i.fotoId || pr.fotoId)}<div class="grow"><b>${esc(c?.nombre || '—')}</b>
      <div class="muted">${p.tipo === 'muestra' ? '🧪 Muestra' : '📦 Pedido'} ${esc(p.numero)} · ${fmtD(p.fecha)}</div>
      <div class="muted">${i.cantidad}× ${esc(i.medida)} a ${money(i.precio)}</div></div>${pill(p)}</div>
      ${i.nota ? `<p class="muted" style="margin:8px 0 0">📝 ${esc(i.nota)}</p>` : ''}
      ${last ? `<p style="margin:8px 0 0;font-size:14px">💬 “${esc(last.texto)}”</p>` : ''}</div>`; }).join('') || '<div class="muted">Todavía no se ha pedido ni mostrado.</div>'}
    <button class="btn ghost" id="pDel" style="color:var(--bad)">Eliminar artículo</button>`, (sh) => {
    $$('[data-st]', sh).forEach((b) => b.onclick = () => {
      const m = pr.medidas.find((x) => x.id === b.dataset.st);
      m.stock = Math.max(0, num(m.stock) + Number(b.dataset.d)); save();
      b.parentElement.querySelector('b').textContent = m.stock;
      render();
    });
    $('#pEdit', sh).onclick = () => { closeSheet(); later(() => openProductoForm(pr.id)); };
    $('#pShare', sh).onclick = () => compartirCatalogo([pr.id], true);
    $$('[data-hped]', sh).forEach((el) => el.onclick = () => { closeSheet(); later(() => openPedido(el.dataset.hped)); });
    $('#pDel', sh).onclick = () => confirmSheet('¿Eliminar artículo?', `Se quitará "${pr.nombre}" del catálogo. Los pedidos anteriores conservan su foto y datos.`, 'Eliminar', async () => {
      state.productos = state.productos.filter((x) => x.id !== pr.id); save(); render(); toast('Artículo eliminado');
      await limpiarFotos([pr.fotoId]);
    }, true);
  });
}

/* ---------- Producto: formulario ---------- */
function openProductoForm(id) {
  const pr = id ? prod(id) : null;
  const f = { nombre: pr?.nombre || '', categoria: pr?.categoria || '', notas: pr?.notas || '', fotoId: pr?.fotoId || null,
    medidas: pr ? pr.medidas.map((m) => ({ ...m })) : [{ id: uid(), medida: '', precio: '', costo: '', stock: 0 }] };
  const rowsHtml = () => f.medidas.map((m, k) => `<div class="mrow" data-k="${k}">
      <input placeholder="Ej. 30 cm alto" value="${esc(m.medida)}" data-f="medida">
      <input placeholder="Q" inputmode="decimal" value="${esc(m.precio)}" data-f="precio">
      <input placeholder="Q" inputmode="decimal" value="${esc(m.costo)}" data-f="costo">
      <input placeholder="0" inputmode="numeric" value="${esc(m.stock)}" data-f="stock">
      <button type="button" class="x" data-del="${k}">✕</button></div>`).join('');
  openSheet(`<h3>${pr ? 'Editar artículo' : 'Nuevo artículo'}</h3>
    <div class="field"><label>Foto</label>${photoPicker('pf', f.fotoId, '🏺')}</div>
    <div class="field"><label>Nombre</label><input id="pfNom" value="${esc(f.nombre)}" placeholder="Ej. Maceta redonda"></div>
    <div class="field"><label>Categoría</label><input id="pfCat" list="catList" value="${esc(f.categoria)}" placeholder="Macetas, Vajilla, Decoración…">
      <datalist id="catList">${categorias().map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>
    <div class="field"><label>Medidas, precios y existencias</label>
      <div class="mhead"><span>Medida</span><span>Precio</span><span>Costo</span><span>Bodega</span><span></span></div>
      <div id="pfRows">${rowsHtml()}</div>
      <button type="button" class="btn secondary" id="pfAdd" style="padding:10px">＋ Agregar medida</button></div>
    <div class="field"><label>Notas</label><textarea id="pfNotas" rows="2" placeholder="Acabado, color, tiempo de elaboración…">${esc(f.notas)}</textarea></div>
    <button class="btn" id="pfSave">Guardar</button><button class="btn ghost" id="pfCancel">Cancelar</button>`, (sh) => {
    bindPhoto(sh, 'pf', (id) => { f.fotoId = id; });
    const sync = () => $$('.mrow', sh).forEach((r) => { const m = f.medidas[r.dataset.k]; $$('input', r).forEach((i) => { m[i.dataset.f] = i.value; }); });
    const bindRows = () => $$('[data-del]', sh).forEach((b) => b.onclick = () => { sync(); f.medidas.splice(Number(b.dataset.del), 1); if (!f.medidas.length) f.medidas.push({ id: uid(), medida: '', precio: '', costo: '', stock: 0 }); $('#pfRows', sh).innerHTML = rowsHtml(); bindRows(); });
    bindRows();
    $('#pfAdd', sh).onclick = () => { sync(); f.medidas.push({ id: uid(), medida: '', precio: '', costo: '', stock: 0 }); $('#pfRows', sh).innerHTML = rowsHtml(); bindRows(); $$('.mrow input', sh).slice(-4)[0].focus(); };
    $('#pfCancel', sh).onclick = closeSheet;
    $('#pfSave', sh).onclick = async () => {
      sync();
      const nombre = $('#pfNom', sh).value.trim();
      if (!nombre) return toast('Escribe el nombre del artículo');
      const medidas = f.medidas.filter((m) => String(m.medida).trim()).map((m) => ({ id: m.id, medida: String(m.medida).trim(), precio: num(m.precio), costo: num(m.costo), stock: Math.max(0, Math.round(num(m.stock))) }));
      if (!medidas.length) return toast('Agrega al menos una medida');
      const data = { nombre, categoria: $('#pfCat', sh).value.trim(), notas: $('#pfNotas', sh).value.trim(), fotoId: f.fotoId, medidas };
      const oldFoto = pr?.fotoId;
      let pid;
      if (pr) { Object.assign(pr, data); pid = pr.id; } else { pid = uid(); state.productos.push({ id: pid, ...data }); }
      save(); closeSheet(); render(); toast('Artículo guardado ✅');
      if (oldFoto && oldFoto !== f.fotoId) await limpiarFotos([oldFoto]);
      later(() => openProducto(pid));
    };
  });
}

/* ---------- Pedido / muestra: formulario ---------- */
function openPedidoForm(id, preset = {}, draftIn) {
  const p = id ? ped(id) : null;
  const draft = draftIn || {
    tipo: p?.tipo || preset.tipo || 'muestra',
    clienteId: p?.clienteId || preset.clienteId || '',
    nuevoCli: { nombre: '', contacto: '', telefono: '' },
    fecha: p?.fecha || today(),
    entrega: p?.entrega || '',
    notas: p?.notas || '',
    items: p ? p.items.map((i) => ({ ...i })) : [],
  };
  const clis = [...state.clientes].sort((a, b) => a.nombre.localeCompare(b.nombre));
  const tot = draft.items.reduce((t, i) => t + subtotal(i), 0);
  openSheet(`<h3>${p ? 'Editar ' + (p.tipo === 'muestra' ? 'muestra ' : 'pedido ') + esc(p.numero) : 'Nuevo registro'}</h3>
    ${p ? '' : `<div class="seg" style="margin-bottom:14px"><button data-tipo="muestra" class="${draft.tipo === 'muestra' ? 'on' : ''}">🧪 Muestra</button><button data-tipo="pedido" class="${draft.tipo === 'pedido' ? 'on' : ''}">📦 Pedido</button></div>`}
    <div class="field"><label>Cliente</label><select id="pdCli">
      <option value="">— Elegir cliente —</option><option value="__new" ${draft.clienteId === '__new' ? 'selected' : ''}>➕ Cliente nuevo</option>
      ${clis.map((c) => `<option value="${c.id}" ${c.id === draft.clienteId ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></div>
    <div id="pdNew" ${draft.clienteId === '__new' ? '' : 'hidden'}>
      <div class="field"><label>Hotel / negocio</label><input id="ncNom" value="${esc(draft.nuevoCli.nombre)}" placeholder="Ej. Hotel Casa Verde"></div>
      <div class="two"><div class="field"><label>Contacto</label><input id="ncCon" value="${esc(draft.nuevoCli.contacto)}" placeholder="Nombre"></div>
      <div class="field"><label>Teléfono</label><input id="ncTel" inputmode="tel" value="${esc(draft.nuevoCli.telefono)}" placeholder="5555 5555"></div></div>
    </div>
    <div class="two"><div class="field"><label>Fecha</label><input type="date" id="pdFecha" value="${draft.fecha}"></div>
      <div class="field"><label>${draft.tipo === 'muestra' ? 'Respuesta esperada' : 'Fecha de entrega'}</label><input type="date" id="pdEnt" value="${draft.entrega}"></div></div>
    <div class="field"><label>Artículos (${draft.items.length})</label>
      <div class="card" style="padding:4px 12px;margin-bottom:8px">${draft.items.map((i, k) => `<div class="item" data-edit="${k}" style="cursor:pointer">${fotoBox(i.fotoId || prod(i.productoId)?.fotoId)}
        <div class="grow"><b>${esc(i.nombre)}</b><span class="muted">${esc(i.medida)} · ${i.cantidad} × ${money(i.precio)}</span>${i.nota ? `<div class="muted">📝 ${esc(i.nota)}</div>` : ''}</div>
        <b>${money(subtotal(i))}</b></div>`).join('') || '<p class="muted">Agrega los artículos con su foto y medida.</p>'}</div>
      <button type="button" class="btn secondary" id="pdAdd">＋ Agregar artículo</button></div>
    <div class="field"><label>Notas</label><textarea id="pdNotas" rows="2" placeholder="Condiciones, lugar de entrega, forma de pago…">${esc(draft.notas)}</textarea></div>
    <div class="summary"><div><div class="muted">Total</div><b>${money(tot)}</b></div><div class="muted" style="text-align:right">${draft.items.reduce((t, i) => t + num(i.cantidad), 0)} piezas</div></div>
    <button class="btn" id="pdSave">${p ? 'Guardar cambios' : draft.tipo === 'muestra' ? 'Guardar muestra' : 'Guardar pedido'}</button>
    <button class="btn ghost" id="pdCancel">Cancelar</button>`, (sh) => {
    const sync = () => {
      draft.clienteId = $('#pdCli', sh).value;
      draft.nuevoCli = { nombre: $('#ncNom', sh).value, contacto: $('#ncCon', sh).value, telefono: $('#ncTel', sh).value };
      draft.fecha = $('#pdFecha', sh).value; draft.entrega = $('#pdEnt', sh).value; draft.notas = $('#pdNotas', sh).value;
    };
    $$('[data-tipo]', sh).forEach((b) => b.onclick = () => { sync(); draft.tipo = b.dataset.tipo; openPedidoForm(id, preset, draft); });
    $('#pdCli', sh).onchange = (e) => { $('#pdNew', sh).hidden = e.target.value !== '__new'; };
    $('#pdAdd', sh).onclick = () => { sync(); openItemForm(draft, -1, () => openPedidoForm(id, preset, draft)); };
    $$('[data-edit]', sh).forEach((el) => el.onclick = () => { sync(); openItemForm(draft, Number(el.dataset.edit), () => openPedidoForm(id, preset, draft)); });
    $('#pdCancel', sh).onclick = closeSheet;
    $('#pdSave', sh).onclick = async () => {
      sync();
      let clienteId = draft.clienteId;
      if (clienteId === '__new') {
        if (!draft.nuevoCli.nombre.trim()) return toast('Escribe el nombre del cliente');
        const c = { id: uid(), nombre: draft.nuevoCli.nombre.trim(), contacto: draft.nuevoCli.contacto.trim(), telefono: draft.nuevoCli.telefono.trim(), notas: '', created: Date.now() };
        state.clientes.push(c); clienteId = c.id;
      }
      if (!clienteId) return toast('Elige el cliente');
      if (!draft.items.length) return toast('Agrega al menos un artículo');
      let pid;
      if (p) {
        const before = p.items.map((i) => i.fotoId);
        if (p.stockAplicado) aplicarStock(p, +1);
        Object.assign(p, { clienteId, fecha: draft.fecha, entrega: draft.entrega, notas: draft.notas, items: draft.items });
        if (p.stockAplicado) aplicarStock(p, -1);
        pid = p.id; save(); await limpiarFotos(before);
      } else {
        const n = draft.tipo === 'muestra' ? ++state.meta.seqM : ++state.meta.seqP;
        pid = uid();
        state.pedidos.push({ id: pid, tipo: draft.tipo, numero: (draft.tipo === 'muestra' ? 'M-' : 'P-') + String(n).padStart(4, '0'), clienteId,
          estado: draft.tipo === 'muestra' ? 'Por enviar' : 'Cotizado', fecha: draft.fecha, entrega: draft.entrega, items: draft.items, pagos: [], comentarios: [], notas: draft.notas, created: Date.now() });
        save();
      }
      closeSheet(); render(); toast(p ? 'Cambios guardados ✅' : 'Guardado ✅');
      later(() => openPedido(pid));
    };
  });
}

/* Artículo dentro de un pedido: producto + medida + foto propia */
function openItemForm(draft, k, back) {
  const it = k >= 0 ? { ...draft.items[k] } : { id: uid(), productoId: '', nombre: '', medida: '', cantidad: 1, precio: '', fotoId: null, nota: '' };
  const prods = [...state.productos].sort((a, b) => a.nombre.localeCompare(b.nombre));
  const draw = () => {
    const pr = prod(it.productoId);
    openSheet(`<h3>${k >= 0 ? 'Editar artículo' : 'Agregar artículo'}</h3>
      <div class="field"><label>Artículo del catálogo</label><select id="itProd">
        <option value="">✏️ Especial / no está en el catálogo</option>
        ${prods.map((p) => `<option value="${p.id}" ${p.id === it.productoId ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select></div>
      ${pr ? '' : `<div class="field"><label>Nombre del artículo</label><input id="itNom" value="${esc(it.nombre)}" placeholder="Ej. Lavamanos ovalado"></div>`}
      <div class="field"><label>Medida</label>
        ${pr ? `<div class="chips" style="margin-bottom:8px">${pr.medidas.map((m) => `<button type="button" class="chip ${m.medida === it.medida ? 'on' : ''}" data-med="${m.id}">${esc(m.medida)}<small>${money(m.precio)}</small></button>`).join('')}</div>` : ''}
        <input id="itMed" value="${esc(it.medida)}" placeholder="${pr ? 'O escribe una medida especial' : 'Ej. 45 x 35 cm, 12 cm hondo'}"></div>
      <div class="two"><div class="field"><label>Cantidad</label><input id="itCant" inputmode="numeric" value="${esc(it.cantidad)}"></div>
        <div class="field"><label>Precio unitario (Q)</label><input id="itPre" inputmode="decimal" value="${esc(it.precio)}"></div></div>
      <div class="field"><label>Foto de esta pieza ${pr ? '(si no tomas una, se usa la del catálogo)' : ''}</label>${photoPicker('it', it.fotoId || pr?.fotoId, '📷')}</div>
      <div class="field"><label>Detalle / indicaciones</label><textarea id="itNota" rows="2" placeholder="Color, acabado, grosor, lo que pidió el cliente…">${esc(it.nota)}</textarea></div>
      <button class="btn" id="itOk">${k >= 0 ? 'Guardar' : 'Agregar al registro'}</button>
      ${k >= 0 ? '<button class="btn ghost" id="itDel" style="color:var(--bad)">Quitar artículo</button>' : ''}
      <button class="btn ghost" id="itBack">Volver</button>`, (sh) => {
      const sync = () => {
        it.medida = $('#itMed', sh).value; it.cantidad = $('#itCant', sh).value; it.precio = $('#itPre', sh).value; it.nota = $('#itNota', sh).value;
        if ($('#itNom', sh)) it.nombre = $('#itNom', sh).value;
      };
      $('#itProd', sh).onchange = (e) => {
        sync(); it.productoId = e.target.value;
        const p2 = prod(it.productoId);
        if (p2) { it.nombre = p2.nombre; if (!p2.medidas.some((m) => m.medida === it.medida)) { it.medida = p2.medidas[0]?.medida || ''; it.precio = p2.medidas[0]?.precio ?? ''; } }
        draw();
      };
      $$('[data-med]', sh).forEach((b) => b.onclick = () => { sync(); const m = pr.medidas.find((x) => x.id === b.dataset.med); it.medida = m.medida; it.precio = m.precio; draw(); });
      bindPhoto(sh, 'it', (id) => { it.fotoId = id; });
      $('#itBack', sh).onclick = back;
      const del = $('#itDel', sh); if (del) del.onclick = () => { draft.items.splice(k, 1); back(); };
      $('#itOk', sh).onclick = () => {
        sync();
        if (prod(it.productoId)) it.nombre = prod(it.productoId).nombre;
        if (!String(it.nombre).trim()) return toast('Escribe el nombre del artículo');
        if (!String(it.medida).trim()) return toast('Indica la medida');
        it.cantidad = Math.max(1, Math.round(num(it.cantidad)));
        it.precio = num(it.precio);
        it.nombre = String(it.nombre).trim(); it.medida = String(it.medida).trim();
        if (!it.fotoId && prod(it.productoId)) it.fotoId = prod(it.productoId).fotoId;
        if (k >= 0) draft.items[k] = it; else draft.items.push(it);
        back();
      };
    });
  };
  draw();
}

/* ---------- Inventario automático ---------- */
function aplicarStock(p, signo) {
  p.items.forEach((i) => {
    const pr = prod(i.productoId); if (!pr) return;
    const m = pr.medidas.find((x) => x.medida === i.medida); if (!m) return;
    m.stock = Math.max(0, num(m.stock) + signo * num(i.cantidad));
  });
}
function cambiarEstado(p, nuevo) {
  if (p.tipo === 'pedido') {
    if (nuevo === 'Entregado' && !p.stockAplicado) { aplicarStock(p, -1); p.stockAplicado = true; if (!p.entrega) p.entrega = today(); }
    if (nuevo !== 'Entregado' && p.stockAplicado) { aplicarStock(p, +1); p.stockAplicado = false; }
  }
  p.estado = nuevo;
  (p.comentarios = p.comentarios || []).push({ id: uid(), fecha: today(), texto: `Estado: ${nuevo}`, sistema: true });
  save();
}

/* ---------- Pedido / muestra: detalle ---------- */
function openPedido(id) {
  const p = ped(id); if (!p) return;
  const c = cli(p.clienteId) || { nombre: 'Cliente eliminado', telefono: '' };
  const estados = p.tipo === 'muestra' ? EST_MUESTRA : EST_PEDIDO;
  const coms = [...(p.comentarios || [])].reverse();
  const origen = p.origen ? ped(p.origen) : null;
  const destino = p.convertidaA ? ped(p.convertidaA) : null;
  openSheet(`<div class="muted">${p.tipo === 'muestra' ? '🧪 Muestra' : '📦 Pedido'} ${esc(p.numero)}</div>
    <h3 style="margin:2px 0 6px">${esc(c.nombre)}</h3>
    <div class="muted" style="margin-bottom:10px">${fmtD(p.fecha)}${p.entrega ? ` · ${p.tipo === 'muestra' ? 'respuesta' : 'entrega'} ${fmtD(p.entrega)}` : ''}</div>
    ${origen ? `<div class="banner" style="background:var(--ok-soft);color:var(--ok)">✅ Viene de la muestra ${esc(origen.numero)} <button data-go="${origen.id}" style="background:var(--ok)">Ver</button></div>` : ''}
    ${destino ? `<div class="banner" style="background:var(--ok-soft);color:var(--ok)">✅ Ya se convirtió en el pedido ${esc(destino.numero)} <button data-go="${destino.id}" style="background:var(--ok)">Ver</button></div>` : ''}
    <div class="field"><label>Estado</label><div class="chips">${estados.map((e) => `<button class="chip ${p.estado === e ? 'on' : ''}" data-est="${esc(e)}">${esc(e)}</button>`).join('')}</div></div>
    <div class="card" style="padding:4px 12px">${p.items.map((i) => `<div class="item">${fotoBox(i.fotoId || prod(i.productoId)?.fotoId, '🏺', 'thumb lg')}
      <div class="grow"><b>${esc(i.nombre)}</b><span class="muted">📏 ${esc(i.medida)}</span><div class="muted">${i.cantidad} × ${money(i.precio)}</div>${i.nota ? `<div style="font-size:14px;margin-top:3px">📝 ${esc(i.nota)}</div>` : ''}</div>
      <b>${money(subtotal(i))}</b></div>`).join('')}</div>
    <div class="detail-line"><span><b>Total</b></span><span><b>${money(total(p))}</b></span></div>
    ${p.tipo === 'pedido' ? `<div class="detail-line"><span>Pagado</span><span>${money(pagado(p))}</span></div>
      <div class="detail-line"><span>Saldo</span><span style="color:${saldo(p) > 0 ? 'var(--bad)' : 'var(--ok)'};font-weight:700">${saldo(p) > 0 ? money(saldo(p)) : 'Pagado ✅'}</span></div>
      ${(p.pagos || []).map((x) => `<div class="detail-line" style="font-size:13px"><span>💵 ${fmtD(x.fecha)} ${esc(x.nota || '')}</span><span>${money(x.monto)} <button class="mini" style="display:inline-grid;width:26px;height:26px;font-size:12px" data-delpago="${x.id}">✕</button></span></div>`).join('')}` : ''}
    ${p.notas ? `<p class="muted" style="font-size:14px">🗒️ ${esc(p.notas)}</p>` : ''}
    <div class="link-row">
      <button id="dShare">📤 Enviar ${p.tipo === 'muestra' ? 'muestra' : 'pedido'} con fotos</button>
      ${p.tipo === 'pedido' && saldo(p) > 0 ? '<button id="dPago">💵 Registrar pago</button>' : ''}
      ${c.telefono ? `<a href="${waLink(c.telefono, `Hola ${(c.contacto || c.nombre).split(' ')[0]}, le saluda ${state.settings.owner} de ${state.settings.name}. `)}" target="_blank">💬 WhatsApp</a>` : ''}
      ${p.tipo === 'muestra' && !p.convertidaA && p.estado !== 'Rechazada' ? '<button id="dConv">📦 Convertir en pedido</button>' : ''}
    </div>
    <h2 class="section">Comentarios del cliente e historial</h2>
    <div class="card">
      <div class="field" style="margin-bottom:8px"><textarea id="cmTxt" rows="2" placeholder="¿Qué dijo el cliente? Ej. quieren el borde más grueso…"></textarea></div>
      <div class="row" style="gap:8px"><label class="btn secondary" style="flex:1;margin:0;text-align:center;padding:11px;font-size:14px">📸 Foto<input type="file" accept="image/*" capture="environment" id="cmFoto" hidden></label>
        <div class="thumb" id="cmPrev" style="width:44px;height:44px;font-size:18px">—</div>
        <button class="btn" id="cmAdd" style="flex:1.4;margin:0;padding:11px;font-size:14px">Guardar</button></div>
    </div>
    <div class="timeline">${coms.map((x) => `<div class="tl"><small>${fmtD(x.fecha)}${x.sistema ? ' · cambio' : ''}</small><p style="${x.sistema ? 'color:var(--muted);font-size:13px' : ''}">${esc(x.texto)}</p>${x.fotoId ? `<img data-foto="${x.fotoId}" alt="">` : ''}</div>`).join('') || '<p class="muted">Sin comentarios todavía.</p>'}</div>
    <div class="btn-row"><button class="btn secondary" id="dEdit">✏️ Editar</button><button class="btn danger" id="dDel">Eliminar</button></div>`, (sh) => {
    $$('[data-go]', sh).forEach((b) => b.onclick = () => openPedido(b.dataset.go));
    $$('[data-est]', sh).forEach((b) => b.onclick = () => { if (b.dataset.est === p.estado) return; cambiarEstado(p, b.dataset.est); render(); openPedido(p.id); toast('Estado: ' + p.estado); });
    $('#dEdit', sh).onclick = () => openPedidoForm(p.id);
    $('#dShare', sh).onclick = () => compartirPedido(p);
    const pg = $('#dPago', sh); if (pg) pg.onclick = () => openPago(p);
    $$('[data-delpago]', sh).forEach((b) => b.onclick = () => { p.pagos = p.pagos.filter((x) => x.id !== b.dataset.delpago); save(); render(); openPedido(p.id); });
    const cv = $('#dConv', sh); if (cv) cv.onclick = () => convertir(p);
    let cmFoto = null;
    $('#cmFoto', sh).onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      $('#cmPrev', sh).innerHTML = '⏳';
      try { cmFoto = await guardarFoto(f); $('#cmPrev', sh).innerHTML = `<img src="${await fotoURL(cmFoto)}" alt="">`; } catch (er) { $('#cmPrev', sh).innerHTML = '⚠️'; }
    };
    $('#cmAdd', sh).onclick = () => {
      const t = $('#cmTxt', sh).value.trim();
      if (!t && !cmFoto) return toast('Escribe el comentario o toma una foto');
      (p.comentarios = p.comentarios || []).push({ id: uid(), fecha: today(), texto: t || '(foto)', fotoId: cmFoto });
      save(); render(); openPedido(p.id); toast('Comentario guardado 💬');
    };
    $('#dDel', sh).onclick = () => confirmSheet(`¿Eliminar ${p.numero}?`, 'Se borrarán sus artículos, fotos propias, pagos y comentarios.', 'Eliminar', async () => {
      if (p.stockAplicado) aplicarStock(p, +1);
      const fotos = [...p.items.map((i) => i.fotoId), ...(p.comentarios || []).map((x) => x.fotoId)];
      state.pedidos = state.pedidos.filter((x) => x.id !== p.id);
      state.pedidos.forEach((x) => { if (x.convertidaA === p.id) delete x.convertidaA; if (x.origen === p.id) delete x.origen; });
      save(); render(); toast('Eliminado'); await limpiarFotos(fotos);
    }, true);
  });
}
function convertir(m) {
  const n = ++state.meta.seqP;
  const np = { id: uid(), tipo: 'pedido', numero: 'P-' + String(n).padStart(4, '0'), clienteId: m.clienteId, estado: 'Cotizado', fecha: today(), entrega: '',
    items: m.items.map((i) => ({ ...i, id: uid() })), pagos: [], comentarios: [{ id: uid(), fecha: today(), texto: `Creado a partir de la muestra ${m.numero}. Revisa cantidades y precios.`, sistema: true }],
    notas: m.notas, origen: m.id, created: Date.now() };
  state.pedidos.push(np);
  m.convertidaA = np.id;
  if (m.estado !== 'Aprobada') { m.estado = 'Aprobada'; (m.comentarios = m.comentarios || []).push({ id: uid(), fecha: today(), texto: 'Estado: Aprobada', sistema: true }); }
  save(); render(); toast(`Pedido ${np.numero} creado ✅`);
  openPedidoForm(np.id);
}
function openPago(p) {
  openSheet(`<h3>Registrar pago · ${esc(p.numero)}</h3>
    <p class="muted">Saldo pendiente: <b>${money(saldo(p))}</b></p>
    <div class="two"><div class="field"><label>Monto (Q)</label><input id="pgM" inputmode="decimal" value="${saldo(p)}"></div>
      <div class="field"><label>Fecha</label><input type="date" id="pgF" value="${today()}"></div></div>
    <div class="field"><label>Nota</label><input id="pgN" placeholder="Anticipo, transferencia, efectivo…"></div>
    <div class="btn-row"><button class="btn ghost" id="pgX">Volver</button><button class="btn" id="pgOk">Guardar pago</button></div>`, (sh) => {
    $('#pgX', sh).onclick = () => openPedido(p.id);
    $('#pgOk', sh).onclick = () => {
      const m = num($('#pgM', sh).value); if (m <= 0) return toast('Escribe el monto');
      (p.pagos = p.pagos || []).push({ id: uid(), fecha: $('#pgF', sh).value || today(), monto: m, nota: $('#pgN', sh).value.trim() });
      save(); render(); openPedido(p.id); toast('Pago registrado 💵');
    };
  });
}

/* ---------- Clientes ---------- */
function openCliente(id) {
  const c = cli(id); if (!c) return;
  const s = cliStats(c);
  const ps = [...s.ps].sort((a, b) => b.fecha.localeCompare(a.fecha));
  openSheet(`<div class="row" style="margin-bottom:12px"><div class="avatar" style="width:56px;height:56px;font-size:24px">🏨</div>
    <div class="grow"><h3 style="margin:0">${esc(c.nombre)}</h3><div class="muted">${[c.contacto, c.telefono].filter(Boolean).map(esc).join(' · ')}</div></div></div>
    <div class="stats" style="margin-bottom:12px"><div class="stat"><b>${ps.length}</b><span>Registros</span></div><div class="stat"><b>${money(s.comprado)}</b><span>Comprado</span></div><div class="stat"><b style="color:${s.debe ? 'var(--bad)' : 'var(--brand)'}">${money(s.debe)}</b><span>Debe</span></div></div>
    ${c.notas ? `<p class="muted">🗒️ ${esc(c.notas)}</p>` : ''}
    <div class="link-row">${c.telefono ? `<a href="tel:${esc(c.telefono)}">📞 Llamar</a><a href="${waLink(c.telefono, `Hola ${(c.contacto || c.nombre).split(' ')[0]}, le saluda ${state.settings.owner} de ${state.settings.name}. `)}" target="_blank">💬 WhatsApp</a>` : ''}</div>
    <div class="btn-row" style="margin-bottom:6px"><button class="btn" id="kM">🧪 Nueva muestra</button><button class="btn" id="kP">📦 Nuevo pedido</button></div>
    <h2 class="section">Historial</h2>
    ${ps.map(pedCard).join('') || '<p class="muted">Sin muestras ni pedidos todavía.</p>'}
    <div class="btn-row"><button class="btn secondary" id="kE">✏️ Editar</button><button class="btn danger" id="kD">Eliminar</button></div>`, (sh) => {
    $('#kM', sh).onclick = () => openPedidoForm(null, { tipo: 'muestra', clienteId: c.id });
    $('#kP', sh).onclick = () => openPedidoForm(null, { tipo: 'pedido', clienteId: c.id });
    $$('[data-ped]', sh).forEach((el) => el.onclick = () => openPedido(el.dataset.ped));
    $('#kE', sh).onclick = () => openClienteForm(c.id);
    $('#kD', sh).onclick = () => confirmSheet('¿Eliminar cliente?', ps.length ? `Tiene ${ps.length} registros. Se eliminarán también.` : 'Se eliminará el cliente.', 'Eliminar', async () => {
      const fotos = [];
      ps.forEach((p) => { if (p.stockAplicado) aplicarStock(p, +1); p.items.forEach((i) => fotos.push(i.fotoId)); (p.comentarios || []).forEach((x) => fotos.push(x.fotoId)); });
      state.pedidos = state.pedidos.filter((p) => p.clienteId !== c.id);
      state.clientes = state.clientes.filter((x) => x.id !== c.id);
      save(); render(); toast('Cliente eliminado'); await limpiarFotos(fotos);
    }, true);
  });
}
function openClienteForm(id) {
  const c = id ? cli(id) : null;
  openSheet(`<h3>${c ? 'Editar cliente' : 'Nuevo cliente'}</h3>
    <div class="field"><label>Hotel / negocio</label><input id="kN" value="${esc(c?.nombre || '')}" placeholder="Ej. Hotel Casa Verde"></div>
    <div class="field"><label>Persona de contacto</label><input id="kC" value="${esc(c?.contacto || '')}" placeholder="Nombre y puesto"></div>
    <div class="field"><label>Teléfono / WhatsApp</label><input id="kT" inputmode="tel" value="${esc(c?.telefono || '')}" placeholder="5555 5555"></div>
    <div class="field"><label>Notas</label><textarea id="kNo" rows="3" placeholder="Dirección de entrega, NIT, gustos, cómo pagan…">${esc(c?.notas || '')}</textarea></div>
    <button class="btn" id="kS">Guardar</button><button class="btn ghost" id="kX">Cancelar</button>`, (sh) => {
    $('#kX', sh).onclick = closeSheet;
    $('#kS', sh).onclick = () => {
      const nombre = $('#kN', sh).value.trim(); if (!nombre) return toast('Escribe el nombre');
      const data = { nombre, contacto: $('#kC', sh).value.trim(), telefono: $('#kT', sh).value.trim(), notas: $('#kNo', sh).value.trim() };
      let cid; if (c) { Object.assign(c, data); cid = c.id; } else { cid = uid(); state.clientes.push({ id: cid, created: Date.now(), ...data }); }
      save(); render(); toast('Cliente guardado ✅'); openCliente(cid);
    };
  });
}

/* ---------- Imágenes para WhatsApp (canvas) ---------- */
function loadImg(src) { return new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; }); }
async function imgDeFoto(id) { const u = await fotoURL(id); return u ? loadImg(u) : null; }
function cover(g, img, x, y, w, h, r = 0) {
  g.save();
  if (r) { g.beginPath(); g.roundRect(x, y, w, h, r); g.clip(); }
  if (img) { const k = Math.max(w / img.width, h / img.height); const iw = img.width * k, ih = img.height * k; g.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); }
  else { g.fillStyle = '#f3e3d8'; g.fillRect(x, y, w, h); g.font = `${Math.round(h * 0.4)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('🏺', x + w / 2, y + h / 2); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; }
  g.restore();
}
function wrap(g, text, x, y, maxW, lh, maxLines = 3) {
  const words = String(text).split(/\s+/); let line = ''; let n = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? line + ' ' + words[i] : words[i];
    if (g.measureText(test).width > maxW && line) {
      n++; if (n === maxLines) { g.fillText(line + '…', x, y); return y + lh; }
      g.fillText(line, x, y); y += lh; line = words[i];
    } else line = test;
  }
  if (line) { g.fillText(line, x, y); y += lh; }
  return y;
}
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
function toBlob(c) { return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88)); }

async function imagenProducto(pr, conPrecios) {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#fbf7f3'; g.fillRect(0, 0, W, H);
  const meds = pr.medidas.slice(0, 6);
  const need = 120 + (pr.categoria ? 50 : 0) + meds.length * 74 + 30;
  const ph = Math.max(560, Math.min(860, H - 90 - need - 40));
  cover(g, await imgDeFoto(pr.fotoId), 0, 0, W, ph);
  g.fillStyle = '#b5532a'; g.fillRect(0, ph, W, 10);
  g.fillStyle = '#2d2420'; g.font = `700 64px ${FONT}`;
  let y = wrap(g, pr.nombre, 60, ph + 96, W - 120, 72, 1);
  if (pr.categoria) { g.fillStyle = '#7c6f68'; g.font = `400 34px ${FONT}`; g.fillText(pr.categoria, 60, y + 4); y += 50; }
  y += 14;
  g.font = `500 38px ${FONT}`;
  meds.forEach((m) => {
    g.fillStyle = '#f3e3d8'; g.beginPath(); g.roundRect(60, y - 42, W - 120, 60, 14); g.fill();
    g.fillStyle = '#2d2420'; g.fillText('📏 ' + m.medida, 84, y);
    if (conPrecios && num(m.precio)) { g.fillStyle = '#7a3417'; g.font = `700 38px ${FONT}`; const t = money(m.precio); g.fillText(t, W - 84 - g.measureText(t).width, y); g.font = `500 38px ${FONT}`; }
    y += 74;
  });
  g.fillStyle = '#7a3417'; g.fillRect(0, H - 90, W, 90);
  g.fillStyle = '#fff'; g.font = `600 34px ${FONT}`;
  g.fillText(state.settings.name + (state.settings.phone ? '  ·  📱 ' + state.settings.phone : ''), 60, H - 34);
  return toBlob(c);
}
async function imagenPortada(n) {
  const W = 1080, H = 1350; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#b5532a'); gr.addColorStop(1, '#7a3417'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff'; g.textAlign = 'center';
  g.font = `200px ${FONT}`; g.fillText('🏺', W / 2, 470);
  g.font = `700 84px ${FONT}`; wrap(g, state.settings.name, W / 2, 650, W - 120, 96, 2);
  g.font = `400 44px ${FONT}`; g.fillText('Catálogo de artículos de barro', W / 2, 860);
  g.font = `400 36px ${FONT}`; g.fillText(`${n} artículos · ${fmtLong(today())}`, W / 2, 930);
  if (state.settings.phone) { g.font = `600 42px ${FONT}`; g.fillText('📱 ' + state.settings.phone, W / 2, 1180); }
  g.textAlign = 'left';
  return toBlob(c);
}
async function imagenPedido(p) {
  const c0 = cli(p.clienteId) || { nombre: '' };
  const W = 1080, rowH = 230, head = 330, foot = p.tipo === 'pedido' ? 330 : 200;
  const H = head + p.items.length * rowH + foot;
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#b5532a'; g.fillRect(0, 0, W, 200);
  g.fillStyle = '#fff'; g.font = `700 56px ${FONT}`; g.fillText(state.settings.name, 50, 90);
  g.font = `400 36px ${FONT}`; g.fillText(`${p.tipo === 'muestra' ? 'Muestra' : 'Pedido'} ${p.numero} · ${fmtD(p.fecha)}`, 50, 150);
  g.fillStyle = '#2d2420'; g.font = `600 40px ${FONT}`; g.fillText(c0.nombre, 50, 270);
  if (p.entrega) { g.fillStyle = '#7c6f68'; g.font = `400 32px ${FONT}`; const t = (p.tipo === 'muestra' ? 'Respuesta: ' : 'Entrega: ') + fmtD(p.entrega); g.fillText(t, W - 50 - g.measureText(t).width, 270); }
  let y = head;
  for (const i of p.items) {
    cover(g, await imgDeFoto(i.fotoId || prod(i.productoId)?.fotoId), 50, y, 190, 190, 18);
    g.fillStyle = '#2d2420'; g.font = `700 38px ${FONT}`; wrap(g, i.nombre, 270, y + 46, 520, 44, 1);
    g.fillStyle = '#7a3417'; g.font = `500 34px ${FONT}`; g.fillText('📏 ' + i.medida, 270, y + 96);
    g.fillStyle = '#7c6f68'; g.font = `400 32px ${FONT}`; g.fillText(`${i.cantidad} × ${money(i.precio)}`, 270, y + 144);
    if (i.nota) { g.font = `italic 28px ${FONT}`; wrap(g, i.nota, 270, y + 186, 760, 32, 1); }
    g.fillStyle = '#2d2420'; g.font = `700 38px ${FONT}`; const t = money(subtotal(i)); g.fillText(t, W - 50 - g.measureText(t).width, y + 46);
    g.fillStyle = '#eee4dc'; g.fillRect(50, y + rowH - 16, W - 100, 2);
    y += rowH;
  }
  const line = (label, val, bold, color) => { g.fillStyle = color || '#2d2420'; g.font = `${bold ? 700 : 400} ${bold ? 44 : 36}px ${FONT}`; g.fillText(label, 50, y + 50); g.fillText(val, W - 50 - g.measureText(val).width, y + 50); y += bold ? 70 : 56; };
  line('Total', money(total(p)), true);
  if (p.tipo === 'pedido') { line('Pagado', money(pagado(p))); line('Saldo', money(saldo(p)), true, saldo(p) > 0 ? '#c62828' : '#2e7d32'); }
  g.fillStyle = '#7c6f68'; g.font = `400 28px ${FONT}`; g.fillText(`${state.settings.owner}${state.settings.phone ? ' · ' + state.settings.phone : ''}`, 50, H - 40);
  return toBlob(c);
}
async function compartirArchivos(blobs, nombres, texto, titulo) {
  const files = blobs.map((b, k) => new File([b], nombres[k], { type: 'image/jpeg' }));
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, text: texto, title: titulo }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancel'; }
  }
  // Respaldo: descargar las imágenes
  files.forEach((f, k) => setTimeout(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); }, k * 300));
  toast('Imágenes descargadas. Adjúntalas en WhatsApp desde la galería.', 4000);
  return 'download';
}
async function compartirPedido(p) {
  toast('Preparando imagen… ⏳', 1500);
  const b = await imagenPedido(p);
  const c0 = cli(p.clienteId) || {};
  const txt = `${p.tipo === 'muestra' ? 'Muestra' : 'Pedido'} ${p.numero} – ${c0.nombre || ''}\nTotal: ${money(total(p))}${p.tipo === 'pedido' && saldo(p) > 0 ? `\nSaldo: ${money(saldo(p))}` : ''}\n${state.settings.name}`;
  await compartirArchivos([b], [`${p.numero}.jpg`], txt, p.numero);
}

/* ---------- Catálogo ---------- */
function openCatalogo() {
  const sel = new Set(state.productos.filter((p) => stockTotal(p) > 0).map((p) => p.id));
  let precios = true;
  const draw = () => openSheet(`<h3>📤 Catálogo por WhatsApp</h3>
    <p class="muted">Toca los artículos que quieres enviar. Se crea una imagen por artículo con su foto, medidas${precios ? ' y precios' : ''}, más una portada.</p>
    <div class="chipbar"><button class="chip" id="cAll">Todos</button><button class="chip" id="cStock">Solo con existencias</button><button class="chip" id="cNone">Ninguno</button>
      <button class="chip ${precios ? 'on' : ''}" id="cPre">${precios ? '✔ Con precios' : 'Sin precios'}</button></div>
    <div class="grid2" style="margin-bottom:14px">${state.productos.map((p) => `<div class="pcard ${sel.has(p.id) ? 'on' : ''}" data-sel="${p.id}">${fotoBox(p.fotoId, '🏺', 'ph')}<span class="tick">${sel.has(p.id) ? '✓' : ''}</span>
      <div class="bd"><b>${esc(p.nombre)}</b><small>${p.medidas.length} medidas</small></div></div>`).join('')}</div>
    <button class="btn" id="cGo">Enviar ${sel.size} artículo${sel.size === 1 ? '' : 's'}</button>
    <button class="btn ghost" id="cX">Cerrar</button>`, (sh) => {
    const keep = sh.scrollTop;
    $$('[data-sel]', sh).forEach((el) => el.onclick = () => { const id = el.dataset.sel; sel.has(id) ? sel.delete(id) : sel.add(id); el.classList.toggle('on'); $('.tick', el).textContent = sel.has(id) ? '✓' : ''; $('#cGo', sh).textContent = `Enviar ${sel.size} artículo${sel.size === 1 ? '' : 's'}`; });
    $('#cAll', sh).onclick = () => { state.productos.forEach((p) => sel.add(p.id)); draw(); };
    $('#cStock', sh).onclick = () => { sel.clear(); state.productos.filter((p) => stockTotal(p) > 0).forEach((p) => sel.add(p.id)); draw(); };
    $('#cNone', sh).onclick = () => { sel.clear(); draw(); };
    $('#cPre', sh).onclick = () => { precios = !precios; draw(); };
    $('#cX', sh).onclick = closeSheet;
    $('#cGo', sh).onclick = () => { if (!sel.size) return toast('Elige al menos un artículo'); compartirCatalogo([...sel], precios); };
    sh.scrollTop = keep;
  });
  draw();
}
async function compartirCatalogo(ids, precios = true) {
  const prs = ids.map(prod).filter(Boolean);
  toast(`Preparando ${prs.length} imagen${prs.length > 1 ? 'es' : ''}… ⏳`, 2500);
  const blobs = []; const names = [];
  if (prs.length > 1) { blobs.push(await imagenPortada(prs.length)); names.push('00-portada.jpg'); }
  for (const [k, pr] of prs.entries()) { blobs.push(await imagenProducto(pr, precios)); names.push(`${String(k + 1).padStart(2, '0')}-${pr.nombre.replace(/[^\wáéíóúñ]+/gi, '-').toLowerCase()}.jpg`); }
  const txt = prs.length > 1
    ? `Catálogo ${state.settings.name} 🏺\n${prs.map((p) => `• ${p.nombre}${precios ? ' – desde ' + money(desde(p)) : ''}`).join('\n')}${state.settings.phone ? `\nPedidos: ${state.settings.phone}` : ''}`
    : `${prs[0].nombre} 🏺\n${prs[0].medidas.map((m) => `📏 ${m.medida}${precios ? ' – ' + money(m.precio) : ''}`).join('\n')}\n${state.settings.name}`;
  await compartirArchivos(blobs, names, txt, 'Catálogo ' + state.settings.name);
}

/* ---------- Reportes ---------- */
function openReportes() {
  const ent = state.pedidos.filter((p) => p.tipo === 'pedido' && p.estado === 'Entregado');
  const meses = [];
  for (let k = 5; k >= 0; k--) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k); meses.push(ymd(d).slice(0, 7)); }
  const porMes = meses.map((m) => ent.filter((p) => (p.entrega || p.fecha).slice(0, 7) === m).reduce((t, p) => t + total(p), 0));
  const max = Math.max(1, ...porMes);
  const top = {};
  ent.forEach((p) => p.items.forEach((i) => { const k = i.nombre + ' · ' + i.medida; top[k] = top[k] || { n: 0, q: 0, foto: i.fotoId }; top[k].n += num(i.cantidad); top[k].q += subtotal(i); }));
  const topL = Object.entries(top).sort((a, b) => b[1].q - a[1].q).slice(0, 8);
  const costo = (p) => p.items.reduce((t, i) => { const pr = prod(i.productoId); const m = pr?.medidas.find((x) => x.medida === i.medida); return t + num(i.cantidad) * num(m?.costo); }, 0);
  const vent = ent.reduce((t, p) => t + total(p), 0); const cos = ent.reduce((t, p) => t + costo(p), 0);
  const deudas = state.clientes.map((c) => ({ c, d: cliStats(c).debe })).filter((x) => x.d > 0).sort((a, b) => b.d - a.d);
  const mues = state.pedidos.filter((p) => p.tipo === 'muestra');
  const aprob = mues.filter((p) => p.estado === 'Aprobada' || p.convertidaA).length;
  const resp = mues.filter((p) => ['Aprobada', 'Rechazada'].includes(p.estado) || p.convertidaA).length;
  openSheet(`<h3>📊 Reportes</h3>
    <div class="card"><b>Ventas entregadas (últimos 6 meses)</b>
      <div class="bars">${porMes.map((v, k) => `<div><small>${v ? money(v) : ''}</small><i style="height:${(v / max) * 100}%"></i><span>${cap(parseD(meses[k] + '-01').toLocaleDateString('es-GT', { month: 'short' }).replace('.', ''))}</span></div>`).join('')}</div></div>
    <div class="stats" style="grid-template-columns:1fr 1fr 1fr;margin-bottom:12px">
      <div class="stat"><b>${money(vent)}</b><span>Vendido total</span></div>
      <div class="stat"><b>${cos ? money(vent - cos) : '—'}</b><span>Ganancia aprox.</span></div>
      <div class="stat"><b>${resp ? Math.round((aprob / resp) * 100) + '%' : '—'}</b><span>Muestras aprobadas</span></div></div>
    <h2 class="section">Lo más vendido</h2>
    <div class="card">${topL.map(([k, v]) => `<div class="item">${fotoBox(v.foto)}<div class="grow"><b>${esc(k)}</b><span class="muted">${v.n} piezas</span></div><b>${money(v.q)}</b></div>`).join('') || '<p class="muted">Aún no hay pedidos entregados.</p>'}</div>
    <h2 class="section">Por cobrar</h2>
    <div class="card">${deudas.map(({ c, d }) => `<div class="detail-line"><span>${esc(c.nombre)}</span><span style="color:var(--bad);font-weight:700">${money(d)}</span></div>`).join('') || '<p class="muted">Nadie debe. 🎉</p>'}</div>
    <button class="btn ghost" id="rX">Cerrar</button>`, (sh) => { $('#rX', sh).onclick = closeSheet; });
}

/* ---------- Ajustes y respaldo ---------- */
function openAjustes() {
  const s = state.settings;
  openSheet(`<h3>⚙️ Ajustes</h3>
    <div class="field"><label>Nombre del negocio</label><input id="aN" value="${esc(s.name)}"></div>
    <div class="field"><label>Nombre de la dueña</label><input id="aO" value="${esc(s.owner)}"></div>
    <div class="field"><label>Teléfono para pedidos (sale en el catálogo)</label><input id="aT" inputmode="tel" value="${esc(s.phone)}" placeholder="5555 5555"></div>
    <div class="two"><div class="field"><label>Código de país</label><input id="aC" inputmode="numeric" value="${esc(s.phoneCode)}"></div>
      <div class="field"><label>Avisar si quedan ≤</label><input id="aL" inputmode="numeric" value="${esc(s.lowStock)}"></div></div>
    <button class="btn" id="aS">Guardar</button><button class="btn ghost" id="aX">Cancelar</button>`, (sh) => {
    $('#aX', sh).onclick = closeSheet;
    $('#aS', sh).onclick = () => {
      Object.assign(s, { name: $('#aN', sh).value.trim() || 'Mi negocio', owner: $('#aO', sh).value.trim() || 'Dueña', phone: $('#aT', sh).value.trim(), phoneCode: $('#aC', sh).value.replace(/\D/g, '') || '502', lowStock: Math.max(0, Math.round(num($('#aL', sh).value))) });
      save(); applyHeader(); render(); closeSheet(); toast('Ajustes guardados ✅');
    };
  });
}
const blobToB64 = (b) => new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
async function exportar() {
  toast('Preparando respaldo… ⏳', 2000);
  const fotos = {};
  for (const k of await fotoKeys()) { const b = await fotoGet(k); if (b && fotoEnUso(k)) fotos[k] = await blobToB64(b); }
  const blob = new Blob([JSON.stringify({ app: 'barro', version: 1, fecha: new Date().toISOString(), state, fotos })], { type: 'application/json' });
  const f = new File([blob], `respaldo-barro-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: 'Respaldo' }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
  toast('Respaldo descargado ✅');
}
async function importar(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!data.state || !Array.isArray(data.state.pedidos)) throw new Error('formato');
    for (const [k, v] of Object.entries(data.fotos || {})) { const b = await (await fetch(v)).blob(); await fotoPut(k, b); }
    state = data.state; load2(); save(); urlCache.clear(); applyHeader(); go('inicio'); closeSheet(); toast('Datos restaurados ✅');
  } catch (e) { toast('Ese archivo no es un respaldo válido'); }
}
function load2() { state.settings = { ...defaultState().settings, ...state.settings }; state.meta = { ...defaultState().meta, ...state.meta }; }
function openRespaldo() {
  openSheet(`<h3>💾 Respaldo</h3>
    <p class="muted">Guarda un archivo con todo (incluidas las fotos). Mándatelo por WhatsApp o guárdalo en Drive. Si cambias de teléfono, lo restauras aquí.</p>
    <button class="btn" id="bE">⬇️ Crear respaldo</button>
    <label class="btn secondary" style="display:block;text-align:center;margin-top:10px">⬆️ Restaurar respaldo<input type="file" id="bI" accept="application/json,.json" hidden></label>
    <h2 class="section">Otros</h2>
    <button class="btn ghost" id="bD">Cargar datos de ejemplo</button>
    <button class="btn danger" id="bW">Borrar todo</button>`, (sh) => {
    $('#bE', sh).onclick = exportar;
    $('#bI', sh).onchange = (e) => { const f = e.target.files[0]; if (f) importar(f); };
    $('#bD', sh).onclick = () => confirmSheet('¿Cargar datos de ejemplo?', 'Se reemplazará todo lo actual por artículos, hoteles y pedidos de muestra.', 'Cargar ejemplo', async () => { await borrarTodo(); await seedDemo(); go('inicio'); toast('Ejemplo cargado'); });
    $('#bW', sh).onclick = () => confirmSheet('¿Borrar todo?', 'Se eliminarán artículos, clientes, pedidos y fotos de este teléfono. No se puede deshacer. Haz un respaldo antes.', 'Sí, borrar todo', async () => { await borrarTodo(); save(); go('inicio'); toast('Datos borrados'); }, true);
  });
}
async function borrarTodo() {
  const keep = state.settings; state = defaultState(); state.settings = keep;
  try { for (const k of await fotoKeys()) await fotoDel(k); } catch (e) {}
  urlCache.forEach((u) => URL.revokeObjectURL(u)); urlCache.clear();
}

/* ---------- Toast ---------- */
let tt;
function toast(msg, ms = 2200) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), ms); }

/* ---------- Inicio ---------- */
async function init() {
  const fresh = load();
  applyHeader();
  $$('.bottom-nav button').forEach((b) => b.onclick = () => go(b.dataset.tab));
  $('#fab').onclick = () => {
    if (ui.tab === 'productos') openProductoForm();
    else if (ui.tab === 'clientes') openClienteForm();
    else openPedidoForm(null, { tipo: ui.filtroPed === 'muestras' ? 'muestra' : 'muestra' });
  };
  $('#catBtn').onclick = openCatalogo;
  $('#backdrop').onclick = closeSheet;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
  if (fresh) { $('#view').innerHTML = '<div class="empty"><span class="big">🏺</span>Preparando…</div>'; try { await seedDemo(); } catch (e) { save(); } }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  go('inicio');
}
document.addEventListener('DOMContentLoaded', init);
