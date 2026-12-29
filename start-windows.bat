@echo off
rem Double-click this file to install (first time only) and open AI Content Studio.
setlocal
title AI Content Studio
cd /d "%~dp0"
if not exist "scripts\windows.ps1" goto notextracted
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "scripts\windows.ps1"
if errorlevel 1 pause
exit /b

:notextracted
echo.
echo   Please extract the ZIP file first:
echo   right-click the ZIP, choose "Extract All", then open this file again.
echo.
pause
exit /b 1
