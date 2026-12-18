@echo off
setlocal
title Sistema Financeiro para Grupos Escoteiros
where node.exe >nul 2>&1
if errorlevel 1 (
    echo Node.js nao encontrado no PATH. Instale o Node.js ou ajuste o PATH.
    exit /b 1
)
pushd "%~dp0backend" || exit /b 1
node -e "for (const name of Object.keys(require('./package.json').dependencies)) require.resolve(name)" >nul 2>&1
set "SCOUNTAS_DEPENDENCIES_STATUS=%errorlevel%"
popd
if not "%SCOUNTAS_DEPENDENCIES_STATUS%"=="0" (
    echo Dependencias do backend ausentes. Execute npm ci na pasta backend.
    exit /b 1
)
if not exist "%~dp0frontend\node_modules\react-scripts\bin\react-scripts.js" (
    echo Dependencias do frontend ausentes. Execute npm ci na pasta frontend.
    exit /b 1
)

set "SCOUNTAS_BACKEND_PORT=5001"
if exist "%~dp0backend\.env" (
    for /f "usebackq tokens=1,* delims==" %%A in ("%~dp0backend\.env") do (
        if /i "%%A"=="PORT" set "SCOUNTAS_BACKEND_PORT=%%B"
    )
)
set "SCOUNTAS_FRONTEND_PORT=3001"
if exist "%~dp0frontend\.env" (
    for /f "usebackq tokens=1,* delims==" %%A in ("%~dp0frontend\.env") do (
        if /i "%%A"=="PORT" set "SCOUNTAS_FRONTEND_PORT=%%B"
    )
)

echo [1/2] Iniciando Backend com recarga automatica...
start "BACKEND - Node.js" /D "%~dp0backend" cmd /d /k node --watch --watch-preserve-output index.js

echo [2/2] Iniciando Frontend...
if not exist "%~dp0tmp\." (
    mkdir "%~dp0tmp"
    if errorlevel 1 exit /b 1
)
set "TEMP=%~dp0tmp"
set "TMP=%TEMP%"
set "BROWSER=none"
start "FRONTEND - React" /D "%~dp0frontend" cmd /d /k node node_modules\react-scripts\bin\react-scripts.js start

set "SCOUNTAS_API_URL=http://localhost:%SCOUNTAS_BACKEND_PORT%/api/health"
set "SCOUNTAS_LOGIN_URL=http://localhost:%SCOUNTAS_FRONTEND_PORT%/login"
echo Aguardando o backend e o frontend...
powershell.exe -NoProfile -Command "$limite = (Get-Date).AddMinutes(2); do { try { $api = Invoke-WebRequest -UseBasicParsing -TimeoutSec 8 -Uri $env:SCOUNTAS_API_URL; $pagina = Invoke-WebRequest -UseBasicParsing -TimeoutSec 8 -Headers @{ Accept = 'text/html' } -Uri $env:SCOUNTAS_LOGIN_URL; if ($api.StatusCode -eq 200 -and $pagina.StatusCode -eq 200) { exit 0 } } catch {}; Start-Sleep -Seconds 1 } while ((Get-Date) -lt $limite); exit 1"
if errorlevel 1 (
    echo O sistema nao ficou pronto em dois minutos. Consulte as janelas do backend e do frontend.
    exit /b 1
)

echo Sistema disponivel em %SCOUNTAS_LOGIN_URL%
start "" "%SCOUNTAS_LOGIN_URL%"
exit /b 0
