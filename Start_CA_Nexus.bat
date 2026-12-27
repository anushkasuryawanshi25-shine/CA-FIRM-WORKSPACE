@echo off
setlocal EnableExtensions

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

title CA Nexus Launcher
cls
echo ============================================================
echo   CA NEXUS
echo   One Platform. Connected Practice
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found in PATH.
  echo Please install Node.js LTS from https://nodejs.org/ and try again.
  echo.
  if not defined CA_NEXUS_NO_PAUSE pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm was not found in PATH.
  echo Please verify your Node.js installation and try again.
  echo.
  if not defined CA_NEXUS_NO_PAUSE pause
  exit /b 1
)

pushd "%ROOT_DIR%" >nul
node "%ROOT_DIR%\scripts\launcher\ca-nexus-launcher.mjs" start --root "%ROOT_DIR%"
set "EXIT_CODE=%ERRORLEVEL%"
popd >nul

echo.
if not "%EXIT_CODE%"=="0" (
  echo Startup did not complete. Review the message above for details.
  if not defined CA_NEXUS_NO_PAUSE pause
  exit /b %EXIT_CODE%
)

if not defined CA_NEXUS_NO_PAUSE (
  echo Press any key to close this launcher window ^(CA Nexus keeps running^).
  pause >nul
)
exit /b 0
