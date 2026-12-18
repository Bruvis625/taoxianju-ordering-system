@echo off
chcp 65001 >nul
cd /d "%~dp0核心文件" || exit /b 1
set "PORT=33217"
where node >nul || (echo 请安装 Node.js 24 & pause & exit /b 1)
if not exist node_modules\qrcode (call npm.cmd ci || exit /b 1)
curl.exe --noproxy "*" -fsS --max-time 2 http://127.0.0.1:33217/admin >nul 2>nul
if not errorlevel 1 (
 echo 服务已启动，可直接打开各页面。
 timeout /t 3 >nul
 exit /b 0
)
echo 正在启动，请等到显示服务已就绪后再打开页面。
node server.js
pause
