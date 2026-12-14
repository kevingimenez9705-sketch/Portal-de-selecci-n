// ══════════════════════════════════════════════
//  CODE.GS — web app (doGet) y menú de la planilla
// ══════════════════════════════════════════════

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
  SpreadsheetApp.getUi().createMenu('Portal')
    .addItem('1) Configurar (hojas, carpeta y disparador)', 'setup')
    .addItem('Crear / actualizar usuario', 'menuCrearUsuario')
    .addSeparator()
    .addItem('Importar datos desde Supabase', 'importarDesdeSupabase')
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
