#!/usr/bin/env bash
# 记账App Mac 局域网试用：公共函数。由同目录的 m3-update.sh / m3-rollback.sh / m3-up-mac.sh source。
# 兼容 macOS bash 3.2 与 Linux bash；不依赖 GNU 专有参数，不需要 root。
# shellcheck shell=bash

# 调用方应先 set -euo pipefail，再 source 本文件。

m3_log() {
  local ts
  ts=$(date '+%Y-%m-%d %H:%M:%S %Z')
  printf '%s %s\n' "${ts}" "$*"
  if [[ -n "${ROOT:-}" && -d "${ROOT:-}" ]]; then
    mkdir -p "${ROOT}/logs"
    printf '%s %s\n' "${ts}" "$*" >> "${ROOT}/logs/update.log"
  fi
}

m3_die() {
  m3_log "错误: $*" >&2
  exit 1
}

m3_read_version() {
  local f="$1"
  [[ -f "${f}" ]] || return 1
  sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "${f}" | head -n 1
}

m3_valid_version() {
  local v="$1"
  [[ "${v}" =~ ^[0-9]{14}-[0-9a-f]{7,12}(-dirty)?$ ]]
}

m3_sha256_verify() {
  local pkg="$1"
  local sumfile="$2"
  [[ -f "${pkg}" ]] || m3_die "找不到压缩包: ${pkg}"
  [[ -f "${sumfile}" ]] || m3_die "找不到校验文件: ${sumfile}（拒绝安装未校验的包）"
  local pkgdir pkgbase
  pkgdir=$(cd "$(dirname "${pkg}")" && pwd)
  pkgbase=$(basename "${pkg}")
  (
    cd "${pkgdir}" || exit 1
    if command -v sha256sum >/dev/null 2>&1; then
      sha256sum -c "$(basename "${sumfile}")"
    elif command -v shasum >/dev/null 2>&1; then
      shasum -a 256 -c "$(basename "${sumfile}")"
    else
      echo "错误: 系统没有 sha256sum / shasum" >&2
      exit 1
    fi
  ) || m3_die "SHA256 校验失败，已中止（未解压）"
  m3_log "SHA256 校验通过: ${pkgbase}"
}

m3_port_busy() {
  local p="$1"
  python3 -c 'import socket,sys; p=int(sys.argv[1]); s=socket.socket(); s.settimeout(0.3); r=s.connect_ex(("127.0.0.1",p)); s.close(); sys.exit(0 if r==0 else 1)' "${p}"
}

m3_wait_port_free() {
  local p="$1" n=0
  while m3_port_busy "${p}"; do
    n=$((n + 1))
    [[ ${n} -lt 30 ]] || return 1
    sleep 0.1
  done
  return 0
}

m3_load_port() {
  if [[ -z "${PORT:-}" ]]; then
    if [[ -f "${ROOT}/run/port" ]]; then
      PORT=$(tr -d ' \n' < "${ROOT}/run/port")
    else
      PORT=4321
    fi
  fi
  [[ "${PORT}" =~ ^[0-9]+$ ]] || m3_die "端口不合法: ${PORT}"
  if [[ "${PORT}" -lt 1024 || "${PORT}" -gt 65535 ]]; then
    m3_die "端口超出范围（需要 1024–65535，且无需 root）: ${PORT}"
  fi
}

m3_save_port() {
  mkdir -p "${ROOT}/run"
  printf '%s\n' "${PORT}" > "${ROOT}/run/port"
}

m3_valid_host() {
  local h="$1"
  local o
  [[ "${h}" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || return 1
  # shellcheck disable=SC2086
  set -- ${h//./ }
  [[ $# -eq 4 ]] || return 1
  for o in "$1" "$2" "$3" "$4"; do
    [[ "${o}" =~ ^[0-9]+$ ]] || return 1
    [[ "${o}" -ge 0 && "${o}" -le 255 ]] || return 1
  done
  return 0
}

m3_load_host() {
  if [[ -z "${HOST:-}" ]]; then
    if [[ -f "${ROOT}/run/host" ]]; then
      HOST=$(tr -d ' \n' < "${ROOT}/run/host")
    else
      HOST=127.0.0.1
    fi
  fi
  m3_valid_host "${HOST}" || m3_die "host 不合法（需要 IPv4 地址，默认 127.0.0.1，局域网试用传 0.0.0.0）: ${HOST}"
}

m3_save_host() {
  mkdir -p "${ROOT}/run"
  printf '%s\n' "${HOST}" > "${ROOT}/run/host"
}

m3_acquire_lock() {
  mkdir -p "${ROOT}/run"
  local n=0
  while ! mkdir "${ROOT}/run/lock" 2>/dev/null; do
    n=$((n + 1))
    [[ ${n} -lt 50 ]] || m3_die "已有更新或回滚在进行（${ROOT}/run/lock），请稍后再试"
    sleep 0.1
  done
  printf '%s\n' "$$" > "${ROOT}/run/lock/pid"
}

m3_release_lock() {
  if [[ -n "${ROOT:-}" && -d "${ROOT:-}/run/lock" ]]; then
    rm -f "${ROOT}/run/lock/pid"
    rmdir "${ROOT}/run/lock" 2>/dev/null || rm -rf "${ROOT}/run/lock"
  fi
}

m3_pid_is_our_serve() {
  local pid="$1"
  local cmd=""
  if [[ -r "/proc/${pid}/cmdline" ]]; then
    cmd=$(tr '\0' ' ' < "/proc/${pid}/cmdline" 2>/dev/null || true)
  else
    cmd=$(ps -p "${pid}" -o command= 2>/dev/null || ps -p "${pid}" -o args= 2>/dev/null || true)
  fi
  [[ -n "${cmd}" ]] || return 1
  printf '%s' "${cmd}" | grep -q 'serve.mjs' || return 1
  printf '%s' "${cmd}" | grep -qE "(^|[[:space:]])${PORT}([[:space:]]|$)" || return 1
  return 0
}

m3_stop_serve() {
  local pidfile="${ROOT}/run/serve.pid"
  if [[ ! -f "${pidfile}" ]]; then
    return 0
  fi
  local pid
  pid=$(tr -d ' \n' < "${pidfile}" || true)
  if [[ -z "${pid}" || ! "${pid}" =~ ^[0-9]+$ ]]; then
    rm -f "${pidfile}"
    return 0
  fi
  if ! kill -0 "${pid}" 2>/dev/null; then
    rm -f "${pidfile}"
    return 0
  fi
  if ! m3_pid_is_our_serve "${pid}"; then
    m3_log "警告: ${pidfile} 中的 pid ${pid} 不是本实例的 serve.mjs（端口 ${PORT}），拒绝杀进程，以免误伤其他服务"
    return 1
  fi
  m3_log "停止静态服务 pid=${pid} port=${PORT}"
  kill "${pid}" 2>/dev/null || true
  local n=0
  while kill -0 "${pid}" 2>/dev/null && [[ ${n} -lt 25 ]]; do
    sleep 0.1
    n=$((n + 1))
  done
  if kill -0 "${pid}" 2>/dev/null; then
    kill -KILL "${pid}" 2>/dev/null || true
    sleep 0.1
  fi
  rm -f "${pidfile}"
  m3_wait_port_free "${PORT}" || m3_die "停止后 127.0.0.1:${PORT} 仍被占用"
  return 0
}

m3_start_serve() {
  if [[ ! -L "${ROOT}/current" && ! -d "${ROOT}/current" ]]; then
    m3_log "错误: 没有 current，无法启动"
    return 1
  fi
  if [[ ! -d "${ROOT}/current/dist" || ! -f "${ROOT}/current/serve.mjs" ]]; then
    m3_log "错误: current 里缺少 dist/ 或 serve.mjs"
    return 1
  fi
  if ! command -v node >/dev/null 2>&1; then
    m3_log "错误: 需要 Node.js ≥18，并且 node 在 PATH 里"
    return 1
  fi
  mkdir -p "${ROOT}/run" "${ROOT}/logs"
  if [[ -f "${ROOT}/run/serve.pid" ]]; then
    m3_stop_serve || return 1
  fi
  if m3_port_busy "${PORT}"; then
    m3_log "错误: 127.0.0.1:${PORT} 已被占用，且不是本实例。为避免误杀其他服务（例如试用静态服务 4321），请换 --port 或手工检查后重试"
    return 1
  fi
  m3_load_host
  (
    cd "${ROOT}/current" || exit 1
    if grep -q -- '--host' serve.mjs 2>/dev/null; then
      nohup node serve.mjs --host "${HOST}" "${PORT}" >> "${ROOT}/logs/serve.log" 2>&1 &
    else
      if [[ "${HOST}" != "127.0.0.1" ]]; then
        echo "当前 serve.mjs 不支持 --host，无法监听 ${HOST}" >&2
        exit 1
      fi
      nohup node serve.mjs "${PORT}" >> "${ROOT}/logs/serve.log" 2>&1 &
    fi
    echo $! > "${ROOT}/run/serve.pid"
  )
  local pid
  pid=$(tr -d ' \n' < "${ROOT}/run/serve.pid")
  sleep 0.15
  if [[ -z "${pid}" ]] || ! kill -0 "${pid}" 2>/dev/null; then
    m3_log "错误: 静态服务启动失败，请看 ${ROOT}/logs/serve.log"
    rm -f "${ROOT}/run/serve.pid"
    return 1
  fi
  m3_save_port
  m3_save_host
  m3_log "已启动静态服务 pid=${pid} 监听 ${HOST}:${PORT}（本机 http://127.0.0.1:${PORT}/）"
  return 0
}

m3_health_check() {
  local expected="$1"
  local i=0 body got code
  command -v curl >/dev/null 2>&1 || m3_die "需要 curl"
  while [[ ${i} -lt 25 ]]; do
    i=$((i + 1))
    body=$(curl -sS -f --max-time 2 "http://127.0.0.1:${PORT}/version.json" 2>/dev/null || true)
    if [[ -n "${body}" ]]; then
      got=$(printf '%s' "${body}" | sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)
      code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:${PORT}/" 2>/dev/null || true)
      if [[ "${got}" == "${expected}" && "${code}" == "200" ]]; then
        m3_log "健康检查通过: version=${got} http=${code}"
        return 0
      fi
    fi
    sleep 0.2
  done
  m3_log "健康检查失败: 期望 version=${expected}，实际响应对不上或服务未起来（见 ${ROOT}/logs/serve.log）"
  return 1
}

m3_history_file() {
  printf '%s\n' "${ROOT}/HISTORY"
}

m3_history_current() {
  if [[ -f "$(m3_history_file)" ]]; then
    awk 'NF { v=$0 } END { print v }' "$(m3_history_file)"
  fi
}

m3_history_previous() {
  if [[ -f "$(m3_history_file)" ]]; then
    awk 'NF { prev=cur; cur=$0 } END { print prev }' "$(m3_history_file)"
  fi
}

m3_history_append() {
  local v="$1"
  local f tmp
  f=$(m3_history_file)
  if [[ -f "${f}" ]] && awk -v ver="${v}" 'NF && $0==ver { found=1 } END { exit found ? 0 : 1 }' "${f}"; then
    tmp="${f}.tmp.$$"
    awk -v ver="${v}" 'NF && $0!=ver { print }' "${f}" > "${tmp}"
    printf '%s\n' "${v}" >> "${tmp}"
    mv -f "${tmp}" "${f}"
  else
    printf '%s\n' "${v}" >> "${f}"
  fi
}

m3_history_pop() {
  local f tmp
  f=$(m3_history_file)
  [[ -f "${f}" ]] || return 1
  tmp="${f}.tmp.$$"
  awk 'NF { a[++n]=$0 } END { if (n<=1) exit 1; for (i=1;i<n;i++) print a[i] }' "${f}" > "${tmp}" || {
    rm -f "${tmp}"
    return 1
  }
  mv -f "${tmp}" "${f}"
}

m3_switch_current() {
  local ver="$1"
  [[ -d "${ROOT}/releases/${ver}" ]] || m3_die "没有这个版本目录: releases/${ver}"
  ln -sfn "releases/${ver}" "${ROOT}/current"
  local resolved
  resolved=$(cd "${ROOT}/current" && pwd -P)
  [[ "${resolved}" == "${ROOT}/releases/${ver}" ]] || m3_die "切换 current 失败（解析结果: ${resolved}）"
  m3_log "current -> releases/${ver}"
}

m3_prune_releases() {
  local keep="${KEEP:-3}"
  [[ "${keep}" =~ ^[0-9]+$ && "${keep}" -ge 1 ]] || keep=3
  local cur keep_file d name
  cur=$(m3_history_current)
  keep_file="${ROOT}/run/keep.$$"
  mkdir -p "${ROOT}/run"
  : > "${keep_file}"
  if [[ -f "$(m3_history_file)" ]]; then
    awk -v k="${keep}" 'NF { a[++n]=$0 } END { start=n-k+1; if (start<1) start=1; for (i=start;i<=n;i++) print a[i] }' "$(m3_history_file)" > "${keep_file}"
  fi
  if [[ -n "${cur}" ]]; then
    printf '%s\n' "${cur}" >> "${keep_file}"
  fi
  if [[ -d "${ROOT}/releases" ]]; then
    for d in "${ROOT}/releases"/*; do
      [[ -d "${d}" ]] || continue
      name=$(basename "${d}")
      if awk -v n="${name}" '$0==n { found=1 } END { exit found ? 0 : 1 }' "${keep_file}"; then
        continue
      fi
      m3_log "清理旧版本: releases/${name}"
      rm -rf "${d}"
    done
  fi
  rm -f "${keep_file}"
}

m3_copy_scripts() {
  local src="$1"
  local s
  for s in m3-update.sh m3-rollback.sh m3-up-mac.sh lib.sh; do
    if [[ -f "${src}/${s}" ]]; then
      cp "${src}/${s}" "${ROOT}/${s}"
      chmod +x "${ROOT}/${s}" 2>/dev/null || true
    fi
  done
}

m3_current_version() {
  if [[ -f "${ROOT}/current/version.json" ]]; then
    m3_read_version "${ROOT}/current/version.json"
  elif [[ -f "${ROOT}/current/dist/version.json" ]]; then
    m3_read_version "${ROOT}/current/dist/version.json"
  fi
}
