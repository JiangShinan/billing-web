#!/usr/bin/env bash
# 在 box 上实测：旧 ops/m3-mac 在 127.0.0.1:4500 记一笔 → 换新包后数据仍在（WebKit + Chromium）。
# 不碰 4321，不运行 ops/m3-up.sh。临时文件写在 /tmp，不提交。
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "${HERE}/../.." && pwd)
PORT=4500
PORT_OTHER=4501
PACK="${REPO}/ops/mac-trial/out/jizhang-mac-trial-20261130115652-a58833c.tar.gz"
OLD_DIR="${REPO}/ops/m3-mac"
NODE_RUN=(node "${HERE}/migrate-data-retention.mjs")
# 从 app/ 解析 playwright
export NODE_PATH="${REPO}/app/node_modules${NODE_PATH:+:${NODE_PATH}}"

log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')" "$*"; }
die() { echo "失败: $*" >&2; exit 1; }

[[ -f "${PACK}" && -f "${PACK}.sha256" ]] || die "找不到交付包 ${PACK}"
[[ -d "${OLD_DIR}/dist" && -f "${OLD_DIR}/serve.mjs" ]] || die "找不到旧扁平包 ${OLD_DIR}"

TRIAL_PID_BEFORE=""
if ss -ltn 2>/dev/null | grep -q '127.0.0.1:4321'; then
  TRIAL_PID_BEFORE=$(ss -ltnp 2>/dev/null | sed -n 's/.*127.0.0.1:4321.*pid=\([0-9]*\).*/\1/p' | head -n 1)
  log "开始前 4321 在听，pid=${TRIAL_PID_BEFORE:-未知}"
else
  log "警告: 开始前 4321 没有在听"
fi

port_busy() {
  python3 -c 'import socket,sys; s=socket.socket(); s.settimeout(0.3); r=s.connect_ex(("127.0.0.1",int(sys.argv[1]))); s.close(); sys.exit(0 if r==0 else 1)' "$1"
}
if port_busy "${PORT}"; then die "127.0.0.1:${PORT} 已被占用，拒绝实测"; fi
if port_busy "${PORT_OTHER}"; then die "127.0.0.1:${PORT_OTHER} 已被占用，拒绝实测"; fi

WORKDIR=$(mktemp -d /tmp/m3-migrate-data.XXXXXX)
ROOT="${WORKDIR}/trial-root"
PROFILES="${WORKDIR}/profiles"
LOG="${WORKDIR}/results.jsonl"
mkdir -p "${ROOT}" "${PROFILES}/webkit" "${PROFILES}/chromium"
OLD_PID=""
OTHER_PID=""

cleanup() {
  if [[ -n "${OTHER_PID:-}" ]] && kill -0 "${OTHER_PID}" 2>/dev/null; then
    kill "${OTHER_PID}" 2>/dev/null || true
    sleep 0.2
    kill -KILL "${OTHER_PID}" 2>/dev/null || true
  fi
  if [[ -f "${ROOT}/run/serve.pid" ]]; then
    pid=$(tr -d ' \n' < "${ROOT}/run/serve.pid" || true)
    if [[ -n "${pid:-}" ]] && kill -0 "${pid}" 2>/dev/null; then
      if ps -p "${pid}" -o args= 2>/dev/null | grep -q 'serve.mjs'; then
        kill "${pid}" 2>/dev/null || true
        sleep 0.2
        kill -KILL "${pid}" 2>/dev/null || true
      fi
    fi
  fi
  if [[ -n "${OLD_PID:-}" ]] && kill -0 "${OLD_PID}" 2>/dev/null; then
    kill "${OLD_PID}" 2>/dev/null || true
    sleep 0.2
    kill -KILL "${OLD_PID}" 2>/dev/null || true
  fi
  # 不删除 WORKDIR，便于失败时看日志；成功也打印路径，由调用方决定
  local after
  after=$(ss -ltnp 2>/dev/null | sed -n 's/.*127.0.0.1:4321.*pid=\([0-9]*\).*/\1/p' | head -n 1 || true)
  if [[ -n "${TRIAL_PID_BEFORE}" && "${after}" != "${TRIAL_PID_BEFORE}" ]]; then
    echo "警告: 4321 pid 从 ${TRIAL_PID_BEFORE} 变成 ${after:-无}" >&2
  fi
}
trap 'cleanup' EXIT

start_old() {
  (
    cd "${OLD_DIR}" || exit 1
    nohup node serve.mjs "${PORT}" > "${WORKDIR}/old-serve.log" 2>&1 &
    echo $! > "${WORKDIR}/old-serve.pid"
  )
  OLD_PID=$(tr -d ' \n' < "${WORKDIR}/old-serve.pid")
  local i=0
  while ! port_busy "${PORT}"; do
    i=$((i + 1))
    [[ ${i} -lt 30 ]] || die "旧 serve.mjs 未能在 :${PORT} 起来，见 ${WORKDIR}/old-serve.log"
    sleep 0.1
  done
  log "旧包已在 127.0.0.1:${PORT} 监听 pid=${OLD_PID}"
}

stop_old() {
  if [[ -n "${OLD_PID:-}" ]] && kill -0 "${OLD_PID}" 2>/dev/null; then
    log "停止旧 serve.mjs pid=${OLD_PID}（不碰其他进程）"
    kill "${OLD_PID}" 2>/dev/null || true
    local n=0
    while kill -0 "${OLD_PID}" 2>/dev/null && [[ ${n} -lt 25 ]]; do
      sleep 0.1
      n=$((n + 1))
    done
    if kill -0 "${OLD_PID}" 2>/dev/null; then
      kill -KILL "${OLD_PID}" 2>/dev/null || true
    fi
  fi
  OLD_PID=""
  n=0
  while port_busy "${PORT}"; do
    n=$((n + 1))
    [[ ${n} -lt 30 ]] || die "停止旧服务后 :${PORT} 仍被占用"
    sleep 0.1
  done
}

run_browser() {
  local phase="$1" browser="$2" url="$3"
  log "playwright ${browser} ${phase} ${url}"
  if ! (
    cd "${REPO}/app"
    "${NODE_RUN[@]}" \
      --phase "${phase}" \
      --browser "${browser}" \
      --dir "${PROFILES}/${browser}" \
      --url "${url}" \
      --version "20261130115652-a58833c" \
      --old-asset "index-D1CswPNW.js" \
      --new-asset "index-CbAIXlsA.js"
  ) >>"${LOG}" 2>"${WORKDIR}/${browser}-${phase}.err"; then
    echo "---- ${browser} ${phase} stderr ----" >&2
    cat "${WORKDIR}/${browser}-${phase}.err" >&2
    echo "---- last results ----" >&2
    tail -n 40 "${LOG}" >&2
    die "${browser} ${phase} 失败"
  fi
  # mjs 把 JSON 打到 stdout，已追加进 LOG；同时也写一份 err 若空则好
  if [[ -s "${WORKDIR}/${browser}-${phase}.err" ]]; then
    # playwright 有时把日志打到 stderr 但仍成功
    log "${browser} ${phase} stderr 非空，已保留 ${WORKDIR}/${browser}-${phase}.err"
  fi
}

start_old
for b in webkit chromium; do
  run_browser seed "${b}" "http://127.0.0.1:${PORT}/"
done
stop_old

log "安装新包到临时试用根，端口 ${PORT}"
"${HERE}/m3-update.sh" --root "${ROOT}" --port "${PORT}" --keep 3 "${PACK}"

for b in webkit chromium; do
  run_browser verify "${b}" "http://127.0.0.1:${PORT}/"
done

log "在 ${PORT_OTHER} 再起一份同一新包，验证换 origin 后看不到数据"
(
  cd "${ROOT}/current" || exit 1
  nohup node serve.mjs "${PORT_OTHER}" > "${WORKDIR}/other-serve.log" 2>&1 &
  echo $! > "${WORKDIR}/other-serve.pid"
)
OTHER_PID=$(tr -d ' \n' < "${WORKDIR}/other-serve.pid")
i=0
while ! port_busy "${PORT_OTHER}"; do
  i=$((i + 1))
  [[ ${i} -lt 30 ]] || die ":${PORT_OTHER} 未能起来"
  sleep 0.1
done

for b in webkit chromium; do
  run_browser origin "${b}" "http://127.0.0.1:${PORT_OTHER}/"
done

after=$(ss -ltnp 2>/dev/null | sed -n 's/.*127.0.0.1:4321.*pid=\([0-9]*\).*/\1/p' | head -n 1 || true)
if [[ -n "${TRIAL_PID_BEFORE}" && "${after}" != "${TRIAL_PID_BEFORE}" ]]; then
  die "4321 pid 被改动: before=${TRIAL_PID_BEFORE} after=${after}"
fi

echo
echo "==== 数据保留实测摘要 ===="
python3 - "${LOG}" <<'PY'
import json,sys
from pathlib import Path
ok=True
for line in Path(sys.argv[1]).read_text().splitlines():
    line=line.strip()
    if not line.startswith("{"):
        continue
    try:
        o=json.loads(line)
    except json.JSONDecodeError:
        continue
    status="PASS" if o.get("ok") else "FAIL"
    if not o.get("ok"):
        ok=False
    b=o.get("browser")
    ph=o.get("phase")
    extra=[]
    if ph=="seed":
        idb=o.get("idbAfterSeed") or {}
        extra.append(f"dexie={idb.get('version')} count={idb.get('count')}")
    elif ph=="verify":
        idb=o.get("idb") or {}
        extra.append(f"dexie={idb.get('version')} count={idb.get('count')} meta={o.get('meta')} me={o.get('meVersion')!r} sw={o.get('swHow')} newAsset={o.get('newAssetCached')}")
    elif ph=="origin":
        idb=o.get("idb") or {}
        extra.append(f"count={idb.get('count')} rows={o.get('rowCount')} empty={o.get('emptyVisible')}")
    print(f"{status}  {b} {ph}  " + " ".join(extra))
sys.exit(0 if ok else 1)
PY
echo "完整 JSON 日志: ${LOG}"
echo "临时目录: ${WORKDIR}（脚本退出后进程会停，目录保留以便核对；不提交）"
echo "4321 仍为 pid ${TRIAL_PID_BEFORE:-无}"
echo "==== 结束 ===="
