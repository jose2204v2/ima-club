@echo off
cd /d "%~dp0.."
call npm.cmd run build > build-out.txt 2>&1
echo BUILD_EXIT=%ERRORLEVEL% >> build-out.txt
