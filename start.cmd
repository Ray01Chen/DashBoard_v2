@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1"
set "dashboard_exit=%errorlevel%"
pause
exit /b %dashboard_exit%
