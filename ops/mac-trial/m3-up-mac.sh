#!/usr/bin/env bash
# 在 Mac 上启动（或重启）当前试用版静态服务；可选拉起 cloudflared quick tunnel。
# 只操作本试用根目录的 pidfile，不会 pkill 其他端口上的进程。无需 root。
# 用法：
#   ./m3-up-mac.sh --root ~/jizhang-trial [--port 4321] [--host 127.0.0.1] [--tunnel]
# 若脚本本身就在试用根目录里，可以省略 --root。
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=lib.sh
# shellcheck source-path=SCRIPTDIR
. "${HERE}/lib.sh"

usage() {
  cat <<'USAGE'
用法: m3-up-mac.sh [--root <试用根目录>] [--port 4321] [--host 127.0.0.1] [--tunnel]

  --root DIR   试用根目录（默认：若本脚本所在目录已是试用根，则用它）
  --port N     覆盖端口（默认沿用上次或 4321）
  --host ADDR  监听地址，默认 127.0.0.1（或沿用上次）；局域网访问请传 0.0.0.0
  --tunnel     若已安装 cloudflared，启动或重启本目录的 quick tunnel（每次重启域名会变）。迁移旧版时不要用
  --local-only 只启动本地静态服务（默认），不会碰 cloudflared

Mac 合盖会断开隧道。可用 caffeinate -dims 保持唤醒。
换了隧道域名后，手机上的数据按域名隔离，换链接前请先在「我的」里导出 JSON。
USAGE
}

ROOT=""
PORT=""
HOST=""
TUNNEL=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --root)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      ROOT=$2
      shift 2
      ;;
    --port)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      PORT=$2
      shift 2
      ;;
    --host)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      HOST=$2
      shift 2
      ;;
    --tunnel)
      TUNNEL=1
      shift
      ;;
    --local-only)
      TUNNEL=0
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "未知参数: $1" >&2
      usage
      exit 2
      ;;
  esac
done

if [[ -z "${ROOT}" ]]; then
  if [[ -L "${HERE}/current" || -d "${HERE}/releases" ]]; then
    ROOT=${HERE}
  else
    usage
    exit 2
  fi
fi
[[ -d "${ROOT}" ]] || m3_die "找不到试用根目录: ${ROOT}"
ROOT=$(cd "${ROOT}" && pwd)
[[ -L "${ROOT}/current" || -d "${ROOT}/current" ]] || m3_die "尚未安装试用版。请先：./m3-update.sh --root ${ROOT} <包.tar.gz>"

m3_load_port
m3_load_host
m3_acquire_lock
trap 'm3_release_lock' EXIT

m3_start_serve || m3_die "启动静态服务失败，请看 ${ROOT}/logs/serve.log"
VER=$(m3_current_version || true)
if [[ -n "${VER}" ]]; then
  m3_health_check "${VER}" || m3_die "服务已启动但健康检查失败"
fi

echo "本机地址: http://127.0.0.1:${PORT}/"
if [[ "${HOST}" != "127.0.0.1" ]]; then
  echo "监听地址: ${HOST}:${PORT}（局域网请用 http://<本机局域网IP>:${PORT}/）"
fi
if [[ -n "${VER}" ]]; then
  echo "当前版本: ${VER}"
fi

if [[ "${TUNNEL}" -eq 1 ]]; then
  if ! command -v cloudflared >/dev/null 2>&1; then
    echo "未找到 cloudflared，跳过隧道。安装：brew install cloudflared。然后再加 --tunnel。"
  else
    mkdir -p "${ROOT}/run" "${ROOT}/logs"
    if [[ -f "${ROOT}/run/tunnel.pid" ]]; then
      tpid=$(tr -d ' \n' < "${ROOT}/run/tunnel.pid" || true)
      if [[ -n "${tpid}" ]] && kill -0 "${tpid}" 2>/dev/null; then
        tcmd=$(ps -p "${tpid}" -o command= 2>/dev/null || true)
        if printf '%s' "${tcmd}" | grep -q 'cloudflared'; then
          m3_log "停止旧的 cloudflared pid=${tpid}"
          kill "${tpid}" 2>/dev/null || true
          sleep 0.5
        else
          m3_log "警告: tunnel.pid=${tpid} 不是 cloudflared，不杀"
        fi
      fi
      rm -f "${ROOT}/run/tunnel.pid"
    fi
    : > "${ROOT}/logs/tunnel.log"
    nohup cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:${PORT}" > "${ROOT}/logs/tunnel.log" 2>&1 &
    echo $! > "${ROOT}/run/tunnel.pid"
    url=""
    i=0
    while [[ ${i} -lt 30 ]]; do
      i=$((i + 1))
      url=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "${ROOT}/logs/tunnel.log" 2>/dev/null | head -n 1 || true)
      [[ -n "${url}" ]] && break
      sleep 1
    done
    echo "试用链接: ${url:-没拿到，请看 ${ROOT}/logs/tunnel.log}"
    echo "每次重启隧道域名都会变；换链接前请先导出 JSON。"
  fi
fi

echo "可用 caffeinate -dims 防止 Mac 睡眠断开。"
