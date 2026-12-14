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
