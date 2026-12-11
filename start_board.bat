@echo off
rem Storyreel: starts the board's server and opens the page. Everything stays on this machine (127.0.0.1).
rem The server needs Python 3 and nothing else. This file looks for one in this order:
rem   1. the ComfyUI folder you drop on this file (or give as its first argument)
rem   2. the ComfyUI folder you saved on the board's Setup page
rem   3. a Python installed on this computer ("py" or "python")
rem ComfyUI itself is started from the board (top bar) or its Setup page. Close the board to stop it:
rem its server, and the ComfyUI the board started, end a few seconds after the last page is closed.
setlocal
set "HERE=%~dp0"
set "PYEXE="
set "PYARGS="

if "%~1"=="" goto saved
if exist "%~1\python_embeded\python.exe" (set "PYEXE=%~1\python_embeded\python.exe") else echo "%~1" has no python_embeded\python.exe, so it is not a portable ComfyUI folder. Looking elsewhere.

:saved
if defined PYEXE goto found
if exist "%HERE%board_settings.json" for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "try { $d = (Get-Content -Raw -LiteralPath ($env:HERE + 'board_settings.json') | ConvertFrom-Json).comfy_dir; if ($d) { $p = Join-Path $d 'python_embeded\python.exe'; if (Test-Path -LiteralPath $p) { $p } } } catch {}"`) do set "PYEXE=%%P"
if not defined PYEXE call :try py -3
if not defined PYEXE call :try python
if not defined PYEXE goto nopython

:found
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8190/api/status -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
rem The server runs without a window and ends by itself a few seconds after the board's last page is closed.
if errorlevel 1 powershell -NoProfile -Command "$q = [char]34; $a = @(); if ($env:PYARGS) { $a += $env:PYARGS }; $a += $q + $env:HERE + 'board_server.py' + $q; $a += '--stop-with-board'; Start-Process -WindowStyle Hidden -FilePath $env:PYEXE -ArgumentList $a"

timeout /t 2 /nobreak >nul
rem The board opens in a window of its own (Edge without tabs and address bar). Without Edge: the usual browser.
set "EDGE="
reg query "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" >nul 2>nul && set "EDGE=1"
reg query "HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" >nul 2>nul && set "EDGE=1"
if defined EDGE (start "" msedge --app=http://127.0.0.1:8190) else start "" http://127.0.0.1:8190
exit /b 0

:try
rem A name alone proves nothing: Windows answers "python" with a link to its Store when none is installed.
"%~1" %2 -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if errorlevel 1 exit /b 0
set "PYEXE=%~1"
set "PYARGS=%2"
exit /b 0

:nopython
echo.
echo  No Python 3 was found, and the board's server needs one.
echo.
echo  If you have the portable ComfyUI: drag its folder (the one that holds "python_embeded")
echo  onto start_board.bat. The board then runs with ComfyUI's own Python.
echo.
echo  Otherwise install Python 3 from https://www.python.org/downloads/ and start this file again.
echo.
pause
exit /b 1
