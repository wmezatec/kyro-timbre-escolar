/* Kyro Timbre — panel remoto (Google Sheet + Apps Script).
 *
 * Instalación (una sola vez):
 *  1. Crear un Google Sheet privado (solo tuyo) > Extensiones > Apps Script > pegar este archivo.
 *  2. Configuración del proyecto (engranaje) > Propiedades del script: crear CLAVE_PANEL (la contraseña de la página, 8 letras o más)
 *     y CLAVE_TIMBRES (una clave larga al azar; se carga en cada timbre).
 *  3. Elegir la función instalar() y ejecutarla (pide permiso para el Sheet y para mandar mails). Crea las hojas y el aviso cada 15 min.
 *  4. Implementar > Nueva implementación > Aplicación web: ejecutar como "Yo", acceso "Cualquier persona". Copiar la dirección (/exec)
 *     a docs/config.js (window.KYRO_URL) y, en la página del panel, agregar los mails en "Avisos y claves".
 *  Cada cambio de este archivo necesita una implementación nueva (Administrar implementaciones > Editar > Nueva versión).
 *
 * Quién habla con quién:
 *   - El timbre (cada 5 min pregunta por órdenes, cada 30 min manda el reporte completo) -> contacto del timbre, con CLAVE_TIMBRES.
 *   - La página del panel (GitHub Pages, carpeta docs/) -> acciones del panel, con CLAVE_PANEL.
 * Los mails, las claves y los datos de los timbres NO están en este archivo: están en el Sheet y en las propiedades del script.
 */

const HOJAS = {
  Timbres: ['id', 'nombre', 'ultimoMs', 'version', 'pin', 'silenciado', 'alertado', 'datos'],
  Eventos: ['fechaMs', 'timbre', 'nivel', 'texto'],
  Ordenes: ['id', 'creadaMs', 'timbre', 'metodo', 'ruta', 'cuerpo', 'estado', 'resultado', 'cerradaMs'],
  Config: ['clave', 'valor'],
};
const SIN_REPORTE_MIN = 70;          // el timbre reporta cada 30 min: pasados 70 está caído o sin internet
const ORDEN_SIN_RESPUESTA_MIN = 15; // una orden entregada al timbre que no contesta en 15 min se da por perdida
const MAX_EVENTOS = 500, MAX_ORDENES = 200;
// Lo único que se puede mandar al timbre (el timbre lo vuelve a comprobar). "metodo ruta" -> true
const ORDENES_PERMITIDAS = {
  'PUT /horarios': 1, 'PUT /ajustes': 1, 'POST /manual': 1, 'POST /tocar': 1, 'POST /emergencia': 1, 'POST /parar': 1, 'POST /feriado': 1,
  'POST /hora': 1, 'POST /wifi': 1, 'POST /pin': 1, 'PUT /calendario': 1, 'POST /calendario/dia': 1, 'POST /calendario/rango': 1,
  'POST /calendario/borrar': 1, 'POST /calendario/actualizar': 1, 'POST /actualizacion/instalar': 1, 'POST /actualizacion/buscar': 1, 'POST /reiniciar': 1, 'PUT /nombre': 1,
};

/* ---------- utilidades ---------- */
function props_() { return PropertiesService.getScriptProperties(); }
function hoja_(nombre) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let h = ss.getSheetByName(nombre);
  if (!h) { h = ss.insertSheet(nombre); h.appendRow(HOJAS[nombre]); h.setFrozenRows(1); }
  return h;
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function igual_(a, b) {                                   // comparación sin cortar al primer error
  a = String(a || ''); b = String(b || ''); if (!b || a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0;
}
function filas_(nombre) {                                  // [{...}] con el número de fila en _fila
  const h = hoja_(nombre), n = h.getLastRow(); if (n < 2) return [];
  const cab = HOJAS[nombre], vals = h.getRange(2, 1, n - 1, cab.length).getValues();
  return vals.map((v, i) => { const o = { _fila: i + 2 }; cab.forEach((c, k) => { o[c] = v[k]; }); return o; });
}
function escribirFila_(nombre, fila, o) { const cab = HOJAS[nombre]; hoja_(nombre).getRange(fila, 1, 1, cab.length).setValues([cab.map(c => o[c] === undefined ? '' : o[c])]); }
function agregarFila_(nombre, o) { const cab = HOJAS[nombre]; hoja_(nombre).appendRow(cab.map(c => o[c] === undefined ? '' : o[c])); }
function recortar_(nombre, max) { const h = hoja_(nombre), n = h.getLastRow() - 1; if (n > max + 50) h.deleteRows(2, n - max); }
function config_() {
  const c = { mails: [], reportes: true };
  filas_('Config').forEach(f => { try { c[f.clave] = JSON.parse(f.valor); } catch (e) { } });
  return c;
}
function guardarConfig_(clave, valor) {
  const f = filas_('Config').find(x => x.clave === clave);
  if (f) escribirFila_('Config', f._fila, { clave: clave, valor: JSON.stringify(valor) }); else agregarFila_('Config', { clave: clave, valor: JSON.stringify(valor) });
}
function aviso_(asunto, texto, timbre) {                   // mail a todos los de la lista, si los reportes están activados
  const c = config_(); if (!c.reportes || !c.mails.length) return;
  if (timbre && timbre.silenciado === true) return;
  try { MailApp.sendEmail(c.mails.join(','), '[Kyro Timbre] ' + asunto, texto + '\n\n— Kyro Timbre Escolar'); } catch (e) { evento_('', 'aviso', 'No se pudo mandar el mail: ' + e.message); }
}
function evento_(timbre, nivel, texto) { agregarFila_('Eventos', { fechaMs: Date.now(), timbre: timbre, nivel: nivel, texto: String(texto).slice(0, 300) }); }
function nombreDe_(t) { return t ? (t.nombre || t.id) : '?'; }

/* ---------- entrada ---------- */
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.k && p.d) { let b; try { b = JSON.parse(p.d); } catch (x) { return json_({ ok: false, error: 'JSON inválido' }); } b.k = p.k; return json_(contactoTimbre_(b)); }
  return json_({ ok: true, nombre: 'Kyro Timbre' });       // sin datos: la página no se puede espiar sin la clave
}
function doPost(e) {
  let b; try { b = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, error: 'JSON inválido' }); }
  if (b.k) return json_(contactoTimbre_(b));
  return json_(accionPanel_(b));
}

/* ---------- el timbre se comunica ---------- */
function contactoTimbre_(b) {
  if (!igual_(b.k, props_().getProperty('CLAVE_TIMBRES'))) return { ok: false, error: 'Clave del timbre incorrecta' };
  const id = String(b.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24); if (!id) return { ok: false, error: 'Falta el id' };
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const ahora = Date.now(); let t = filas_('Timbres').find(x => x.id === id);
    if (!t) { t = { id: id, nombre: id, ultimoMs: 0, version: '', pin: '', silenciado: false, alertado: false, datos: '{}', _fila: 0 }; evento_(id, 'info', 'Timbre nuevo en el panel'); }
    const volvio = t.alertado === true || t.alertado === 'TRUE';
    t.ultimoMs = ahora; t.alertado = false;
    if (b.v) t.version = String(b.v);
    if (typeof b.nombre === 'string') t.nombre = b.nombre.trim().slice(0, 40) || t.id;      // el nombre lo pone cada timbre desde su página; sin nombre se ve el identificador
    if (b.pin && /^\d{4}$/.test(String(b.pin))) t.pin = String(b.pin).padStart(4, '0');
    if (b.completo && b.estado) {
      t.datos = JSON.stringify({ estado: b.estado, horarios: b.horarios || null, ajustes: b.ajustes || null, completoMs: ahora }).slice(0, 45000);
    }
    if (t._fila) escribirFila_('Timbres', t._fila, t); else agregarFila_('Timbres', t);
    if (volvio) { evento_(id, 'info', 'Volvió a reportar'); aviso_('Volvió ' + nombreDe_(t), 'El timbre "' + nombreDe_(t) + '" volvió a comunicarse.', t); }
    // eventos que cuenta el timbre
    (b.eventos || []).slice(0, 20).forEach(ev => {
      const nivel = ev.n === 'error' ? 'error' : ev.n === 'aviso' ? 'aviso' : 'info';
      evento_(id, nivel, ev.t || '');
      if (nivel === 'error') avisarError_(t, String(ev.t || ''));
    });
    // resultados de órdenes anteriores
    const ordenes = filas_('Ordenes');
    (b.resultados || []).slice(0, 20).forEach(r => {
      const o = ordenes.find(x => String(x.id) === String(r.o) && x.timbre === id); if (!o) return;
      o.estado = (r.c >= 200 && r.c < 300) ? 'hecha' : 'error'; o.resultado = r.c + ' ' + String(r.r || '').slice(0, 200); o.cerradaMs = ahora;
      escribirFila_('Ordenes', o._fila, o);
      if (o.estado === 'error') evento_(id, 'aviso', 'Orden ' + o.metodo + ' ' + o.ruta + ' falló: ' + o.resultado);
    });
    // órdenes nuevas para este timbre
    const salida = [];
    ordenes.filter(o => o.timbre === id && o.estado === 'pendiente').slice(0, 3).forEach(o => {
      salida.push({ o: o.id, m: o.metodo, r: o.ruta, c: o.cuerpo ? JSON.parse(o.cuerpo) : null });
      o.estado = 'enviada'; o.cerradaMs = ahora; escribirFila_('Ordenes', o._fila, o);        // mientras está enviada, cerradaMs guarda cuándo se entregó
    });
    return { ok: true, ordenes: salida, ahoraMs: ahora };
  } finally { lock.releaseLock(); }
}
function avisarError_(t, texto) {                          // un mail por timbre cada 30 min como máximo
  const cache = CacheService.getScriptCache(), clave = 'err_' + t.id;
  if (cache.get(clave)) return; cache.put(clave, '1', 1800);
  aviso_('Error en ' + nombreDe_(t), 'El timbre "' + nombreDe_(t) + '" informó un error:\n\n' + texto + '\n\nVersión: ' + t.version, t);
}

/* ---------- revisión periódica (disparador cada 15 min) ---------- */
function revisar() {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const ahora = Date.now();
    filas_('Timbres').forEach(t => {
      const min = (ahora - Number(t.ultimoMs)) / 60000, alertado = t.alertado === true || t.alertado === 'TRUE';
      if (min > SIN_REPORTE_MIN && !alertado) {
        t.alertado = true; escribirFila_('Timbres', t._fila, t);
        evento_(t.id, 'error', 'Dejó de reportar hace ' + Math.round(min) + ' min');
        aviso_('Sin señal: ' + nombreDe_(t), 'El timbre "' + nombreDe_(t) + '" no reporta hace ' + Math.round(min) + ' minutos (versión ' + t.version + ').\nPuede estar sin internet o sin luz. Mientras tanto, si tiene el reloj, sigue sonando los horarios guardados.', t);
      }
    });
    filas_('Ordenes').forEach(o => {
      if (o.estado === 'enviada' && (ahora - Number(o.cerradaMs || o.creadaMs)) / 60000 > ORDEN_SIN_RESPUESTA_MIN) { o.estado = 'perdida'; o.cerradaMs = ahora; escribirFila_('Ordenes', o._fila, o); }
    });
    recortar_('Eventos', MAX_EVENTOS); recortar_('Ordenes', MAX_ORDENES);
  } finally { lock.releaseLock(); }
}

/* ---------- la página del panel ---------- */
function accionPanel_(b) {
  const cache = CacheService.getScriptCache(), fallos = Number(cache.get('fallos') || 0);
  if (fallos >= 8) return { ok: false, error: 'Demasiados intentos: esperá 15 minutos', bloqueado: true };
  if (!igual_(b.clave, props_().getProperty('CLAVE_PANEL'))) { cache.put('fallos', String(fallos + 1), 900); Utilities.sleep(800); return { ok: false, error: 'Contraseña incorrecta', restantes: 7 - fallos }; }
  cache.remove('fallos');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    switch (b.accion) {
      case 'estado': return estadoPanel_();
      case 'orden': return crearOrden_(b);
      case 'cancelar': {
        const o = filas_('Ordenes').find(x => String(x.id) === String(b.id));
        if (o && o.estado === 'pendiente') { o.estado = 'cancelada'; o.cerradaMs = Date.now(); escribirFila_('Ordenes', o._fila, o); }
        return { ok: true };
      }
      case 'config': {
        if (Array.isArray(b.mails)) {
          const ms = b.mails.map(m => String(m).trim().toLowerCase()).filter((m, i, a) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m) && a.indexOf(m) === i).slice(0, 20);
          guardarConfig_('mails', ms);
        }
        if (typeof b.reportes === 'boolean') guardarConfig_('reportes', b.reportes);
        return { ok: true };
      }
      case 'timbre': {
        const t = filas_('Timbres').find(x => x.id === b.id); if (!t) return { ok: false, error: 'No existe ese timbre' };
        if (typeof b.nombre === 'string') t.nombre = b.nombre.trim().slice(0, 40) || t.id;
        if (typeof b.silenciado === 'boolean') t.silenciado = b.silenciado;
        if (b.borrar === true) { hoja_('Timbres').deleteRow(t._fila); evento_(t.id, 'info', 'Quitado del panel'); return { ok: true }; }
        escribirFila_('Timbres', t._fila, t); return { ok: true };
      }
      case 'clave': {
        const n = String(b.nueva || ''); if (n.length < 8) return { ok: false, error: 'La contraseña nueva necesita 8 letras o más' };
        props_().setProperty('CLAVE_PANEL', n); return { ok: true };
      }
      default: return { ok: false, error: 'Acción desconocida' };
    }
  } finally { lock.releaseLock(); }
}
function estadoPanel_() {
  const num = v => Number(v) || 0;
  const timbres = filas_('Timbres').map(t => { let d = {}; try { d = JSON.parse(t.datos || '{}'); } catch (e) { } return { id: t.id, nombre: t.nombre, ultimoMs: num(t.ultimoMs), version: t.version, pin: String(t.pin || ''), silenciado: t.silenciado === true || t.silenciado === 'TRUE', datos: d }; });
  const eventos = filas_('Eventos').slice(-150).reverse().map(e => ({ fechaMs: num(e.fechaMs), timbre: e.timbre, nivel: e.nivel, texto: e.texto }));
  const ordenes = filas_('Ordenes').slice(-60).reverse().map(o => ({ id: o.id, creadaMs: num(o.creadaMs), timbre: o.timbre, metodo: o.metodo, ruta: o.ruta, estado: o.estado, resultado: o.resultado }));
  const c = config_();
  return { ok: true, ahoraMs: Date.now(), timbres: timbres, eventos: eventos, ordenes: ordenes, config: { mails: c.mails, reportes: c.reportes, claveTimbres: props_().getProperty('CLAVE_TIMBRES') } };
}
function crearOrden_(b) {
  const t = filas_('Timbres').find(x => x.id === b.timbre); if (!t) return { ok: false, error: 'No existe ese timbre' };
  const clave = b.metodo + ' ' + b.ruta; if (!ORDENES_PERMITIDAS[clave]) return { ok: false, error: 'Orden no permitida' };
  let cuerpo = b.cuerpo === undefined || b.cuerpo === null ? null : b.cuerpo;
  if (clave === 'POST /pin') {                              // el PIN actual lo pone el script: así la orden no se puede armar sin la contraseña del panel
    if (!/^\d{4}$/.test(String(cuerpo && cuerpo.nuevo))) return { ok: false, error: 'El PIN son 4 números' };
    if (!/^\d{4}$/.test(String(t.pin))) return { ok: false, error: 'Todavía no se conoce el PIN actual de este timbre: esperá su próximo reporte' };
    cuerpo = { actual: String(t.pin), nuevo: String(cuerpo.nuevo) };
  }
  const texto = cuerpo === null ? '' : JSON.stringify(cuerpo); if (texto.length > 6000) return { ok: false, error: 'La orden es demasiado grande' };
  const pendientes = filas_('Ordenes').filter(o => o.timbre === t.id && o.estado === 'pendiente').length; if (pendientes >= 15) return { ok: false, error: 'Hay demasiadas órdenes sin entregar a este timbre' };
  const id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  agregarFila_('Ordenes', { id: id, creadaMs: Date.now(), timbre: t.id, metodo: b.metodo, ruta: b.ruta, cuerpo: texto, estado: 'pendiente' });
  evento_(t.id, 'info', 'Orden cargada: ' + clave);
  return { ok: true, id: id };
}

/* ---------- instalación ---------- */
function instalar() {                                       // se corre una vez a mano desde el editor
  Object.keys(HOJAS).forEach(hoja_);
  if (!props_().getProperty('CLAVE_PANEL') || !props_().getProperty('CLAVE_TIMBRES')) throw new Error('Cargá CLAVE_PANEL y CLAVE_TIMBRES en Configuración del proyecto > Propiedades del script');
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'revisar').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('revisar').timeBased().everyMinutes(15).create();
  MailApp.getRemainingDailyQuota();                          // pide el permiso para mandar mails
}
