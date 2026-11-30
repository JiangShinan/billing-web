/** 操作级错误的人话原因（§3A.5 / 31d2787）。界面不出现异常名或原始消息。 */
export const USER_ERROR_REASON = {
  quota: '手机存储空间不足，清理后重试',
  dbClosed: '数据库被系统关闭，请重新打开 App',
  badBackup: '文件不是有效的备份',
  fallback: '出了点问题，请再试一次',
} as const;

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

export function mapUserErrorReason(err: unknown): string {
  const blob = parts(err).join(' ');
  if (/QuotaExceeded|NS_ERROR_DOM_QUOTA/i.test(blob)) return USER_ERROR_REASON.quota;
  if (/InvalidStateError|DatabaseClosedError|database is closed|Database has been closed/i.test(blob)) {
    return USER_ERROR_REASON.dbClosed;
  }
  if (/not valid JSON|JSON\.parse|Unexpected token|is not valid JSON/i.test(blob)) return USER_ERROR_REASON.badBackup;
  return USER_ERROR_REASON.fallback;
}

/** 主句：「〈动作〉失败：〈人能看懂的原因〉，〈下一步〉」。 */
export function userFacingError(action: string, err: unknown): string {
  return `${action}失败：${mapUserErrorReason(err)}`;
}
