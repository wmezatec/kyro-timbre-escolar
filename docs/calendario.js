'use strict';
/* Calendario y feriados de un timbre, desde el panel (equivale a la pestaña Calendario de la página del timbre).
   Trabaja con la foto que el timbre manda en su reporte completo (datos.calendario):
   { nac: bool, anio, actualizado: ms|null, error: texto|null,
     dias:   [{ fecha:'2026-05-25', motivo, silencio, apagado? }],           // feriados nacionales del año
     manual: [{ desde:'2026-07-20', hasta:'2026-07-31', modo:'silencio'|'suena', motivo }] }   // días cargados a mano, ya juntados en rangos
   Cada cambio se manda como orden con las mismas rutas de la API del timbre (/calendario...). */
const Cal = (() => {
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const DOW = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
  const SUG = ['Vacaciones de invierno', 'Feriado provincial', 'Jornada institucional', 'Día no laborable'];
  const estado = {};                                                  // por timbre: mes que se está mirando y día elegido
  const pad = n => String(n).padStart(2, '0');
  const iso = (y, m, d) => y + '-' + pad(m + 1) + '-' + pad(d);
  const hoyIso = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth(), d.getDate()); };
  const bonita = f => { const [y, m, d] = f.split('-'); return d + '/' + m + '/' + y; };
  const diasEntre = (a, b) => Math.round((Date.UTC(...b.split('-').map((v, i) => i === 1 ? v - 1 : +v)) - Date.UTC(...a.split('-').map((v, i) => i === 1 ? v - 1 : +v))) / 864e5) + 1;

  function infoDia(c, f) {
    const r = (c.manual || []).find(x => f >= x.desde && f <= x.hasta);
    if (r) return { tipo: r.modo === 'silencio' ? 'man-no' : 'man-si', motivo: r.motivo || 'Día cargado a mano', rango: r };
    const n = (c.dias || []).find(x => x.fecha === f);
    if (n) return { tipo: n.apagado ? 'fer-off' : 'fer', motivo: n.motivo };
    return null;
  }
  function html(t) {
    const c = t.datos && t.datos.calendario;
    if (!c) return '<p class="suave">Todavía no llegó el calendario de este timbre: aparece en su próximo reporte completo (cada 30 min).</p>';
    return '<div data-cal-z></div>';
  }
  function iniciar(art, t) {
    const z = art.querySelector('[data-z=calendario] [data-cal-z]'); if (!z) return;
    const c = t.datos.calendario, id = t.id, hoy = new Date();
    const st = estado[id] || (estado[id] = { y: c.anio || hoy.getFullYear(), m: hoy.getMonth(), sel: null, modo: 'auto' });
    dibujar(z, t, c, st);
  }
  function dibujar(z, t, c, st) {
    const id = t.id, hoy = hoyIso();
    const primero = new Date(st.y, st.m, 1), dim = new Date(st.y, st.m + 1, 0).getDate(), vacios = (primero.getDay() + 6) % 7;
    let celdas = DOW.map(l => `<span class="cal-cab">${l}</span>`).join('') + '<span></span>'.repeat(vacios);
    for (let d = 1; d <= dim; d++) {
      const f = iso(st.y, st.m, d), i = infoDia(c, f), fin = ((vacios + d - 1) % 7) >= 5;
      celdas += `<button type="button" class="cal-dia ${i ? i.tipo : ''} ${fin ? 'finde' : ''} ${f === hoy ? 'hoy' : ''} ${st.sel === f ? 'sel' : ''}" data-d="${f}" title="${i ? esc(i.motivo) : ''}">${d}</button>`;
    }
    const futuros = [];                                               // próximos días sin timbre
    (c.dias || []).forEach(d => { if (!d.apagado && d.fecha >= hoy) futuros.push({ f: d.fecha, h: d.fecha, m: d.motivo, tag: 'Feriado' }); });
    (c.manual || []).forEach(r => { if (r.modo === 'silencio' && r.hasta >= hoy) futuros.push({ f: r.desde < hoy ? hoy : r.desde, h: r.hasta, m: r.motivo || 'Día cargado a mano', tag: 'A mano' }); });
    futuros.sort((a, b) => a.f < b.f ? -1 : 1);
    const lista = (arr, vacio) => arr.length ? '<ul class="lista-fer">' + arr.join('') + '</ul>' : `<p class="suave">${vacio}</p>`;
    const selInfo = st.sel ? infoDia(c, st.sel) : null;
    const ops = [['auto', selInfo && selInfo.tipo.startsWith('fer') ? 'Automático (feriado)' : 'Automático'], ['silencio', 'No suena'], ['suena', 'Suena igual']];
    z.innerHTML = `
      <div class="fila"><label class="casilla"><input type="checkbox" data-c="nac" ${c.nac ? 'checked' : ''}> Tomar los feriados nacionales</label>
        <button class="btn chico" data-c="guardarNac" type="button">Aplicar</button><button class="btn chico" data-c="actualizar" type="button">${ic('refresh')}Actualizar feriados desde internet</button></div>
      <p class="suave">${c.nac ? 'Los feriados nacionales hacen que hoy no suene.' : 'Los feriados nacionales están ignorados.'}
        ${c.actualizado ? 'Lista bajada ' + new Date(c.actualizado).toLocaleDateString('es-AR') + '.' : 'Todavía no bajó la lista.'}${c.error ? ' <b>Error: ' + esc(c.error) + '</b>' : ''}</p>
      <div class="mes-nav"><button class="btn chico" data-c="ant" type="button" aria-label="Mes anterior">‹</button><b>${MESES[st.m]} ${st.y}</b><button class="btn chico" data-c="sig" type="button" aria-label="Mes siguiente">›</button></div>
      <div class="cal-grid">${celdas}</div>
      <div class="leyenda-cal"><span class="ley fer">Feriado</span><span class="ley hoy">Hoy</span><span class="ley man-no">No suena</span><span class="ley man-si">Suena igual</span></div>
      ${st.sel ? `<div class="hor dia-sel"><b style="grid-column:1/-1">${bonita(st.sel)}${selInfo ? ' · ' + esc(selInfo.motivo) : ''}</b>
        <div class="pils" style="grid-column:1/-1">${ops.map(([m, tx]) => `<button type="button" class="pil ${st.modo === m ? 'on' : ''}" data-modo="${m}">${tx}</button>`).join('')}</div>
        <input data-c="motivoDia" maxlength="40" placeholder="Motivo (opcional)" value="${selInfo && selInfo.rango ? esc(selInfo.rango.motivo || '') : ''}" style="grid-column:1/-1">
        <button class="btn verde chico" data-c="guardarDia" type="button">${ic('guardar')}Guardar día</button><button class="btn chico" data-c="cerrarDia" type="button">Cancelar</button></div>`
        : '<p class="suave">Tocá un día para elegir si suena o no.</p>'}
      <h3>Próximos días sin timbre</h3>
      ${lista(futuros.slice(0, 8).map(x => `<li><span class="f">${x.f === x.h ? bonita(x.f) : bonita(x.f) + ' al ' + bonita(x.h)}</span><span class="m">${esc(x.m)}</span><span class="etq">${x.tag}</span></li>`), 'No hay días sin timbre cargados hacia adelante.')}
      <h3>Días cargados a mano</h3>
      ${lista((c.manual || []).map((r, i) => `<li><span class="f">${r.desde === r.hasta ? bonita(r.desde) : bonita(r.desde) + ' al ' + bonita(r.hasta)}</span><span class="m">${esc(r.motivo || 'Día cargado a mano')}</span>
          <span class="etq">${r.modo === 'suena' ? 'Suena igual' : 'No suena'}</span><button class="btn chico rojo" data-borrar="${i}" type="button">Borrar</button></li>`), 'No hay días cargados a mano.')}
      <h3>Agregar días sin timbre</h3>
      <p class="suave">Para vacaciones, feriados de la Provincia o días de la escuela (hasta 120 días seguidos).</p>
      <div class="fila"><label>Desde<input type="date" data-c="desde"></label><label>Hasta<input type="date" data-c="hasta"></label></div>
      <div class="fila"><label>Nombre<input data-c="motivoRango" maxlength="40" placeholder="Vacaciones de invierno"></label></div>
      <div class="sugerencias">${SUG.map(s => `<button type="button" class="pil" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>
      <div class="fila"><button class="btn verde" data-c="guardarRango" type="button">${ic('mas')}Agregar días sin timbre</button></div>
      <p class="suave">Los cambios llegan al timbre en 5 minutos como máximo.</p>`;
    const q = n => z.querySelector('[data-c=' + n + ']');
    const redibujar = () => dibujar(z, t, c, st);
    z.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { st.sel = b.dataset.d; const i = infoDia(c, st.sel); st.modo = i && i.rango ? i.rango.modo : 'auto'; redibujar(); });
    z.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => { st.modo = b.dataset.modo; z.querySelectorAll('[data-modo]').forEach(x => x.classList.toggle('on', x === b)); });
    z.querySelectorAll('[data-sug]').forEach(b => b.onclick = () => { q('motivoRango').value = b.dataset.sug; });
    q('ant').onclick = () => { st.m--; if (st.m < 0) { st.m = 11; st.y--; } redibujar(); };
    q('sig').onclick = () => { st.m++; if (st.m > 11) { st.m = 0; st.y++; } redibujar(); };
    q('guardarNac').onclick = () => orden(id, 'PUT', '/calendario', { nac: q('nac').checked });
    q('actualizar').onclick = () => orden(id, 'POST', '/calendario/actualizar', {});
    const cerrar = z.querySelector('[data-c=cerrarDia]'); if (cerrar) cerrar.onclick = () => { st.sel = null; redibujar(); };
    const gd = z.querySelector('[data-c=guardarDia]');
    if (gd) gd.onclick = async () => {
      if (await orden(id, 'POST', '/calendario/dia', { fecha: st.sel, modo: st.modo, motivo: (q('motivoDia').value || '').trim() })) { st.sel = null; }
    };
    z.querySelectorAll('[data-borrar]').forEach(b => b.onclick = () => {
      const r = c.manual[Number(b.dataset.borrar)]; if (!r || !confirm('¿Borrar "' + (r.motivo || 'estos días') + '" (' + bonita(r.desde) + (r.desde === r.hasta ? '' : ' al ' + bonita(r.hasta)) + ')?')) return;
      orden(id, 'POST', '/calendario/borrar', { desde: r.desde, hasta: r.hasta });
    });
    q('guardarRango').onclick = async () => {
      const d = q('desde').value, h = q('hasta').value, m = q('motivoRango').value.trim();
      if (!d || !h) return avisar('Elegí desde qué día y hasta qué día', true);
      if (h < d) return avisar('El último día no puede ser antes que el primero', true);
      if (diasEntre(d, h) > 120) return avisar('Máximo 120 días seguidos', true);
      if (!m) return avisar('Poné un nombre (por ejemplo, Vacaciones de invierno)', true);
      await orden(id, 'POST', '/calendario/rango', { desde: d, hasta: h, motivo: m });
    };
  }
  return { html, iniciar };
})();
