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
