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
