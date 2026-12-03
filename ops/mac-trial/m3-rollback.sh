#!/usr/bin/env bash
# 把局域网试用版切回上一成功版本，重启静态服务并校验版本号。无需 root。
# 用法：./m3-rollback.sh --root ~/jizhang-trial
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=lib.sh
# shellcheck source-path=SCRIPTDIR
. "${HERE}/lib.sh"

usage() {
  cat <<'USAGE'
用法: m3-rollback.sh --root <试用根目录>

切回 HISTORY 中的上一成功版本，重启静态服务（沿用上次的 --port / --host）并校验版本号。
USAGE
}

ROOT=""
PORT=""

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

[[ -n "${ROOT}" ]] || { usage; exit 2; }
[[ -d "${ROOT}" ]] || m3_die "找不到试用根目录: ${ROOT}"
ROOT=$(cd "${ROOT}" && pwd)

m3_load_port
m3_load_host
m3_acquire_lock
trap 'm3_release_lock' EXIT

CUR=$(m3_history_current || true)
PREV=$(m3_history_previous || true)
[[ -n "${PREV}" ]] || m3_die "没有上一版可回滚（当前: ${CUR:-<无>}）"
[[ -d "${ROOT}/releases/${PREV}" ]] || m3_die "上一版目录不存在: releases/${PREV}"
m3_log "准备回滚: ${CUR:-?} → ${PREV}（端口 ${PORT}）"

m3_stop_serve || m3_die "无法安全停止当前服务，回滚中止"
m3_switch_current "${PREV}"
m3_start_serve
if ! m3_health_check "${PREV}"; then
  m3_die "已切到 ${PREV}，但健康检查失败，请看 ${ROOT}/logs/serve.log（HISTORY 尚未改动）"
fi
m3_history_pop || m3_die "健康检查已通过，但写入 HISTORY 失败，请人工检查 ${ROOT}/HISTORY"

echo
echo "回滚成功"
echo "  版本: ${PREV}"
echo "  本机: http://127.0.0.1:${PORT}/"
if [[ "${HOST}" != "127.0.0.1" ]]; then
  echo "  监听: ${HOST}:${PORT}（局域网请用 http://<本机局域网IP>:${PORT}/）"
fi
if [[ -n "${CUR}" ]]; then
  echo "  已离开: ${CUR}（若仍在 releases/ 下，必要时可再更新回去）"
fi
