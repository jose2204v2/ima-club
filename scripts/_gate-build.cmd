@echo off
cd /d "%~dp0.."
> cierre-out.txt echo GATE_START=%DATE% %TIME%
node node_modules\typescript\bin\tsc --noEmit >> cierre-out.txt 2>&1
set TSC_EXIT=%ERRORLEVEL%
echo TSC_EXIT=%TSC_EXIT% >> cierre-out.txt
node node_modules\eslint\bin\eslint.js app utils --format compact >> cierre-out.txt 2>&1
set ESLINT_EXIT=%ERRORLEVEL%
echo ESLINT_EXIT=%ESLINT_EXIT% >> cierre-out.txt
node node_modules\next\dist\bin\next build >> cierre-out.txt 2>&1
set BUILD_EXIT=%ERRORLEVEL%
echo BUILD_EXIT=%BUILD_EXIT% >> cierre-out.txt
if "%TSC_EXIT%"=="0" if "%ESLINT_EXIT%"=="0" if "%BUILD_EXIT%"=="0" (
  echo GATE_BUILD_OK>> cierre-out.txt
) else (
  echo GATE_BUILD_FAIL>> cierre-out.txt
)
echo GATE_END=%DATE% %TIME%>> cierre-out.txt
