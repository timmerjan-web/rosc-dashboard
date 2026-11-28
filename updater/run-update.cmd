@echo off
REM Werkt het ROSC-dashboard bij: leest waterpolo-online uit en schrijft dashboard\data.js
cd /d "%~dp0"
if not exist logs mkdir logs
node build.mjs "..\dashboard\data.js" >> "logs\update.log" 2>&1
if errorlevel 1 (echo %date% %time% FOUT, zie hierboven >> "logs\update.log") else (echo %date% %time% OK >> "logs\update.log")
