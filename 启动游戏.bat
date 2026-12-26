@echo off
setlocal
pushd "%~dp0" || exit /b 1
where node >nul 2>&1 || (
    echo Install Node.js 22.14+ and run pnpm install first.
    goto failed
)
echo Starting COMBAT FOCUS on http://127.0.0.1:5178/ ...
if /i not "%~1"=="--no-open" start "" "http://127.0.0.1:5178/"
call corepack pnpm dev
if errorlevel 1 goto failed
popd
exit /b 0

:failed
popd
if /i not "%~1"=="--no-open" pause
exit /b 1
