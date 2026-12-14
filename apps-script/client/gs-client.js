// ══════════════════════════════════════════════
//  GS-CLIENT.JS — cliente compatible con supabase-js sobre google.script.run
//  Expone window.gsClient con la misma forma que usa el portal:
//    sb.from(t).select(...).eq(...).order(...)...   (thenable → {data, error})
//    sb.rpc(nombre), sb.auth.*, sb.storage.from(bucket).*
//  Así core.js / actions.js / render.js / ui.js / stats-charts.js funcionan
//  sin cambios: cada consulta se resuelve en Db.gs contra Google Sheets.
// ══════════════════════════════════════════════
(function () {
    const TOKEN_KEY = 'portal_sel_token';
    let memToken = null;
    const tokenStore = {
        get() { try { return localStorage.getItem(TOKEN_KEY) || memToken; } catch (e) { return memToken; } },
        set(v) { memToken = v; try { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); } catch (e) { /* sin localStorage */ } },
    };
    let sessionCache = null;

    function run(fn, ...args) {
        return new Promise((resolve, reject) => {
            google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[fn](...args);
        });
    }
    async function runJson(fn, ...args) {
        try {
            const r = await run(fn, ...args);
            const out = typeof r === 'string' ? JSON.parse(r) : (r || { data: null, error: null });
            if (out.error && out.error.code === 'AUTH') { tokenStore.set(null); sessionCache = null; }
            return out;
        } catch (e) {
            return { data: null, error: { message: (e && e.message) || String(e), code: '' } };
        }
    }

    class Query {
        constructor(table) {
            this.req = { table, op: 'select', select: '*', filters: [], order: [] };
        }
        select(cols = '*') {
            if (this.req.op === 'select') this.req.select = cols || '*';
            else this.req.returning = cols || '*';
            return this;
        }
        insert(values) { this.req.op = 'insert'; this.req.values = values; return this; }
        update(values) { this.req.op = 'update'; this.req.values = values; return this; }
        delete() { this.req.op = 'delete'; return this; }
        _f(op, col, value) { this.req.filters.push({ op, col, value }); return this; }
        eq(c, v)    { return this._f('eq', c, v); }
        neq(c, v)   { return this._f('neq', c, v); }
        gt(c, v)    { return this._f('gt', c, v); }
        gte(c, v)   { return this._f('gte', c, v); }
        lt(c, v)    { return this._f('lt', c, v); }
        lte(c, v)   { return this._f('lte', c, v); }
        like(c, v)  { return this._f('like', c, v); }
        ilike(c, v) { return this._f('ilike', c, v); }
        is(c, v)    { return this._f('is', c, v); }
        in(c, arr)  { return this._f('in', c, arr); }
        or(expr)    { return this._f('or', null, expr); }
        order(col, opts = {}) { this.req.order.push({ col, asc: opts.ascending !== false }); return this; }
        limit(n)    { this.req.limit = n; return this; }
        range(a, b) { this.req.range = [a, b]; return this; }
        single()      { this.req.single = true; return this; }
        maybeSingle() { this.req.maybeSingle = true; return this; }
        abortSignal() { return this; } // el timeout lo maneja Apps Script
        _exec() {
            return runJson('dbQuery', tokenStore.get() || '', JSON.stringify(this.req))
                .then(r => ({ data: r.data, error: r.error || null }));
        }
        then(ok, fail) { return this._exec().then(ok, fail); }
        catch(fail) { return this._exec().catch(fail); }
    }

    function fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
            fr.onerror = () => reject(fr.error);
            fr.readAsDataURL(file);
        });
    }

    async function getSession() {
        if (sessionCache) return sessionCache;
        const r = await runJson('authSession', tokenStore.get() || '');
        if (r.data && r.data.access_token) { tokenStore.set(r.data.access_token); sessionCache = r.data; }
        else { tokenStore.set(null); sessionCache = null; }
        return sessionCache;
    }

    window.gsClient = {
        from: (table) => new Query(table),
        rpc: (name, args) => {
            const exec = () => runJson('dbRpc', tokenStore.get() || '', name, JSON.stringify(args || {}))
                .then(r => ({ data: r.data, error: r.error || null }));
            // Thenable con abortSignal() para que conTimeout(sb.rpc(...)) funcione igual que en supabase-js.
            return { abortSignal() { return this; }, then: (ok, fail) => exec().then(ok, fail) };
        },
        auth: {
            async signInWithPassword({ email, password }) {
                const r = await runJson('authLogin', email, password);
                if (r.error || !r.data) return { data: { session: null }, error: r.error || { message: 'Login inválido' } };
                tokenStore.set(r.data.access_token);
                sessionCache = r.data;
                return { data: { session: r.data, user: r.data.user }, error: null };
            },
            async signOut() {
                const t = tokenStore.get();
                tokenStore.set(null); sessionCache = null;
                if (t) await runJson('authLogout', t);
                return { error: null };
            },
            async getSession() { return { data: { session: await getSession() }, error: null }; },
            async getUser() { const s = await getSession(); return { data: { user: s ? s.user : null }, error: null }; },
        },
        storage: {
            from: (bucket) => ({
                async upload(path, file) {
                    try {
                        const b64 = await fileToBase64(file);
                        const r = await runJson('storageUpload', tokenStore.get() || '', bucket, path, b64, file.type || 'application/pdf');
                        return { data: r.data, error: r.error || null };
                    } catch (e) { return { data: null, error: { message: e.message || String(e) } }; }
                },
                async remove(paths) {
                    const r = await runJson('storageRemove', tokenStore.get() || '', bucket, paths);
                    return { data: r.data, error: r.error || null };
                },
                async createSignedUrl(path) {
                    const r = await runJson('storageSignedUrl', tokenStore.get() || '', bucket, path);
                    return { data: r.data, error: r.error || null };
                },
            }),
        },
    };

    // Recargar la app: dentro del iframe de Apps Script location.reload() puede dejar
    // la página en blanco, así que se navega a la URL de la web app.
    window.recargarApp = function () {
        const url = window.__APP_URL__;
        if (url) { try { window.top.location.href = url; return; } catch (e) { /* sigue */ } }
        location.reload();
    };
})();
