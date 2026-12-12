@echo off
rem storyreel: the board's work from the command line. "storyreel help" says what it can do.
rem It runs with ComfyUI's own Python where its folder is saved on the board's Setup page: colour and describe need
rem Pillow, which that one has. Else with the Python that comes with Storyreel.zip (the folder "python"), else with one
rem installed on this computer.
setlocal
set "HERE=%~dp0"
set "PYEXE="
set "PYARGS="
if exist "%HERE%board_settings.json" for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "try { $d = (Get-Content -Raw -LiteralPath ($env:HERE + 'board_settings.json') | ConvertFrom-Json).comfy_dir; if ($d) { $p = Join-Path ([IO.Path]::Combine($env:HERE, $d)) 'python_embeded\python.exe'; if (Test-Path -LiteralPath $p) { $p } } } catch {}"`) do set "PYEXE=%%P"
if not defined PYEXE if exist "%HERE%python\python.exe" set "PYEXE=%HERE%python\python.exe"
if not defined PYEXE call :try py -3
if not defined PYEXE call :try python
if not defined PYEXE goto nopython
"%PYEXE%" %PYARGS% "%HERE%storyreel.py" %*
exit /b %errorlevel%

:try
rem A name alone proves nothing: Windows answers "python" with a link to its Store when none is installed.
"%~1" %2 -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if errorlevel 1 exit /b 0
set "PYEXE=%~1"
set "PYARGS=%2"
exit /b 0

:nopython
echo No Python 3 was found. Start the board once with start_board.bat and save the ComfyUI folder on its Setup page.
exit /b 1
