@echo off
setlocal

cd /d "%~dp0"
set "SCRIPT=%~dp0start.py"
echo Starting Local Checklist App...

where py >nul 2>nul
if %errorlevel%==0 (
  py -3 "%SCRIPT%"
  if %errorlevel%==0 goto :done
)

where python >nul 2>nul
if %errorlevel%==0 (
  python "%SCRIPT%"
  if %errorlevel%==0 goto :done
)

where python3 >nul 2>nul
if %errorlevel%==0 (
  python3 "%SCRIPT%"
  if %errorlevel%==0 goto :done
)

echo.
echo The app could not be started with py, python, or python3.
echo Make sure Python 3 is installed and available in PATH.
echo If Python is installed, try running start.py manually to see the error.
echo Then run this launcher again.
echo.
pause

:done
