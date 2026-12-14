import type { CSSProperties } from 'react';
import { barPermille, pctText, type BudgetStatus } from '../core/budget';
import { formatMoney } from '../core/money';

const yuanWords = (cents: number) => `${(Math.abs(cents) / 100).toFixed(2).replace(/\.00$/, '')} 元`;

/** 读屏文字（§7A.2）：“已用 84%，剩余 800 元” / “已超支 120 元” */
export function barText(s: BudgetStatus): string {
  if (s.level === 'over') return `已超支 ${yuanWords(s.over_cents)}`;
  return `${s.level === 'warn' ? '注意：' : ''}已用 ${pctText(s.used_permille)}，剩余 ${yuanWords(s.remaining_cents)}`;
}

/**
 * 预算进度条（design-system §7A.2）：轨道 8px，填充三档（< 80% 墨、80–99% --warn、≥ 100% 满格朱红）；
 * tick 是时间进度（千分），当月才画，刻度是 1px ink-2 竖线，上下各高出 3px。
 */
export function ProgressBar({
  s,
  tick,
  thin,
  testId,
}: {
  s: BudgetStatus;
  tick?: number | null;
  thin?: boolean;
  testId?: string;
}) {
  const fill = barPermille(s);
  return (
    <div
      className={`pbar ${s.level}${thin ? ' thin' : ''}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.floor(fill / 10)}
      aria-valuetext={barText(s)}
      data-testid={testId}
    >
      <i style={{ width: `${fill / 10}%` }} />
      {tick != null && <b className="tick" style={{ '--x': `${tick / 10}%` } as CSSProperties} aria-hidden />}
    </div>
  );
}

/** 明细页概览卡的预算行（§8.6）：一行字 + 2px 细条；没设预算不渲染（由调用方判断） */
export function BudgetLine({ s }: { s: BudgetStatus }) {
  const text =
    s.level === 'over'
      ? `已超支 ${formatMoney(s.over_cents)}`
      : `${s.level === 'warn' ? '注意：' : ''}预算剩余 ${formatMoney(s.remaining_cents)} · 已用 ${pctText(s.used_permille)}`;
  return (
    <div className={`bl ${s.level}`} data-testid="sum-budget">
      <span className="bl-t">{text}</span>
      <span className="bl-bar" aria-hidden>
        <i style={{ width: `${barPermille(s) / 10}%` }} />
      </span>
    </div>
  );
}
