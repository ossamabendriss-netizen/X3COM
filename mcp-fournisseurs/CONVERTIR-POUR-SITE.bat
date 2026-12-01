@echo off
cd /d "%~dp0"
node vers-site.mjs
echo.
echo Fichiers site-catalogue.json crees dans chaque dossier de "export".
pause
