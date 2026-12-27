@echo off
setlocal EnableExtensions

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

title Stop CA Nexus
cls
echo ============================================================
echo   CA NEXUS - Shutdown
echo   One Platform. Connected Practice
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found in PATH.
  if not defined CA_NEXUS_NO_PAUSE pause
  exit /b 1
)

pushd "%ROOT_DIR%" >nul
node "%ROOT_DIR%\scripts\launcher\ca-nexus-launcher.mjs" stop --root "%ROOT_DIR%"
set "EXIT_CODE=%ERRORLEVEL%"
popd >nul

echo.
if not defined CA_NEXUS_NO_PAUSE (
  echo Press any key to close this window.
  pause >nul
)
exit /b %EXIT_CODE%
