@echo off
chcp 65001 >nul
setlocal

cd /d "%~dp0..\.."

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] 未找到 Node.js。请先安装 Node 22.14.x 与 pnpm 10.33.2，并执行 pnpm install。
    echo.
    pause
    exit /b 1
)

where pwsh >nul 2>nul
if errorlevel 1 (
    set "PS_EXE=powershell"
) else (
    set "PS_EXE=pwsh"
)

echo Starting 3D combat demo (rpd-last-roll). Keep this window open...
"%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-demo.ps1" %*
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if "%EXIT_CODE%"=="0" (
    echo 3D combat demo is ready. Close the dev-server window to stop it.
) else (
    echo Failed to start the 3D combat demo. Exit code: %EXIT_CODE%
)
echo.
pause
exit /b %EXIT_CODE%
