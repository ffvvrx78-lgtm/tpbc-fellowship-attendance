@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在啟動大埔浸信會團契出席人數統計系統...
node server/index.mjs
pause
