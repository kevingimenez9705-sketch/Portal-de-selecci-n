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
