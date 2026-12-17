@echo off
cd /d "%~dp0.."
call npm.cmd exec -- eslint app utils --format compact > eslint-out.txt 2>&1
echo ESLINT_EXIT=%ERRORLEVEL% >> eslint-out.txt
