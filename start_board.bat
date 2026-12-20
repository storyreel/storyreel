@echo off
rem Storyreel: starts the board's server and opens the page. Everything stays on this machine (127.0.0.1).
rem The server needs Python 3 and nothing else. This file looks for one in this order:
rem   1. the Python that comes with Storyreel.zip, in the folder "python" next to this file
rem   2. the ComfyUI folder you drop on this file (or give as its first argument)
rem   3. the ComfyUI folder you saved on the board's Setup page
rem   4. a Python installed on this computer ("py" or "python")
rem ComfyUI itself is started from the board (top bar) or its Setup page. Close the board to stop it:
rem its server, and the ComfyUI the board started, end a few seconds after the last page is closed.
setlocal
set "HERE=%~dp0"
set "PYARGS="

set "PYEXE=%HERE%python\python.exe"
if not exist "%PYEXE%" goto other
rem A file alone proves nothing: Windows or a virus scanner may keep it from running.
"%PYEXE%" -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if not errorlevel 1 goto found

:other
set "PYEXE="
if "%~1"=="" goto saved
if exist "%~1\python_embeded\python.exe" (set "PYEXE=%~1\python_embeded\python.exe") else echo "%~1" has no python_embeded\python.exe, so it is not a portable ComfyUI folder. Looking elsewhere.

:saved
if defined PYEXE goto found
if exist "%HERE%board_settings.json" for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "try { $d = (Get-Content -Raw -LiteralPath ($env:HERE + 'board_settings.json') | ConvertFrom-Json).comfy_dir; if ($d) { $p = Join-Path ([IO.Path]::Combine($env:HERE, $d)) 'python_embeded\python.exe'; if (Test-Path -LiteralPath $p) { $p } } } catch {}"`) do set "PYEXE=%%P"
if not defined PYEXE call :try py -3
if not defined PYEXE call :try python
if not defined PYEXE goto nopython

:found
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8190/api/status -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if not errorlevel 1 goto open
rem The server runs without a window and ends by itself a few seconds after the board's last page is closed.
rem This file then waits until the server listens: a first start can take longer than the later ones.
powershell -NoProfile -Command "$ErrorActionPreference = 'Stop'; $q = [char]34; $a = @(); if ($env:PYARGS) { $a += $env:PYARGS }; $a += $q + $env:HERE + 'board_server.py' + $q; $a += '--stop-with-board'; $p = Start-Process -WindowStyle Hidden -FilePath $env:PYEXE -ArgumentList $a -PassThru; $h = $p.Handle; $t = [Diagnostics.Stopwatch]::StartNew(); while ($t.Elapsed.TotalSeconds -lt 40) { $c = New-Object Net.Sockets.TcpClient; try { if ($c.ConnectAsync('127.0.0.1', 8190).Wait(250)) { exit 0 } } catch { } finally { $c.Close() }; if ($p.HasExited -and $p.ExitCode) { exit 1 }; Start-Sleep -Milliseconds 150 }; exit 1"
if errorlevel 1 goto noanswer

:open
rem The board opens in a window of its own (Edge without tabs and address bar). Without Edge: the usual browser.
set "EDGE="
reg query "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" >nul 2>nul && set "EDGE=1"
reg query "HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" >nul 2>nul && set "EDGE=1"
rem A tool such as MSEdgeRedirect can run in place of Edge and silently drop local addresses. Then: the usual browser.
reg query "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options\msedge.exe" /s /v Debugger >nul 2>nul && set "EDGE="
rem The board's Colours menu has the choice "Browser tab": then the usual browser too.
if exist "%HERE%board_settings.json" findstr /r /c:"\"open_as\": *\"tab\"" "%HERE%board_settings.json" >nul 2>nul && set "EDGE="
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
if exist "%HERE%python\python.exe" echo  The one in the folder "python" next to this file did not run on this computer.
if not exist "%HERE%python\python.exe" echo  Storyreel.zip brings its own: https://github.com/storyreel/storyreel/releases/latest
echo.
echo  If you have the portable ComfyUI: drag its folder (the one that holds "python_embeded")
echo  onto start_board.bat. The board then runs with ComfyUI's own Python.
echo.
echo  Otherwise install Python 3 from https://www.python.org/downloads/ and start this file again.
echo.
pause
exit /b 1

:noanswer
echo.
echo  The board's server did not start.
echo  Start this file again. If it stays like this, start the server in a window to see why:
echo    "%PYEXE%" %PYARGS% "%HERE%board_server.py"
echo.
pause
exit /b 1
