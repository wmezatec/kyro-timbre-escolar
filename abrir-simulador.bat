@echo off
rem Abre el simulador del timbre en Chrome. No hace falta tener el ESP32 conectado.
cd /d "%~dp0"
start "Servidor del simulador" /min python simulador\servidor.py
timeout /t 2 /nobreak >nul
start chrome "http://localhost:8765/simulador/"
echo Simulador abierto. Para cerrarlo, cerra la ventana "Servidor del simulador".
