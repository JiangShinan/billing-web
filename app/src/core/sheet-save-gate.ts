/** 记一笔面板的保存门闩：从按下保存的那一刻锁住，直到成功关闭、再记复位，或写入失败解锁。 */
export type SheetSavePhase = 'idle' | 'busy' | 'closing';

export function tryBeginSave(phase: SheetSavePhase): SheetSavePhase | null {
  if (phase !== 'idle') return null;
  return 'busy';
}

export function resolveSave(result: 'fail' | 'again' | 'close'): SheetSavePhase {
  // 成功并关闭：保持锁定直到面板卸载，避免 180ms 动画期间再次保存（BUG-M3-01）
  if (result === 'close') return 'closing';
  // 失败或再记成功：解锁，允许重试 / 记下一笔
  return 'idle';
}
