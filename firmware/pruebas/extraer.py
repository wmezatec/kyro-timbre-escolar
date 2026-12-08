# Arma firmware_logica.inc con el código REAL del timbre (timbre.ino y api.h), para probarlo en la PC con un ESP32 simulado.
import os

AQUI = os.path.dirname(os.path.abspath(__file__))
R = os.path.join(AQUI, '..', 'timbre') + os.sep
ino = open(R + 'timbre.ino', encoding='utf-8').read()
api = open(R + 'api.h', encoding='utf-8').read()

a = ino.index('#define VERSION')
b = ino.index('/* ---------- pines')
hdr = ino[a:b]
a = ino.index('/* ---------- pines')
b = ino.index('/* ---------- Wi-Fi ---------- */')
logica = ino[a:b]
# lo mínimo de Wi-Fi y de la tarea de red que usa api.h
a = ino.index('bool wifiRed()')
b = ino.index('\n', ino.index('String ipActual()'))
wifi = ino[a:b]
a = ino.index('int cmpVersion')
b = ino.index('int buscarVersion')
cmp_ = ino[a:b]
extra = '''
bool apActivo = false, intentandoSta = false; uint32_t wifiT0 = 0;
volatile Job jobPedido = J_NADA; volatile bool jobListo = false; volatile int jobCodigo = 0; String jobRespuesta, urlBin, versionNueva, versionPedida;
int hacerTrabajo(Job, String& e, uint32_t) { e = "sin red (prueba)"; return 502; }
'''
api = api.replace('#pragma once', '')
open(os.path.join(AQUI, 'firmware_logica.inc'), 'w', encoding='utf-8').write(hdr + logica + wifi + '\n' + extra + cmp_ + api)
print('firmware_logica.inc listo')
