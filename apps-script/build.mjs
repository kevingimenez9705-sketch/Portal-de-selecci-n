// ══════════════════════════════════════════════
//  BUILD.MJS — genera los .html de Apps Script a partir del portal original
//  Uso (desde la raíz del repo):  node apps-script/build.mjs
//  Lee index.html, styles.css y los .js de la raíz y escribe en apps-script/src/:
//    Index.html, Styles.html, JS_GsClient.html, JS_Data.html, JS_Core.html, ...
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
    if (name === 'core.js') {
        // Cada página es una llamada a google.script.run: páginas más grandes = menos viajes.
        code = code.replace(/const CARGA_PAGINA\s*=\s*100;/, 'const CARGA_PAGINA      = 500;');
    }
    code = code.replace(/location\.reload\(\)/g, 'recargarApp()');
    code = code.replace(/en Supabase/g, 'en la planilla');
    if (/<\/script/i.test(code)) throw new Error('build: ' + name + ' contiene "</script"');
    return code;
}

function wrapScript(code) { return '<script>\n' + code + '\n</script>\n'; }

// ── JS ──
writeFileSync(join(SRC, 'JS_GsClient.html'), wrapScript(readFileSync(join(HERE, 'client', 'gs-client.js'), 'utf8')));
for (const [file, out] of JS) writeFileSync(join(SRC, out + '.html'), wrapScript(adaptJs(file, read(file))));

// ── CSS ──
writeFileSync(join(SRC, 'Styles.html'), '<style>\n' + read('styles.css') + '\n</style>\n');

// ── Index ──
let html = read('index.html');
if (html.includes('<?')) throw new Error('build: index.html contiene "<?" (choca con los scriptlets de Apps Script)');
html = html.replace(/\s*<link rel="preconnect" href="https:\/\/[a-z0-9]+\.supabase\.co">/, '');
html = replaceOnce(html, /\s*<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2"><\/script>/, '', 'script de supabase-js');
html = replaceOnce(html, '<link rel="stylesheet" href="styles.css">', "<?!= include('Styles'); ?>", 'link a styles.css');
// Fotos del equipo embebidas (Apps Script no sirve archivos estáticos).
html = html.replace(/src="assest%20staff\/([^"]+)"/g, (_, f) => {
    const b64 = readFileSync(join(ROOT, 'assest staff', decodeURIComponent(f))).toString('base64');
    return `src="data:image/jpeg;base64,${b64}"`;
});
const includes = [
    '<script>window.__APP_URL__ = <?= appUrl ?>;</script>',
    "<?!= include('JS_GsClient'); ?>",
    ...JS.map(([, out]) => `<?!= include('${out}'); ?>`),
].join('\n');
html = replaceOnce(html, /<script src="data\.js" defer><\/script>[\s\S]*?<script src="stats-charts\.js" defer><\/script>/, includes, 'bloque de <script> locales');
if (/src="(?!https?:|data:)[^"]+"/.test(html)) console.warn('build: quedan rutas locales en index.html:', html.match(/src="(?!https?:|data:)[^"]+"/g));
writeFileSync(join(SRC, 'Index.html'), html);

console.log('OK → apps-script/src (' + (JS.length + 3) + ' archivos HTML generados)');
