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
