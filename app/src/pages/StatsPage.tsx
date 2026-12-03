import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Category, Transaction, TxType } from '../core/types';
import {
  categoryTotals,
  compareMonths,
  dailyAverage,
  dailySeries,
  donutSlices,
  formatPermille,
  OTHER,
} from '../core/stats';
import type { Slice } from '../core/stats';
import { monthTotals } from '../core/summary';
import { formatMoney, formatYuan } from '../core/money';
import {
  addMonths,
  dayKey,
  dayOfMonth,
  daysElapsedInMonth,
  daysInMonth,
  monthKey,
  monthRange,
  monthTitle,
  weekday,
} from '../core/time';
import type { DrillTarget } from '../core/drill';
import { monthTransactions } from '../db';
import { useLive } from '../hooks';
import { CategoryDrill } from '../components/CategoryDrill';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import statsArt from '../assets/art/empty-stats-v1.webp';

// 月统计页（design-system §9 + v1.3 §14.6）。纯展示：数据只读 monthTransactions，计算全在 core/stats。
// 宋体（JZ Serif 子集）只用于子集里有的固定字和数字；分类名等动态文字一律 sans。

interface Props {
  now: number;
  cats: Map<string, Category>;
  onError?: (e: unknown) => void;
  /** 下钻页里点一行（App 打开操作单：删除，带撤销） */
  onRowTap?: (t: Transaction) => void;
}

const HIDE: CSSProperties = { display: 'none' };
const TYPE_LABEL: Record<TxType, string> = { expense: '支出', income: '收入' };
const color = (i: number, key: string) => (key === OTHER ? 'var(--c-8)' : `var(--c-${Math.min(i + 1, 7)})`);
const yuanWords = (cents: number) => `${(cents / 100).toFixed(2).replace(/\.00$/, '')} 元`;
const sameDays = (now: number) => {
  const d = dayOfMonth(now);
  return d === 1 ? '1 日' : `1–${d} 日`;
};

/**
 * 统计页 = 月统计（StatsMain，一直挂着，下钻时只隐藏，所以月份、类型、选中、滚动位置都保留）+ 分类下钻页（US-25）。
 * 下钻入口只有 StatsMain 的 onDrill(ids)：排行行在用；环形图 / 图例将来要下钻时调用同一个回调即可，不用改下钻页。
 */
export function StatsPage({ now, cats, onError, onRowTap }: Props) {
  const [drill, setDrill] = useState<DrillTarget | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const saved = useRef({ top: 0, opener: '' });
  const open = (t: DrillTarget) => {
    saved.current = { top: mainRef.current?.scrollTop ?? 0, opener: t.ids.join(',') };
    setDrill(t);
  };
  // 返回：恢复滚动位置，焦点还给点开的那一行
  useLayoutEffect(() => {
    const m = mainRef.current;
    if (drill || !m || !saved.current.opener) return;
    m.scrollTop = saved.current.top;
    m.querySelector<HTMLElement>(`[data-drill-id="${CSS.escape(saved.current.opener)}"]`)?.focus({
      preventScroll: true,
    });
    saved.current.opener = '';
  }, [drill]);
  return (
    <>
      <StatsMain now={now} cats={cats} onError={onError} mainRef={mainRef} hidden={drill !== null} onDrill={open} />
      {drill && (
        <CategoryDrill target={drill} cats={cats} now={now} onBack={() => setDrill(null)} onRowTap={onRowTap} />
      )}
    </>
  );
}

interface MainProps extends Pick<Props, 'now' | 'cats' | 'onError'> {
  mainRef: React.RefObject<HTMLElement | null>;
  hidden: boolean;
  onDrill: (t: DrillTarget) => void;
}
function StatsMain({ now, cats, onError, mainRef, hidden, onDrill }: MainProps) {
  const cur = monthKey(now);
  const [month, setMonth] = useState(cur);
  const [type, setType] = useState<TxType>('expense');
  const [sel, setSel] = useState<string | null>(null);
  const [day, setDay] = useState<number | null>(null);
  const prev = addMonths(month, -1);

  const txs = useLive<Transaction[]>(
    async () => {
      const [a, b] = await Promise.all([monthTransactions(prev), monthTransactions(month)]);
      return a.concat(b);
    },
    [month],
    onError,
  );

  const isCur = month === cur;
  const d = useMemo(() => {
    const all = txs ?? [];
    const [s, e] = monthRange(month);
    const inMonth = all.filter((t) => t.occurred_at >= s && t.occurred_at < e);
    const totals = categoryTotals(inMonth, type);
    const total = totals.reduce((n, c) => n + c.cents, 0);
    const slices = donutSlices(totals, { scale: 1000 });
    const cmp = compareMonths(all, month, now, 'auto', type);
    const series = dailySeries(inMonth, month, type);
    const avg = dailyAverage(series, month, now);
    const mt = monthTotals(inMonth);
    const recorded = new Set(inMonth.filter((t) => t.deleted_at === null).map((t) => dayKey(t.occurred_at))).size;
    const [ps, pe] = monthRange(addMonths(month, -1));
    const prevFull = categoryTotals(all, type, [ps, pe]).reduce((n, c) => n + c.cents, 0);
    return { totals, total, slices, cmp, series, avg, mt, recorded, prevFull };
  }, [txs, month, type, now]);

  const elapsed = daysElapsedInMonth(month, now);
  const thin = isCur && (elapsed < 7 || d.recorded < 7);
  const loading = txs === undefined;
  const empty = !loading && d.total <= 0;
  const label = TYPE_LABEL[type];

  const go = (n: number) => {
    setMonth((m) => addMonths(m, n));
    setSel(null);
    setDay(null);
  };
  const switchType = (t: TxType) => {
    setType(t);
    setSel(null);
  };

  const cmpLine = (() => {
    const c = d.cmp;
    if (c.prev === 0) return '上月没有记录';
    const basis = c.basis === 'same-period' ? `比上月同期（${sameDays(now)}）` : `比 ${Number(prev.slice(5))} 月全月`;
    if (c.diff === 0) return `${basis}持平`;
    const pct = c.permille === null ? '' : `（${formatPermille(c.permille, { decimals: 1, sign: true })}）`;
    return `${basis}${c.diff > 0 ? '多' : '少'} ${formatMoney(Math.abs(c.diff))}${pct}`;
  })();

  return (
    <main className="scroll stats" aria-labelledby="stats-title" ref={mainRef} style={hidden ? HIDE : undefined}>
      <header className="hd rise">
        <h1 id="stats-title">统计</h1>
        <div className="msw" role="group" aria-label="切换月份">
          <button type="button" aria-label="上个月" onClick={() => go(-1)}>
            <Icon name="left" />
          </button>
          <b aria-live="polite">
            {month.slice(0, 4) !== cur.slice(0, 4) && <small>{month.slice(0, 4)}年</small>}
            {monthTitle(month)}
          </b>
          <button type="button" aria-label="下个月" onClick={() => go(1)} disabled={month >= cur}>
            <Icon name="right" />
          </button>
        </div>
      </header>
      <div className="st-seg rise" style={{ '--i': 1 } as CSSProperties}>
        <div className="seg" role="group" aria-label="统计类型">
          {(['expense', 'income'] as const).map((t) => (
            <button key={t} type="button" aria-pressed={type === t} onClick={() => switchType(t)}>
              {TYPE_LABEL[t]}
            </button>
          ))}
        </div>
      </div>

      {empty ? (
        <EmptyState
          glyph="统"
          title={`这个月还没有${label}`}
          desc={`记上几笔之后，这里会出现分类占比和每日走势`}
          art={statsArt}
          testId="stats-empty"
        />
      ) : (
        <>
          <Overview
            loading={loading}
            type={type}
            label={label}
            month={month}
            total={d.total}
            slices={d.slices}
            cats={cats}
            sel={sel}
            onSel={setSel}
            cmp={d.cmp.permille}
            cmpLine={cmpLine}
            other={type === 'expense' ? d.mt.income : d.mt.expense}
            balance={d.mt.balance}
            recorded={d.recorded}
            elapsed={elapsed}
          />
          {thin && !loading && (
            <section className="card st-thin rise" style={{ '--i': 3 } as CSSProperties} aria-label="数据不足 7 天">
              <h2>数据不足 7 天</h2>
              <p>先看看上月同期（{sameDays(now)}）：</p>
              <div className="st-thin-row">
                <span>
                  <span className="kl">上月同期{label}</span>
                  <b className="num">{formatMoney(d.cmp.prev)}</b>
                </span>
                <span>
                  <span className="kl">本月{label}</span>
                  <b className="num">{formatMoney(d.cmp.cur)}</b>
                </span>
              </div>
              <p className="st-thin-foot">
                {d.cmp.prev === 0
                  ? '上月同期没有记录'
                  : d.cmp.diff === 0
                    ? '和上月同期持平'
                    : `本月${d.cmp.diff > 0 ? '多' : '少'} ${formatMoney(Math.abs(d.cmp.diff))}`}
                {d.prevFull > 0 ? ` · 上月全月 ${formatMoney(d.prevFull)}` : ''}
              </p>
            </section>
          )}
          {!loading && (
            <Ranking
              type={type}
              total={d.total}
              totals={d.totals}
              slices={d.slices}
              cats={cats}
              cmp={d.cmp}
              basis={d.cmp.basis}
              onDrill={(ids) => onDrill({ ids, type, month })}
            />
          )}
          {!loading && (
            <Daily month={month} now={now} label={label} series={d.series} avg={d.avg} day={day} onDay={setDay} />
          )}
        </>
      )}
    </main>
  );
}

/* ---------- 总览 + 环形图 ---------- */

function arc(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number) {
  const p = (r: number, a: number) => `${(cx + r * Math.sin(a)).toFixed(2)} ${(cy - r * Math.cos(a)).toFixed(2)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(r1, a0)}A${r1} ${r1} 0 ${large} 1 ${p(r1, a1)}L${p(r0, a1)}A${r0} ${r0} 0 ${large} 0 ${p(r0, a0)}Z`;
}

function Overview(props: {
  loading: boolean;
  type: TxType;
  label: string;
  month: string;
  total: number;
  slices: Slice[];
  cats: Map<string, Category>;
  sel: string | null;
  onSel: (k: string | null) => void;
  cmp: number | null;
  cmpLine: string;
  other: number;
  balance: number;
  recorded: number;
  elapsed: number;
}) {
  const { loading, type, label, month, total, slices, cats, sel, onSel } = props;
  const name = (k: string) => (k === OTHER ? '其他' : (cats.get(k)?.name ?? '未分类'));
  const picked = slices.find((s) => s.key === sel) ?? null;
  const R1 = 84,
    R0 = 56,
    C = 100;
  let acc = 0;
  const shapes = slices.map((s, i) => {
    const a0 = (acc / 1000) * 2 * Math.PI;
    acc += s.share;
    const a1 = (acc / 1000) * 2 * Math.PI;
    const mid = (a0 + a1) / 2;
    const on = s.key === sel;
    const dx = on ? 4 * Math.sin(mid) : 0,
      dy = on ? -4 * Math.cos(mid) : 0;
    return { s, i, a0, a1, on, dx, dy };
  });
  const aria = slices
    .slice(0, 3)
    .map((s) => `${name(s.key)} ${formatPermille(s.share, { decimals: 1 })}`)
    .join('，');
  return (
    <section className="card st-ov rise" style={{ '--i': 2 } as CSSProperties} aria-label={`本月${label}`}>
      <div className="st-ov-h">
        <span className="lb">
          {month.slice(0, 4)}年{Number(month.slice(5))}月 · {label}
        </span>
        {!loading && props.cmp !== null && (
          <span className="pill">较上月 {formatPermille(props.cmp, { decimals: 1, sign: true })}</span>
        )}
      </div>
      <div className="st-ov-b">
        <div className="donut">
          <svg viewBox="0 0 200 200" role="img" aria-label={loading ? '加载中' : aria}>
            {loading ? (
              <circle cx={C} cy={C} r={(R0 + R1) / 2} fill="none" stroke="var(--paper-2)" strokeWidth={R1 - R0} />
            ) : slices.length === 1 ? (
              <circle
                className={`sl${sel === slices[0]!.key ? ' on' : ''}`}
                cx={C}
                cy={C}
                r={(R0 + R1) / 2}
                fill="none"
                style={{ stroke: color(0, slices[0]!.key) }}
                strokeWidth={R1 - R0}
                onClick={() => onSel(sel ? null : slices[0]!.key)}
              />
            ) : (
              shapes.map(({ s, i, a0, a1, on, dx, dy }) => (
                <path
                  key={s.key}
                  className={`sl${on ? ' on' : ''}${s.key === OTHER || i === 4 ? ' edge' : ''}`}
                  d={arc(C, C, R0, R1, a0, a1)}
                  fill={color(i, s.key)}
                  transform={on ? `translate(${dx.toFixed(2)} ${dy.toFixed(2)})` : undefined}
                  onClick={() => onSel(on ? null : s.key)}
                />
              ))
            )}
          </svg>
          {!loading && (
            <div className="donut-c" aria-hidden>
              {picked ? (
                <>
                  <span className="cn">{name(picked.key)}</span>
                  <b className="num">{formatPermille(picked.share, { decimals: 1 })}</b>
                </>
              ) : (
                <>
                  <span className="cl">{label}</span>
                  <b className={`num${formatYuan(total).length > 8 ? ' s' : ''}`}>
                    <span className="yen">¥</span>
                    {formatYuan(total)}
                  </b>
                </>
              )}
            </div>
          )}
        </div>
        <ul className="legend">
          {!loading &&
            slices.map((s, i) => (
              <li key={s.key}>
                <button type="button" aria-pressed={s.key === sel} onClick={() => onSel(s.key === sel ? null : s.key)}>
                  <i style={{ background: color(i, s.key) }} className={s.key === OTHER || i === 4 ? 'edge' : ''} />
                  <span className="ln">{name(s.key)}</span>
                  <span className="lp num">{formatPermille(s.share, { decimals: 1 })}</span>
                </button>
              </li>
            ))}
        </ul>
      </div>
      {!loading && (
        <div className="st-ov-f">
          <p>{props.cmpLine}</p>
          <p>
            {type === 'expense' ? '收入' : '支出'} {formatMoney(props.other)}　结余 {formatMoney(props.balance)}　记账{' '}
            {props.recorded}/{props.elapsed} 天
          </p>
        </div>
      )}
    </section>
  );
}

/* ---------- 分类排行 ---------- */

function Ranking(props: {
  type: TxType;
  total: number;
  totals: ReturnType<typeof categoryTotals>;
  slices: Slice[];
  cats: Map<string, Category>;
  cmp: ReturnType<typeof compareMonths>;
  basis: 'full' | 'same-period';
  onDrill: (ids: readonly string[]) => void;
}) {
  const { type, total, totals, slices, cats, cmp } = props;
  const top = Math.max(1, ...totals.map((t) => t.cents));
  const rank = (id: string) => {
    const i = slices.findIndex((s) => s.key === id);
    return i >= 0 ? color(i, id) : 'var(--c-8)';
  };
  return (
    <section className="card st-rank rise" style={{ '--i': 4 } as CSSProperties} aria-labelledby="rank-title">
      <div className="rk-h">
        <h2 id="rank-title">分类排行</h2>
        <span>点分类看明细</span>
      </div>
      <ul>
        {totals.map((t) => {
          const c = cats.get(t.category_id);
          const share = total > 0 ? Math.round((Math.max(t.cents, 0) * 1000) / total) : 0;
          const dlt = cmp.categories.find((x) => x.category_id === t.category_id);
          const vs = props.basis === 'same-period' ? '比上月同期' : '比上月';
          const sub =
            dlt && dlt.prev > 0 && dlt.diff !== 0
              ? ` · ${vs}${dlt.diff > 0 ? '多' : '少'} ${formatMoney(Math.abs(dlt.diff))}`
              : dlt && dlt.prev === 0
                ? ' · 上月没有'
                : '';
          return (
            <li key={t.category_id}>
              <button
                type="button"
                className="rk"
                onClick={() => props.onDrill([t.category_id])}
                data-drill-id={t.category_id}
                data-testid="rank-row"
              >
                <span className={`seal${type === 'income' ? ' in' : ''}`} aria-hidden>
                  {c?.icon ?? '？'}
                </span>
                <div className="rk-m">
                  <div className="rk-t">
                    <span className="rk-n">
                      <span className="rk-nm">{c?.name ?? '未分类'}</span>
                      {c?.deleted_at ? <em>已删除</em> : null}
                      <small>{formatPermille(share, { decimals: 1 })}</small>
                    </span>
                    <b className="num">{formatYuan(t.cents)}</b>
                  </div>
                  <div className="rk-bar" aria-hidden>
                    <i style={{ width: `${(Math.max(t.cents, 0) / top) * 100}%`, background: rank(t.category_id) }} />
                  </div>
                  <div className="rk-s">
                    {t.count} 笔{sub}
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------- 每日柱状图 ---------- */

function Daily(props: {
  month: string;
  now: number;
  label: string;
  series: number[];
  avg: number;
  day: number | null;
  onDay: (d: number) => void;
}) {
  const { month, now, label, series, avg } = props;
  const n = daysInMonth(month);
  const elapsed = daysElapsedInMonth(month, now);
  const today = month === monthKey(now) ? dayOfMonth(now) : 0;
  const maxDay = series.reduce((b, v, i) => (v > series[b]! ? i : b), 0) + 1;
  const day = props.day ?? (today || maxDay);
  // 封顶：最高一天远超其余（> 2.5 倍第二高）时按第二高 ×1.3 定图高，超出的柱子画截断标记
  const sorted = [...series].filter((v) => v > 0).sort((a, b) => b - a);
  const top = sorted[0] ?? 0;
  const second = sorted[1] ?? 0;
  const scale = Math.max(1, second > 0 && top > second * 2.5 ? Math.round(second * 1.3) : top, avg);
  const key = (d: number) => `${month}-${String(d).padStart(2, '0')}`;
  const ticks = [1, 8, 15, 22, n];
  const v = series[day - 1] ?? 0;
  return (
    <section className="card st-daily rise" style={{ '--i': 5 } as CSSProperties} aria-labelledby="daily-title">
      <div className="st-daily-h">
        <h2 id="daily-title">每日{label}</h2>
        {avg > 0 && <span className="avg num">日均 ¥{formatYuan(avg)}</span>}
      </div>
      {/* §9：选中日用图表上方固定说明行，不用浮动气泡 */}
      <p className="st-info" aria-live="polite">
        <span className="dt">
          {Number(month.slice(5))}月{day}日 {weekday(key(day))}
          {day === today ? ' · 今天' : ''}
        </span>
        <span className="dv">
          {label} <b className="num">{formatMoney(v)}</b>
        </span>
      </p>
      <div className="bars" role="group" aria-roledescription="按日柱状图" aria-label={`每日${label}`}>
        {avg > 0 && <i className="avg-line" style={{ bottom: `${Math.min(avg / scale, 1) * 100}%` }} aria-hidden />}
        {series.map((val, i) => {
          const dd = i + 1;
          const future = dd > elapsed;
          const capped = val > scale;
          const h = future || val <= 0 ? 0 : Math.max((Math.min(val, scale) / scale) * 100, 2.5);
          return (
            <button
              type="button"
              key={dd}
              className={`col${dd === today ? ' today' : ''}${dd === day ? ' on' : ''}${future ? ' future' : ''}`}
              aria-label={`${Number(month.slice(5))}月${dd}日，${label} ${yuanWords(val)}`}
              aria-pressed={dd === day}
              disabled={future}
              onClick={() => props.onDay(dd)}
            >
              {h > 0 && <span className={`bar${capped ? ' cap' : ''}`} style={{ height: `${h}%` }} />}
            </button>
          );
        })}
      </div>
      <div className="xaxis" aria-hidden>
        {ticks.map((t) => (
          <span key={t} style={{ left: `${((t - 0.5) / n) * 100}%` }}>
            {t}
          </span>
        ))}
      </div>
    </section>
  );
}
