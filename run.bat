@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    echo Node.js was not found on PATH.
    echo Install Node.js LTS from https://nodejs.org/ and run this file again.
    echo.
    pause
    exit /b 1
)

where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo npm.cmd was not found on PATH.
    echo Install Node.js LTS from https://nodejs.org/ and run this file again.
    echo.
    pause
    exit /b 1
)

if not exist "node_modules\vite\bin\vite.js" (
    echo Installing dependencies...
    call npm.cmd install
    if errorlevel 1 (
        echo.
        echo Dependency installation failed.
        echo.
        pause
        exit /b 1
    )
)

set "VITE_ARGS=--open"
if defined PORT set "VITE_ARGS=--open --port %PORT%"

if defined PORT (
    echo Starting TechShop at http://localhost:%PORT%/
) else (
    echo Starting TechShop at http://localhost:5173/
)
echo Press Ctrl+C to stop the dev server.
echo.

call npm.cmd run dev -- %VITE_ARGS%
if errorlevel 1 (
    echo.
    echo Dev server exited with an error.
    echo.
    pause
    exit /b 1
)

endlocal
