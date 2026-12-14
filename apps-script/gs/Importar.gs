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
  const pb = buscarPestana_('busquedas', 'busquedas');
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
    // id = número de SEL (SEL-376 → 376), así quedan ordenadas igual que antes.
    const n = parseInt(String(o.numero || '').replace(/\D/g, ''), 10);
    if (n && !usados[n]) { o.id = n; usados[n] = 1; maxId = Math.max(maxId, n); }
    return o;
  }).filter(o => o.numero || o.puesto);
  busq.forEach(o => { if (!o.id) { o.id = ++maxId; usados[o.id] = 1; } });
  escribirTabla_('busquedas', busq);
  props_().setProperty('SEQ_busquedas', String(maxId));
  resumen.push('Búsquedas: ' + busq.length + ' importadas desde "' + pb.getName() + '"');

  // ── Base de datos (postulantes) ──
  const pc = buscarPestana_('base de datos', null);
  if (pc) {
    const porNumero = {};
    busq.forEach(b => { if (b.numero) porNumero[norm_(b.numero)] = b.id; });
    const crudo = pc.getDataRange().getValues();
    const hdrOrig = (crudo.shift() || []).map(h => String(h).trim());
    const hdr = hdrOrig.map(norm_);
    const iBusq = hdr.indexOf('busqueda');
    const deBusqueda = ['busqueda', 'puesto busqueda', 'categoria', 'selector busqueda', 'estado busqueda', 'departamento'];
    if (iBusq === -1) {
      resumen.push('Base de datos: no tiene la columna "Búsqueda" (SEL-xxx), no se importó');
    } else {
      const iCat = hdr.indexOf('categoria');
      const cands = crudo.filter(r => r.some(c => c !== '' && c != null)).map(r => {
        const o = {};
        hdrOrig.forEach((h, j) => {
          if (!h || deBusqueda.indexOf(hdr[j]) !== -1) return;
          const col = hdr[j] === 'id' ? 'id' : h;
          let v = celdaATexto_(r[j]);
          if (COLS_FECHA_.indexOf(col) !== -1) v = fechaISO_(v);
          o[col] = v === '' ? null : v;
        });
        const bid = porNumero[norm_(r[iBusq])];
        o.busqueda_id = bid || null;
        if (!bid && iCat !== -1 && /chofer|ayudante/i.test(String(r[iCat]))) o.categoria = 'choferes';
        return o;
      });
      const normal = normalizarFilas_(cands.map(c => { const o = {}; Object.keys(c).forEach(k => o[k] = c[k] == null ? '' : String(c[k])); return o; }));
      let max = 0;
      normal.forEach(c => { if (typeof c.id === 'number') max = Math.max(max, c.id); });
      normal.forEach(c => { if (c.id == null) c.id = ++max; });
      escribirTabla_('candidatos', normal);
      resumen.push('Postulantes: ' + normal.length + ' importados desde "' + pc.getName() + '"');
    }
  } else {
    resumen.push('Postulantes: no hay pestaña "Base de datos" (se puede usar Importar desde CSV / Excel)');
  }
  Logger.log(resumen.join('\n'));
  try { SpreadsheetApp.getUi().alert('Importación terminada\n\n' + resumen.join('\n')); } catch (e) { /* ejecutado desde el editor */ }
  return resumen;
}

// Si la tabla del portal está vacía y la planilla tiene la pestaña "Búsquedas",
// la importa sola al abrir el portal (una vez).
function autoImportar_() {
  try {
    if (loadTable_('busquedas').rows.length) return;
    if (!buscarPestana_('busquedas', 'busquedas')) return;
    importarDesdePestanas();
    invalidate_('busquedas'); invalidate_('candidatos');
  } catch (e) {
    Logger.log('autoImportar_: ' + e.message);
  }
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
}
