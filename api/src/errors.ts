/** 统一错误码（与 api/openapi.yaml 的 ErrorCode 枚举保持一致） */
export type ErrorCode =
  | 'UNAUTHENTICATED' // 401：缺少/无效/过期的 Access JWT
  | 'FORBIDDEN' // 403：JWT 有效但不在白名单，或跨站请求
  | 'VALIDATION_FAILED' // 400：请求结构不合法
  | 'IDEMPOTENCY_KEY_REQUIRED' // 400
  | 'CURSOR_INVALID' // 400
  | 'CURSOR_RESET' // 409：服务端发生覆盖式恢复，客户端须清空游标全量重拉
  | 'SYNC_CONFLICT_RETRY' // 409：并发写入撞上唯一约束，可原样重试
  | 'IDEMPOTENCY_KEY_REUSED' // 422：同一幂等键对应了不同请求体
  | 'PAYLOAD_TOO_LARGE' // 413：请求体或批量条数超限
  | 'UNSUPPORTED_MEDIA_TYPE' // 415
  | 'NOT_FOUND' // 404
  | 'CONFIG_ERROR' // 500：Worker 配置缺失（失败即关闭）
  | 'INTERNAL'; // 500

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: ErrorCode,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export function errorResponse(status: number, code: ErrorCode, message: string, details?: unknown): Response {
  return new Response(JSON.stringify({ error: { code, message, ...(details === undefined ? {} : { details }) } }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
