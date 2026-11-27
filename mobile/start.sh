#!/usr/bin/env bash
# 一条命令启动手机 App（Expo Go 扫码）
#   bash start.sh            默认用 Expo 官方隧道（手机不用和电脑同 WiFi）
#   bash start.sh --lan      局域网模式（同一 WiFi 时更快）
#
# 前提：电脑上已经跑着后端 python3 app.py
set -e
cd "$(dirname "$0")"

if [ ! -d wmsapp ]; then
  echo "首次运行：创建 Expo 项目（要下载依赖，约 3-8 分钟）..."
  npx --yes create-expo-app@latest wmsapp --template blank
  cd wmsapp
  echo "安装相机模块 expo-camera ..."
  npx expo install expo-camera
else
  cd wmsapp
fi

cp ../App.js ./App.js

MODE="${1:---tunnel}"
echo ""
echo "=================================================================="
echo "  手机先装 Expo Go（App Store / Play 商店搜 Expo Go）"
echo "  然后用 Expo Go 里的扫码按钮，扫下面终端出现的二维码"
echo "  模式：$MODE"
echo "=================================================================="
echo ""
npx expo start "$MODE"
