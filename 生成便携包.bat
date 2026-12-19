@echo off
setlocal
chcp 65001 >nul
title newHoldem Portable
pushd "%~dp0" || exit /b 1
where npm.cmd >nul 2>&1 || (
    echo 请先安装 Node.js 24。
    goto failed
)
if not exist "node_modules\.bin\vite.cmd" (
    call npm.cmd install --no-package-lock --no-audit --no-fund
    if errorlevel 1 goto failed
)
echo 正在检查代码、测试并生成本地便携包……
call npm.cmd run lint
if errorlevel 1 goto failed
call npm.cmd test
if errorlevel 1 goto failed
call npm.cmd run package:portable
if errorlevel 1 goto failed
echo 完成。文件保存在项目的 releases 目录，未上传到网络。
pause
popd
exit /b 0

:failed
echo 打包失败，请查看上方提示。
pause
popd
exit /b 1
