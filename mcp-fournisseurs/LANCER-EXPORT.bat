@echo off
cd /d "%~dp0"
echo Installation (premiere fois seulement)...
call npm install --silent
node server.mjs export
echo.
echo Ouvre le dossier "export" a cote de ce fichier.
pause
