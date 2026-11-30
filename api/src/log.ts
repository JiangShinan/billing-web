/** 结构化日志：只记事件、计数、耗时、错误码；绝不记录金额、备注、交易对方、原始行。 */
export function log(event: string, fields: Record<string, string | number | boolean | null | undefined> = {}): void {
  console.log(JSON.stringify({ event, ts: Date.now(), ...fields }));
}
