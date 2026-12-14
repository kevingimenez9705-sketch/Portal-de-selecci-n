// Simulador mínimo de los servicios de Apps Script (en memoria) para probar
// los .gs localmente con Node. No es parte del despliegue.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';

class Range {
    constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
    getValues() {
        const out = [];
        for (let i = 0; i < this.nr; i++) {
            const row = [];
            for (let j = 0; j < this.nc; j++) { const v = this.sh.cells[this.r - 1 + i]?.[this.c - 1 + j]; row.push(v === undefined ? '' : v); }
            out.push(row);
        }
        return out;
    }
    setValues(vals) {
        if (vals.length !== this.nr || vals[0].length !== this.nc) throw new Error(`setValues: dimensiones ${vals.length}x${vals[0].length} ≠ ${this.nr}x${this.nc}`);
        vals.forEach((row, i) => row.forEach((v, j) => {
            const r = this.r - 1 + i;
            (this.sh.cells[r] = this.sh.cells[r] || [])[this.c - 1 + j] = typeof v === 'string' ? v : v; // formato texto
        }));
        return this;
    }
    setNumberFormat() { return this; }
    setFontWeight() { return this; }
}
class Sheet {
    constructor(name) { this.name = name; this.cells = []; this.maxRows = 1000; this.maxCols = 26; }
    getName() { return this.name; }
    getRange(r, c, nr = 1, nc = 1) {
        if (typeof r === 'string') return new Range(this, 1, 1, this.maxRows, this.maxCols);
        if (r < 1 || c < 1 || nr < 1 || nc < 1) throw new Error('getRange inválido ' + [r, c, nr, nc]);
        if (r + nr - 1 > this.maxRows) this.maxRows = r + nr - 1;
        if (c + nc - 1 > this.maxCols) throw new Error('fuera de columnas: ' + (c + nc - 1) + ' > ' + this.maxCols);
        return new Range(this, r, c, nr, nc);
    }
    getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
    getLastRow() { let n = 0; this.cells.forEach((row, i) => { if (row && row.some(v => v !== '' && v != null)) n = i + 1; }); return n; }
    getLastColumn() { let n = 0; this.cells.forEach(row => row && row.forEach((v, j) => { if (v !== '' && v != null) n = Math.max(n, j + 1); })); return n; }
    getMaxRows() { return this.maxRows; }
    getMaxColumns() { return this.maxCols; }
    insertColumnsAfter(_, n) { this.maxCols += n; }
    insertRowsAfter(_, n) { this.maxRows += n; }
    deleteRow(r) { this.cells.splice(r - 1, 1); }
    setFrozenRows() {}
    clear() { this.cells = []; }
}
class SS {
    constructor() { this.sheets = []; }
    getId() { return 'ss1'; }
    getName() { return 'Planilla test'; }
    getUrl() { return 'https://sheets/ss1'; }
    getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
    insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
    getSheets() { return this.sheets; }
    deleteSheet(s) { this.sheets = this.sheets.filter(x => x !== s); }
}

export function createGas(srcDir) {
    const ss = new SS();
    const props = {};
    const files = {};
    const folder = (name) => ({
        name, sub: {},
        getId: () => 'f_' + name, getUrl: () => 'https://drive/' + name,
        getFoldersByName(n) { const f = this.sub[n]; return { hasNext: () => !!f, next: () => f }; },
        createFolder(n) { return (this.sub[n] = folder(n)); },
        getFilesByName(n) { const f = files[this.name + '/' + n]; return { hasNext: () => !!(f && !f.trashed), next: () => f }; },
        createFile(blob) { const key = this.name + '/' + blob.name; return (files[key] = { blob, trashed: false, getId: () => key, getUrl: () => 'https://drive/file/' + encodeURIComponent(key), setTrashed(v) { this.trashed = v; } }); },
    });
    const root = folder('root');
    const ctx = {
        console,
        SpreadsheetApp: { openById: () => ss, getActiveSpreadsheet: () => ss, create: () => ss, flush() {}, getUi() { throw new Error('sin UI'); } },
        PropertiesService: { getScriptProperties: () => ({
            getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; }, getProperties: () => ({ ...props }),
        }) },
        LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
        Utilities: {
            DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
            computeDigest: (alg, s) => [...crypto.createHash('sha256').update(s, 'utf8').digest()],
            base64Encode: (b) => Buffer.from(b).toString('base64'),
            base64Decode: (s) => [...Buffer.from(s, 'base64')],
            getUuid: () => crypto.randomUUID(), sleep() {},
            formatDate: (d) => d.toISOString().slice(0, 19),
            newBlob: (bytes, mime, name) => ({ bytes, mime, name }),
        },
        Session: { getActiveUser: () => ({ getEmail: () => '' }) },
        Logger: { log: () => {} },
        DriveApp: { getFolderById: () => root, createFolder: () => root },
        ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyDays: () => ({ atHour: () => ({ create() {} }) }) }), forSpreadsheet: () => ({ onOpen: () => ({ create() {} }) }) }), getService: () => ({ getUrl: () => '' }) },
    };
    vm.createContext(ctx);
    for (const f of readdirSync(srcDir).filter(f => f.endsWith('.gs')).sort()) vm.runInContext(readFileSync(join(srcDir, f), 'utf8'), ctx, { filename: f });
    // Cada llamada de google.script.run es una ejecución nueva: se limpia la caché de tablas.
    const resetCache = vm.runInContext('(() => { for (const k in _tableCache_) delete _tableCache_[k]; getSS_._ss = null; getTypes_._c = null; })', ctx);
    return { ctx, ss, props, files, call(fn, args) { resetCache(); return ctx[fn](...args); } };
}
