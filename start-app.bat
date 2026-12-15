@echo off
setlocal
title AssisAI - setup
cd /d "%~dp0"

echo ============================================================
echo   AssisAI - setup
echo ============================================================
echo.

rem ---------- Locate Node.js ----------
set "NODE_CMD="
set "NPM_CMD="
set "NODE_QUOTED=0"

echo Searching for Node.js...
where node 2>nul
if not errorlevel 1 goto node_bare

if exist "C:\Program Files\nodejs\node.exe" goto node_pf

if exist "C:\Program Files (x86)\nodejs\node.exe" goto node_pfx86

if exist "C:\nodejs\node.exe" goto node_c

rem Registry check, 64-bit install
set "REGPATH="
for /f "tokens=2,*" %%a in ('reg query "HKLM\SOFTWARE\Node.js" /v InstallPath 2^>nul') do set "REGPATH=%%b"
if defined REGPATH if exist "%REGPATH%\node.exe" goto node_reg

rem Registry check, 32-bit install
set "REGPATH="
for /f "tokens=2,*" %%a in ('reg query "HKLM\SOFTWARE\WOW6432Node\Node.js" /v InstallPath 2^>nul') do set "REGPATH=%%b"
if defined REGPATH if exist "%REGPATH%\node.exe" goto node_reg

rem nvm-windows install
if exist "%APPDATA%\nvm\node.exe" goto node_nvm

goto node_missing

:node_bare
set "NODE_CMD=node"
set "NPM_CMD=npm"
goto node_found

:node_pf
set "NODE_CMD=C:\Program Files\nodejs\node.exe"
set "NPM_CMD="C:\Program Files\nodejs\npm.cmd""
set "NODE_QUOTED=1"
goto node_found

:node_pfx86
set "NODE_CMD=C:\Program Files (x86)\nodejs\node.exe"
set "NPM_CMD="C:\Program Files (x86)\nodejs\npm.cmd""
set "NODE_QUOTED=1"
goto node_found

:node_c
set "NODE_CMD=C:\nodejs\node.exe"
set "NPM_CMD="C:\nodejs\npm.cmd""
set "NODE_QUOTED=1"
goto node_found

:node_reg
set "NODE_CMD=%REGPATH%\node.exe"
set "NPM_CMD="%REGPATH%\npm.cmd""
set "NODE_QUOTED=1"
goto node_found

:node_nvm
set "NODE_CMD=%APPDATA%\nvm\node.exe"
set "NPM_CMD="%APPDATA%\nvm\npm.cmd""
set "NODE_QUOTED=1"
goto node_found

:node_missing
echo.
echo [ERROR] Node.js could not be found on this computer.
echo.
echo  Please check the following, in order:
echo.
echo  1. Did you actually RUN the installer?
echo     Downloading the file is NOT enough. You must open the
echo     downloaded installer and click Next until it finishes.
echo.
echo  2. After installing, RESTART your computer once, then
echo     double-click this file again. Windows only registers a
echo     new install after a restart.
echo.
echo  3. If you installed Node through nvm-windows, open a
echo     terminal, type "nvm use latest", close the terminal,
echo     then run this file again.
echo.
echo  If you ARE sure Node is installed, open the Start menu,
echo  type "cmd", press Enter to open a terminal, then type:
echo      node -v
echo  and press Enter. Send me a screenshot of what it says.
echo.
pause
exit /b 1

:node_found
echo.
echo [ok] Node.js located:
"%NODE_CMD%" --version
echo.

rem ---------- Install dependencies on first run ----------
if exist "node_modules\express" goto deps_ok

echo [1/3] First run - installing app dependencies, this can
echo       take a few minutes, please wait...
if "%NODE_QUOTED%"=="1" call %NPM_CMD% install --no-audit --no-fund
if not "%NODE_QUOTED%"=="1" call npm install --no-audit --no-fund
goto deps_check

:deps_check
if exist "node_modules\express" goto deps_ok
echo.
echo [ERROR] Installing dependencies failed.
echo This is usually an internet problem. Check your connection,
echo then double-click this file again.
pause
exit /b 1

:deps_ok
echo [1/3] Dependencies ready.

rem ---------- Create .env on first run ----------
if not exist ".env" (
    echo [2/3] Creating .env from .env.example.
    copy /y ".env.example" ".env" >nul
    echo       You can add your AI API key to .env later. The app
    echo       also works without a key.
    goto env_done
)
echo [2/3] .env already present.

:env_done
if not exist "uploads\company-documents" mkdir "uploads\company-documents"

rem ---------- Start the app ----------
echo [3/3] Starting the app - opening http://localhost:3000 now...
echo.
start "" http://localhost:3000

if "%NODE_QUOTED%"=="1" "%NODE_CMD%" backend\server.js
if not "%NODE_QUOTED%"=="1" node backend\server.js

echo.
echo The app stopped. To run it again, double-click start-app.bat.
pause
