// Un ESP32 de mentira, lo justo para compilar y probar en la PC el código real del timbre (lógica, calendario, API).
#pragma once
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cstdarg>
#include <cctype>
#include <cmath>
#include <ctime>
#include <string>
#include <vector>
#include <map>
#include <algorithm>
#include <functional>

typedef void* SemaphoreHandle_t;
#define xSemaphoreTakeRecursive(a, b) ((void)0)
#define xSemaphoreGiveRecursive(a) ((void)0)
#define portMAX_DELAY 0
#define PROGMEM
#define PGM_P const char*
#define LOW 0
#define HIGH 1
#define INPUT 1
#define OUTPUT 2
#define INPUT_PULLUP 5
#define UPDATE_SIZE_UNKNOWN 0xFFFFFFFF

inline size_t strlcpy(char* d, const char* s, size_t n) { size_t l = strlen(s); if (n) { size_t c = l >= n ? n - 1 : l; memcpy(d, s, c); d[c] = 0; } return l; }
inline size_t strlcat(char* d, const char* s, size_t n) { size_t dl = strnlen(d, n); if (dl == n) return n + strlen(s); return dl + strlcpy(d + dl, s, n - dl); }

/* ---- reloj y tiempo falsos ---- */
extern uint64_t g_ms;              // millis() (se puede poner cerca del desborde)
extern int64_t g_epoch_ms;         // hora UTC en ms
inline uint32_t millis() { return (uint32_t)g_ms; }
inline void delay(uint32_t) {}
inline time_t fake_time(time_t* t) { time_t v = (time_t)(g_epoch_ms / 1000); if (t) *t = v; return v; }
#define time(x) fake_time(x)
struct timeval_ { int64_t tv_sec; int64_t tv_usec; };
#define timeval timeval_
inline int gettimeofday(struct timeval* tv, void*) { tv->tv_sec = g_epoch_ms / 1000; tv->tv_usec = (g_epoch_ms % 1000) * 1000; return 0; }
inline int settimeofday(const struct timeval* tv, void*) { g_epoch_ms = (int64_t)((uint64_t)tv->tv_sec * 1000u + (uint64_t)(tv->tv_usec / 1000)); return 0; }
inline struct tm* gmtime_r(const time_t* t, struct tm* r) { return gmtime_s(r, t) == 0 ? r : nullptr; }
inline uint32_t esp_random() { static uint32_t x = 12345; x = x * 1664525u + 1013904223u; return x; }
inline void esp_task_wdt_reset() {}

/* ---- pines ---- */
extern int g_pin_in[64], g_pin_out[64], g_pin_mode[64];
inline void pinMode(int p, int m) { g_pin_mode[p] = m; }
inline void digitalWrite(int p, int v) { g_pin_out[p] = v; }
inline int digitalRead(int p) { return g_pin_in[p]; }

/* ---- String de Arduino ---- */
class String {
 public:
  std::string s;
  String() {}
  String(const char* c) : s(c ? c : "") {}
  String(const std::string& c) : s(c) {}
  String(char c) : s(1, c) {}
  String(int v) : s(std::to_string(v)) {}
  String(long v) : s(std::to_string(v)) {}
  String(unsigned v, int base = 10) { s = toBase(v, base); }
  String(unsigned long v, int base = 10) { s = toBase(v, base); }
  static std::string toBase(unsigned long long v, int base) { if (!v) return "0"; std::string r; while (v) { r.insert(r.begin(), "0123456789abcdefghijklmnopqrstuvwxyz"[v % base]); v /= base; } return r; }
  unsigned length() const { return (unsigned)s.size(); }
  const char* c_str() const { return s.c_str(); }
  bool reserve(unsigned n) { s.reserve(n); return true; }
  unsigned concat(const char* c, unsigned n) { s.append(c, n); return n; }
  unsigned concat(const char* c) { s += c; return (unsigned)strlen(c); }
  unsigned concat(char c) { s += c; return 1; }
  String& operator+=(const char* c) { s += c; return *this; }
  String& operator+=(const String& o) { s += o.s; return *this; }
  String& operator+=(char c) { s += c; return *this; }
  String operator+(const String& o) const { return String(s + o.s); }
  String operator+(const char* o) const { return String(s + o); }
  friend String operator+(const char* a, const String& b) { return String(std::string(a) + b.s); }
  bool operator==(const String& o) const { return s == o.s; }
  bool operator==(const char* o) const { return s == o; }
  bool operator!=(const String& o) const { return s != o.s; }
  bool operator!=(const char* o) const { return s != o; }
  bool operator<(const String& o) const { return s < o.s; }
  char operator[](unsigned i) const { return s[i]; }
  int toInt() const { return atoi(s.c_str()); }
  String substring(unsigned a, unsigned b) const { if (a > s.size()) a = (unsigned)s.size(); if (b > s.size()) b = (unsigned)s.size(); if (b < a) return String(); return String(s.substr(a, b - a)); }
  String substring(unsigned a) const { return substring(a, (unsigned)s.size()); }
  void trim() { size_t a = s.find_first_not_of(" \t\r\n"); if (a == std::string::npos) { s.clear(); return; } size_t b = s.find_last_not_of(" \t\r\n"); s = s.substr(a, b - a + 1); }
  bool startsWith(const char* p) const { return s.rfind(p, 0) == 0; }
  bool endsWith(const char* p) const { size_t l = strlen(p); return s.size() >= l && s.compare(s.size() - l, l, p) == 0; }
  void remove(unsigned i) { if (i < s.size()) s.erase(i); }
  operator const char*() const { return s.c_str(); }
};
class Print;
class Printable { public: virtual size_t printTo(Print&) const = 0; virtual ~Printable() {} };
class Print { public: virtual size_t write(uint8_t) = 0; virtual size_t write(const uint8_t* b, size_t n) { for (size_t i = 0; i < n; i++) write(b[i]); return n; } virtual ~Print() {} };
class Stream : public Print { public: virtual int available() = 0; virtual int read() = 0; virtual int peek() = 0; virtual size_t readBytes(char* b, size_t n) { size_t i = 0; while (i < n) { int c = read(); if (c < 0) break; b[i++] = (char)c; } return i; } };
template <typename T> inline T min(T a, T b) { return a < b ? a : b; }
template <typename T> inline T max(T a, T b) { return a > b ? a : b; }

/* ---- consola ---- */
extern std::vector<std::string> g_log;
struct SerialT { void begin(int) {} void printf(const char* f, ...) { char b[512]; va_list a; va_start(a, f); vsnprintf(b, sizeof b, f, a); va_end(a); g_log.push_back(b); } };
extern SerialT Serial;
