// La API (/api/*) y el servidor de la página. Mismas rutas y respuestas que simulador/nucleo.js.
#pragma once

int64_t ahoraMs() { struct timeval tv; gettimeofday(&tv, nullptr); return (int64_t)tv.tv_sec * 1000 + tv.tv_usec / 1000; }

void enviarJson(int codigo, JsonDocument& d) { String s; serializeJson(d, s); server.send(codigo, "application/json", s); }
void enviarError(int codigo, const char* msg) { JsonDocument d; d["error"] = msg; enviarJson(codigo, d); }
void enviarOk() { server.send(200, "application/json", "{\"ok\":true}"); }
bool autorizado();
bool leerCuerpo(JsonDocument& d) { return !deserializeJson(d, server.arg("plain")); }

const char* nombreTipo(Tipo t) { return t == T_TIMBRE ? "timbre" : t == T_MANUAL ? "manual" : t == T_EMERG ? "emergencia" : t == T_BUZZER ? "prueba" : "aviso"; }

void armarEstado(JsonObject d) {
  d["version"] = VERSION; d["nombre"] = nombreTimbre;
  if (horaFijada) d["ahoraMs"] = ahoraMs(); else d["ahoraMs"] = nullptr;
  d["tzMin"] = TZ_SEG / 60; d["horaOk"] = horaFijada; d["horaInternet"] = horaPorInternet; d["rtc"] = rtcPresente;
  JsonObject w = d["wifi"].to<JsonObject>();
  if (wifiRed()) { w["modo"] = "red"; w["ssid"] = WiFi.SSID(); } else { w["modo"] = "ap"; w["ssid"] = "Kyro-Timbre"; }
  w["ip"] = ipActual();
  d["feriadoWeb"] = feriadoWeb; d["suenaHoy"] = suenaHoy; d["silencio"] = silencioAhora();
  DiaInfo r; char h[11]; hoyTxt(h);
  if (horaFijada && infoDia(h, r)) { JsonObject o = d["feriadoHoy"].to<JsonObject>(); o["motivo"] = r.motivo; o["origen"] = r.manual ? "manual" : "nac"; o["silencio"] = r.silencio; }
  else d["feriadoHoy"] = nullptr;
  if (toque.tipo != T_NADA) { JsonObject o = d["sonando"].to<JsonObject>(); o["tipo"] = nombreTipo(toque.tipo); o["etiqueta"] = toque.etiqueta; o["restanteMs"] = max((int32_t)0, (int32_t)(toque.fin - millis())); }
  else d["sonando"] = nullptr;
  d["rele"] = rele;
  JsonObject g = d["diag"].to<JsonObject>();         // para el service a distancia
  g["uptimeSeg"] = millis() / 1000; g["reinicios"] = reinicios; g["ultimoReinicio"] = motivoReinicio;
  g["heapLibre"] = ESP.getFreeHeap(); g["heapMinimo"] = ESP.getMinFreeHeap(); g["heapBloque"] = ESP.getMaxAllocHeap(); g["rssi"] = wifiRed() ? WiFi.RSSI() : 0;
  Proximo p;
  if (horaFijada && proximo(p)) { JsonObject o = d["proximo"].to<JsonObject>(); o["hora"] = p.hora; o["etiqueta"] = p.etiqueta; o["dia"] = p.dia; o["dow"] = p.dow; o["enSeg"] = p.enSeg; }
  else d["proximo"] = nullptr;
  if (upd.activo) { JsonObject o = d["update"].to<JsonObject>(); o["fase"] = upd.fase; o["pct"] = upd.pct; } else d["update"] = nullptr;
}
void apiEstado() { JsonDocument d; armarEstado(d.to<JsonObject>()); enviarJson(200, d); }

void llenarHorarios(JsonArray a) {
  for (int i = 0; i < nHor; i++) {
    JsonObject o = a.add<JsonObject>(); o["id"] = horarios[i].id; o["hora"] = horarios[i].hora; o["etiqueta"] = horarios[i].etiqueta; o["activo"] = horarios[i].activo;
    JsonArray ds = o["dias"].to<JsonArray>(); for (int k = 0; k < 7; k++) if (horarios[i].dias & (1 << k)) ds.add(k + 1);
  }
}
void apiHorariosGet() { JsonDocument d; llenarHorarios(d.to<JsonArray>()); enviarJson(200, d); }
void apiHorariosPut() {
  JsonDocument c; if (!leerCuerpo(c) || !c.is<JsonArray>()) return enviarError(400, "Formato inválido");
  JsonArray a = c.as<JsonArray>();
  if ((int)a.size() > MAX_HORARIOS) { char m[40]; snprintf(m, sizeof m, "Máximo %d horarios", MAX_HORARIOS); return enviarError(422, m); }
  static Horario nuevos[MAX_HORARIOS]; int n = 0;
  for (JsonObject o : a) {
    const char* hora = o["hora"] | ""; const char* et = o["etiqueta"] | ""; Horario& h = nuevos[n]; memset(&h, 0, sizeof h);
    if (!horaValida(hora)) { char m[40]; snprintf(m, sizeof m, "Hora inválida: %s", hora); return enviarError(422, m); }
    for (int k : o["dias"].as<JsonArray>()) if (k >= 1 && k <= 7) h.dias |= 1 << (k - 1); else return enviarError(422, "Elegí al menos un día");
    if (!h.dias) return enviarError(422, "Elegí al menos un día");
    if (!utf8len(et) || utf8len(et) > 24 || strlen(et) >= sizeof h.etiqueta) return enviarError(422, "El nombre va de 1 a 24 letras");
    String id = o["id"].is<const char*>() ? String(o["id"].as<const char*>()) : String(o["id"].as<long>());
    if (!id.length() || id == "0") id = String((uint32_t)esp_random(), 36);
    copiar(h.id, sizeof h.id, id.c_str()); copiar(h.hora, sizeof h.hora, hora); copiar(h.etiqueta, sizeof h.etiqueta, et); h.activo = o["activo"] | false; n++;
  }
  memcpy(horarios, nuevos, sizeof(Horario) * n); nHor = n; guardarHorarios(); logf("Horarios guardados (%d)", n); enviarOk();
}

void armarAjustes(JsonObject d) { d["duracionSeg"] = duracionSeg; d["emergenciaSeg"] = emergenciaSeg; d["autoActualizar"] = autoActualizar; d["nombre"] = nombreTimbre; }
void apiAjustesGet() { JsonDocument d; armarAjustes(d.to<JsonObject>()); enviarJson(200, d); }
void apiAjustesPut() {
  JsonDocument c; leerCuerpo(c); int d = c["duracionSeg"] | 0, e = c["emergenciaSeg"] | 0;
  if (!(d >= 1 && d <= 60)) return enviarError(422, "El timbre puede sonar de 1 a 60 segundos");
  if (!(e >= 180 && e <= 2100)) return enviarError(422, "La emergencia va de 3 a 35 minutos");
  duracionSeg = d; emergenciaSeg = e; if (!c["autoActualizar"].isNull()) autoActualizar = c["autoActualizar"] | true; guardarCfg(); logf("Ajustes guardados"); enviarOk();
}

/* ---------- calendario ---------- */
void apiCalendarioGet() {
  int anio = server.arg("anio").toInt(); if (anio < 2000) anio = campos(time(nullptr)).y;
  char pref[6]; snprintf(pref, sizeof pref, "%d-", anio);
  std::vector<String> fechas; bool hayDatos = false;
  BLOQUEAR();
  for (int i = 0; i < nFer; i++) if (!strncmp(fer[i].fecha, pref, 5)) { fechas.push_back(fer[i].fecha); hayDatos = true; }
  for (int i = 0; i < nMan; i++) if (!strncmp(manual[i].fecha, pref, 5)) fechas.push_back(manual[i].fecha);
  std::sort(fechas.begin(), fechas.end()); fechas.erase(std::unique(fechas.begin(), fechas.end()), fechas.end());
  JsonDocument d; d["config"]["nac"] = calNac; d["anio"] = anio; d["hayDatos"] = hayDatos;
  if (ferActualizadoMs) d["actualizado"] = ferActualizadoMs; else d["actualizado"] = nullptr;
  if (ferError.length()) d["error"] = ferError; else d["error"] = nullptr;
  d["fuente"] = "ArgentinaDatos (datos abiertos, api.argentinadatos.com)";
  JsonArray dias = d["dias"].to<JsonArray>();
  for (const String& f : fechas) {
    DiaInfo r; JsonObject o = dias.add<JsonObject>(); o["fecha"] = f;
    if (infoDia(f.c_str(), r)) {
      o["motivo"] = r.motivo; o["origen"] = r.manual ? "manual" : "nac";
      if (!r.manual) o["tipo"] = r.tipo;
      if (r.manual) o["modo"] = r.modo == 1 ? "silencio" : "suena"; else o["modo"] = nullptr;
      o["silencio"] = r.silencio; o["auto"] = r.autoFlag;
    } else {                                                       // feriado nacional que está apagado en la configuración
      char mot[100] = ""; for (int i = 0; i < nFer; i++) if (f == fer[i].fecha) { if (mot[0]) strlcat(mot, " · ", sizeof mot); strlcat(mot, fer[i].nombre, sizeof mot); }
      o["motivo"] = mot; o["origen"] = "nac"; o["modo"] = nullptr; o["silencio"] = false; o["auto"] = true; o["apagado"] = true;
    }
  }
  JsonArray man = d["manual"].to<JsonArray>();
  std::vector<int> idx; for (int i = 0; i < nMan; i++) idx.push_back(i);
  std::sort(idx.begin(), idx.end(), [](int a, int b) { return strcmp(manual[a].fecha, manual[b].fecha) < 0; });
  for (int i : idx) { JsonObject o = man.add<JsonObject>(); o["fecha"] = manual[i].fecha; o["modo"] = manual[i].modo == 1 ? "silencio" : "suena"; o["motivo"] = manual[i].motivo; }
  SOLTAR();
  enviarJson(200, d);
}
bool rangoFechas(JsonDocument& c, int64_t& d0, int64_t& n) {
  const char* a = c["desde"] | ""; const char* b = c["hasta"] | "";
  if (!fechaValida(a) || !fechaValida(b)) return false;
  d0 = diasDe(a); int64_t d1 = diasDe(b); if (d1 < d0) return false; n = d1 - d0 + 1; return true;
}
void apiCalendario(HTTPMethod m, const String& ruta) {
  JsonDocument c; if (m != HTTP_GET) leerCuerpo(c);
  char f[11];
  if (ruta == "/calendario" && m == HTTP_GET) return apiCalendarioGet();
  if (ruta == "/calendario" && m == HTTP_PUT) { calNac = c["nac"] | false; guardarCfg(); logf(calNac ? "Feriados nacionales: activados" : "Feriados nacionales: desactivados"); return enviarOk(); }
  if (ruta == "/calendario/actualizar") {
    if (!wifiRed()) { JsonDocument d; d["ok"] = false; d["error"] = "Sin internet: el timbre no puede consultar los feriados"; return enviarJson(502, d); }
    if (!horaFijada) { JsonDocument d; d["ok"] = false; d["error"] = "Falta la hora: poné la hora desde Ajustes"; return enviarJson(502, d); }
    String err; int cod = hacerTrabajo(J_FERIADOS, err, 45000);
    JsonDocument d; d["ok"] = cod == 200; if (cod != 200) d["error"] = err; return enviarJson(cod == 200 ? 200 : 502, d);
  }
  if (ruta == "/calendario/dia") {
    const char* fecha = c["fecha"] | ""; String modo = c["modo"] | "";
    if (!fechaValida(fecha)) return enviarError(422, "Fecha inválida");
    if (modo == "auto") quitarManual(fecha);
    else if (modo == "silencio" || modo == "suena") { char mot[41]; copiar(mot, sizeof mot, c["motivo"] | ""); ponerManual(fecha, modo == "silencio" ? 1 : 2, mot); }
    else return enviarError(422, "Modo inválido");
    guardarManual(); logf("Calendario: %s -> %s", fecha, modo.c_str()); return enviarOk();
  }
  if (ruta == "/calendario/rango") {
    int64_t d0, n; String motivo = String(c["motivo"] | ""); motivo.trim(); { char mot[41]; copiar(mot, sizeof mot, motivo.c_str()); motivo = mot; }
    if (!rangoFechas(c, d0, n)) return enviarError(422, "Revisá las fechas");
    if (n > 120) return enviarError(422, "Máximo 120 días seguidos");
    if (!motivo.length()) return enviarError(422, "Poné un nombre (por ejemplo, Vacaciones de invierno)");
    if (nMan + n > MAX_MANUAL) return enviarError(422, "Hay demasiados días cargados: borrá algunos");
    for (int64_t i = 0; i < n; i++) { fechaDeDias(d0 + i, f); ponerManual(f, 1, motivo.c_str()); }
    guardarManual(); logf("Calendario: %s (%d días)", motivo.c_str(), (int)n);
    JsonDocument d; d["ok"] = true; d["dias"] = (int)n; return enviarJson(200, d);
  }
  if (ruta == "/calendario/borrar") {
    int64_t d0, n; if (!rangoFechas(c, d0, n)) return enviarError(422, "Revisá las fechas");
    for (int64_t i = 0; i < n && i < 400; i++) { fechaDeDias(d0 + i, f); quitarManual(f); }
    guardarManual(); logf("Calendario: borré %d días", (int)n); return enviarOk();
  }
  enviarError(404, "No existe");
}

/* ---------- acciones ---------- */
void apiAccion(HTTPMethod m, const String& ruta) {
  JsonDocument c; leerCuerpo(c); String acc = c["accion"] | ""; const char* err = "";
  if (ruta == "/manual") {
    if (acc == "stop") { manualSoltar(); return enviarOk(); }
    if (acc == "mantener") { if (toque.tipo == T_MANUAL) { toque.conVence = true; toque.vence = millis() + 3000; } return enviarOk(); }
    if (manualBajar(true, &err)) return enviarOk();
    return enviarError(409, err);
  }
  if (ruta == "/emergencia") {
    if (acc == "bajar") { emergenciaBajar(); return enviarOk(); }               // empieza la cuenta de 3 s con 3 pulsos
    if (acc == "soltar") { emergenciaCancelar(); return enviarOk(); }           // lo soltó antes de los 3 s
    if (emergencia(acc != "stop", &err)) return enviarOk();
    return enviarError(409, err);
  }
  if (ruta == "/parar") { parar(); emergenciaCancelar(); logf("Detenido desde la página"); return enviarOk(); }
  if (ruta == "/feriado") {
    if (!horaFijada) return enviarError(422, "Falta la hora: poné la hora desde Ajustes");
    bool no = c["activo"] | false; fijarFeriadoHoy(no);                    // activo = hoy no suena; si coincide con el calendario, se saca la anulación
    logf(no ? "Hoy no suena (desde la página)" : suenaHoy ? "Hoy suena igual: se anuló el feriado (desde la página)" : "Hoy suena normal (desde la página)"); return enviarOk();
  }
  if (ruta == "/tocar") {                                                      // lo usa el panel remoto: suena N segundos como un timbre
    if (!c["seg"].isNull() && !c["seg"].is<int>()) return enviarError(422, "Puede sonar de 1 a 60 segundos");
    int n = c["seg"] | (int)duracionSeg; if (n < 1 || n > 60) return enviarError(422, "Puede sonar de 1 a 60 segundos");
    if (toque.tipo != T_NADA) return enviarError(409, "Ya está sonando");
    bool conTimbre = c["timbre"] | false;                                       // por defecto es una prueba: suena solo el buzzer interno
    iniciar(conTimbre ? T_TIMBRE : T_BUZZER, "Remoto", n * 1000UL); logf("%s %d s (orden remota)", conTimbre ? "Suena el timbre" : "Suena el buzzer", n); return enviarOk();
  }
  if (ruta == "/reiniciar") { reiniciarEn = millis() + 1500; logf("Reinicio pedido por orden remota"); return enviarOk(); }
  if (ruta == "/hora") {
    double ms = c["ahoraMs"] | 0.0; if (!(ms >= 1.7e12 && ms <= 4.1e12)) return enviarError(422, "Hora inválida");          // de 2023 a 2099
    fijarHora((time_t)(ms / 1000), true); logf("Hora puesta a mano desde el celular"); return enviarOk();
  }
  if (ruta == "/wifi") {
    String s = c["ssid"] | ""; String k = c["clave"] | ""; if (!s.length()) return enviarError(422, "Falta el nombre de la red");
    wifiSsid = s; wifiClave = k; prefs.putString("ssid", s); prefs.putString("clave", k); logf("Wi-Fi nueva guardada: %s", s.c_str());
    enviarOk(); delay(200); WiFi.disconnect(false); WiFi.begin(s.c_str(), k.c_str()); intentandoSta = true; wifiT0 = millis(); return;
  }
  enviarError(404, "No existe");
}

/* ---------- buscar redes Wi-Fi ---------- */
// La búsqueda corre en segundo plano (el aparato no se traba) y la página pregunta por el resultado. Mientras busca, la radio sale
// un instante de su canal, así que la página puede perder la conexión por 2 o 3 segundos y vuelve a preguntar.
void apiWifiBuscar() {
  enviarOk(); server.client().flush(); delay(150);               // primero contesta; recién después la radio sale a buscar
  if (WiFi.scanComplete() != WIFI_SCAN_RUNNING) {
    WiFi.scanDelete();
    if (WiFi.scanNetworks(true, false) == WIFI_SCAN_FAILED) { WiFi.disconnect(false); intentandoSta = false; WiFi.scanNetworks(true, false); }   // no se puede buscar mientras intenta conectarse
  }
}
void apiWifiRedes() {
  JsonDocument d; int n = WiFi.scanComplete();
  d["buscando"] = n == WIFI_SCAN_RUNNING;
  JsonArray a = d["redes"].to<JsonArray>();
  if (n > 0) {
    bool usado[40] = {false}; if (n > 40) n = 40;
    for (int k = 0; k < 20; k++) {                       // de la más fuerte a la más débil, sin repetir nombres ni redes ocultas
      int mejor = -1;
      for (int i = 0; i < n; i++) if (!usado[i] && WiFi.SSID(i).length() && (mejor < 0 || WiFi.RSSI(i) > WiFi.RSSI(mejor))) mejor = i;
      if (mejor < 0) break;
      String ssid = WiFi.SSID(mejor);
      for (int i = 0; i < n; i++) if (WiFi.SSID(i) == ssid) usado[i] = true;
      JsonObject o = a.add<JsonObject>(); o["ssid"] = ssid; o["rssi"] = WiFi.RSSI(mejor); o["segura"] = WiFi.encryptionType(mejor) != WIFI_AUTH_OPEN;
    }
  }
  enviarJson(200, d);
}

/* ---------- actualizaciones ---------- */
void apiActualizacion(const String& ruta) {
  if (!wifiRed()) return enviarError(502, "Sin internet: el timbre no puede consultar GitHub");
  if (ruta == "/actualizacion/buscar") {
    versionPedida = ""; urlBin = ""; String err; int cod = hacerTrabajo(J_BUSCAR, err, 20000);
    if (cod != 200) return enviarError(cod == 404 ? 404 : 502, err.c_str());
    JsonDocument d; d["actual"] = VERSION; d["ultima"] = versionNueva; d["hayNueva"] = cmpVersion(VERSION, versionNueva) < 0; return enviarJson(200, d);
  }
  if (jobPedido != J_NADA) return enviarError(409, "El timbre está ocupado, probá en un momento");
  JsonDocument c; leerCuerpo(c); String ver = c["version"] | "";            // opcional: una versión puntual (también sirve para volver a una anterior)
  if (ver.startsWith("v")) ver = ver.substring(1);
  if (ver.length()) {
    bool bien = ver.length() <= 24 && isdigit((unsigned char)ver[0]); for (size_t i = 0; i < ver.length(); i++) if (!isalnum((unsigned char)ver[i]) && ver[i] != '.' && ver[i] != '-') bien = false;
    if (!bien) return enviarError(422, "Versión inválida");
  }
  versionPedida = ver; urlBin = "";
  parar(); jobListo = false; jobPedido = J_INSTALAR; logf("Actualización desde GitHub"); enviarOk();
}
bool binInvalido = false; uint32_t binBytes = 0;
bool subidaAutorizada = false;
void subirBinFin() {
  GuardiaE g;
  if (!subidaAutorizada) { subidaAutorizada = false; binInvalido = false; upd.activo = false; return enviarError(401, "Falta el PIN"); }
  if (binInvalido) { binInvalido = false; upd.activo = false; return enviarError(422, "Ese archivo no es un firmware del timbre"); }
  if (Update.hasError() || !upd.activo) { upd.activo = false; return enviarError(500, "No se pudo instalar el archivo"); }
  enviarOk(); copiar(upd.fase, sizeof upd.fase, "reiniciando"); upd.pct = 100; seg.putString("otaVer", "archivo"); anotarParticion(); reiniciarEn = millis() + 1500; logf("Actualización por archivo lista: reiniciando");
}
void subirBinTrozo() {
  HTTPUpload& u = server.upload();
  if (u.status == UPLOAD_FILE_START) {
    subidaAutorizada = autorizado(); binInvalido = !subidaAutorizada; binBytes = 0;
    if (!subidaAutorizada) { logf("Subida de archivo rechazada: falta el PIN"); return; }
    { GuardiaE g; parar(); upd.activo = true; upd.pct = 0; upd.desde = millis(); copiar(upd.fase, sizeof upd.fase, "subiendo"); }
    logf("Subiendo %s", u.filename.c_str());
    if (!u.filename.endsWith(".bin") || !Update.begin(UPDATE_SIZE_UNKNOWN)) { binInvalido = true; Update.abort(); }
  } else if (u.status == UPLOAD_FILE_WRITE && !binInvalido) {
    if (binBytes == 0 && u.buf[0] != 0xE9) { binInvalido = true; Update.abort(); return; }          // todo firmware de ESP32 empieza con 0xE9
    if (Update.write(u.buf, u.currentSize) != u.currentSize) { binInvalido = true; Update.abort(); return; }
    binBytes += u.currentSize; int total = server.clientContentLength(); upd.pct = total > 0 ? min(95, (int)((uint64_t)binBytes * 100 / total)) : 50;
    static uint32_t ultimo = 0; if (millis() - ultimo > 250) { ultimo = millis(); GuardiaE g; pantallaDibujar(); }
  } else if (u.status == UPLOAD_FILE_END && !binInvalido) {
    { GuardiaE g; copiar(upd.fase, sizeof upd.fase, "instalando"); upd.pct = 96; pantallaDibujar(); }
    if (!Update.end(true)) binInvalido = true;
  } else if (u.status == UPLOAD_FILE_ABORTED) { Update.abort(); GuardiaE g; upd.activo = false; }
}

/* ---------- errores y eventos (la ventana "Diagnóstico" de la página) ---------- */
void apiEventos() {
  JsonDocument d; JsonArray a = d["eventos"].to<JsonArray>();
  BLOQUEAR();
  for (int i = nReg - 1; i >= 0; i--) {                                  // del más nuevo al más viejo
    JsonObject o = a.add<JsonObject>(); if (registro[i].ms) o["ms"] = registro[i].ms; else o["ms"] = nullptr;
    o["haceSeg"] = (int64_t)(millis() / 1000) - registro[i].seg; o["n"] = registro[i].n; o["t"] = registro[i].t;
  }
  SOLTAR(); enviarJson(200, d);
}

/* ---------- nombre y conexión remota ---------- */
void apiNombre(HTTPMethod m) {
  if (m == HTTP_PUT) {
    JsonDocument c; leerCuerpo(c); String n = c["nombre"] | ""; n.trim();
    if (utf8len(n.c_str()) > 24 || n.length() >= sizeof nombreTimbre) return enviarError(422, "El nombre va hasta 24 letras");
    copiar(nombreTimbre, sizeof nombreTimbre, n.c_str()); guardarCfg(); remotoYa = true; logf("Nombre del timbre: %s", nombreTimbre); return enviarOk();
  }
  JsonDocument d; d["nombre"] = nombreTimbre; enviarJson(200, d);
}
void idTimbre(char* out) { snprintf(out, 12, "kt%06X", (unsigned)((ESP.getEfuseMac() >> 24) & 0xFFFFFF)); }
void apiRemoto(HTTPMethod m) {
  if (m == HTTP_PUT) {
    JsonDocument c; leerCuerpo(c);
    if (!c["url"].isNull()) { String u = c["url"] | ""; u.trim(); if (u.length() && (!u.startsWith("https://") || u.length() > 300)) return enviarError(422, "La dirección tiene que empezar con https://"); remotoUrl = u; prefs.putString("rUrl", u); }
    if (!c["clave"].isNull()) { String k = c["clave"] | ""; k.trim(); if (k.length() > 80) return enviarError(422, "La clave es muy larga"); if (k.length()) { remotoClave = k; prefs.putString("rKey", k); } }
    if (!c["activo"].isNull()) { remotoOn = c["activo"] | false; prefs.putBool("rOn", remotoOn); }
    if (remotoOn && !remotoUrl.length()) { remotoOn = false; prefs.putBool("rOn", false); return enviarError(422, "Falta la dirección del panel"); }
    if (remotoOn && !remotoClave.length()) { remotoOn = false; prefs.putBool("rOn", false); return enviarError(422, "Falta la clave de los timbres"); }
    remotoYa = remotoOn; logf(remotoOn ? "Conexión remota encendida" : "Conexión remota apagada"); return enviarOk();
  }
  char id[12]; idTimbre(id); JsonDocument d; d["url"] = remotoUrl; d["activo"] = remotoOn; d["claveCargada"] = remotoClave.length() > 0; d["id"] = id; enviarJson(200, d);
}

/* ---------- reporte para el panel remoto ---------- */
// Foto del calendario para el panel: feriados nacionales del año y días cargados a mano, ya juntados en tramos (ver docs/calendario.js).
void calendarioFoto(JsonObject o) {
  int anio = campos(time(nullptr)).y; char pref[6]; snprintf(pref, sizeof pref, "%d-", anio);
  BLOQUEAR();
  o["nac"] = calNac; o["anio"] = anio;
  if (ferActualizadoMs) o["actualizado"] = ferActualizadoMs; else o["actualizado"] = nullptr;
  if (ferError.length()) o["error"] = ferError; else o["error"] = nullptr;
  JsonArray dias = o["dias"].to<JsonArray>(); const char* ult = "";
  std::vector<int> fi; for (int i = 0; i < nFer; i++) if (!strncmp(fer[i].fecha, pref, 5)) fi.push_back(i);
  std::sort(fi.begin(), fi.end(), [](int a, int b) { return strcmp(fer[a].fecha, fer[b].fecha) < 0; });
  for (int i : fi) {
    if (!strcmp(ult, fer[i].fecha)) continue; ult = fer[i].fecha; if (dias.size() >= 40) break;             // dos feriados el mismo día: uno solo, con los nombres juntos
    DiaInfo r; JsonObject x = dias.add<JsonObject>(); x["fecha"] = fer[i].fecha;
    if (infoDia(fer[i].fecha, r)) { x["motivo"] = r.motivo; x["silencio"] = r.silencio; }
    else { char mot[100] = ""; for (int k = 0; k < nFer; k++) if (!strcmp(fer[k].fecha, fer[i].fecha)) { if (mot[0]) strlcat(mot, " · ", sizeof mot); strlcat(mot, fer[k].nombre, sizeof mot); } x["motivo"] = mot; x["silencio"] = false; x["apagado"] = true; }
  }
  JsonArray man = o["manual"].to<JsonArray>();
  std::vector<int> idx; for (int i = 0; i < nMan; i++) idx.push_back(i);
  std::sort(idx.begin(), idx.end(), [](int a, int b) { return strcmp(manual[a].fecha, manual[b].fecha) < 0; });
  JsonObject cur; int64_t fin = 0; int modoCur = 0; char motCur[49] = "";
  for (int i : idx) {
    int64_t d = diasDe(manual[i].fecha);
    if (cur && d == fin + 1 && manual[i].modo == modoCur && !strcmp(manual[i].motivo, motCur)) { cur["hasta"] = manual[i].fecha; fin = d; continue; }
    if (man.size() >= 80) break;                                              // tope para que el reporte no crezca sin límite
    cur = man.add<JsonObject>(); cur["desde"] = manual[i].fecha; cur["hasta"] = manual[i].fecha; cur["modo"] = manual[i].modo == 1 ? "silencio" : "suena"; cur["motivo"] = manual[i].motivo;
    fin = d; modoCur = manual[i].modo; copiar(motCur, sizeof motCur, manual[i].motivo);
  }
  SOLTAR();
}
int eventosEnviados = 0, resultadosEnviados = 0;                         // cuántos van en el reporte armado (se borran si el panel confirma)
void armarInforme(JsonDocument& d, bool completo) {
  char id[12]; idTimbre(id);
  d["k"] = remotoClave; d["id"] = id; d["v"] = VERSION; d["pin"] = pinActual; d["completo"] = completo; d["nombre"] = nombreTimbre;
  if (completo) {
    armarEstado(d["estado"].to<JsonObject>()); llenarHorarios(d["horarios"].to<JsonArray>()); armarAjustes(d["ajustes"].to<JsonObject>()); calendarioFoto(d["calendario"].to<JsonObject>());
  }
  BLOQUEAR();
  JsonArray ev = d["eventos"].to<JsonArray>(); eventosEnviados = nEv;
  for (int i = 0; i < nEv; i++) { JsonObject o = ev.add<JsonObject>(); o["n"] = eventos[i].n; o["t"] = eventos[i].t; }
  JsonArray re = d["resultados"].to<JsonArray>(); resultadosEnviados = (int)resultados.size();
  for (const String& r : resultados) { JsonDocument x; if (!deserializeJson(x, r)) re.add(x.as<JsonVariant>()); }
  SOLTAR();
}
// el panel recibió el reporte: lo que iba adentro ya no hace falta repetirlo
void informeEntregado() {
  BLOQUEAR();
  if (eventosEnviados > 0 && eventosEnviados <= nEv) { memmove(eventos, eventos + eventosEnviados, sizeof(Evento) * (nEv - eventosEnviados)); nEv -= eventosEnviados; }
  if (resultadosEnviados > 0 && resultadosEnviados <= (int)resultados.size()) {
    resultados.erase(resultados.begin(), resultados.begin() + resultadosEnviados);
    String j = "["; for (size_t i = 0; i < resultados.size(); i++) { if (i) j += ","; j += resultados[i]; } j += "]"; prefs.putString("res", j);
  }
  eventosEnviados = resultadosEnviados = 0; SOLTAR();
}

/* ---------- PIN ---------- */
// Se usa un encabezado propio (X-Token): una página de otro sitio no puede agregarlo sin permiso del servidor, así que no puede mandar órdenes.
bool autorizado() { return igualConstante(server.header("X-Token"), tokenValido()); }
void apiInfo() { JsonDocument d; d["version"] = VERSION; d["bloqueadoSeg"] = bloqueoSeg(); enviarJson(200, d); }
void apiLogin() {
  JsonDocument c; leerCuerpo(c);
  if (uint32_t w = bloqueoSeg()) { JsonDocument d; d["error"] = "Demasiados intentos"; d["esperaSeg"] = w; return enviarJson(429, d); }
  String pin = c["pin"] | "";
  if (!pinValido(pin)) return enviarError(422, "El PIN son 4 números");
  delay(250);                                                          // frena a quien prueba PIN a mano
  if (igualConstante(pin, pinActual)) { pinFallos = 0; pinBloqueoHasta = 0; JsonDocument d; d["ok"] = true; d["token"] = tokenValido(); logf("Ingreso con PIN"); return enviarJson(200, d); }
  if (pinFallos < 250) pinFallos++;
  if (pinFallos >= 5) { uint32_t seg_ = 30; for (int i = 5; i < pinFallos && seg_ < 900; i++) seg_ *= 2; if (seg_ > 900) seg_ = 900; pinBloqueoHasta = millis() + seg_ * 1000UL; if (!pinBloqueoHasta) pinBloqueoHasta = 1; }
  logf("PIN incorrecto (%d seguidos)", pinFallos);
  JsonDocument d; d["error"] = "PIN incorrecto"; d["restantes"] = pinFallos >= 5 ? 0 : 5 - pinFallos; enviarJson(401, d);
}
void apiPin() {
  JsonDocument c; leerCuerpo(c); String actual = c["actual"] | "", nuevo = c["nuevo"] | "";
  if (!pinValido(nuevo) || !pinValido(actual)) return enviarError(422, "El PIN son 4 números");
  if (!igualConstante(actual, pinActual)) return enviarError(401, "El PIN actual no es correcto");
  pinActual = nuevo; secreto = aleatorioHex(32); seg.putString("pin", pinActual); seg.putString("sec", secreto);          // las llaves anteriores dejan de servir
  JsonDocument d; d["ok"] = true; d["token"] = tokenValido(); logf("PIN cambiado"); enviarJson(200, d);
}

/* ---------- despacho ---------- */
void apiDespachar(HTTPMethod m, const String& ruta) {
  if (ruta == "/info" && m == HTTP_GET) return apiInfo();
  if (ruta == "/login" && m == HTTP_POST) return apiLogin();
  if (!autorizado()) return enviarError(401, "Falta el PIN");
  if (ruta == "/pin" && m == HTTP_POST) return apiPin();
  if (ruta == "/estado" && m == HTTP_GET) return apiEstado();
  if (ruta == "/horarios" && m == HTTP_GET) return apiHorariosGet();
  if (ruta == "/horarios" && m == HTTP_PUT) return apiHorariosPut();
  if (ruta == "/ajustes" && m == HTTP_GET) return apiAjustesGet();
  if (ruta == "/ajustes" && m == HTTP_PUT) return apiAjustesPut();
  if (ruta == "/eventos" && m == HTTP_GET) return apiEventos();
  if (ruta == "/nombre" && (m == HTTP_GET || m == HTTP_PUT)) return apiNombre(m);
  if (ruta == "/remoto" && (m == HTTP_GET || m == HTTP_PUT)) return apiRemoto(m);
  if (ruta.startsWith("/calendario")) return apiCalendario(m, ruta);
  if (ruta == "/wifi/buscar" && m == HTTP_POST) return apiWifiBuscar();
  if (ruta == "/wifi/redes" && m == HTTP_GET) return apiWifiRedes();
  if (m == HTTP_POST && (ruta == "/manual" || ruta == "/emergencia" || ruta == "/parar" || ruta == "/feriado" || ruta == "/hora" || ruta == "/wifi" || ruta == "/tocar" || ruta == "/reiniciar")) return apiAccion(m, ruta);
  if (m == HTTP_POST && (ruta == "/actualizacion/buscar" || ruta == "/actualizacion/instalar")) return apiActualizacion(ruta);
  enviarError(404, "No existe");
}
void manejarNoEncontrado() {
  String uri = server.uri(); HTTPMethod m = server.method();
  if (uri.startsWith("/api/")) { GuardiaE g; return apiDespachar(m, uri.substring(4)); }
  // los celulares y la PC prueban si la Wi-Fi tiene internet pidiendo estas direcciones; si contestan lo que esperan, no cambian a los datos móviles
  if (uri == "/generate_204" || uri == "/gen_204") return server.send(204);
  if (uri == "/hotspot-detect.html" || uri == "/library/test/success.html") return server.send(200, "text/html", "<HTML><HEAD><TITLE>Success</TITLE></HEAD><BODY>Success</BODY></HTML>");
  if (uri == "/connecttest.txt") return server.send(200, "text/plain", "Microsoft Connect Test");
  if (uri == "/ncsi.txt") return server.send(200, "text/plain", "Microsoft NCSI");
  if (uri == "/canonical.html" || uri == "/success.txt") return server.send(200, "text/plain", "success\n");
  if (m == HTTP_GET || m == HTTP_HEAD) {
    if (uri == "/") uri = "/index.html";
    for (size_t i = 0; i < N_ARCHIVOS_WEB; i++) if (uri == ARCHIVOS_WEB[i].ruta) {
      server.sendHeader("Content-Encoding", "gzip");
      server.sendHeader("Cache-Control", uri.startsWith("/fonts/") ? "max-age=86400" : "no-cache");
      return server.send_P(200, ARCHIVOS_WEB[i].mime, (PGM_P)ARCHIVOS_WEB[i].datos, ARCHIVOS_WEB[i].largo);
    }
  }
  server.send(404, "text/plain", "No existe");
}
void apiIniciar() {
  static const char* cabeceras[] = {"X-Token"}; server.collectHeaders(cabeceras, 1);
  server.on("/api/actualizacion/archivo", HTTP_POST, subirBinFin, subirBinTrozo);
  server.onNotFound(manejarNoEncontrado);
  server.begin();
}
