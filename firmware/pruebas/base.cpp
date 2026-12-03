#include "mocks.h"
uint64_t g_ms = 0; int64_t g_epoch_ms = 0; int g_pin_in[64], g_pin_out[64], g_pin_mode[64];
std::vector<std::string> g_log; SerialT Serial; Ds3231 g_rtc; WireT Wire; std::map<std::string, std::string> g_fs; long g_fs_corte = -1, g_fs_escritos = 0, g_fs_corte_rename = 0;
LittleFST LittleFS; WiFiT WiFi; UpdateT Update_; EspT ESP_;
static uint8_t bcdw(int v) { return (uint8_t)(v + 6 * (v / 10)); }
void Ds3231::fijar(int64_t utc, bool perdio) {
  time_t t = (time_t)utc; struct tm tm; gmtime_s(&tm, &t); memset(reg, 0, sizeof reg);
  reg[0] = bcdw(tm.tm_sec); reg[1] = bcdw(tm.tm_min); reg[2] = bcdw(tm.tm_hour); reg[3] = tm.tm_wday + 1; reg[4] = bcdw(tm.tm_mday); reg[5] = bcdw(tm.tm_mon + 1); reg[6] = bcdw(tm.tm_year % 100);
  reg[0x0F] = perdio ? 0x80 : 0; osf = perdio;
}
size_t WireT::write(uint8_t v) { if (nwrite == 0) g_rtc.ptr = v; else { g_rtc.reg[g_rtc.ptr % 0x13] = v; g_rtc.ptr++; } nwrite++; return 1; }
#include "../timbre/webdata.h"
#include "firmware_logica.inc"
