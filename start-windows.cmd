@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js。请先安装 Node.js 20 或更高版本，然后重新运行本脚本。
  pause
  exit /b 1
)
node launcher.mjs
if errorlevel 1 pause
