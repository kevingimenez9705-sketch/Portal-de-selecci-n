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
