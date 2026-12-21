#!/usr/bin/env bash
# LocalChatArchive 启动脚本（Linux / macOS）。双击或在终端运行均可。
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "未找到 Node.js。请先安装 Node.js 20 或更高版本，然后重新运行本脚本。" >&2
  exit 1
fi
exec node launcher.mjs
