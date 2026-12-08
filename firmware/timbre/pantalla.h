// Pantalla OLED de 1,3" (SH1106, 128x64, I2C 0x3C). Mismas pantallas y prioridades que simulador/oled.js.
// La placa va montada girada 180° (pines abajo): U8G2_R2 da vuelta la imagen.
// Usa las letras que trae U8g2, las mismas que dibuja el simulador (simulador/oled.js es un calco de este archivo).
#pragma once

U8G2_SH1106_128X64_NONAME_F_HW_I2C u8g2(U8G2_R2, U8X8_PIN_NONE);
bool pantallaOk = false;
uint32_t pantallaT = 0;
const char* DIAS_CORTO[] = { "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom" };

// la fuente más grande de la lista que entra en `maxW` puntos; deja la fuente puesta y devuelve el ancho
int ajustarFuente(const char* s, int maxW, const uint8_t* const* fuentes, int n) {
  for (int i = 0; i < n; i++) { u8g2.setFont(fuentes[i]); int w = u8g2.getUTF8Width(s); if (w <= maxW || i == n - 1) return w; }
  return 0;
}
const uint8_t* const F_TIT[] = { u8g2_font_helvB24_tf, u8g2_font_helvB18_tf, u8g2_font_helvB14_tf, u8g2_font_helvB12_tf, u8g2_font_helvB10_tf, u8g2_font_helvB08_tf };
const uint8_t* const F_TXT[] = { u8g2_font_helvB10_tf, u8g2_font_helvB08_tf, u8g2_font_6x12_tf, u8g2_font_5x8_tf };
const uint8_t* const F_CH[]  = { u8g2_font_6x12_tf, u8g2_font_5x8_tf };

// texto centrado en x=64 con la base en `y`; si no entra, se recorta
void centrado(const char* s, int y, const uint8_t* const* f, int n, int maxW = 124) {
  char b[64]; copiar(b, sizeof b, s);
  int w = ajustarFuente(b, maxW, f, n);
  while (w > maxW && strlen(b) > 1) { size_t l = strlen(b) - 1; while (l > 0 && ((uint8_t)b[l] & 0xC0) == 0x80) l--; b[l] = 0; w = u8g2.getUTF8Width(b); }
  u8g2.drawUTF8(64 - w / 2, y, b);
}
void izquierda(const char* s, int x, int y, int maxW, const uint8_t* const* f, int n) {
  char b[64]; copiar(b, sizeof b, s);
  int w = ajustarFuente(b, maxW, f, n);
  while (w > maxW && strlen(b) > 1) { size_t l = strlen(b) - 1; while (l > 0 && ((uint8_t)b[l] & 0xC0) == 0x80) l--; b[l] = 0; w = u8g2.getUTF8Width(b); }
  u8g2.drawUTF8(x, y, b);
}

// Cartel: si el texto entra en la pantalla queda centrado; si no, se desplaza de derecha a izquierda (con una pausa al empezar para
// poder leer el principio) y vuelve a pasar. Las letras que salen por la izquierda las recorta la propia pantalla.
void cartel(const char* s, int y) {
  u8g2.setFont(u8g2_font_helvB10_tf); int w = u8g2.getUTF8Width(s);
  if (w <= 124) { u8g2.drawUTF8(64 - w / 2, y, s); return; }
  const int vel = 30, pausa = 1500;                                   // puntos por segundo y pausa inicial (ms)
  char c[144]; snprintf(c, sizeof c, "%s - ", s);                       // entre vuelta y vuelta va " - ": "08:10 - Entrada - 08:10 - Entrada - ..."
  int d = u8g2.getUTF8Width(c); uint32_t ciclo = pausa + (uint32_t)d * 1000 / vel, f = millis() % ciclo;
  int x = 2; if (f >= pausa) x = 2 - (int)((f - pausa) * vel / 1000);
  u8g2.drawUTF8(x, y, c); u8g2.drawUTF8(x + d, y, c);                  // cada vuelta lleva su " - " al final, así queda un guion entre el final y el comienzo
}

/* íconos simples y gruesos */
// el mismo dibujo que el ícono de Wi-Fi de la página (3 arcos y un punto), de 15 × 13 puntos; el de 2 arcos es para cuando está en su red propia
static const uint8_t WIFI3[] PROGMEM = { 0x00, 0x00, 0xE0, 0x03, 0xFC, 0x1F, 0x0E, 0x38, 0x03, 0x60, 0xF0, 0x07, 0x78, 0x0F, 0x08, 0x08, 0x80, 0x00, 0xE0, 0x03, 0x00, 0x00, 0xC0, 0x01, 0x80, 0x00 };
static const uint8_t WIFI2[] PROGMEM = { 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xF0, 0x07, 0x78, 0x0F, 0x08, 0x08, 0x80, 0x00, 0xE0, 0x03, 0x00, 0x00, 0xC0, 0x01, 0x80, 0x00 };
void iconoWifi(int x, int y, int arcos) { u8g2.drawXBM(x, y, 15, 13, arcos >= 3 ? WIFI3 : WIFI2); }
void iconoReloj(int x, int y, int r) { u8g2.drawCircle(x + r, y + r, r); u8g2.drawLine(x + r, y + r, x + r, y + 2); u8g2.drawLine(x + r, y + r, x + r + 3, y + r + 2); }
void iconoCampana(int x, int y, int s) {            // s: alto aproximado
  int cx = x + s / 2, r = s / 2 - 3;
  u8g2.drawDisc(cx, y + r + 1, r, U8G2_DRAW_UPPER_LEFT | U8G2_DRAW_UPPER_RIGHT);
  u8g2.drawBox(cx - r, y + r + 1, 2 * r + 1, s / 3);
  u8g2.drawBox(cx - r - 3, y + r + 1 + s / 3, 2 * r + 7, 3);
  u8g2.drawDisc(cx, y + s - 1, 2);
}
/* pantallas */
void pCuenta(uint32_t ms) {                         // mantiene apretada la emergencia: 3 casillas, una por segundo
  centrado("EMERGENCIA", 18, F_TIT, 6);
  float p = min(1.0f, ms / 3000.0f);
  for (int i = 0; i < 3; i++) {
    int x = 2 + i * 42; float lleno = max(0.0f, min(1.0f, p * 3 - i));
    u8g2.drawFrame(x, 28, 40, 18); u8g2.drawBox(x + 3, 31, (int)(34 * lleno), 12);
  }
  centrado("Mantené apretado", 62, F_TXT, 4);
}
void pEmergencia() {                                // sonando: parpadea en negativo
  bool inv = (millis() / 450) % 2 == 0;
  if (inv) u8g2.drawBox(0, 0, 128, 64);
  u8g2.setDrawColor(inv ? 0 : 1);
  centrado("EMERGENCIA", 14, F_TIT + 2, 4, 122);                                            // aviso arriba
  char n[6]; snprintf(n, sizeof n, "%d", (int)max((int32_t)0, ((int32_t)(toque.fin - millis()) + 999) / 1000));   // segundos que faltan
  u8g2.setFont(u8g2_font_logisoso32_tn); int wd = u8g2.getStrWidth(n);
  u8g2.setFont(u8g2_font_helvB14_tf); int ws = u8g2.getUTF8Width(" s"), x0 = 64 - (wd + ws) / 2;
  u8g2.setFont(u8g2_font_logisoso32_tn); u8g2.drawStr(x0, 50, n);
  u8g2.setFont(u8g2_font_helvB14_tf); u8g2.drawUTF8(x0 + wd, 50, " s");
  centrado("Tocá para parar", 62, F_TXT + 1, 3, 122);
  u8g2.setDrawColor(1);
}
void pManual() {
  u8g2.drawBox(0, 0, 128, 64); u8g2.setDrawColor(0);
  centrado("MANUAL", 36, F_TIT, 6, 122); centrado("Soltá para parar", 59, F_TXT, 4, 122);
  u8g2.setDrawColor(1);
}
void pSonando() {
  iconoCampana(3, 10, 38);
  izquierda(toque.etiqueta, 46, 30, 80, F_TIT + 2, 4);
  u8g2.setFont(u8g2_font_helvB08_tf); u8g2.drawUTF8(46, 47, "Sonando");
  char b[12]; snprintf(b, sizeof b, "%d s", (int)max((int32_t)0, ((int32_t)(toque.fin - millis()) + 999) / 1000)); u8g2.drawUTF8(46, 62, b);
}
void pActualizando() {
  centrado("ACTUALIZANDO", 20, F_TIT, 6);
  u8g2.drawFrame(2, 24, 124, 15); u8g2.drawBox(5, 27, 118 * upd.pct / 100, 9);
  const char* f = !strcmp(upd.fase, "descargando") ? "Descargando" : !strcmp(upd.fase, "subiendo") ? "Subiendo" : !strcmp(upd.fase, "instalando") ? "Instalando" : "Reiniciando";
  centrado(f, 53, F_TXT, 4);
  char b[24]; snprintf(b, sizeof b, "No apagar · %d%%", upd.pct); u8g2.setFont(u8g2_font_5x8_tf); centrado(b, 63, F_CH + 1, 1);
}
// mientras todavía no hay dirección (conectando a la Wi-Fi, o a punto de encender la red propia), el QR no serviría: se avisa
bool hayDireccion() { return ipActual() != "0.0.0.0"; }
void pConectando() {
  u8g2.setFont(u8g2_font_helvB14_tf); centrado("Buscando", 28, F_TIT + 2, 4); centrado("la Wi-Fi...", 50, F_TIT + 2, 4);
}
// el QR se dibuja desde la función que llama el generador al terminar
void dibujarQR(esp_qrcode_handle_t qr) {
  const int q = 1, L = 62, tam = esp_qrcode_get_size(qr), n = tam + 2 * q;                // 62 puntos de lado, 1 módulo de margen claro
  u8g2.drawBox(1, 1, L, L); u8g2.setDrawColor(0);                                          // los módulos miden 2 o 3 puntos (el QR de 21 × 21 casi llena la pantalla)
  for (int y = 0; y < tam; y++) for (int x = 0; x < tam; x++) if (esp_qrcode_get_module(qr, x, y)) {
    int x0 = 1 + ((x + q) * L) / n, x1 = 1 + ((x + q + 1) * L) / n, y0 = 1 + ((y + q) * L) / n, y1 = 1 + ((y + q + 1) * L) / n;
    u8g2.drawBox(x0, y0, x1 - x0, y1 - y0);
  }
  u8g2.setDrawColor(1);
}
// la dirección entera: en una línea si entra; si no, partida después del segundo número
void pQR(bool sinHora = false, bool conPin = false) {
  String ip = ipActual(); String url = "HTTP://" + ip;          // en mayúsculas el QR es más chico (modo alfanumérico) y sus módulos se ven más grandes
  esp_qrcode_config_t cfg = ESP_QRCODE_CONFIG_DEFAULT(); cfg.display_func = dibujarQR; cfg.max_qrcode_version = 2; cfg.qrcode_ecc_level = ESP_QRCODE_ECC_LOW;
  esp_qrcode_generate(&cfg, url.c_str());
  const int x = 68, w = 59; bool red = wifiRed();
  izquierda(!red ? "Conectate a" : sinHora ? "Sin hora" : "Escaneá", x, 14, w, F_TXT + 1, 3);                   // sin hora: el QR sirve para ponerla desde el celular
  izquierda(!red ? "Kyro-Timbre" : sinHora ? "Escaneá" : "para abrir", x, 28, w, F_TXT + 1, 3);
  if (conPin) {                                                    // Feriado mantenido 3 s: además del QR se ve el PIN (hace falta estar frente al aparato)
    izquierda("PIN", x, 42, w, F_CH, 2); u8g2.setFont(u8g2_font_helvB14_tf); u8g2.drawStr(x, 60, pinActual.c_str());
    int32_t r = (int32_t)(pinHasta - millis()); char cu[4]; snprintf(cu, sizeof cu, "%d", r < 0 ? 0 : (int)((r + 500) / 1000));   // cuenta regresiva (10 a 0) en la esquina de abajo a la derecha
    u8g2.setFont(u8g2_font_5x8_tf); u8g2.drawStr(127 - u8g2.getStrWidth(cu), 63, cu); return;
  }
  u8g2.setFont(u8g2_font_6x12_tf);
  if (u8g2.getUTF8Width(ip.c_str()) <= w) { izquierda(red ? ip.c_str() : "y escaneá", x, 44, w, F_CH, 2); izquierda(red ? "timbre.local" : ip.c_str(), x, 59, w, F_CH, 2); }
  else {
    int p1 = ip.indexOf('.'), p2 = ip.indexOf('.', p1 + 1); String a = ip.substring(0, p2 + 1), b = ip.substring(p2 + 1);
    izquierda(a.c_str(), x, 45, w, F_CH, 2); izquierda(b.c_str(), x, 59, w, F_CH, 2);
  }
}
void pHora() {
  time_t ahora = time(nullptr); Campos c = campos(ahora);
  iconoWifi(2, 1, wifiRed() ? 3 : 2);
  if (!wifiRed()) { u8g2.setFont(u8g2_font_5x8_tf); u8g2.drawStr(19, 10, "AP"); }
  iconoReloj(114, 1, 6); if (!rtcPresente) u8g2.drawHLine(113, 14, 14);
  char b[32]; snprintf(b, sizeof b, "%s %d/%d", DIAS_CORTO[c.dow - 1], c.d, c.mo); u8g2.setFont(u8g2_font_helvB10_tf); centrado(b, 12, F_TXT, 2, 90);
  u8g2.setFont(u8g2_font_logisoso32_tn);
  int wd = u8g2.getStrWidth("88"), x0 = (128 - (2 * wd + 14)) / 2; char hh[3], mm[3]; snprintf(hh, 3, "%02d", c.h); snprintf(mm, 3, "%02d", c.mi);
  u8g2.drawStr(x0, 46, hh); u8g2.drawStr(x0 + wd + 14, 46, mm);
  if ((millis() / 500) % 2 == 0) { int cx = x0 + wd + 5; u8g2.drawBox(cx, 25, 4, 4); u8g2.drawBox(cx, 34, 4, 4); }
  // pie: el próximo timbre, o el aviso de feriado en una barra en negativo
  if (silencioAhora()) { u8g2.drawBox(0, 47, 128, 17); u8g2.setDrawColor(0); centrado("HOY NO SUENA", 60, F_TIT + 3, 3, 122); u8g2.setDrawColor(1); }
  else {
    Proximo p; if (proximo(p)) {
      char t[130]; snprintf(t, sizeof t, "%sPróximo %s - %s", suenaHoy ? "Feriado anulado: suena. " : "", p.hora, p.etiqueta);   // "Próximo 08:10 - Entrada", sin el día; si se anuló el feriado, lo avisa
      cartel(t, 62);
    } else { u8g2.setFont(u8g2_font_helvB10_tf); centrado("Sin horarios", 62, F_TXT, 2); }
  }
}

void pantallaIniciar() {
  Wire.beginTransmission(0x3C); pantallaOk = Wire.endTransmission() == 0;
  if (!pantallaOk) { logf("No hay pantalla OLED"); return; }
  u8g2.begin(); u8g2.setBusClock(400000); u8g2.enableUTF8Print();
  u8g2.clearBuffer(); centrado("Kyro Timbre", 36, F_TIT, 6); u8g2.sendBuffer();
}
void pantallaDibujar() {
  if (!pantallaOk) return;
  u8g2.clearBuffer(); u8g2.setDrawColor(1); u8g2.setFontMode(1);
  if (emHold) pCuenta(millis() - emT0);
  else if (toque.tipo == T_EMERG) pEmergencia();
  else if (upd.activo) pActualizando();
  else if (toque.tipo == T_MANUAL) pManual();
  else if (toque.tipo == T_TIMBRE) pSonando();
  else if ((pinFijoOn || qrFijoOn) && hayDireccion()) pQR(false, pinFijoOn);   // Feriado mantenido 3 s: QR y PIN · Manual + Feriado juntos: solo el QR
  else if (!horaFijada) { if (hayDireccion()) pQR(true); else pConectando(); }          // sin hora: se muestra el QR para abrir la página y ponerla
  else if ((millis() / 1000) % 14 >= 9 && hayDireccion()) pQR();          // cada 14 s, 5 s muestra el QR con la dirección
  else pHora();
  u8g2.sendBuffer();
}
void pantallaTick() { if (millis() - pantallaT >= 100) { pantallaT = millis(); pantallaDibujar(); } }
