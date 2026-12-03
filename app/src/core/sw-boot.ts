/** 注册 Service Worker 并接上更新检查 / 提示。从 main.tsx 调用（只在生产构建、浏览器支持时）。 */
import { attachUpdateTriggers, pollForWaiting, runUpdateCheck, syncWaiting } from './sw-update';
import { getUpdateState, markUpdateReady, setCheck } from './update-store';

type RegisterSW = (opts: {
  immediate?: boolean;
  onNeedRefresh?: () => void;
  onRegisteredSW?: (swUrl: string, reg: ServiceWorkerRegistration | undefined) => void;
  onRegisterError?: (e: unknown) => void;
}) => unknown;

let swReg: ServiceWorkerRegistration | undefined;

/** skipWaiting（给 waiting worker 发 SKIP_WAITING，workbox 生成的 sw.js 会响应）→ 新 worker 接管后刷新。数据不动。 */
function applyWaiting(): void {
  let reloaded = false;
  const reload = () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', reload);
  const waiting = swReg?.waiting;
  waiting?.postMessage({ type: 'SKIP_WAITING' });
  setTimeout(reload, waiting ? 5_000 : 300); // 兜底：没收到 controllerchange 也刷新一次
}

/** 「关于」里的「检查更新」 */
export function checkForUpdateNow(current: string): Promise<void> {
  return runUpdateCheck({ current, getReg: () => swReg, apply: applyWaiting });
}

function adopt(reg: ServiceWorkerRegistration) {
  swReg = reg;
  void syncWaiting(reg, applyWaiting);
}

export function bootServiceWorker(registerSW: RegisterSW): void {
  let triggersAttached = false;
  const adoptAndWatch = (reg: ServiceWorkerRegistration) => {
    adopt(reg);
    if (triggersAttached) return;
    triggersAttached = true;
    // 更新检查之后，把新装好的 worker 同步给提示条（不只依赖 workbox 的一次性事件）
    attachUpdateTriggers({ update: () => reg.update().then(() => syncWaiting(reg, applyWaiting)) });
  };

  registerSW({
    immediate: true, // 不等 window load，尽早注册、尽早发现已有的 waiting worker
    onNeedRefresh: () => markUpdateReady(applyWaiting),
    onRegisteredSW: (_url, reg) => {
      if (reg) adoptAndWatch(reg);
    },
    onRegisterError: (e) => {
      console.error('Service Worker 注册失败', e);
      setCheck('idle');
    },
  });

  // 不依赖 workbox 回调：WebKit 刷新后若已有 waiting worker，register() 可能不回，提示会丢
  const getReg = async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) adoptAndWatch(reg);
    return reg;
  };
  pollForWaiting({ getReg, apply: applyWaiting, isReady: () => getUpdateState().ready });
}
