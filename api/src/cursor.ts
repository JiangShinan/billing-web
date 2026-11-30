import { ApiError } from './errors';

/** 游标对客户端不透明：base64url("v1.<epoch>.<seq>") */
export interface Cursor { epoch: number; seq: number }

const b64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function encodeCursor(c: Cursor): string {
  return b64url(`v1.${c.epoch}.${c.seq}`);
}

export function decodeCursor(raw: string): Cursor {
  try {
    const s = atob(raw.replace(/-/g, '+').replace(/_/g, '/'));
    const m = /^v1\.(\d{1,9})\.(\d{1,15})$/.exec(s);
    if (m) return { epoch: Number(m[1]), seq: Number(m[2]) };
  } catch { /* fallthrough */ }
  throw new ApiError(400, 'CURSOR_INVALID', '游标格式无效');
}
