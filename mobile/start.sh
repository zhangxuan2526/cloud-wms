#!/usr/bin/env bash
# 一条命令启动手机 App（Expo Go 扫码）
# 前提：电脑上已经跑着后端 python3 app.py（8000 端口）
set -e
cd "$(dirname "$0")"

if [ ! -d wmsapp ]; then
  echo "首次运行：创建 Expo 项目（要下载依赖，约 2-5 分钟）..."
  npx create-expo-app@latest wmsapp --template blank --yes
  cd wmsapp
  echo "安装相机模块 expo-camera ..."
  npx expo install expo-camera
else
  cd wmsapp
fi

cp ../App.js ./App.js
echo ""
echo "=================================================================="
echo "  手机装好 Expo Go（App Store / Google Play 搜 Expo Go）"
echo "  然后扫下面终端里出现的二维码（要和电脑连同一个 WiFi）"
echo "  如果二维码出不来，按提示按 s 切换成 LAN 模式"
echo "=================================================================="
echo ""
npx expo start
