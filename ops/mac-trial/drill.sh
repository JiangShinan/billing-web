#!/usr/bin/env bash
# 在 box 上用临时目录 + 127.0.0.1:4500 演练：安装 v1 → 升级 v2 → 坏包自动回滚 → 手动回滚。
# 绝不触碰 4321，也不运行 ops/m3-up.sh。
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "${HERE}/../.." && pwd)
PORT=4500
TRIAL_PID_BEFORE=""

log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')" "$*"; }
die() { echo "演练失败: $*" >&2; exit 1; }

# 记录 4321，结束时对照
if ss -ltn 2>/dev/null | grep -q '127.0.0.1:4321'; then
  TRIAL_PID_BEFORE=$(ss -ltnp 2>/dev/null | sed -n 's/.*127.0.0.1:4321.*pid=\([0-9]*\).*/\1/p' | head -n 1)
  log "演练开始前 4321 在听，pid=${TRIAL_PID_BEFORE:-未知}"
else
  log "警告: 演练开始前 127.0.0.1:4321 没有在听（不是本脚本杀的）"
fi

if python3 -c 'import socket,sys; s=socket.socket(); s.settimeout(0.3); r=s.connect_ex(("127.0.0.1",4500)); s.close(); sys.exit(0 if r==0 else 1)'; then
  die "127.0.0.1:4500 已被占用，拒绝演练，以免误伤"
fi

WORKDIR=$(mktemp -d /tmp/m3-mac-drill.XXXXXX)
ROOT="${WORKDIR}/trial-root"
PKGS="${WORKDIR}/pkgs"
mkdir -p "${ROOT}" "${PKGS}"
RESULTS="${WORKDIR}/results.txt"

cleanup() {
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
  rm -rf "${WORKDIR}"
  local after
  after=$(ss -ltnp 2>/dev/null | sed -n 's/.*127.0.0.1:4321.*pid=\([0-9]*\).*/\1/p' | head -n 1 || true)
  if [[ -n "${TRIAL_PID_BEFORE}" && "${after}" != "${TRIAL_PID_BEFORE}" ]]; then
    echo "警告: 演练结束后 4321 pid 从 ${TRIAL_PID_BEFORE} 变成 ${after:-无}，请人工检查" >&2
  fi
}
trap 'cleanup' EXIT

make_pkg() {
  local ver="$1"
  local kind="$2"
  local dest="${PKGS}/jizhang-mac-trial-${ver}"
  rm -rf "${dest}"
  mkdir -p "${dest}/dist"
  cat > "${dest}/dist/index.html" <<HTML
<!doctype html><html lang="zh-CN"><head>
<meta charset="UTF-8"/>
<meta name="app-version" content="${ver}" />
<title>drill ${ver}</title>
</head><body><p>试用版 ${ver}</p></body></html>
HTML
  python3 - "${dest}/dist/version.json" "${ver}" <<'PY'
import json,sys
ver=sys.argv[2]
open(sys.argv[1],"w",encoding="utf-8").write(json.dumps({"version":ver,"git":"drill","dirty":False,"builtAt":"drill"},ensure_ascii=False,indent=2)+"\n")
PY
  cp "${dest}/dist/version.json" "${dest}/version.json"
  if [[ "${kind}" == "good" ]]; then
    cp "${REPO}/app/scripts/serve.mjs" "${dest}/serve.mjs"
  else
    cat > "${dest}/serve.mjs" <<'BAD'
#!/usr/bin/env node
console.error("intentional failure for rollback drill")
process.exit(1)
BAD
  fi
  cp "${HERE}/m3-update.sh" "${HERE}/m3-rollback.sh" "${HERE}/m3-up-mac.sh" "${HERE}/lib.sh" "${dest}/"
  chmod +x "${dest}"/*.sh "${dest}/serve.mjs"
  tar -C "${PKGS}" --owner=0 --group=0 --numeric-owner -czf "${PKGS}/jizhang-mac-trial-${ver}.tar.gz" "jizhang-mac-trial-${ver}"
  (
    cd "${PKGS}"
    sha256sum "jizhang-mac-trial-${ver}.tar.gz" > "jizhang-mac-trial-${ver}.tar.gz.sha256"
  )
}

expect_ver() {
  local want="$1" body got
  body=$(curl -sS -f --max-time 2 "http://127.0.0.1:${PORT}/version.json")
  got=$(printf '%s' "${body}" | sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)
  [[ "${got}" == "${want}" ]] || die "期望版本 ${want}，实际 ${got:-<空>} body=${body}"
  log "确认当前版本 = ${want}"
}

V1="20260101000001-aaa0001"
V2="20260101000002-bbb0002"
V3="20260101000003-ccc0003"
make_pkg "${V1}" good
make_pkg "${V2}" good
make_pkg "${V3}" bad

PASS=0
fail_step() { echo "FAIL $*" | tee -a "${RESULTS}"; die "$*"; }
pass_step() { echo "PASS $*" | tee -a "${RESULTS}"; PASS=$((PASS + 1)); log "PASS: $*"; }

# 0) pack.sh：脏工作区应拒绝
set +e
pack_out=$("${REPO}/ops/m3-pack.sh" --out-dir "${WORKDIR}/pack-refuse" 2>&1)
pack_rc=$?
set -e
if [[ "${pack_rc}" -ne 0 ]] && printf '%s' "${pack_out}" | grep -q '工作区不干净'; then
  pass_step "pack.sh 默认拒绝脏工作区"
else
  fail_step "pack.sh 应对脏工作区非零退出，实际 rc=${pack_rc}"
fi

# 0b) pack.sh --skip-build --allow-dirty 装配到临时目录（不覆盖 app/dist，不作为交付包）
mkdir -p "${WORKDIR}/fake-dist"
cp -a "${PKGS}/jizhang-mac-trial-${V1}/dist"/. "${WORKDIR}/fake-dist/"
set +e
pack_out=$("${REPO}/ops/m3-pack.sh" --allow-dirty --skip-build --dist "${WORKDIR}/fake-dist" --out-dir "${WORKDIR}/pack-out" 2>&1)
pack_rc=$?
set -e
echo "${pack_out}" >> "${WORKDIR}/pack-log.txt"
if [[ "${pack_rc}" -eq 0 ]] && ls "${WORKDIR}/pack-out"/jizhang-mac-trial-*-dirty.tar.gz >/dev/null 2>&1 && ls "${WORKDIR}/pack-out"/jizhang-mac-trial-*-dirty.tar.gz.sha256 >/dev/null 2>&1; then
  # 再跑一遍更新，确认 pack 产出可被安装（用独立根，避免干扰主演练顺序）
  pack_tar=""
  for f in "${WORKDIR}/pack-out"/jizhang-mac-trial-*-dirty.tar.gz; do
    pack_tar=${f}
    break
  done
  "${HERE}/m3-update.sh" --root "${WORKDIR}/pack-root" --port 4500 --keep 3 "${pack_tar}"
  # pack 探测占用了 4500，先停掉再进入主演练；不要改本脚本的 ROOT 变量。
  if [[ -f "${WORKDIR}/pack-root/run/serve.pid" ]]; then
    pid=$(tr -d ' \n' < "${WORKDIR}/pack-root/run/serve.pid")
    if [[ -n "${pid}" ]] && kill -0 "${pid}" 2>/dev/null; then
      kill "${pid}" 2>/dev/null || true
      sleep 0.3
    fi
    rm -f "${WORKDIR}/pack-root/run/serve.pid"
  fi
  pass_step "pack.sh --skip-build --allow-dirty 产出 tar.gz + sha256，且可安装（随后已停止 4500）"
else
  echo "${pack_out}" >&2
  fail_step "pack.sh --skip-build 失败 rc=${pack_rc}"
fi

# 确认 4500 已空
python3 -c 'import socket,sys,time
s=socket.socket(); s.settimeout(0.3)
# 最多等 2 秒
for i in range(20):
    r=s.connect_ex(("127.0.0.1",4500))
    if r!=0:
        sys.exit(0)
    time.sleep(0.1)
sys.exit(1)' || die "pack 安装测试结束后 4500 仍被占用"

# 1) 安装 v1
"${HERE}/m3-update.sh" --root "${ROOT}" --port "${PORT}" --keep 3 "${PKGS}/jizhang-mac-trial-${V1}.tar.gz"
expect_ver "${V1}"
pass_step "安装 ${V1}"

# 2) 升级 v2
"${HERE}/m3-update.sh" --root "${ROOT}" --port "${PORT}" --keep 3 "${PKGS}/jizhang-mac-trial-${V2}.tar.gz"
expect_ver "${V2}"
pass_step "升级到 ${V2}"

# 3) 坏的 v3：应自动回滚到 v2
set +e
bad_out=$("${HERE}/m3-update.sh" --root "${ROOT}" --port "${PORT}" --keep 3 "${PKGS}/jizhang-mac-trial-${V3}.tar.gz" 2>&1)
bad_rc=$?
set -e
echo "${bad_out}" >> "${WORKDIR}/bad-update.log"
echo "${bad_out}"
if [[ "${bad_rc}" -eq 0 ]]; then
  fail_step "坏包更新应失败，实际成功了"
fi
if ! printf '%s' "${bad_out}" | grep -q '已自动回滚'; then
  fail_step "坏包失败日志里没有「已自动回滚」"
fi
expect_ver "${V2}"
if [[ -d "${ROOT}/releases/${V3}" ]]; then
  fail_step "失败版本 ${V3} 应被删除，但仍在 releases/"
fi
pass_step "升级 ${V3} 健康检查失败并自动回滚到 ${V2}"

# 4) 手动回滚到 v1
"${HERE}/m3-rollback.sh" --root "${ROOT}"
expect_ver "${V1}"
pass_step "手动回滚到 ${V1}"

# 5) 4321 仍然是原进程
after=$(ss -ltnp 2>/dev/null | sed -n 's/.*127.0.0.1:4321.*pid=\([0-9]*\).*/\1/p' | head -n 1 || true)
if [[ -n "${TRIAL_PID_BEFORE}" && "${after}" != "${TRIAL_PID_BEFORE}" ]]; then
  fail_step "4321 pid 被改动: before=${TRIAL_PID_BEFORE} after=${after}"
fi
# 4500 仍应由 v1 在听（cleanup 会停）
python3 -c 'import socket,sys; s=socket.socket(); s.settimeout(0.3); r=s.connect_ex(("127.0.0.1",4500)); s.close(); sys.exit(0 if r==0 else 1)' \
  || fail_step "演练结束前 4500 应仍在提供 v1 服务"
pass_step "4321 原进程未动（pid=${TRIAL_PID_BEFORE:-无}），演练只占用 4500"

echo
echo "==== 演练摘要 ===="
cat "${RESULTS}"
echo "通过步骤: ${PASS}"
echo "临时目录: ${WORKDIR}（脚本退出后删除）"
echo "==== 结束 ===="
