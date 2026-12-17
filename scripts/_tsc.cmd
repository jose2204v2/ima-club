@echo off
cd /d "%~dp0.."
call npm.cmd exec tsc -- --noEmit > tsc-out.txt 2>&1
echo TSC_EXIT=%ERRORLEVEL% >> tsc-out.txt
