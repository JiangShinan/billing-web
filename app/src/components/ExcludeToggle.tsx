/**
 * 「不计入统计」开关（US-14）。逻辑只有一个布尔值，两种外观：
 * - ExcludeChip：记一笔 / 改一笔面板底部那排里的小胶囊（hifi 01-edit 的「不计入」chip，虚线框 = 关，墨底 = 开）；
 * - ExcludeSwitch：操作面板里的一整行开关（和分类编辑的 .switch 同一套）。
 * 不依赖面板本身的结构，搬到别的面板只要传 value / onChange。
 */
interface Props {
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}

export const EXCLUDE_HINT = '代付、报销等：不算进支出、收入、结余和预算';

export function ExcludeChip({ value, onChange, disabled }: Props) {
  return (
    <button
      type="button"
      className={`chip excl-chip${value ? ' on' : ''}`}
      aria-pressed={value}
      aria-label="不计入统计"
      data-testid="exclude-toggle"
      disabled={disabled}
      onClick={() => onChange(!value)}
    >
      不计入
    </button>
  );
}

export function ExcludeSwitch({ value, onChange, disabled }: Props) {
  return (
    <div className="excl-row">
      <span className="m" id="excl-row-l">
        不计入统计
        <small>{EXCLUDE_HINT}</small>
      </span>
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={value}
        aria-labelledby="excl-row-l"
        data-testid="exclude-switch"
        disabled={disabled}
        onClick={() => onChange(!value)}
      />
    </div>
  );
}

/** 明细行 / 列表行上的「不计入」小标（design-system §7A.5：ink-3 框 + ink-2 字） */
export function ExcludeBadge() {
  return (
    <i className="badge excl" data-testid="exclude-badge">
      不计入
    </i>
  );
}
