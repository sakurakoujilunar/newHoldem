@echo off
setlocal
chcp 65001 >nul
title newHoldem
pushd "%~dp0" || exit /b 1
where node.exe >nul 2>&1
if errorlevel 1 (
    echo 未找到 Node.js，请安装 Node.js 24 后重新启动。
    goto failed
)
if not exist "node_modules\tsx\package.json" (
    echo 缺少项目依赖，正在安装，请稍候……
    call npm.cmd install --no-package-lock --no-audit --no-fund
    if errorlevel 1 goto failed
)
node scripts\launch.cjs
if errorlevel 1 goto failed
popd
exit /b 0

:failed
echo 启动失败，请查看上方提示。
pause
popd
exit /b 1
