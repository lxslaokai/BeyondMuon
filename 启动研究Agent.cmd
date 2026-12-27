@echo off
setlocal
title BeyondMuon Research Agent
pushd "%~dp0" || exit /b 1
set "PYTHONUTF8=1"
py -3.12 -c "import sys" >nul 2>&1
if not errorlevel 1 (
  py -3.12 -m agent.web %*
  goto :finished
)
py -3 -c "import sys;sys.exit(sys.version_info < (3,10))" >nul 2>&1
if not errorlevel 1 (
  py -3 -m agent.web %*
  goto :finished
)
python -c "import sys;sys.exit(sys.version_info < (3,10))" >nul 2>&1
if errorlevel 1 (
  echo Python 3.10 or newer is required. Install Python 3.12 and retry.
  pause
  popd
  exit /b 1
)
python -m agent.web %*
:finished
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" pause
popd
exit /b %RESULT%
