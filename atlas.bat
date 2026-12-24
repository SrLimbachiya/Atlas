@echo off
setlocal EnableDelayedExpansion

where py >nul 2>nul
if %errorlevel%==0 (
    py -3 "%~dp0atlas" %*
    exit /b %errorlevel%
)

where python >nul 2>nul
if %errorlevel%==0 (
    python "%~dp0atlas" %*
    exit /b %errorlevel%
)

echo.
echo [ATLAS] Python 3.10+ is required to run ATLAS, but Python was not found on this machine.
where winget >nul 2>nul
if %errorlevel%==0 (
    set /p INSTALL_PY="Would you like to install Python 3.12 automatically via winget now? [Y/n]: "
    if /i "!INSTALL_PY!"=="" set INSTALL_PY=Y
    if /i "!INSTALL_PY!"=="Y" (
        echo [ATLAS] Installing Python 3.12 via winget...
        winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
        if !errorlevel!==0 (
            echo.
            echo [ATLAS] Python 3.12 installed! Please open a new terminal/CMD window and run `atlas` again.
            exit /b 0
        ) else (
            echo [ATLAS] Automatic install failed. Please install Python 3.12 from https://www.python.org/downloads/windows/
            exit /b 1
        )
    )
) else (
    echo Please install Python 3.10+ from https://www.python.org/downloads/windows/ and re-run `atlas`.
)
exit /b 1
