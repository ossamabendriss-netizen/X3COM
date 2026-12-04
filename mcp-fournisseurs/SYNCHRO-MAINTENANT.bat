@echo off
cd /d "%~dp0"
if not exist node_modules call npm install --silent
echo Synchronisation des 3 sites avec les applis fournisseurs...
node server.mjs sync --interactif
echo.
echo Journal complet : logs\synchro.log
pause
