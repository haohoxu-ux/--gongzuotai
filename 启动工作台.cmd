@echo off
setlocal
cd /d "%~dp0"
where pnpm.cmd >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 and pnpm are required. See README.md.
  pause
  exit /b 1
)
if not exist "node_modules\.bin\next.cmd" (
  call pnpm.cmd install --frozen-lockfile
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo Workbench URL: http://127.0.0.1:3000
echo Press Ctrl+C to stop.
call pnpm.cmd dev

