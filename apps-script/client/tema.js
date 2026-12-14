// ══════════════════════════════════════════════
//  TEMA.JS — diseño "Cazatalentos" del Pipeline (solo versión Apps Script)
//  Se carga después de render.js/core.js/ui.js y reemplaza el dibujo de:
//  fila del Pipeline (renderRow), KPIs (renderKPIs), chips de selectores
//  (renderSelectorChips), filtro de direcciones y búsqueda de texto.
//  Toda la lógica de guardado sigue siendo la del portal (updateField, etc.).
// ══════════════════════════════════════════════

// Apellidos para las iniciales de los avatares (Juan Pablo Alecha → JA).
const CZ_NOMBRES = {
    'Silvina': 'Silvina Croce', 'Romina': 'Romina Rigoni', 'Claudia': 'Claudia Triana', 'Soledad': 'Soledad Toledo',
    'Juan Pablo': 'Juan Pablo Alecha', 'Angel': 'Angel', 'Noelia': 'Noelia Esteban', 'Milagros': 'Milagros Bellomo',
};
// Selectores que ya no se ofrecen como opción (sus búsquedas se conservan y siguen
// apareciendo en "Todas", Estadísticas e Informe).
const CZ_INACTIVOS = ['Milagros', 'Angel', 'Romina'];
function czSelectoresActivos() { return SELECTORES.filter(s => !CZ_INACTIVOS.includes(s)); }
// Opciones para un desplegable: los activos + el actual si es uno inactivo (para no pisarlo).
function czOpcionesSelector(actual) {
    const act = czSelectoresActivos();
    return actual && !act.includes(actual) ? [...act, actual] : act;
}
function czQuitarInactivos(idSelect) {
    const el = document.getElementById(idSelect);
    if (!el) return;
    [...el.options].forEach(o => { if (CZ_INACTIVOS.includes(o.value || o.text)) o.remove(); });
}

function czIniciales(sel) {
    const full = (CZ_NOMBRES[sel] || sel || '').trim().split(/\s+/);
    if (!full[0]) return '··';
    return (full[0][0] + (full.length > 1 ? full[full.length - 1][0] : (full[0][1] || ''))).toUpperCase();
}
// Fotos del equipo: se toman de las tarjetas de la pantalla de inicio (oculta), que ya
// traen cada imagen embebida; así no se repiten en el archivo.
let _czFotos = null;
function czFoto(sel) {
    if (!_czFotos) {
        _czFotos = {};
        document.querySelectorAll('.landing-team-avatar').forEach(el => {
            const m = (el.getAttribute('onclick') || '').match(/goToApp\('([^']+)'\)/);
            const img = el.querySelector('img');
            if (m && img && img.src) _czFotos[m[1]] = img.src;
        });
    }
    return _czFotos[sel] || '';
}
function czAvatar(sel, extra = '') {
    const color = SELECTOR_COLORS[sel] || '#64748b';
    const foto = czFoto(sel);
    if (foto) return `<img class="cz-av cz-av-foto ${extra}" src="${foto}" alt="${esc(sel)}" style="border-color:${color}">`;
    return `<span class="cz-av ${extra}" style="background:${color}">${esc(czIniciales(sel))}</span>`;
}
const CZ_MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function czFecha(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${+m[3]} ${CZ_MESES[+m[2] - 1]}` : '';
}

// ── Usuario ("¿quién sos?") para "Mis búsquedas" ──
let czUsuario = '';
try { czUsuario = localStorage.getItem('cz_usuario') || ''; } catch (e) { /* sin localStorage */ }
if (CZ_INACTIVOS.includes(czUsuario)) czUsuario = '';
function czRenderUsuario() {
    const sel = document.getElementById('cz-user');
    if (!sel) return;
    sel.innerHTML = `<option value="">Todo el equipo</option>` +
        czSelectoresActivos().map(s => `<option value="${esc(s)}" ${s === czUsuario ? 'selected' : ''}>${esc(CZ_NOMBRES[s] || s)}</option>`).join('');
    const av = document.getElementById('cz-user-av');
    if (av) av.outerHTML = czUsuario ? czAvatar(czUsuario).replace('class="cz-av', 'id="cz-user-av" class="cz-av') : '<span class="cz-av" id="cz-user-av">EQ</span>';
}
function czElegirUsuario(v) {
    czUsuario = v;
    try { localStorage.setItem('cz_usuario', v); } catch (e) { /* nada */ }
    czRenderUsuario();
    filtrarPorSelector(v);
}

// ── Toggle Staff / Fábrica ──
function czTipo(v) {
    const f = document.getElementById('f-tipo');
    if (f) f.value = v;
    document.querySelectorAll('#cz-tipo-seg button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    applyFilters();
}

// ── Chips de selectores: avatar + cantidad de búsquedas en proceso ──
function renderSelectorChips() {
    const box = document.getElementById('selector-chips');
    if (!box) return;
    const base = (typeof busquedas !== 'undefined' ? busquedas : []).filter(inCategoria);
    const enProceso = s => base.filter(b => b.selector === s && b.status === 'Proceso').length;
    const mis = czUsuario
        ? `<button class="selector-chip cz-chip${selectorFiltroActivo === czUsuario ? ' active' : ''}" onclick="filtrarPorSelector('${esc(czUsuario)}')">Mis búsquedas</button>`
        : '';
    const todas = `<button class="selector-chip cz-chip${!selectorFiltroActivo ? ' active' : ''}" onclick="filtrarPorSelector('')">Todas</button>`;
    box.innerHTML = mis + todas + `<span class="cz-chip-sep"></span>` + czSelectoresActivos().map(s => {
        const n = enProceso(s);
        return `<button class="selector-chip cz-chip${selectorFiltroActivo === s ? ' active' : ''}" onclick="filtrarPorSelector('${esc(s)}')">${czAvatar(s, 'cz-av-sm')}${esc(s)}<span class="cz-chip-n">${n}</span></button>`;
    }).join('');
}

// ── Filtro de direcciones ──
function updateDeptoFilter() {
    const deptos = [...new Set(busquedas.filter(inCategoria).map(b => b.depto).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const sel = document.getElementById('f-depto');
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = '<option value="">Todas las direcciones</option>' + deptos.map(d => `<option value="${esc(d)}" ${d === cur ? 'selected' : ''}>${esc(d)}</option>`).join('');
}

// ── Búsqueda de texto: N°, puesto, dirección, selector ──
function computeFilteredIds() {
    const val = id => (document.getElementById(id) || {}).value || '';
    const sel = selectorFiltroActivo, tipo = val('f-tipo'), depto = val('f-depto'), status = val('f-status');
    const reab = val('f-reabierta'), alerta72 = val('f-alerta72');
    const search = val('f-search').trim().toLowerCase();
    return busquedas.filter(inCategoria).filter(b => {
        if (sel && (b.selector || '') !== sel) return false;
        if (tipo && (b.tipo || '') !== tipo) return false;
        if (depto && (b.depto || '') !== depto) return false;
        if (status && (b.status || '') !== status) return false;
        if (reab === 'si' && !b.reopened_from) return false;
        if (reab === 'no' && b.reopened_from) return false;
        if (alerta72 === 'si' && !alertaSectorVencido(b)) return false;
        if (search) {
            const hay = [b.numero, b.puesto, b.depto, b.selector, b.ingreso_nombre, CZ_NOMBRES[b.selector]].join(' ').toLowerCase();
            if (!hay.includes(search)) return false;
        }
        return true;
    }).reduce((set, b) => set.add(b.id), new Set());
}

// ── KPIs agrupados: Cartera / Alertas / Resultados ──
function czSinNovedades(b) {
    if (b.status !== 'Proceso') return false;
    const fechas = (b.estado_busqueda || []).map(e => String(e.fecha || '').slice(0, 10)).filter(Boolean).sort();
    const ultima = fechas[fechas.length - 1] || b.inicio;
    return ultima ? daysDiff(ultima) >= 5 : false;
}
function czFueraDePlazo(b) { return b.status === 'Proceso' && daysDiff(b.inicio) > (DEMORA_LIMITE[b.nivel] || 15); }
function czKpiFiltro(campo, valor) {
    const f = document.getElementById(campo);
    if (f) { f.value = f.value === valor ? '' : valor; applyFilters(); }
}
function renderKPIs() {
    const box = document.getElementById('kpi-row');
    if (!box) return;
    const cat = busquedas.filter(inCategoria).filter(b => !selectorFiltroActivo || b.selector === selectorFiltroActivo);
    const n = f => cat.filter(f).length;
    const total = cat.length, proceso = n(b => b.status === 'Proceso'), pausadas = n(b => b.status === 'Pausada');
    const fuera = n(czFueraDePlazo), pct = proceso ? Math.round(fuera * 100 / proceso) : 0;
    const k = (dot, lbl, val, tip, extra = '', click = '') =>
        `<div class="cz-kpi${click ? ' click' : ''}" ${click ? `onclick="${click}"` : ''} title="${esc(tip)}">
            <div class="cz-kpi-lbl">${dot ? `<i class="cz-dot" style="background:${dot}"></i>` : ''}${lbl}</div>
            <div class="cz-kpi-val">${val}${extra}</div></div>`;
    box.innerHTML = `
        <div class="cz-kgroup"><div class="cz-kgroup-t">Cartera</div><div class="cz-kgroup-row">
            ${k('', 'Total', total, 'Todas las búsquedas cargadas (vista actual)', '', "czKpiFiltro('f-status','')")}
            ${k('#1d4ed8', 'En proceso', proceso, 'Búsquedas abiertas', '', "czKpiFiltro('f-status','Proceso')")}
            ${k('#64748b', 'Pausadas', pausadas, 'Búsquedas en pausa', '', "czKpiFiltro('f-status','Pausada')")}
        </div></div>
        <div class="cz-kgroup"><div class="cz-kgroup-t">Alertas</div><div class="cz-kgroup-row">
            ${k('#dc2626', 'Fuera de plazo', `<span class="cz-red">${fuera}</span>`, 'En proceso con más días hábiles que el plazo de su nivel (15/30/45 hd)', `<small>${pct}%</small>`)}
            ${k('#ea580c', 'Sector +72 h', `<span class="cz-red">${n(alertaSectorVencido)}</span>`, 'Candidato enviado al área hace 3+ días hábiles sin respuesta', '', "czKpiFiltro('f-alerta72','si')")}
            ${k('#b91c1c', 'Datos incompletos', n(datosIncompletos), 'Cerradas sin fecha de ingreso, o con oferta sin decisión del sector')}
            ${k('#f59e0b', 'Sin novedades', n(czSinNovedades), 'En proceso sin comentarios en los últimos 5 días hábiles')}
        </div></div>
        <div class="cz-kgroup"><div class="cz-kgroup-t">Resultados</div><div class="cz-kgroup-row">
            ${k('#15803d', 'Cerradas', n(b => b.status === 'Cerrada'), 'Cubiertas, dentro de los 90 días hábiles', '', "czKpiFiltro('f-status','Cerrada')")}
            ${k('#0f766e', 'Finalizadas', n(b => b.status === 'Finalizada'), 'Cubiertas y con 90 días hábiles cumplidos', '', "czKpiFiltro('f-status','Finalizada')")}
            ${k('#b45309', 'Reabiertas', n(b => b.reopened_from), 'Búsquedas que reemplazan a otra', '', "czKpiFiltro('f-reabierta','si')")}
            ${k('#6b7280', 'Sustituidas', n(b => b.status === 'Sustituida'), 'Reemplazadas por una reapertura', '', "czKpiFiltro('f-status','Sustituida')")}
        </div></div>`;
}

// ── Alta rápida de candidato desde la fila ──
async function czAgregarCand(bid) {
    const input = document.getElementById('cz-cand-' + bid);
    const nombre = (input?.value || '').trim();
    if (!nombre) { input?.focus(); return; }
    input.disabled = true;
    const { error } = await sb.from('candidatos').insert({ busqueda_id: bid, nombre, estado: 'Enviado', fecha_envio: today() }).select();
    input.disabled = false;
    if (error) { toast('Error: ' + (error.message || 'no se pudo agregar'), true); return; }
    await loadData(bid); refreshBusqueda(bid); toast('Candidato agregado ✓');
}

// ── Comentarios del equipo (burbuja en la columna Búsqueda) ──
// Distinto de "Seguimiento": aquello es el estado de la búsqueda (cuenta para
// "Sin novedades" y el informe); esto es charla interna del equipo, con autor.
function czComentarioHtml(c) {
    return `<div class="cz-msg">${czAvatar(c.autor, 'cz-av-xs')}<div class="cz-msg-b">
        <div class="cz-msg-h"><b>${esc(CZ_NOMBRES[c.autor] || c.autor || 'Equipo')}</b><span>${czFechaHora(c.fecha)}</span>
            <button class="cz-x" onclick="czBorrarComentario(${c.id},${c.busqueda_id})" title="Borrar">✕</button></div>
        <div class="cz-msg-t">${esc(c.texto)}</div></div></div>`;
}
function czFechaHora(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return esc(iso || '');
    return `${d.getDate()} ${CZ_MESES[d.getMonth()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function czComentariosEquipo(b) {
    const lista = (b.comentarios_equipo || []).slice().sort((a, x) => a.id - x.id);
    const ult = lista.slice(-2);
    const viejos = lista.slice(0, -2);
    return `<div class="cz-bubble">
        <div class="cz-bubble-h">💬 Comentarios del equipo${lista.length ? ` <span>${lista.length}</span>` : ''}</div>
        ${viejos.length ? `<details class="cz-det"><summary>Ver ${viejos.length} anterior${viejos.length > 1 ? 'es' : ''}</summary>${viejos.map(czComentarioHtml).join('')}</details>` : ''}
        ${ult.map(czComentarioHtml).join('') || '<div class="cz-muted">Todavía nadie comentó.</div>'}
        <div class="cz-add"><input id="cz-com-${b.id}" placeholder="Escribí un comentario…" onkeydown="if(event.key==='Enter')czComentar(${b.id})"><button onclick="czComentar(${b.id})">➤</button></div>
    </div>`;
}
async function czComentar(bid) {
    const input = document.getElementById('cz-com-' + bid);
    const texto = (input?.value || '').trim();
    if (!texto) { input?.focus(); return; }
    if (!czUsuario) { toast('Elegí quién sos (arriba a la derecha) para comentar', true); document.getElementById('cz-user')?.focus(); return; }
    input.disabled = true;
    const { error } = await sb.from('comentarios_equipo').insert({ busqueda_id: bid, texto, autor: czUsuario, fecha: new Date().toISOString() }).select();
    input.disabled = false;
    if (error) { toast('Error al comentar: ' + (error.message || ''), true); return; }
    await loadData(bid); refreshBusqueda(bid);
}
async function czBorrarComentario(id, bid) {
    if (!(await confirmar('¿Borrar este comentario?'))) return;
    const { error } = await sb.from('comentarios_equipo').delete().eq('id', id);
    if (error) { toast('Error: ' + (error.message || ''), true); return; }
    await loadData(bid); refreshBusqueda(bid);
}

// ── Fila del Pipeline ──
function czCandidato(c, b, isLocked) {
    let espera = '';
    if (c.estado === 'Enviado' && c.fecha_envio) {
        const d = Math.max(0, daysDiff(c.fecha_envio) - (c.demora_descuento_dias || 0));
        espera = `<span class="cz-badge ${d >= ALERTA_SECTOR_LIMITE_HD ? 'cz-badge-red' : 'cz-badge-gray'}">${d === 0 ? 'hoy' : d + ' hd esperando'}</span>`;
    }
    const estados = [['Enviado', 'Enviado al área'], ['Entrevista', 'En entrevista'], ['Oferta', 'Con oferta'], ['Baja', 'Se bajó'], ['Rechazado', 'Rechazado']];
    const fechaCampo = c.estado === 'Entrevista' ? ['fecha_entrevista', 'Entrevista'] : (c.estado === 'Rechazado' || c.estado === 'Baja') ? ['fecha_rechazo', c.estado === 'Baja' ? 'Se bajó' : 'Rechazo'] : null;
    return `<div class="cz-cand">
        <div class="cz-cand-top"><span class="cz-cand-name">${esc(c.nombre)}</span>${espera}
            ${!isLocked ? `<button class="cz-x" onclick="removeCand(${c.id})" title="Eliminar">✕</button>` : ''}</div>
        ${isLocked ? `<div class="cz-muted">${esc(c.estado)}</div>` : `
        <select class="cz-mini" onchange="updateCandEstado(${c.id},this.value)">${estados.map(([v, l]) => `<option value="${v}" ${c.estado === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <div class="cz-cand-dates">
            <label>Envío <input type="date" value="${c.fecha_envio || ''}" onchange="updateCandFecha(${c.id},'fecha_envio',this.value)"></label>
            ${fechaCampo ? `<label>${fechaCampo[1]} <input type="date" value="${c[fechaCampo[0]] || ''}" onchange="updateCandFecha(${c.id},'${fechaCampo[0]}',this.value)"></label>` : ''}
        </div>
        ${c.estado === 'Oferta' && !b.decision_sector ? `<button class="cz-link" onclick="updateField(${b.id},'decision_sector','${today()}')">Marcar decisión del sector hoy</button>` : ''}
        ${c.estado === 'Enviado' ? `<details class="cz-det"><summary>${c.demora_descuento_dias ? `Demora justificada: -${c.demora_descuento_dias} hd` : 'Justificar demora'}</summary>
            <input type="number" min="0" id="justif-dias-${c.id}" value="${c.demora_descuento_dias || 0}" class="cz-in" style="width:60px"> hd
            <input type="text" id="justif-motivo-${c.id}" value="${esc(c.demora_descuento_motivo)}" placeholder="Motivo" class="cz-in">
            <button class="cz-link" onclick="guardarJustificacion(${c.id})">Guardar</button></details>` : ''}`}
    </div>`;
}

function renderRow(b) {
    const isLocked = isLockedBusqueda(b);
    const t = tramosDemora(b);
    const lim = DEMORA_LIMITE[b.nivel] || 15;
    const abierta = b.status === 'Proceso' || b.status === 'Pausada';
    const dias = abierta ? daysDiff(b.inicio) : t.total;
    const fuera = abierta && dias > lim;
    const pct = Math.min(100, Math.round((dias / lim) * 100));
    const plazoTxt = !abierta ? (b.status || '') : fuera ? 'Fuera de plazo' : 'En plazo';
    const plazoCls = !abierta ? 'cz-st-gray' : fuera ? 'cz-st-red' : 'cz-st-green';
    const herr = (b.herramientas || '').split(',').map(s => s.trim()).filter(Boolean);
    const coms = b.estado_busqueda || [];
    const ultimo = coms[coms.length - 1];
    const nivelCorto = (b.nivel || '').split('/')[0];
    const statusColor = { Proceso: '#16a34a', Pausada: '#94a3b8', Cerrada: '#2563eb', Finalizada: '#0f766e', Sustituida: '#9ca3af' }[b.status] || '#cbd5e1';
    const fase = (lbl, val, campo, fecha, vacio) => `
        <div class="cz-fase">
            <div class="cz-fase-l">${lbl}</div>
            <div class="cz-fase-v">${val === '—' ? '—' : val + ' hd'}</div>
            ${campo && !isLocked
                ? `<label class="cz-fase-a">${fecha ? czFecha(fecha) : 'Agregar'}<input type="date" value="${fecha || ''}" onchange="updateField(${b.id},'${campo}',this.value)"></label>`
                : `<div class="cz-fase-a cz-muted">${fecha ? czFecha(fecha) : vacio}</div>`}
        </div>`;

    return `
    <tr id="row-${b.id}" class="cz-row ${isLocked ? 'row-locked' : ''} ${b.reopened_from ? 'row-reabierta' : ''}" style="--cz-st:${statusColor}">
        <td class="cz-c-busq">
            <div class="cz-tags"><span class="cz-num">${esc(b.numero)}</span>
                ${b.motivo ? `<span class="cz-tag">${esc(b.motivo)}</span>` : ''}
                ${b.tipo ? `<span class="cz-tag">${esc(b.tipo)}</span>` : ''}
                ${nivelCorto && nivelCorto !== 'Otros' ? `<span class="cz-tag">${esc(nivelCorto)}</span>` : ''}
                ${b.reopened_from ? `<span class="cz-tag cz-tag-blue" title="Reemplaza a ${esc(b.reopened_from)}">Reabierta</span>` : ''}
            </div>
            ${isLocked ? `<div class="cz-puesto">${esc(b.puesto)}</div>`
                : `<textarea class="cz-puesto cz-puesto-in" rows="2" onchange="updateField(${b.id},'puesto',this.value.trim())">${esc(b.puesto)}</textarea>`}
            <div class="cz-muted">${esc(b.depto || '')}</div>
            <div class="cz-sel">${czAvatar(b.selector)}
                ${isLocked ? `<strong>${esc(CZ_NOMBRES[b.selector] || b.selector)}</strong>`
                    : `<select onchange="updateField(${b.id},'selector',this.value)">${czOpcionesSelector(b.selector).map(s => `<option value="${esc(s)}" ${b.selector === s ? 'selected' : ''}>${esc(CZ_NOMBRES[s] || s)}</option>`).join('')}</select>`}
            </div>
            ${!isLocked ? `<input class="cz-in cz-nivel" value="${esc(b.nivel)}" list="nivel-datalist-inline" placeholder="Nivel" onchange="updateField(${b.id},'nivel',this.value)" title="Nivel del cargo (define el plazo)">` : ''}
            ${czComentariosEquipo(b)}
        </td>
        <td class="cz-c-cond">
            ${isLocked ? `<div class="cz-sueldo">${b.sueldo ? fmtMoney(b.sueldo) : 'Sin sueldo'}</div>`
                : `<label class="cz-sueldo-in">${b.sueldo ? '$' : '+'}<input type="number" value="${b.sueldo || ''}" placeholder="Cargar sueldo" onchange="updateField(${b.id},'sueldo',parseFloat(this.value)||0)"></label>`}
            <div class="cz-muted">${isLocked ? esc(b.jornada || 'Sin jornada')
                : `<input class="cz-in cz-in-flat" value="${esc(b.jornada)}" placeholder="Sin jornada" onchange="updateField(${b.id},'jornada',this.value)">`}${b.ubicacion ? ' · ' + esc(b.ubicacion) : ''}</div>
            <div class="cz-herr">${HERRAMIENTAS.map(h => {
                const on = herr.includes(h);
                const lbl = h === 'Línea de teléfono' ? 'Línea' : h;
                return isLocked ? (on ? `<span class="cz-pill on">${lbl}</span>` : '')
                    : `<button class="cz-pill${on ? ' on' : ''}" onclick="toggleHerramienta(${b.id},'${h}',${!on})">${lbl}</button>`;
            }).join('')}</div>
        </td>
        <td class="cz-c-plazo">
            <div class="cz-plazo-top"><span class="cz-plazo-n">${dias}</span><span class="cz-muted">/${lim} hd</span>
                <span class="cz-st ${plazoCls}"><i></i>${plazoTxt}</span></div>
            <div class="cz-prog"><div style="width:${pct}%;background:${fuera ? '#dc2626' : '#16a34a'}"></div></div>
            <div class="cz-muted">Desde ${czFecha(b.inicio) || '—'}</div>
            <div class="cz-fases">
                ${fase('Envío', t.t1, 'enviado_sector', b.cp, 'Sin envío')}
                ${fase('Sector', t.t2NA ? '—' : t.t2, b.cp ? 'decision_sector' : null, b.decision_sector, 'Sin envío')}
                ${fase('Inicio', t.t3NA ? '—' : t.t3, null, b.ingreso, 'Sin decisión')}
            </div>
            <details class="cz-det"><summary>Detalle de demora</summary>${renderDemoraBreakdown(b)}</details>
        </td>
        <td class="cz-c-seg">
            ${ultimo ? `<div class="cz-com"><div>${esc(ultimo.texto)}</div><div class="cz-muted">${czFecha(ultimo.fecha) || esc(ultimo.fecha)}</div></div>`
                : `<div class="cz-muted">Sin comentarios todavía</div>`}
            ${coms.length > 1 ? `<details class="cz-det"><summary>Ver los ${coms.length} comentarios</summary>${coms.slice().reverse().map(e => `<div class="cz-com"><div>${esc(e.texto)}</div><div class="cz-muted">${esc(e.fecha)}${isAdmin() ? ` <button class="cz-x" onclick="removeEstadoEntry(${e.id})">✕</button>` : ''}</div></div>`).join('')}</details>` : ''}
            ${!isLocked ? `<div class="cz-add"><input id="estado-input-${b.id}" placeholder="Agregar comentario…" onkeydown="if(event.key==='Enter')addEstadoEntry(${b.id})"><button onclick="addEstadoEntry(${b.id})">+</button></div>` : ''}
            <details class="cz-det"><summary>Psicotécnicos (${(b.psicotecnicos || []).length}) · Verificaciones (${(b.verificaciones || []).length}) · PDFs (${(b.archivos || []).length})</summary>
                ${renderPsicoBlock(b, isLocked)}${renderVerifBlock(b, isLocked)}
                <div class="section-hdr" style="margin-top:6px">Archivos PDF</div>
                ${(b.archivos || []).map(a => `<div class="pdf-item"><span class="pdf-item-name" onclick="abrirPDF('${a.url}')">${esc(a.nombre)}</span>${!isLocked ? `<button class="cz-x" onclick="eliminarPDF(${a.id},'${a.url}')">✕</button>` : ''}</div>`).join('') || '<span class="cz-muted">Sin archivos</span>'}
                ${!isLocked ? `<label class="pdf-upload-btn">Subir PDF<input type="file" accept=".pdf,.doc,.docx" class="pdf-file-input" onchange="subirPDF(${b.id},this)"></label>` : ''}
            </details>
        </td>
        <td class="cz-c-env">
            <div><strong class="cz-big">${b.candidatos.length}</strong> <span class="cz-muted">enviados</span></div>
            ${!isLocked ? `<div class="cz-add"><input id="cz-cand-${b.id}" placeholder="Nombre del candidato" onkeydown="if(event.key==='Enter')czAgregarCand(${b.id})"><button onclick="czAgregarCand(${b.id})">+</button></div>` : ''}
            <div class="cz-cands">${b.candidatos.map(c => czCandidato(c, b, isLocked)).join('')}</div>
        </td>
        <td class="cz-c-ing">
            ${isLocked ? `<div class="cz-ing-name">${esc(b.ingreso_nombre || '—')}</div>`
                : `<input class="cz-ing-in" value="${esc(b.ingreso_nombre)}" placeholder="+ Persona que ingresó" onchange="updateField(${b.id},'ingreso_nombre',this.value)">`}
            <div class="cz-kv"><span>Ingreso</span>${isLocked ? `<b>${czFecha(b.ingreso) || '—'}</b>` : `<label class="cz-link">${b.ingreso ? czFecha(b.ingreso) : 'Agregar'}<input type="date" value="${b.ingreso || ''}" onchange="updateField(${b.id},'ingreso',this.value)"></label>`}</div>
            <div class="cz-kv"><span>Baja</span>${isLocked ? `<b>${czFecha(b.fecha_baja) || '—'}</b>` : `<label class="cz-link">${b.fecha_baja ? czFecha(b.fecha_baja) : 'Agregar'}<input type="date" value="${b.fecha_baja || ''}" onchange="updateField(${b.id},'fecha_baja',this.value)"></label>`}</div>
            ${b.ingreso ? `<div class="cz-muted">${daysDiff(b.ingreso, b.fecha_baja || null)} hd ${b.fecha_baja ? 'hasta la baja' : 'en la empresa'}</div>` : ''}
        </td>
        <td class="cz-c-est">
            ${isLocked ? `<span class="tag ${tagClass(b.status)}">${esc(b.status)}</span>`
                : `<select class="cz-status" onchange="updateField(${b.id},'status',this.value)">${['Proceso', 'Cerrada', 'Pausada', 'Finalizada', 'Sustituida'].map(s => `<option ${b.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>`}
            ${(b.status === 'Cerrada' || b.status === 'Finalizada')
                ? `<button class="cz-reabrir" onclick="reabrir(${b.id})">↻ Reabrir</button>`
                : b.status === 'Proceso'
                    ? `<button class="cz-reabrir" onclick="reabrirContinuarConteo(${b.id})" title="Crea una búsqueda nueva y sigue el conteo de días">↻ Reabrir</button>`
                    : `<button class="cz-reabrir" disabled>↻ Reabrir</button>`}
            ${isAdmin() ? `<button class="cz-del" onclick="eliminar(${b.id})" title="Eliminar búsqueda">Eliminar</button>` : ''}
        </td>
    </tr>`;
}

// ── Títulos y visibilidad por vista ──
const _czShowView = showView;
showView = function (v, btn) {
    _czShowView(v, btn);
    const titulos = {
        pipeline: ['Selección de Personal', 'Pipeline de búsquedas'],
        choferes: ['Selección de Personal', 'Choferes y Ayudantes'],
        stats: ['Panel general', 'Estadísticas'], charts: ['Panel general', 'Gráficos'],
        analisis: ['Panel general', 'Análisis por selector'], informe: ['Panel general', 'Informe'],
    }[v];
    if (titulos) {
        document.getElementById('main-sub').textContent = titulos[0];
        document.getElementById('main-title').textContent = titulos[1];
    }
    document.getElementById('kpi-row')?.classList.toggle('hidden', v !== 'pipeline');
    document.querySelector('.cz-filters')?.classList.toggle('hidden', v !== 'pipeline' && v !== 'choferes');
    if (v === 'pipeline' || v === 'choferes') {
        document.querySelectorAll('#cz-tipo-seg button').forEach(b => b.classList.toggle('on', b.dataset.v === ''));
    }
};

// Las cantidades de los chips dependen de los datos: se redibujan con la tabla.
const _czRenderTable = renderTable;
renderTable = function () { _czRenderTable(); renderSelectorChips(); };

// Atajo "/" para ir al buscador.
document.addEventListener('keydown', e => {
    if (e.key === '/' && !/input|select|textarea/i.test(document.activeElement?.tagName || '')) {
        e.preventDefault(); document.getElementById('f-search')?.focus();
    }
});

// Formularios: sin los selectores inactivos (el filtro del Informe los conserva).
['n-selector', 'psico-selector', 'verif-selector'].forEach(czQuitarInactivos);
const _czOpenNuevoPostulante = openNuevoPostulanteModal;
openNuevoPostulanteModal = function () { _czOpenNuevoPostulante(); czQuitarInactivos('cand-selector'); };

czRenderUsuario();
renderSelectorChips();
