@echo off
cd /d "%~dp0"
if not exist sync-config.json (
  echo ERREUR : sync-config.json est absent. Place-le dans ce dossier puis relance.
  pause
  exit /b 1
)
if not exist node_modules call npm install --silent
echo Programmation de la synchro chaque nuit a 3h00 (rattrapee au demarrage si le PC etait eteint)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$a=New-ScheduledTaskAction -Execute '%~dp0SYNCHRO-NUIT.bat' -WorkingDirectory '%~dp0'; $t=New-ScheduledTaskTrigger -Daily -At 3am; $s=New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2); Register-ScheduledTask -TaskName 'Synchro Meubles' -Action $a -Trigger $t -Settings $s -Force | Out-Null; Write-Host 'Tache Synchro Meubles creee.'"
echo.
echo Premiere synchronisation maintenant (une fenetre Edge peut s'ouvrir pour le code SMS)...
node server.mjs sync --interactif
echo.
echo Installation terminee. Pour desinstaller : schtasks /Delete /TN "Synchro Meubles" /F
pause
