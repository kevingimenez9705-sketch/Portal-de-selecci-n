// ══════════════════════════════════════════════
//  BUILD.MJS — genera los .html de Apps Script a partir del portal original
//  Uso (desde la raíz del repo):  node apps-script/build.mjs
//  Lee index.html, styles.css y los .js de la raíz, y los .gs de apps-script/gs/,
//  y escribe en apps-script/src/ los archivos listos para pegar en Apps Script:
//    Codigo.gs   → todo el servidor
//    Index.html  → la página (con estilos y fotos)
//    App.html    → todo el JavaScript del portal
//    Importar.html → diálogo de importación desde CSV / Excel
//  Así el portal de Supabase y el de Apps Script comparten el mismo código:
//  cualquier cambio en los .js de la raíz se lleva acá volviendo a correr esto.
// ══════════════════════════════════════════════
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const SRC = join(HERE, 'src');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

const JS = [
    ['data.js', 'JS_Data'],
    ['core.js', 'JS_Core'],
    ['render.js', 'JS_Render'],
    ['actions.js', 'JS_Actions'],
    ['ui.js', 'JS_Ui'],
    ['stats-charts.js', 'JS_StatsCharts'],
];

function replaceOnce(s, from, to, label) {
    if (!(typeof from === 'string' ? s.includes(from) : from.test(s))) throw new Error('build: no se encontró ' + label);
    return s.replace(from, to);
}

function adaptJs(name, code) {
    if (name === 'data.js') {
        code = replaceOnce(code,
            /const SUPABASE_URL[\s\S]*?const sb = window\.supabase\.createClient\(SUPABASE_URL, SUPABASE_KEY\);/,
            '// Apps Script: el cliente "sb" habla con Db.gs (Google Sheets) vía google.script.run.\nconst sb = window.gsClient;',
            'bloque de conexión a Supabase en data.js');
    }
    if (name === 'render.js') {
        // Pipeline: de a 50 búsquedas (el resto con "Mostrar más") para que no se tilde.
        code = replaceOnce(code, 'const PIPELINE_PAGINA = 25;', 'const PIPELINE_PAGINA = 50;', 'PIPELINE_PAGINA');
        // Fichas sin búsqueda: el desplegable de selector no ofrece los inactivos (tema.js).
        code = replaceOnce(code, "${SELECTORES.map(s => `<option ${c.selector === s ? 'selected' : ''}>${s}</option>`).join('')}",
            "${czOpcionesSelector(c.selector).map(s => `<option ${c.selector === s ? 'selected' : ''}>${s}</option>`).join('')}", 'selector de fichas');
    }
    if (name === 'core.js') {
        // Comentarios del equipo (tabla comentarios_equipo) embebidos en cada búsqueda.
        code = replaceOnce(code, "const BUSQUEDA_SELECT = '*, estado_log(*), candidatos(*), psicotecnicos(*), verificaciones(*), archivos(*)';",
            "const BUSQUEDA_SELECT = '*, estado_log(*), candidatos(*), psicotecnicos(*), verificaciones(*), archivos(*), comentarios_equipo(*)';", 'BUSQUEDA_SELECT');
        // Cada página es una llamada a google.script.run: páginas más grandes = menos viajes.
        code = code.replace(/const CARGA_PAGINA\s*=\s*100;/, 'const CARGA_PAGINA      = 500;');
    }
    if (name === 'core.js') {
        // Mostrar el motivo real cuando el login falla por algo distinto a la clave.
        code = replaceOnce(code, "if (error) { errEl.textContent = 'Email o contraseña incorrectos';",
            "if (error) { errEl.textContent = (error.code === 'invalid_credentials' && /Invalid login/.test(error.message || '')) ? 'Email o contraseña incorrectos' : (error.message || 'Error al ingresar');",
            'mensaje de error del login');
    }
    if (name === 'core.js') {
        // Apps Script: sin landing de fotos ni login → entra directo al panel (Pipeline).
        code += `

// ── Apps Script: entrar directo al panel (sin landing ni login) ──
function showHome() {
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('landing-screen').classList.add('hidden');
    goToApp();
}

// ── Apps Script: aviso visible si falla la carga o no llega ninguna búsqueda ──
const _loadDataFullGs = loadDataFull;
loadDataFull = async function (completo) {
    const ok = await _loadDataFullGs(completo);
    if (!ok) diagnosticoPortal('No se pudieron cargar las búsquedas: ' + (errorCarga || 'error desconocido'));
    else if (!busquedas.length) diagnosticoPortal('El portal no recibió búsquedas activas ni de los últimos 6 meses. Probá "Cargar historial completo".');
    else { const el = document.getElementById('aviso-portal'); if (el) el.remove(); }
    return ok;
};
`;
    }
    code = code.replace(/location\.reload\(\)/g, 'recargarApp()');
    code = code.replace(/en Supabase/g, 'en la planilla');
    if (/<\/script/i.test(code)) throw new Error('build: ' + name + ' contiene "</script"');
    return code;
}

function wrapScript(code) { return '<script>\n' + code + '\n</script>\n'; }

// ── Servidor: todos los .gs en un solo archivo ──
const GS_ORDEN = ['Config', 'Code', 'Db', 'Auth', 'Storage', 'Finalizar', 'Importar', 'Migracion'];
writeFileSync(join(SRC, 'Codigo.gs'),
    '// Archivo generado por apps-script/build.mjs a partir de apps-script/gs/*.gs\n\n' +
    GS_ORDEN.map(n => readFileSync(join(HERE, 'gs', n + '.gs'), 'utf8')).join('\n'));

// ── JS: todo en App.html ──
const app = [wrapScript(readFileSync(join(HERE, 'client', 'gs-client.js'), 'utf8'))]
    .concat(JS.map(([file]) => wrapScript(adaptJs(file, read(file)))))
    .concat([wrapScript(readFileSync(join(HERE, 'client', 'tema.js'), 'utf8'))]);
writeFileSync(join(SRC, 'App.html'), app.join('\n'));

// ── Diálogo de importación ──
writeFileSync(join(SRC, 'Importar.html'), readFileSync(join(HERE, 'client', 'importar-dialog.html'), 'utf8'));

// ── Index ──
let html = read('index.html');
if (html.includes('<?')) throw new Error('build: index.html contiene "<?" (choca con los scriptlets de Apps Script)');
html = html.replace(/\s*<link rel="preconnect" href="https:\/\/[a-z0-9]+\.supabase\.co">/, '');
html = replaceOnce(html, /\s*<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2"><\/script>/, '', 'script de supabase-js');
html = replaceOnce(html, '<link rel="stylesheet" href="styles.css">', () => '<style>\n' + read('styles.css') + '\n' + readFileSync(join(HERE, 'client', 'tema.css'), 'utf8') + '\n</style>', 'link a styles.css');
// Diseño Cazatalentos: encabezado, pestañas, KPIs y filtros nuevos (mismos ids que usa el JS).
html = replaceOnce(html, /<nav class="topnav">[\s\S]*?(?=\s*<!-- Aviso de datos)/, () => readFileSync(join(HERE, 'client', 'tema-header.html'), 'utf8'), 'encabezado y filtros');
html = replaceOnce(html, /\s*<div class="kpi-row" id="kpi-row"><\/div>/, '', 'kpi-row del pipeline');
html = replaceOnce(html, /(<div id="view-pipeline">[\s\S]*?)<thead><tr>[\s\S]*?<\/tr><\/thead>/, (_, pre) => pre + '<thead><tr><th>Búsqueda</th><th>Condiciones</th><th>Plazo y fases</th><th>Seguimiento</th><th>Enviados al área</th><th>Ingreso</th><th>Estado</th></tr></thead>', 'encabezados de la tabla');
// Arranca mostrando "Cargando…" en vez del login (entra directo al panel).
html = replaceOnce(html, '<div id="login-screen">', '<div id="login-screen" class="hidden">', 'login-screen');
html = replaceOnce(html, '<div id="loading-screen" class="hidden">', '<div id="loading-screen">', 'loading-screen');
// Fotos del equipo embebidas (Apps Script no sirve archivos estáticos).
html = html.replace(/src="assest%20staff\/([^"]+)"/g, (_, f) => {
    const b64 = readFileSync(join(ROOT, 'assest staff', decodeURIComponent(f))).toString('base64');
    return `src="data:image/jpeg;base64,${b64}"`;
});
const includes = [
    '<script>window.__APP_URL__ = <?= appUrl ?>;</script>',
    "<?!= include('App'); ?>",
].join('\n');
html = replaceOnce(html, /<script src="data\.js" defer><\/script>[\s\S]*?<script src="stats-charts\.js" defer><\/script>/, includes, 'bloque de <script> locales');
if (/src="(?!https?:|data:)[^"]+"/.test(html)) console.warn('build: quedan rutas locales en index.html:', html.match(/src="(?!https?:|data:)[^"]+"/g));
writeFileSync(join(SRC, 'Index.html'), html);

console.log('OK → apps-script/src: Codigo.gs, Index.html, App.html, Importar.html, appsscript.json');
