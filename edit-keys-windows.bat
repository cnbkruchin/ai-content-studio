@echo off
rem Opens the settings file (.env) in Notepad. Restart the program after saving.
cd /d "%~dp0"
if not exist ".env" copy ".env.example" ".env" >nul
start "" notepad.exe ".env"
