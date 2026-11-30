/** 「我的」页底部版本号：文案、复制与长按手势。版本字符串由调用方传入（页面读 __APP_VERSION__）。 */

export const COPY_TOAST = '已复制版本号';
export const PRESS_COPY_MS = 500;

export function versionLine(version: string): string {
  return `版本 ${version}`;
}

export function versionAriaLabel(version: string): string {
  return `${versionLine(version)}，长按复制`;
}

export type CopyResult = 'copied' | 'select';

function defaultWriteText(): ((s: string) => Promise<void>) | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const write = navigator.clipboard?.writeText;
  return write ? write.bind(navigator.clipboard) : undefined;
}

/** 复制成功则 'copied'；clipboard 不可用或拒绝时 'select'（让出选中文字），不抛错。 */
export async function copyText(
  text: string,
  opts: {
    writeText?: (s: string) => Promise<void>;
    onCopied?: () => void;
  } = {},
): Promise<CopyResult> {
  const write = opts.writeText ?? defaultWriteText();
  if (!write) return 'select';
  try {
    await write(text);
    opts.onCopied?.();
    return 'copied';
  } catch {
    return 'select';
  }
}

export interface PressCopyHandlers {
  onPointerDown: () => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onClick: (e?: { detail?: number }) => void;
  onKeyDown: (e: { key: string; preventDefault: () => void }) => void;
  cancel: () => void;
}

/** 长按 delay 毫秒复制。手指短按不复制（§8A.1）；键盘回车/空格，以及读屏激活（click.detail === 0）仍可复制。 */
export function createPressCopy(opts: { delay?: number; onCopy: () => void; now?: () => number }): PressCopyHandlers {
  const delay = opts.delay ?? PRESS_COPY_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let copiedByPress = false;

  const clear = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const firePress = () => {
    timer = null;
    copiedByPress = true;
    opts.onCopy();
  };

  return {
    onPointerDown: () => {
      copiedByPress = false;
      clear();
      timer = setTimeout(firePress, delay);
    },
    onPointerUp: clear,
    onPointerCancel: () => {
      clear();
      copiedByPress = false;
    },
    onClick: (e) => {
      if (copiedByPress) {
        copiedByPress = false;
        return;
      }
      // 手指短按 detail >= 1，不复制；键盘/VoiceOver 激活通常是 detail === 0
      if ((e?.detail ?? 0) === 0) opts.onCopy();
    },
    onKeyDown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        opts.onCopy();
      }
    },
    cancel: clear,
  };
}
