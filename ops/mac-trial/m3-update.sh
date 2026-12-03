#!/usr/bin/env bash
# 在 Mac 上安装或更新局域网试用版：校验 sha256 → 解压到 releases/<版本> → 原子切换 current → 重启静态服务 → 健康检查，失败则自动回滚。
# 无需 root，不连接公司内网。兼容 macOS bash 3.2 / Linux bash。
# 用法：
#   ./m3-update.sh --root ~/jizhang-trial [--port 4321] [--host 127.0.0.1] [--keep 3] /path/to/jizhang-mac-trial-<版本>.tar.gz
# 校验文件须与压缩包同目录，文件名为 <压缩包名>.sha256。
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=lib.sh
# shellcheck source-path=SCRIPTDIR
. "${HERE}/lib.sh"

usage() {
  cat <<'USAGE'
用法: m3-update.sh --root <试用根目录> [--port 4321] [--host 127.0.0.1] [--keep 3] <包.tar.gz>

  --root DIR   试用根目录（首次安装会创建）。建议 ~/jizhang-trial
  --port N     静态服务端口。首次安装默认 4321；已安装则沿用上次
  --host ADDR  监听地址，默认 127.0.0.1；局域网访问请传 0.0.0.0。已安装则沿用上次
  --keep N     保留最近 N 个成功版本（默认 3）
  包文件旁边必须有同名的 .sha256 校验文件

示例:
  ./m3-update.sh --root ~/jizhang-trial ./jizhang-mac-trial-20261130120000-abc1234.tar.gz
USAGE
}

ROOT=""
PORT=""
HOST=""
KEEP=3
PKG=""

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
    --keep)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      KEEP=$2
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    --)
      shift
      break
      ;;
    -*)
      echo "未知参数: $1" >&2
      usage
      exit 2
      ;;
    *)
      if [[ -n "${PKG}" ]]; then
        echo "只能指定一个压缩包" >&2
        usage
        exit 2
      fi
      PKG=$1
      shift
      ;;
  esac
done

if [[ -z "${ROOT}" || -z "${PKG}" ]]; then
  usage
  exit 2
fi

[[ -f "${PKG}" ]] || m3_die "找不到压缩包: ${PKG}"
# 转成绝对路径，后面会 cd
PKG=$(cd "$(dirname "${PKG}")" && pwd)/$(basename "${PKG}")
SUMFILE="${PKG}.sha256"
ROOT=$(mkdir -p "${ROOT}" && cd "${ROOT}" && pwd)

mkdir -p "${ROOT}/releases" "${ROOT}/run" "${ROOT}/logs"
m3_load_port
m3_load_host
m3_acquire_lock
trap 'm3_release_lock' EXIT

m3_sha256_verify "${PKG}" "${SUMFILE}"

STAGE=$(mktemp -d "${TMPDIR:-/tmp}/m3-update.XXXXXX")
cleanup_stage() {
  rm -rf "${STAGE}"
  m3_release_lock
}
trap 'cleanup_stage' EXIT

# 拒绝绝对路径和 .. ，且必须是单一顶层目录
python3 - "${PKG}" <<'PY'
import sys, tarfile
path = sys.argv[1]
top = set()
with tarfile.open(path, "r:gz") as tf:
    for m in tf.getmembers():
        name = m.name.replace("\\", "/")
        if name.startswith("/") or name.startswith("../") or "/../" in name or name == "..":
            print("错误: 压缩包包含非法路径: " + name, file=sys.stderr)
            sys.exit(1)
        parts = [p for p in name.split("/") if p and p != "."]
        if not parts:
            continue
        top.add(parts[0])
if len(top) != 1:
    print("错误: 压缩包必须恰好有一个顶层目录，实际: " + ", ".join(sorted(top) or ["<空>"]), file=sys.stderr)
    sys.exit(1)
PY

tar -xzf "${PKG}" -C "${STAGE}"
TOP=$(printf '%s\n' "${STAGE}"/*)
[[ -d "${TOP}" ]] || m3_die "解压后没有顶层目录"
[[ -f "${TOP}/version.json" && -d "${TOP}/dist" && -f "${TOP}/serve.mjs" ]] || m3_die "压缩包内容不完整（需要 version.json、dist/、serve.mjs）"

VER=$(m3_read_version "${TOP}/version.json")
[[ -n "${VER}" ]] || m3_die "version.json 里没有 version 字段"
m3_valid_version "${VER}" || m3_die "版本号格式不合法: ${VER}（期望 YYYYMMDDHHMMSS-<git短哈希>，脏工作区带 -dirty）"
# dist 内也要有同一份，健康检查读的是 /version.json
if [[ ! -f "${TOP}/dist/version.json" ]]; then
  cp "${TOP}/version.json" "${TOP}/dist/version.json"
fi
DISTVER=$(m3_read_version "${TOP}/dist/version.json")
[[ "${DISTVER}" == "${VER}" ]] || m3_die "dist/version.json 与包根 version.json 不一致"

if [[ -e "${ROOT}/releases/${VER}" ]]; then
  m3_die "releases/${VER} 已存在，拒绝覆盖。若要重装请先换版本号或手工删掉该目录"
fi

OLD=$(m3_history_current || true)
m3_log "准备安装 ${VER}（当前: ${OLD:-<空，首次安装>}，端口: ${PORT}）"

mv "${TOP}" "${ROOT}/releases/${VER}"

# 停服务 → 切链 → 启动 → 健康检查；失败则切回 OLD
m3_stop_serve || m3_die "无法安全停止旧进程，更新中止（新版本已落在 releases/${VER}，current 未改）"
m3_switch_current "${VER}"
if ! m3_start_serve; then
  m3_log "新版本启动失败"
  if [[ -n "${OLD}" && -d "${ROOT}/releases/${OLD}" ]]; then
    m3_log "自动回滚到 ${OLD}"
    m3_switch_current "${OLD}"
    m3_start_serve
    if m3_health_check "${OLD}"; then
      rm -rf "${ROOT}/releases/${VER}"
      m3_die "新版本 ${VER} 启动失败，已自动回滚到 ${OLD}，并删除失败的 releases/${VER}"
    fi
    m3_die "新版本 ${VER} 启动失败，且回滚到 ${OLD} 后健康检查仍失败，请看 ${ROOT}/logs/serve.log"
  fi
  m3_die "新版本 ${VER} 启动失败，且没有可回滚的上一版"
fi

if ! m3_health_check "${VER}"; then
  if [[ -n "${OLD}" && -d "${ROOT}/releases/${OLD}" ]]; then
    m3_log "健康检查失败，自动回滚到 ${OLD}"
    m3_stop_serve || true
    m3_switch_current "${OLD}"
    m3_start_serve
    if m3_health_check "${OLD}"; then
      rm -rf "${ROOT}/releases/${VER}"
      m3_die "新版本 ${VER} 健康检查失败，已自动回滚到 ${OLD}，并删除失败的 releases/${VER}"
    fi
    m3_die "新版本 ${VER} 健康检查失败，且回滚到 ${OLD} 后仍失败，请看 ${ROOT}/logs/serve.log"
  fi
  m3_die "新版本 ${VER} 健康检查失败，且没有可回滚的上一版"
fi

m3_history_append "${VER}"
m3_copy_scripts "${ROOT}/releases/${VER}"
export KEEP
m3_prune_releases

echo
echo "更新成功"
echo "  版本: ${VER}"
echo "  本机: http://127.0.0.1:${PORT}/"
if [[ "${HOST}" != "127.0.0.1" ]]; then
  echo "  监听: ${HOST}:${PORT}（局域网请用 http://<本机局域网IP>:${PORT}/）"
fi
echo "  根目录: ${ROOT}"
if [[ -n "${OLD}" ]]; then
  echo "  上一版: ${OLD}（可用 ./m3-rollback.sh --root ${ROOT} 回滚）"
fi
echo "本脚本只重启静态服务，不会停止或重启 cloudflared。"
echo "换包后若继续用原来的 quick tunnel，域名可以不变（仍指向同一端口）。不要为了这次更新去跑 m3-up-mac.sh --tunnel，那会新开隧道、域名会变，手机上就看不到旧数据。若必须重启隧道，换链接前请先在「我的」里导出 JSON。"
