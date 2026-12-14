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
