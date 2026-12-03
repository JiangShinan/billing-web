/** 操作级错误的人话原因（§3A.5 / 31d2787）。界面不出现异常名或原始消息。 */
export const USER_ERROR_REASON = {
  quota: '手机存储空间不足，清理后重试',
  dbClosed: '数据库被系统关闭，请重新打开 App',
  /** JSON 解析失败（设计 §3A.5）；下一步另加「请重新选择文件」 */
  badBackup: '文件不是有效的备份',
  /** 别的 App 导出的 JSON */
  otherApp: '不是记账 App 导出的备份',
  /** 超过备份体积上限（5,242,880 字节） */
  tooLarge: '文件超过 5 MB',
  fallback: '出了点问题，请再试一次',
} as const;

/** 恢复 / 选文件类错误的下一步。原因本身没有下一步时补上，拼成 §3A.5 的「原因，下一步」 */
const REPICK = '请重新选择文件';

function parts(err: unknown, depth = 0): string[] {
  if (depth > 5 || err == null) return [];
  if (typeof err === 'string') return [err];
  if (typeof err !== 'object') return [String(err)];
  const o = err as { name?: unknown; message?: unknown; cause?: unknown; inner?: unknown };
  const out: string[] = [];
  if (typeof o.name === 'string') out.push(o.name);
  if (typeof o.message === 'string') out.push(o.message);
  out.push(...parts(o.cause, depth + 1), ...parts(o.inner, depth + 1));
  return out;
}

function withNext(reason: string, next: string): string {
  return reason.includes(next) ? reason : `${reason}，${next}`;
}

export function mapUserErrorReason(err: unknown): string {
  const blob = parts(err).join(' ');
  if (/QuotaExceeded|NS_ERROR_DOM_QUOTA/i.test(blob)) return USER_ERROR_REASON.quota;
  if (/InvalidStateError|DatabaseClosedError|database is closed|Database has been closed/i.test(blob)) {
    return USER_ERROR_REASON.dbClosed;
  }
  // 恢复失败：backup.ts 抛的是给人看的中文原因，不能再落到兜底「出了点问题」（58e01c2 回归）
  if (/文件超过 5 MB/.test(blob)) return withNext(USER_ERROR_REASON.tooLarge, REPICK);
  if (/不是记账 App 导出/.test(blob)) return withNext(USER_ERROR_REASON.otherApp, REPICK);
  if (/文件不是有效的\s*(JSON|备份)|not valid JSON|JSON\.parse|Unexpected token|is not valid JSON/i.test(blob)) {
    return withNext(USER_ERROR_REASON.badBackup, REPICK);
  }
  return USER_ERROR_REASON.fallback;
}

/** 主句：「〈动作〉失败：〈人能看懂的原因〉，〈下一步〉」。 */
export function userFacingError(action: string, err: unknown): string {
  return `${action}失败：${mapUserErrorReason(err)}`;
}
