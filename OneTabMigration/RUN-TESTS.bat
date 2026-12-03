@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 22+ to run core tests. & pause & exit /b 1)
node --test tests/core.test.cjs
pause
