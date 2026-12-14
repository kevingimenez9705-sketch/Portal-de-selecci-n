// Archivo generado por apps-script/build.mjs a partir de apps-script/gs/*.gs

// ══════════════════════════════════════════════
//  CONFIG.GS — configuración general del portal en Apps Script
//  La "base de datos" es una planilla de Google: una hoja por tabla
//  (busquedas, candidatos, estado_log, historial, psicotecnicos,
//  verificaciones, archivos, profiles). Fila 1 = encabezados.
// ══════════════════════════════════════════════

const CONFIG = {
  // Planilla con los datos: pegá acá el LINK (o el ID) de tu planilla, la que tiene
  // la pestaña "Búsquedas". Vacío = usa la planilla vinculada o la que creó setup().
  SPREADSHEET_ID: '',
  // Carpeta de Drive para los PDF de las búsquedas. Vacío = se crea en setup().
  DRIVE_FOLDER_ID: '',
  // true = sin pantalla de login: todos entran directo como administrador.
  // Ojo: cualquiera con el link de la app ve y edita los datos. Para limitarlo,
  // implementar con "Quién tiene acceso: Solo yo" o tu organización.
  SIN_LOGIN: true,
  // Días que dura una sesión iniciada con email y contraseña.
  SESSION_DAYS: 7,
  // Hojas que usa el portal.
  TABLES: ['busquedas', 'candidatos', 'estado_log', 'historial', 'psicotecnicos', 'verificaciones', 'archivos', 'profiles', 'comentarios_equipo'],
  // Clave foránea de las tablas hijas hacia "busquedas".
  FK: 'busqueda_id',
  // Zona horaria para convertir fechas que alguien cargue a mano en la planilla.
  TZ: 'America/Argentina/Buenos_Aires',
};

function props_() { return PropertiesService.getScriptProperties(); }

function getSS_() {
  if (getSS_._ss) return getSS_._ss;
  const p = props_();
  const cfg = String(CONFIG.SPREADSHEET_ID || '').trim();
  const m = cfg.match(/\/d\/([a-zA-Z0-9_-]+)/);
  let id = (m ? m[1] : cfg) || p.getProperty('SPREADSHEET_ID');
  let ss = null;
  if (id) ss = SpreadsheetApp.openById(id);
  else {
    try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; }
    if (!ss) {
      ss = SpreadsheetApp.create('Portal de selección — Base');
    }
    p.setProperty('SPREADSHEET_ID', ss.getId());
  }
  getSS_._ss = ss;
  return ss;
}

function getFolder_() {
  const p = props_();
  const id = CONFIG.DRIVE_FOLDER_ID || p.getProperty('DRIVE_FOLDER_ID');
  if (id) return DriveApp.getFolderById(id);
  const f = DriveApp.createFolder('Portal de selección — PDFs');
  p.setProperty('DRIVE_FOLDER_ID', f.getId());
  return f;
}

// Ejecutar UNA vez desde el editor (o desde el menú "Portal" de la planilla):
// crea las hojas, la carpeta de PDFs y el disparador diario de finalización.
function setup() {
  const ss = getSS_();
  CONFIG.TABLES.forEach(t => getSheet_(t));
  const def = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);
  getFolder_();
  instalarTriggerDiario();
  // Proyecto independiente (creado en script.google.com): el menú "Portal" no
  // aparece solo en la planilla, así que se instala un trigger de apertura.
  let vinculado = null;
  try { vinculado = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { vinculado = null; }
  if (!vinculado || vinculado.getId() !== ss.getId()) {
    const ya = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'onOpen');
    if (!ya) ScriptApp.newTrigger('onOpen').forSpreadsheet(ss).onOpen().create();
  }
  Logger.log('Planilla: ' + ss.getUrl());
  Logger.log('Carpeta PDFs: ' + getFolder_().getUrl());
  return ss.getUrl();
}

// ══════════════════════════════════════════════
//  CODE.GS — web app (doGet) y menú de la planilla
// ══════════════════════════════════════════════

const VERSION_PORTAL = '2026-12-14 v10';

function doGet() {
  const tpl = HtmlService.createTemplateFromFile('Index');
  tpl.appUrl = ScriptApp.getService().getUrl();
  return tpl.evaluate()
    .setTitle('Portal de Selección')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
    // Permite embeberlo en Google Sites.
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Inserta el contenido de otro archivo HTML del proyecto (CSS / JS).
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

// ── Menú "Portal" en la planilla (si el script está vinculado a ella) ──
function onOpen() {
  // Funciona como trigger simple (script vinculado a la planilla) y como trigger
  // instalable (proyecto independiente: lo instala setup()).
  SpreadsheetApp.getUi().createMenu('Portal')
    .addItem('1) Configurar (hojas, carpeta y disparador)', 'setup')
    .addItem('Crear / actualizar usuario', 'menuCrearUsuario')
    .addSeparator()
    .addItem('Importar desde pestaña Búsquedas / Base de datos', 'importarDesdePestanas')
    .addItem('Reimportar solo postulantes (Base de datos)', 'importarPostulantes')
    .addItem('Importar desde CSV / Excel', 'menuImportarArchivo')
    .addItem('Importar desde Supabase (opcional)', 'importarDesdeSupabase')
    .addItem('Finalizar búsquedas (90 días hábiles) ahora', 'finalizarBusquedas90Dias')
    .addToUi();
}

function menuCrearUsuario() {
  const ui = SpreadsheetApp.getUi();
  const pedir = (msg) => {
    const r = ui.prompt('Crear / actualizar usuario', msg, ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) throw new Error('Cancelado');
    return r.getResponseText().trim();
  };
  try {
    const email = pedir('Email:');
    const pass = pedir('Contraseña:');
    const nombre = pedir('Nombre a mostrar (vacío = no cambiar):');
    const rol = pedir('Rol: admin o selector').toLowerCase();
    ui.alert(crearUsuario(email, pass, nombre, rol));
  } catch (e) {
    if (e.message !== 'Cancelado') ui.alert('Error: ' + e.message);
  }
}

// Info para el aviso del portal cuando no se ven búsquedas.
function infoPortal() {
  try {
    const ss = getSS_();
    invalidate_('busquedas');
    return JSON.stringify({ version: VERSION_PORTAL, planilla: ss.getName(), busquedas: loadTable_('busquedas').rows.length });
  } catch (e) {
    return JSON.stringify({ version: VERSION_PORTAL, error: String(e.message || e) });
  }
}

// ══════════════════════════════════════════════
//  DB.GS — motor de consultas sobre Google Sheets
//  Reproduce el subconjunto del cliente de Supabase que usa el portal:
//  select (con tablas anidadas "tabla(*)"), eq, is, in, gte/lte/gt/lt/neq,
//  or(...), order, limit, range, single/maybeSingle, insert, update, delete.
//  El frontend llama a dbQuery() a través de google.script.run (ver GsClient).
// ══════════════════════════════════════════════

const HIDDEN_PROFILE_COLS_ = ['password_hash', 'salt'];
const _tableCache_ = {};

// ── Punto de entrada desde el frontend ──
function dbQuery(token, reqJson) {
  try {
    const user = requireUser_(token);
    const req = JSON.parse(reqJson);
    return JSON.stringify({ data: execQuery_(req, user), error: null });
  } catch (e) {
    return JSON.stringify({ data: null, error: errObj_(e) });
  }
}

function dbRpc(token, name, argsJson) {
  try {
    requireUser_(token);
    if (name === 'busquedas_resumen') return JSON.stringify({ data: busquedasResumen_(), error: null });
    throw dbError_('Could not find the function ' + name, 'PGRST202');
  } catch (e) {
    return JSON.stringify({ data: null, error: errObj_(e) });
  }
}

function errObj_(e) { return { message: String((e && e.message) || e), code: (e && e.code) || '' }; }
function dbError_(msg, code) { const e = new Error(msg); e.code = code || ''; return e; }

// ── Hojas ──
function getSheet_(name) {
  if (CONFIG.TABLES.indexOf(name) === -1) throw dbError_('Tabla desconocida: ' + name, '42P01');
  const ss = getSS_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    const base = name === 'busquedas' || name === 'profiles' ? ['id'] : ['id', CONFIG.FK];
    if (name === 'profiles') base.push('email', 'nombre', 'rol', 'password_hash', 'salt');
    sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).setNumberFormat('@');
    sh.getRange(1, 1, 1, base.length).setValues([base]).setFontWeight('bold');
    sh.setFrozenRows(1);
    const types = getTypes_(name);
    if (name !== 'profiles') types.id = 'number';
    if (base.indexOf(CONFIG.FK) !== -1) types[CONFIG.FK] = 'number';
    saveTypes_(name, types);
  }
  return sh;
}

// Tipos de cada columna (string/number/boolean/json). Las celdas se guardan como
// texto plano (así "0115..." o "2026-01-31" no se transforman) y al leer se
// convierten al tipo con el que se escribieron.
function getTypes_(t) {
  if (!getTypes_._c) getTypes_._c = {};
  if (!getTypes_._c[t]) getTypes_._c[t] = JSON.parse(props_().getProperty('TYPES_' + t) || '{}');
  return getTypes_._c[t];
}
function saveTypes_(t, types) {
  if (!getTypes_._c) getTypes_._c = {};
  getTypes_._c[t] = types;
  props_().setProperty('TYPES_' + t, JSON.stringify(types));
}
function typeOf_(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'object') return 'json';
  return 'string';
}
function encode_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}
function decode_(v, type) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    const iso = Utilities.formatDate(v, CONFIG.TZ, "yyyy-MM-dd'T'HH:mm:ss");
    return iso.slice(11) === '00:00:00' ? iso.slice(0, 10) : iso;
  }
  if (v === '' || v === null || v === undefined) return null;
  if (type === 'number') { const n = Number(v); return isNaN(n) ? v : n; }
  if (type === 'boolean') return v === true || String(v).toUpperCase() === 'TRUE';
  if (type === 'json') { try { return JSON.parse(v); } catch (e) { return v; } }
  return typeof v === 'string' ? v : String(v);
}

// Lee una hoja entera como objetos (con caché dentro de la misma ejecución).
function loadTable_(name) {
  if (_tableCache_[name]) return _tableCache_[name];
  const sh = getSheet_(name);
  const lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  const headers = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  const types = getTypes_(name);
  const rows = [];
  if (lastRow > 1 && lastCol) {
    const vals = sh.getRange(2, 1, lastRow - 1, lastCol).getValues();
    for (let i = 0; i < vals.length; i++) {
      const r = vals[i];
      if (r.every(c => c === '' || c === null)) continue;
      const o = {};
      for (let j = 0; j < headers.length; j++) if (headers[j]) o[headers[j]] = decode_(r[j], types[headers[j]]);
      Object.defineProperty(o, '_row', { value: i + 2, enumerable: false, writable: true });
      rows.push(o);
    }
  }
  _tableCache_[name] = { name: name, sheet: sh, headers: headers, rows: rows };
  return _tableCache_[name];
}
function invalidate_(name) { delete _tableCache_[name]; }

function ensureColumns_(t, keys) {
  const nuevas = keys.filter(k => t.headers.indexOf(k) === -1);
  if (!nuevas.length) return;
  const sh = t.sheet;
  const start = t.headers.length + 1;
  if (sh.getMaxColumns() < start + nuevas.length - 1) sh.insertColumnsAfter(sh.getMaxColumns(), start + nuevas.length - 1 - sh.getMaxColumns());
  sh.getRange(1, start, sh.getMaxRows(), nuevas.length).setNumberFormat('@');
  sh.getRange(1, start, 1, nuevas.length).setValues([nuevas]).setFontWeight('bold');
  t.headers = t.headers.concat(nuevas);
}

function registerTypes_(name, obj) {
  const types = getTypes_(name);
  let changed = false;
  Object.keys(obj).forEach(k => {
    const ty = typeOf_(obj[k]);
    if (ty && types[k] !== ty && !(k === 'id' || k === CONFIG.FK) ) { types[k] = ty; changed = true; }
  });
  if (changed) saveTypes_(name, types);
}

function writeRow_(t, rowObj) {
  const vals = t.headers.map(h => encode_(rowObj[h]));
  const rng = t.sheet.getRange(rowObj._row, 1, 1, vals.length);
  rng.setNumberFormat('@');
  rng.setValues([vals]);
}

function nextId_(t) {
  const key = 'SEQ_' + t.name;
  const maxId = t.rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
  const n = Math.max(Number(props_().getProperty(key) || 0), maxId) + 1;
  props_().setProperty(key, String(n));
  return n;
}

// ── Ejecución de una consulta ──
function execQuery_(req, user) {
  const table = req.table;
  if (table === 'profiles' && req.op !== 'select') throw dbError_('Los perfiles se administran desde la planilla (menú Portal)', '42501');
  let out;
  if (req.op === 'select') {
    out = projectRows_(table, filterRows_(loadTable_(table).rows, req), req.select || '*');
  } else {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      invalidate_(table);
      const t = loadTable_(table);
      let afectadas;
      if (req.op === 'insert') afectadas = doInsert_(t, req.values);
      else if (req.op === 'update') afectadas = doUpdate_(t, filterRows_(t.rows, req, true), req.values);
      else if (req.op === 'delete') afectadas = doDelete_(t, filterRows_(t.rows, req, true));
      else throw dbError_('Operación no soportada: ' + req.op);
      SpreadsheetApp.flush();
      out = req.returning ? projectRows_(table, afectadas, req.returning) : null;
    } finally {
      lock.releaseLock();
    }
  }
  if (req.single || req.maybeSingle) {
    const arr = out || [];
    if (arr.length > 1 || (req.single && arr.length !== 1)) throw dbError_('JSON object requested, multiple (or no) rows returned', 'PGRST116');
    return arr[0] || null;
  }
  return out;
}

function doInsert_(t, values) {
  const list = Array.isArray(values) ? values : [values];
  const keys = {};
  list.forEach(v => Object.keys(v).forEach(k => keys[k] = 1));
  keys.id = 1; keys.created_at = 1;
  ensureColumns_(t, Object.keys(keys));
  const nuevas = [];
  list.forEach(v => {
    const o = Object.assign({}, v);
    if (o.id === undefined || o.id === null) o.id = nextId_(t);
    if (!o.created_at) o.created_at = new Date().toISOString();
    registerTypes_(t.name, o);
    nuevas.push(o);
  });
  const startRow = t.sheet.getLastRow() + 1;
  const matrix = nuevas.map((o, i) => {
    Object.defineProperty(o, '_row', { value: startRow + i, enumerable: false, writable: true });
    return t.headers.map(h => encode_(o[h]));
  });
  const rng = t.sheet.getRange(startRow, 1, matrix.length, t.headers.length);
  rng.setNumberFormat('@');
  rng.setValues(matrix);
  t.rows = t.rows.concat(nuevas);
  return nuevas;
}

function doUpdate_(t, rows, values) {
  ensureColumns_(t, Object.keys(values));
  registerTypes_(t.name, values);
  rows.forEach(r => { Object.keys(values).forEach(k => { if (k !== 'id') r[k] = values[k]; }); writeRow_(t, r); });
  return rows;
}

function doDelete_(t, rows) {
  rows.slice().sort((a, b) => b._row - a._row).forEach(r => t.sheet.deleteRow(r._row));
  invalidate_(t.name);
  return rows;
}

// ── Filtros, orden y paginado ──
function filterRows_(rows, req, soloFiltros) {
  let out = rows.filter(r => (req.filters || []).every(f => matchFilter_(r, f)));
  if (soloFiltros) return out;
  (req.order || []).slice().reverse().forEach(o => {
    out = out.slice().sort((a, b) => cmpOrder_(a[o.col], b[o.col], o.asc !== false));
  });
  if (req.range) out = out.slice(req.range[0], req.range[1] + 1);
  if (req.limit != null) out = out.slice(0, req.limit);
  return out;
}

function cmpOrder_(a, b, asc) {
  const an = a === null || a === undefined, bn = b === null || b === undefined;
  if (an || bn) { if (an && bn) return 0; return (an ? 1 : -1) * (asc ? 1 : -1); } // nulls last (asc) / first (desc)
  const c = (typeof a === 'number' && typeof b === 'number') ? a - b : String(a).localeCompare(String(b));
  return asc ? c : -c;
}

function cmpVal_(a, b) {
  const na = Number(a), nb = Number(b);
  if (a !== '' && b !== '' && !isNaN(na) && !isNaN(nb) && typeof a !== 'boolean') return na - nb;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function matchFilter_(r, f) {
  if (f.op === 'or') return parseOr_(f.value).some(sub => matchFilter_(r, sub));
  const v = r[f.col];
  const isNull = v === null || v === undefined;
  switch (f.op) {
    case 'eq':  return !isNull && f.value !== null && String(v) === String(f.value);
    case 'neq': return !isNull && String(v) !== String(f.value);
    case 'is':  return f.value === null || f.value === 'null' ? isNull : String(v) === String(f.value);
    case 'in':  return !isNull && f.value.map(String).indexOf(String(v)) !== -1;
    case 'gt':  return !isNull && cmpVal_(v, f.value) > 0;
    case 'gte': return !isNull && cmpVal_(v, f.value) >= 0;
    case 'lt':  return !isNull && cmpVal_(v, f.value) < 0;
    case 'lte': return !isNull && cmpVal_(v, f.value) <= 0;
    case 'ilike': case 'like': {
      if (isNull) return false;
      const re = new RegExp('^' + String(f.value).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', f.op === 'ilike' ? 'i' : '');
      return re.test(String(v));
    }
  }
  throw dbError_('Filtro no soportado: ' + f.op);
}

// "status.in.(Proceso,Pausada),inicio.gte.2026-01-01" → lista de filtros
function parseOr_(expr) {
  const partes = [];
  let depth = 0, cur = '';
  for (const ch of String(expr)) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { partes.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) partes.push(cur);
  return partes.map(p => {
    const m = p.trim().match(/^([^.]+)\.([a-z]+)\.(.*)$/);
    if (!m) throw dbError_('Filtro or() inválido: ' + p);
    let val = m[3];
    if (m[2] === 'in') val = val.replace(/^\(|\)$/g, '').split(',').map(s => s.trim().replace(/^"|"$/g, ''));
    if (m[2] === 'is' && val === 'null') val = null;
    return { op: m[2], col: m[1], value: val };
  });
}

// ── Proyección "*, tabla(*)" ──
function splitTop_(s) {
  const out = []; let depth = 0, cur = '';
  for (const ch of String(s)) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function projectRows_(table, rows, select) {
  const items = splitTop_(select || '*');
  const cols = [], rels = [];
  items.forEach(it => {
    const m = it.match(/^([\w]+)\((.*)\)$/);
    if (m) rels.push({ table: m[1], select: m[2] || '*' });
    else cols.push(it);
  });
  const all = cols.indexOf('*') !== -1 || !cols.length;
  const relData = rels.map(rel => {
    const porPadre = {};
    loadTable_(rel.table).rows.forEach(c => {
      const k = c[CONFIG.FK];
      if (k === null || k === undefined) return;
      (porPadre[k] = porPadre[k] || []).push(c);
    });
    return { rel: rel, porPadre: porPadre };
  });
  return rows.map(r => {
    let o = {};
    if (all) Object.keys(r).forEach(k => o[k] = r[k]);
    else cols.forEach(c => o[c] = r[c] === undefined ? null : r[c]);
    if (table === 'profiles') HIDDEN_PROFILE_COLS_.forEach(k => delete o[k]);
    relData.forEach(rd => { o[rd.rel.table] = projectRows_(rd.rel.table, rd.porPadre[r.id] || [], rd.rel.select); });
    return o;
  });
}

// ── RPC: busquedas_resumen (equivalente a sql/estadisticas_resumen.sql) ──
function busquedasResumen_() {
  const cands = {}, psicos = {};
  loadTable_('candidatos').rows.forEach(c => {
    (cands[c[CONFIG.FK]] = cands[c[CONFIG.FK]] || []).push({ id: c.id, estado: c.estado ?? null, fecha_envio: c.fecha_envio ?? null, demora_descuento_dias: c.demora_descuento_dias ?? null });
  });
  loadTable_('psicotecnicos').rows.forEach(p => {
    (psicos[p[CONFIG.FK]] = psicos[p[CONFIG.FK]] || []).push({ id: p.id, selector_psico: p.selector_psico ?? null, resultado: p.resultado ?? null });
  });
  return loadTable_('busquedas').rows
    .map(b => Object.assign({}, b, { candidatos: cands[b.id] || [], psicotecnicos: psicos[b.id] || [] }))
    .sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
}

// ══════════════════════════════════════════════
//  AUTH.GS — login con email y contraseña (reemplaza a Supabase Auth)
//  Los usuarios están en la hoja "profiles": id, email, nombre, rol
//  (admin | selector), password_hash, salt. Se crean con el menú
//  "Portal → Crear / actualizar usuario" de la planilla o con crearUsuario().
//  Si el portal se despliega dentro de un dominio de Google Workspace, el que
//  entra con una cuenta cuyo email está en "profiles" pasa sin contraseña.
// ══════════════════════════════════════════════

function hash_(pass, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + pass, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}

function findProfileByEmail_(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!e) return null;
  return loadTable_('profiles').rows.find(p => String(p.email || '').trim().toLowerCase() === e) || null;
}

function newSession_(profile) {
  const token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  const exp = Date.now() + CONFIG.SESSION_DAYS * 864e5;
  props_().setProperty('SES_' + token, JSON.stringify({ uid: String(profile.id), exp: exp }));
  limpiarSesiones_();
  return { access_token: token, expires_at: exp, user: { id: profile.id, email: profile.email } };
}

function limpiarSesiones_() {
  const all = props_().getProperties();
  Object.keys(all).forEach(k => {
    if (k.indexOf('SES_') !== 0) return;
    try { if (JSON.parse(all[k]).exp < Date.now()) props_().deleteProperty(k); } catch (e) { props_().deleteProperty(k); }
  });
}

function userFromToken_(token) {
  if (!token) return null;
  const raw = props_().getProperty('SES_' + token);
  if (!raw) return null;
  const s = JSON.parse(raw);
  if (s.exp < Date.now()) { props_().deleteProperty('SES_' + token); return null; }
  const p = loadTable_('profiles').rows.find(x => String(x.id) === s.uid);
  return p ? { id: p.id, email: p.email, rol: p.rol } : null;
}

// Perfil fijo que se usa cuando CONFIG.SIN_LOGIN = true (se crea solo en "profiles").
const PERFIL_SIN_LOGIN_ = { id: 'portal-sin-login', email: 'portal@local', nombre: 'Equipo de Selección', rol: 'admin' };
function perfilSinLogin_() {
  const existente = loadTable_('profiles').rows.find(p => String(p.id) === PERFIL_SIN_LOGIN_.id);
  if (existente) return existente;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    invalidate_('profiles');
    const t = loadTable_('profiles');
    const ya = t.rows.find(p => String(p.id) === PERFIL_SIN_LOGIN_.id);
    if (ya) return ya;
    const nuevo = doInsert_(t, Object.assign({}, PERFIL_SIN_LOGIN_))[0];
    SpreadsheetApp.flush();
    return nuevo;
  } finally {
    lock.releaseLock();
  }
}

function requireUser_(token) {
  if (CONFIG.SIN_LOGIN) { const p = perfilSinLogin_(); return { id: p.id, email: p.email, rol: 'admin' }; }
  const u = userFromToken_(token);
  if (!u) throw dbError_('JWT expired: la sesión venció, volvé a ingresar', 'AUTH');
  return u;
}

// ── Llamadas desde el frontend ──
function authLogin(email, password) {
  try {
    let p = findProfileByEmail_(email);
    const pass = String(password || '');
    // Usuario cargado a mano en la hoja "profiles" con la clave en texto en la
    // columna "password": en el primer ingreso se reemplaza por el hash.
    if (p && !p.password_hash && p.password != null && String(p.password) === pass && pass) p = hashearClaveManual_(p, pass);
    else if (p && !p.id) p = hashearClaveManual_(p, null);
    if (!p || !p.password_hash || hash_(pass, p.salt || '') !== p.password_hash) {
      Utilities.sleep(600);
      throw dbError_(!p ? 'No existe un usuario con ese email en la hoja profiles'
        : (!p.password_hash && p.password == null) ? 'El usuario no tiene contraseña: usá "Portal → Crear / actualizar usuario" o escribila en la columna password'
        : 'Invalid login credentials', 'invalid_credentials');
    }
    return JSON.stringify({ data: newSession_(p), error: null });
  } catch (e) {
    return JSON.stringify({ data: null, error: errObj_(e) });
  }
}

// Completa id/rol faltantes y, si se pasa la clave, la guarda como hash y borra la de texto.
function hashearClaveManual_(p, pass) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    invalidate_('profiles');
    const t = loadTable_('profiles');
    const row = t.rows.find(x => x._row === p._row) || p;
    const datos = {};
    if (!row.id) datos.id = Utilities.getUuid();
    if (!row.rol) datos.rol = 'selector';
    if (!row.nombre) datos.nombre = row.email;
    if (pass) { const salt = Utilities.getUuid(); datos.salt = salt; datos.password_hash = hash_(pass, salt); datos.password = null; }
    if (Object.keys(datos).length) {
      doUpdate_(t, [row], datos);
      if (datos.id) { row.id = datos.id; writeRow_(t, row); } // doUpdate_ no toca el id
      SpreadsheetApp.flush();
    }
    return row;
  } finally {
    lock.releaseLock();
  }
}

// Diagnóstico: ejecutar desde el editor y mirar el registro de ejecución.
// Muestra qué planilla usa el portal y qué usuarios tienen contraseña.
function diagnosticarLogin() {
  const ss = getSS_();
  Logger.log('Planilla que usa el portal: ' + ss.getUrl());
  invalidate_('profiles');
  const t = loadTable_('profiles');
  Logger.log('Columnas de profiles: ' + t.headers.join(', '));
  if (!t.rows.length) Logger.log('La hoja profiles no tiene usuarios.');
  t.rows.forEach(p => Logger.log('Fila ' + p._row + ': email=' + p.email + ' | rol=' + p.rol + ' | id=' + (p.id ? 'ok' : 'FALTA') +
    ' | contraseña=' + (p.password_hash ? 'ok (hash)' : p.password ? 'en texto (se convierte al ingresar)' : 'FALTA')));
}

function authSession(token) {
  try {
    if (CONFIG.SIN_LOGIN) {
      autoImportar_();
      const p = perfilSinLogin_();
      return JSON.stringify({ data: { access_token: 'sin-login', user: { id: p.id, email: p.email } }, error: null });
    }
    const u = userFromToken_(token);
    if (u) return JSON.stringify({ data: { access_token: token, user: { id: u.id, email: u.email } }, error: null });
    // Acceso con la cuenta de Google (solo devuelve email dentro del mismo dominio Workspace).
    let email = '';
    try { email = Session.getActiveUser().getEmail(); } catch (e) { email = ''; }
    const p = email && findProfileByEmail_(email);
    return JSON.stringify({ data: p ? newSession_(p) : null, error: null });
  } catch (e) {
    return JSON.stringify({ data: null, error: errObj_(e) });
  }
}

function authLogout(token) {
  if (token) props_().deleteProperty('SES_' + token);
  return JSON.stringify({ data: null, error: null });
}

// ── Administración de usuarios (desde el editor o el menú de la planilla) ──
function crearUsuario(email, password, nombre, rol) {
  email = String(email || '').trim().toLowerCase();
  if (!email || !password) throw new Error('Email y contraseña son obligatorios');
  rol = rol === 'admin' ? 'admin' : 'selector';
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    invalidate_('profiles');
    const t = loadTable_('profiles');
    const salt = Utilities.getUuid();
    const datos = { email: email, nombre: nombre || email, rol: rol, password_hash: hash_(String(password), salt), salt: salt };
    const existente = t.rows.find(p => String(p.email || '').toLowerCase() === email);
    if (existente) {
      if (!nombre) delete datos.nombre;
      doUpdate_(t, [existente], datos);
    } else {
      datos.id = Utilities.getUuid();
      doInsert_(t, datos);
    }
    SpreadsheetApp.flush();
    return existente ? 'Usuario actualizado: ' + email : 'Usuario creado: ' + email;
  } finally {
    lock.releaseLock();
  }
}

// Atajo para el primer administrador: completar y ejecutar desde el editor.
function crearAdminInicial() {
  const EMAIL = 'tu-email@empresa.com';
  const PASSWORD = 'cambiar-esta-clave';
  const NOMBRE = 'Administrador';
  Logger.log(crearUsuario(EMAIL, PASSWORD, NOMBRE, 'admin'));
}

// ══════════════════════════════════════════════
//  STORAGE.GS — PDFs de las búsquedas en Google Drive
//  (reemplaza al bucket "Busquedas-pdfs" de Supabase Storage)
//  Cada archivo se guarda en la carpeta del portal con nombre = ruta
//  (la misma que queda en archivos.url), así se encuentra por nombre.
// ══════════════════════════════════════════════

function bucketFolder_(bucket) {
  const root = getFolder_();
  const it = root.getFoldersByName(bucket);
  return it.hasNext() ? it.next() : root.createFolder(bucket);
}

function findFile_(bucket, path) {
  const it = bucketFolder_(bucket).getFilesByName(path);
  return it.hasNext() ? it.next() : null;
}

function storageUpload(token, bucket, path, base64, mime) {
  try {
    requireUser_(token);
    if (findFile_(bucket, path)) throw dbError_('The resource already exists', '409');
    const blob = Utilities.newBlob(Utilities.base64Decode(base64), mime || 'application/pdf', path);
    const f = bucketFolder_(bucket).createFile(blob);
    return JSON.stringify({ data: { path: path, id: f.getId() }, error: null });
  } catch (e) {
    return JSON.stringify({ data: null, error: errObj_(e) });
  }
}

function storageRemove(token, bucket, paths) {
  try {
    requireUser_(token);
    (paths || []).forEach(p => { const f = findFile_(bucket, p); if (f) f.setTrashed(true); });
    return JSON.stringify({ data: paths || [], error: null });
  } catch (e) {
    return JSON.stringify({ data: null, error: errObj_(e) });
  }
}

// Devuelve el link de Drive del archivo. Quien lo abra necesita acceso a la
// carpeta del portal (compartirla con el equipo, ver README).
function storageSignedUrl(token, bucket, path) {
  try {
    requireUser_(token);
    const f = findFile_(bucket, path);
    if (!f) throw dbError_('Object not found', '404');
    return JSON.stringify({ data: { signedUrl: f.getUrl() }, error: null });
  } catch (e) {
    return JSON.stringify({ data: null, error: errObj_(e) });
  }
}

// ══════════════════════════════════════════════
//  FINALIZAR.GS — pasa "Cerrada" → "Finalizada" a los 90 días hábiles
//  Mismo criterio que checkAndFinalizeSearches() (core.js) y que
//  sql/finalizar_90_dias_habiles.sql: días hábiles (lun-vie) desde el día
//  siguiente al ingreso hasta la baja (si la hubo) o hasta hoy.
// ══════════════════════════════════════════════

function businessDaysDiff_(desde, hasta) {
  if (!desde) return 0;
  const parse = s => { const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const a = parse(desde);
  const b = hasta ? parse(hasta) : new Date(new Date().setHours(0, 0, 0, 0));
  if (!a || !b || b <= a) return 0;
  const total = Math.round((b - a) / 864e5);
  if (total > 200000) return 0;
  let n = Math.floor(total / 7) * 5;
  let dow = (a.getDay() + 1) % 7;
  for (let i = 0; i < total % 7; i++) { if (dow !== 0 && dow !== 6) n++; dow = (dow + 1) % 7; }
  return n;
}

function finalizarBusquedas90Dias() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    invalidate_('busquedas');
    const t = loadTable_('busquedas');
    const rows = t.rows.filter(b => b.status === 'Cerrada' && b.ingreso && businessDaysDiff_(b.ingreso, b.fecha_baja || null) >= 90);
    if (rows.length) doUpdate_(t, rows, { status: 'Finalizada' });
    SpreadsheetApp.flush();
    Logger.log('Búsquedas finalizadas: ' + rows.length);
    return rows.length;
  } finally {
    lock.releaseLock();
  }
}

function instalarTriggerDiario() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'finalizarBusquedas90Dias')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('finalizarBusquedas90Dias').timeBased().everyDays(1).atHour(3).create();
}

// ══════════════════════════════════════════════
//  IMPORTAR.GS — carga de datos desde un archivo CSV o Excel
//  Menú "Portal → Importar desde CSV / Excel": abre un diálogo para elegir el
//  archivo de la compu. El navegador lo lee (CSV, XLSX o XLS) y manda las filas.
//  - Excel con varias pestañas: se importa cada pestaña cuyo nombre sea una
//    tabla del portal (busquedas, candidatos, estado_log, ...).
//  - CSV o Excel de una sola pestaña: se importa en la tabla elegida.
//  Los encabezados de la fila 1 tienen que ser los nombres de columna del
//  portal (id, numero, puesto, selector, status, inicio, busqueda_id, nombre, ...).
// ══════════════════════════════════════════════

function menuImportarArchivo() {
  const html = HtmlService.createHtmlOutputFromFile('Importar').setWidth(520).setHeight(430);
  SpreadsheetApp.getUi().showModalDialog(html, 'Importar desde CSV / Excel');
}

function tablasImportables() {
  return CONFIG.TABLES.filter(t => t !== 'profiles');
}

// filas: array de objetos { columna: valor (texto) }. modo: 'reemplazar' | 'agregar'
function importarFilas(tabla, filasJson, modo) {
  if (tablasImportables().indexOf(tabla) === -1) throw new Error('Tabla no válida: ' + tabla);
  const crudas = JSON.parse(filasJson);
  const filas = normalizarFilas_(crudas);
  if (!filas.length) return tabla + ': el archivo no tiene filas';
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    invalidate_(tabla);
    if (modo === 'agregar') {
      const t = loadTable_(tabla);
      const usados = {};
      t.rows.forEach(r => usados[String(r.id)] = 1);
      filas.forEach(f => { if (f.id != null && usados[String(f.id)]) delete f.id; }); // id repetido → se asigna uno nuevo
      doInsert_(t, filas);
      SpreadsheetApp.flush();
    } else {
      let max = 0;
      filas.forEach(f => { if (typeof f.id === 'number') max = Math.max(max, f.id); });
      filas.forEach(f => { if (f.id == null) f.id = ++max; });
      escribirTabla_(tabla, filas);
    }
    return tabla + ': ' + filas.length + ' filas ' + (modo === 'agregar' ? 'agregadas' : 'importadas');
  } finally {
    lock.releaseLock();
  }
}

// Convierte los textos del archivo al tipo que usa el portal: ids y números a
// número, "true/false" a booleano y vacíos a null. Los números con cero
// adelante (teléfonos, DNI con 0) quedan como texto.
function normalizarFilas_(filas) {
  const cols = {};
  filas.forEach(f => Object.keys(f).forEach(k => { const c = String(k).trim(); if (c) cols[c] = 1; }));
  const nombres = Object.keys(cols);
  const esNum = s => /^-?(0|[1-9]\d*)(\.\d+)?$/.test(s);
  const tipo = {};
  nombres.forEach(c => {
    const vals = filas.map(f => f[c]).filter(v => v !== '' && v != null).map(v => String(v).trim());
    if (c === 'id' || c === CONFIG.FK) tipo[c] = 'number';
    else if (vals.length && vals.every(v => /^(true|false|verdadero|falso)$/i.test(v))) tipo[c] = 'boolean';
    else if (vals.length && vals.every(esNum) && !/telefono|tel|celular|dni|cuil|cuit|documento/i.test(c)) tipo[c] = 'number';
    else tipo[c] = 'string';
  });
  return filas.map(f => {
    const o = {};
    nombres.forEach(c => {
      let v = f[c];
      if (v === undefined) v = f[' ' + c] !== undefined ? f[' ' + c] : '';
      v = v == null ? '' : String(v).trim();
      if (v === '') { o[c] = null; return; }
      if (tipo[c] === 'number') { const n = Number(v); o[c] = isNaN(n) ? v : n; }
      else if (tipo[c] === 'boolean') o[c] = /^(true|verdadero)$/i.test(v);
      else o[c] = v;
    });
    return o;
  }).filter(o => Object.keys(o).some(k => o[k] !== null));
}

// ══════════════════════════════════════════════
//  Importar desde las pestañas de la planilla con formato de informe
//  ("Búsquedas" = CSV de Informe del portal, "Base de datos" = base de postulantes)
//  Menú "Portal → Importar desde pestaña Búsquedas / Base de datos".
// ══════════════════════════════════════════════

function norm_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Encabezado del informe → columna del portal. Las columnas calculadas
// (Total Proceso, Candidatos, Reabierta, Alertas...) se recalculan solas y no se importan.
const MAPA_BUSQUEDAS_ = [
  ['numero', 'numero'], ['puesto', 'puesto'], ['departamento', 'depto'], ['tipo', 'tipo'],
  ['selector', 'selector'], ['motivo', 'motivo'], ['nivel', 'nivel'], ['estado', 'status'],
  ['fecha apertura', 'inicio'], ['enviado al sector', 'enviado_sector'], ['decision del sector', 'decision_sector'],
  ['fecha ingreso', 'ingreso'], ['ingresado', 'ingreso_nombre'], ['fecha baja', 'fecha_baja'],
  ['sueldo', 'sueldo'], ['jornada', 'jornada'], ['ubicacion', 'ubicacion'], ['categoria', 'categoria'], ['notas', 'notas'],
];
const COLS_FECHA_ = ['inicio', 'enviado_sector', 'decision_sector', 'ingreso', 'fecha_baja', 'fecha_envio', 'fecha_entrevista', 'fecha_rechazo', 'fecha_nacimiento', 'fecha_ingreso_chofer'];

// "proceso", "En proceso ", "CERRADA" → valores exactos que usa el portal.
function normEstado_(v) {
  const n = norm_(v);
  const mapa = { 'proceso': 'Proceso', 'en proceso': 'Proceso', 'abierta': 'Proceso', 'pausada': 'Pausada', 'en pausa': 'Pausada',
    'cerrada': 'Cerrada', 'finalizada': 'Finalizada', 'sustituida': 'Sustituida', 'cancelada': 'Cerrada' };
  return mapa[n] || String(v).trim();
}

function celdaATexto_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, CONFIG.TZ, 'yyyy-MM-dd');
  return v == null ? '' : String(v).trim();
}

// Normaliza fechas escritas como 10/12/2026 → 2026-12-10.
function fechaISO_(s) {
  const t = String(s || '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); }
  return t;
}

function buscarPestana_(nombreNormalizado, excluir) {
  return getSS_().getSheets().find(sh => sh.getName() !== excluir && norm_(sh.getName()) === nombreNormalizado) || null;
}

function leerPestana_(sh) {
  const vals = sh.getDataRange().getValues();
  const headers = (vals.shift() || []).map(norm_);
  return { headers: headers, filas: vals.filter(r => r.some(c => c !== '' && c != null)) };
}

function importarDesdePestanas() {
  const resumen = [];
  let pb = buscarPestana_('busquedas', 'busquedas');
  if (!pb && necesitaImportar_('busquedas', ['id', 'numero', 'status'])) pb = getSheet_('busquedas'); // datos pegados en la hoja del portal
  if (!pb) throw new Error('No encontré una pestaña llamada "Búsquedas" en la planilla ' + getSS_().getUrl());

  // ── Búsquedas ──
  const { headers, filas } = leerPestana_(pb);
  const idx = {};
  MAPA_BUSQUEDAS_.forEach(([h, col]) => { const i = headers.indexOf(h); if (i !== -1 && !(col in idx)) idx[col] = i; });
  if (!('numero' in idx) || !('puesto' in idx)) throw new Error('La pestaña "' + pb.getName() + '" no tiene las columnas Número y Puesto');
  let maxId = 0;
  const usados = {};
  const busq = filas.map(r => {
    const o = {};
    Object.keys(idx).forEach(col => {
      let v = celdaATexto_(r[idx[col]]);
      if (COLS_FECHA_.indexOf(col) !== -1) v = fechaISO_(v);
      o[col] = v === '' ? null : v;
    });
    if (o.sueldo != null && !isNaN(Number(o.sueldo))) o.sueldo = Number(o.sueldo);
    if (o.status) o.status = normEstado_(o.status);
    if (o.numero) o.numero = String(o.numero).trim().toUpperCase();
    // id = número de SEL (SEL-376 → 376), así quedan ordenadas igual que antes.
    const n = parseInt(String(o.numero || '').replace(/\D/g, ''), 10);
    if (n && !usados[n]) { o.id = n; usados[n] = 1; maxId = Math.max(maxId, n); }
    return o;
  }).filter(o => o.numero || o.puesto);
  busq.forEach(o => { if (!o.id) { o.id = ++maxId; usados[o.id] = 1; } });
  escribirTabla_('busquedas', busq);
  props_().setProperty('SEQ_busquedas', String(maxId));
  resumen.push('Búsquedas: ' + busq.length + ' importadas desde "' + pb.getName() + '"');

  resumen.push(importarPostulantesDesde_(busq));
  Logger.log(resumen.join('\n'));
  try { SpreadsheetApp.getUi().alert('Importación terminada\n\n' + resumen.join('\n')); } catch (e) { /* ejecutado desde el editor */ }
  return resumen;
}

// Encabezado (normalizado) de "Base de datos" → columna del portal.
const MAPA_POSTULANTES_ = {
  'nombre': 'nombre', 'nombre y apellido': 'nombre', 'apellido y nombre': 'nombre', 'postulante': 'nombre', 'candidato': 'nombre',
  'apellido': 'apellido', 'dni': 'dni', 'documento': 'dni', 'cuil': 'cuil', 'cuit': 'cuil',
  'cel': 'celular', 'celular': 'celular', 'telefono': 'celular', 'tel': 'celular', 'whatsapp': 'celular',
  'domicilio': 'domicilio', 'direccion': 'domicilio', 'localidad': 'localidad',
  'fecha nacimiento': 'fecha_nacimiento', 'fecha de nacimiento': 'fecha_nacimiento', 'nacimiento': 'fecha_nacimiento',
  'area': 'area', 'puesto': 'puesto_candidato', 'puesto candidato': 'puesto_candidato', 'puesto postulado': 'puesto_candidato',
  'estado': 'estado', 'selector': 'selector', 'fecha envio': 'fecha_envio', 'fecha de envio': 'fecha_envio', 'fecha': 'fecha_envio',
  'fecha entrevista': 'fecha_entrevista', 'fecha rechazo': 'fecha_rechazo',
  'resultado': 'resultado_chofer', 'resultado chofer': 'resultado_chofer', 'fecha ingreso': 'fecha_ingreso_chofer',
  'razon social': 'razon_social', 'email': 'email', 'mail': 'email', 'observaciones': 'observaciones', 'notas': 'observaciones',
};
const COLS_BUSQUEDA_EN_BASE_ = ['busqueda', 'n busqueda', 'nro busqueda', 'numero busqueda', 'numero', 'sel'];
const COLS_IGNORAR_EN_BASE_ = ['puesto busqueda', 'selector busqueda', 'estado busqueda', 'departamento'];

function aColumna_(h) {
  const n = norm_(h);
  if (MAPA_POSTULANTES_[n]) return MAPA_POSTULANTES_[n];
  return n.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || null;
}

// Importa la pestaña "Base de datos" a candidatos. Se asocia a la búsqueda por la
// columna Búsqueda/Número (SEL-xxx) o por cualquier celda con SEL-xxx. Los que no
// tienen búsqueda quedan en Choferes y Ayudantes (salvo que la categoría diga Staff).
function importarPostulantesDesde_(busq) {
  const pc = buscarPestana_('base de datos', null);
  if (!pc) return 'Postulantes: no hay pestaña "Base de datos"';
  const porNumero = {};
  (busq || loadTable_('busquedas').rows).forEach(b => { if (b.numero) porNumero[norm_(b.numero)] = b.id; });
  const crudo = pc.getDataRange().getValues();
  const hdrOrig = (crudo.shift() || []).map(h => String(h).trim());
  const hdr = hdrOrig.map(norm_);
  const iBusq = hdr.findIndex(h => COLS_BUSQUEDA_EN_BASE_.indexOf(h) !== -1);
  const iCat = hdr.findIndex(h => h === 'categoria');
  const cols = hdrOrig.map((h, j) => (!h || j === iBusq || j === iCat || COLS_IGNORAR_EN_BASE_.indexOf(hdr[j]) !== -1) ? null : (hdr[j] === 'id' ? 'id' : aColumna_(h)));
  const filas = crudo.filter(r => r.some(c => c !== '' && c != null)).map(r => {
    const o = {};
    cols.forEach((col, j) => {
      if (!col) return;
      let v = celdaATexto_(r[j]);
      if (COLS_FECHA_.indexOf(col) !== -1) v = fechaISO_(v);
      if (v === '') return;
      if (o[col] == null || o[col] === '') o[col] = v; else o[col] = o[col] + ' ' + v; // dos columnas iguales (ej. nombre y apellido)
    });
    let sel = iBusq !== -1 ? norm_(r[iBusq]) : '';
    if (!porNumero[sel]) { const c = r.map(celdaATexto_).find(x => /^SEL-\d+$/i.test(x)); sel = c ? norm_(c) : ''; }
    o.busqueda_id = porNumero[sel] ? String(porNumero[sel]) : '';
    if (!o.busqueda_id) o.categoria = (iCat !== -1 && /staff/i.test(String(r[iCat]))) ? '' : 'choferes';
    if (!o.estado) o.estado = 'Enviado';
    return o;
  });
  const normal = normalizarFilas_(filas);
  let max = 0;
  normal.forEach(c => { if (typeof c.id === 'number') max = Math.max(max, c.id); else delete c.id; });
  normal.forEach(c => { if (c.id == null) c.id = ++max; });
  escribirTabla_('candidatos', normal);
  const conBusq = normal.filter(c => c.busqueda_id != null).length;
  return 'Postulantes: ' + normal.length + ' importados desde "' + pc.getName() + '" (' + conBusq + ' asociados a una búsqueda, ' + (normal.length - conBusq) + ' en Choferes y Ayudantes)';
}

// Para ejecutar desde el editor o el menú: vuelve a importar solo los postulantes.
function importarPostulantes() {
  const r = importarPostulantesDesde_(null);
  Logger.log(r);
  try { SpreadsheetApp.getUi().alert(r); } catch (e) { /* editor */ }
  return r;
}

// Si la tabla del portal está vacía y la planilla tiene la pestaña "Búsquedas",
// la importa sola al abrir el portal (una vez).
function autoImportar_() {
  try {
    if (necesitaImportar_('busquedas', ['id', 'numero', 'status'])) importarDesdePestanas();
    else if (necesitaImportar_('candidatos', ['id', 'nombre']) && buscarPestana_('base de datos', null)) importarPostulantesDesde_(null);
    invalidate_('busquedas'); invalidate_('candidatos');
  } catch (e) {
    Logger.log('autoImportar_: ' + e.message);
  }
}

// true si la hoja del portal está vacía o tiene encabezados que no son los del
// portal (por ejemplo, datos pegados a mano con "Número", "Estado", ...).
function necesitaImportar_(tabla, requeridas) {
  const t = loadTable_(tabla);
  if (!t.rows.length) return true;
  if (requeridas.some(c => t.headers.indexOf(c) === -1)) return true;
  if (tabla === 'busquedas') {
    // Ninguna fila con un estado o una fecha que el portal entienda → hay que normalizar.
    const validos = ['Proceso', 'Pausada', 'Cerrada', 'Finalizada', 'Sustituida'];
    return !t.rows.some(r => validos.indexOf(r.status) !== -1 || /^\d{4}-\d{2}-\d{2}/.test(String(r.inicio || '')));
  }
  return false;
}

// Diagnóstico: ejecutar desde el editor y mandar captura del registro.
function diagnosticarDatos() {
  const ss = getSS_();
  Logger.log('Planilla que usa el portal: ' + ss.getName() + ' → ' + ss.getUrl());
  Logger.log('Pestañas: ' + ss.getSheets().map(s => s.getName() + ' (' + Math.max(0, s.getLastRow() - 1) + ' filas)').join(', '));
  const pb = buscarPestana_('busquedas', 'busquedas');
  Logger.log(pb ? 'Pestaña con tus datos: "' + pb.getName() + '"' : 'NO encontré la pestaña "Búsquedas" en esta planilla: pegá el link de tu planilla en CONFIG.SPREADSHEET_ID');
  invalidate_('busquedas');
  Logger.log('Búsquedas que ve el portal: ' + loadTable_('busquedas').rows.length);
  invalidate_('candidatos');
  Logger.log('Postulantes que ve el portal: ' + loadTable_('candidatos').rows.length);
  const pc = buscarPestana_('base de datos', null);
  if (pc) Logger.log('Columnas de "Base de datos": ' + pc.getRange(1, 1, 1, Math.max(1, pc.getLastColumn())).getValues()[0].join(' | '));
  // Prueba la misma consulta que hace el portal al abrir.
  const r = JSON.parse(dbQuery('', JSON.stringify({ table: 'busquedas', op: 'select', select: '*, estado_log(*), candidatos(*), psicotecnicos(*), verificaciones(*), archivos(*)', filters: [], order: [{ col: 'id', asc: false }], range: [0, 499] })));
  Logger.log(r.error ? 'ERROR en la consulta del portal: ' + r.error.message : 'Consulta del portal OK: ' + r.data.length + ' búsquedas, ' + JSON.stringify(r).length + ' caracteres. Primera: ' + JSON.stringify(r.data[0] || {}).slice(0, 300));
  Logger.log('Versión del código: ' + VERSION_PORTAL);
}

// ══════════════════════════════════════════════
//  MIGRACION.GS — copia los datos actuales de Supabase a la planilla
//  Requiere en "Configuración del proyecto → Propiedades del script":
//    SUPABASE_URL          https://xxxx.supabase.co
//    SUPABASE_SERVICE_KEY  service_role key (Supabase → Project Settings → API)
//  La service key solo queda en las propiedades del script (no en el código).
//  Se puede volver a correr: reemplaza el contenido de cada hoja. Las
//  contraseñas de "profiles" ya creadas en la planilla se conservan.
// ══════════════════════════════════════════════

function sbConf_() {
  const url = props_().getProperty('SUPABASE_URL');
  const key = props_().getProperty('SUPABASE_SERVICE_KEY');
  if (!url || !key) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_KEY en las Propiedades del script');
  return { url: url.replace(/\/$/, ''), key: key };
}

function sbFetch_(path, extraHeaders) {
  const c = sbConf_();
  const res = UrlFetchApp.fetch(c.url + path, {
    headers: Object.assign({ apikey: c.key, Authorization: 'Bearer ' + c.key }, extraHeaders || {}),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() >= 300) throw new Error('Supabase ' + res.getResponseCode() + ' en ' + path + ': ' + res.getContentText().slice(0, 300));
  return res;
}

function sbTabla_(tabla) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = JSON.parse(sbFetch_('/rest/v1/' + tabla + '?select=*&order=id', { Range: from + '-' + (from + 999), 'Range-Unit': 'items' }).getContentText());
    out.push.apply(out, rows);
    if (rows.length < 1000) break;
  }
  return out;
}

function importarDesdeSupabase() {
  const tablas = ['busquedas', 'candidatos', 'estado_log', 'historial', 'psicotecnicos', 'verificaciones', 'archivos'];
  const resumen = [];
  tablas.forEach(t => {
    let rows;
    try { rows = sbTabla_(t); } catch (e) { resumen.push(t + ': ERROR ' + e.message); return; }
    escribirTabla_(t, rows);
    resumen.push(t + ': ' + rows.length + ' filas');
  });

  // Perfiles: se suma el email desde Supabase Auth y se conservan las claves locales.
  try {
    const perfiles = sbTabla_('profiles');
    const emails = {};
    for (let page = 1; ; page++) {
      const r = JSON.parse(sbFetch_('/auth/v1/admin/users?page=' + page + '&per_page=1000').getContentText());
      const users = r.users || [];
      users.forEach(u => emails[u.id] = u.email);
      if (users.length < 1000) break;
    }
    invalidate_('profiles');
    const locales = {};
    loadTable_('profiles').rows.forEach(p => locales[String(p.id)] = p);
    const merged = perfiles.map(p => {
      const l = locales[String(p.id)] || {};
      return Object.assign({}, p, { email: p.email || emails[p.id] || l.email || null, password_hash: l.password_hash || null, salt: l.salt || null });
    });
    // Usuarios creados solo en la planilla (no existen en Supabase) se mantienen.
    Object.keys(locales).forEach(id => { if (!perfiles.some(p => String(p.id) === id)) merged.push(Object.assign({}, locales[id])); });
    escribirTabla_('profiles', merged);
    resumen.push('profiles: ' + merged.length + ' (definir contraseñas con "Crear / actualizar usuario")');
  } catch (e) {
    resumen.push('profiles: ERROR ' + e.message);
  }
  Logger.log(resumen.join('\n'));
  try { SpreadsheetApp.getUi().alert('Importación terminada\n\n' + resumen.join('\n')); } catch (e) { /* sin UI (editor) */ }
  return resumen;
}

function escribirTabla_(name, rows) {
  const sh = getSheet_(name);
  const base = name === 'busquedas' || name === 'profiles' ? ['id'] : ['id', CONFIG.FK];
  const keys = base.slice();
  rows.forEach(r => Object.keys(r).forEach(k => { if (keys.indexOf(k) === -1) keys.push(k); }));
  const types = {};
  if (name !== 'profiles') types.id = 'number';
  if (base.indexOf(CONFIG.FK) !== -1) types[CONFIG.FK] = 'number';
  rows.forEach(r => keys.forEach(k => { const ty = typeOf_(r[k]); if (ty && !types[k]) types[k] = ty; }));
  saveTypes_(name, types);

  sh.clear();
  if (sh.getMaxColumns() < keys.length) sh.insertColumnsAfter(sh.getMaxColumns(), keys.length - sh.getMaxColumns());
  if (sh.getMaxRows() < rows.length + 1) sh.insertRowsAfter(sh.getMaxRows(), rows.length + 1 - sh.getMaxRows());
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).setNumberFormat('@');
  sh.getRange(1, 1, 1, keys.length).setValues([keys]).setFontWeight('bold');
  sh.setFrozenRows(1);
  if (rows.length) sh.getRange(2, 1, rows.length, keys.length).setValues(rows.map(r => keys.map(k => encode_(r[k]))));
  if (name !== 'profiles') {
    const maxId = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
    props_().setProperty('SEQ_' + name, String(maxId));
  }
  invalidate_(name);
  SpreadsheetApp.flush();
}

// Copia los PDF del bucket "Busquedas-pdfs" a Drive. Se puede correr varias
// veces: saltea los que ya están. Si se corta por tiempo (6 min), volver a correr.
function importarPdfsDesdeSupabase() {
  const inicio = Date.now();
  const archivos = loadTable_('archivos').rows;
  let copiados = 0, pendientes = 0;
  for (const a of archivos) {
    if (!a.url || findFile_('Busquedas-pdfs', a.url)) continue;
    if (Date.now() - inicio > 5 * 60 * 1000) { pendientes++; continue; }
    try {
      const path = String(a.url).split('/').map(encodeURIComponent).join('/');
      const blob = sbFetch_('/storage/v1/object/Busquedas-pdfs/' + path).getBlob().setName(a.url);
      bucketFolder_('Busquedas-pdfs').createFile(blob);
      copiados++;
    } catch (e) {
      Logger.log('No se pudo copiar ' + a.url + ': ' + e.message);
    }
  }
  Logger.log('PDFs copiados: ' + copiados + (pendientes ? ' — faltan ' + pendientes + ', volver a ejecutar' : ''));
}
