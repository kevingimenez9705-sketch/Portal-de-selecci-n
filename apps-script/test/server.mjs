// Servidor local: sirve el Index generado (resolviendo los scriptlets) y
// atiende google.script.run contra el simulador. Uso: node apps-script/test/server.mjs [puerto]
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGas } from './gas-mock.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
export function startServer(port = 8787) {
    const gas = createGas(SRC);
    gas.call('setup', []);
    gas.call('crearUsuario', ['admin@test.com', 'clave123', 'Admin Test', 'admin']);
    gas.call('crearUsuario', ['sel@test.com', 'clave123', 'Selector Test', 'selector']);

    const shim = `<script>
      window.google = { script: { run: (function mk(ok, fail) {
        return new Proxy({}, { get(_, fn) {
          if (fn === 'withSuccessHandler') return h => mk(h, fail);
          if (fn === 'withFailureHandler') return h => mk(ok, h);
          return (...args) => fetch('/run/' + fn, { method: 'POST', body: JSON.stringify(args) })
            .then(r => r.json()).then(j => j.err ? fail && fail(new Error(j.err)) : ok && ok(j.res));
        } });
      })() } };
    </script>`;
    const render = () => readFileSync(join(SRC, 'Index.html'), 'utf8')
        .replace(/<\?!= include\('([^']+)'\); \?>/g, (_, n) => readFileSync(join(SRC, n + '.html'), 'utf8'))
        .replace('<?= appUrl ?>', '""')
        .replace('<head>', '<head>' + shim);

    const server = http.createServer((req, res) => {
        if (req.method === 'POST' && req.url.startsWith('/run/')) {
            let body = '';
            req.on('data', c => body += c);
            req.on('end', () => {
                const fn = req.url.slice(5);
                let out;
                try { out = { res: gas.call(fn, JSON.parse(body)) }; } catch (e) { out = { err: e.message }; console.error(fn, e); }
                res.setHeader('content-type', 'application/json');
                res.end(JSON.stringify(out));
            });
            return;
        }
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.end(render());
    });
    return new Promise(r => server.listen(port, () => r({ server, gas })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const port = Number(process.argv[2] || 8787);
    startServer(port).then(() => console.log('http://localhost:' + port));
}
