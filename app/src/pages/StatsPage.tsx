import {
  lazy,
  Suspense,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as PE,
  type ReactNode,
} from 'react';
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
import { arcStroke, GEOM, layoutDonut, midRadius, mixHex, polar, ringPath } from '../core/donut-layout';
import { CHART_HEX, OTHER_HEX, PAPER_HI, TEXTURES, type Texture } from '../core/chart-colors';
import { formatMoney, formatYuan } from '../core/money';
import {
  addMonths,
  dayKey,
  dayOfMonth,
  daysElapsedInMonth,
  daysInMonth,
  monthKey,
  monthRange,
  weekday,
} from '../core/time';
import type { DrillTarget } from '../core/drill';
import type { RowHandlers } from '../components/LedgerRow';
import { monthTransactions } from '../db';
import { useLive } from '../hooks';
import { EmptyState } from '../components/EmptyState';
import { MonthNav } from '../components/MonthNav';
import { Icon } from '../components/Icon';
import { nearestDay } from '../core/bars';
import statsArt from '../assets/art/empty-stats-v1.webp';
import { excludedIn, excludedLine } from '../core/exclude';
import { ExcludedSheet } from '../components/ExcludedSheet';

// 月统计页（design-system §9 + v1.3 §14.6）。纯展示：数据只读 monthTransactions，计算全在 core/stats。
// 宋体（JZ Serif 子集）只用于子集里有的固定字和数字；分类名等动态文字一律 sans。

// 下钻页只在点排行后才用到：懒加载，不进首包
const CategoryDrill = lazy(() => import('../components/CategoryDrill').then((m) => ({ default: m.CategoryDrill })));

interface Props {
  /** 当前查看的月份（App 根节点持有，明细 / 统计共用） */
  month: string;
  now: number;
  cats: Map<string, Category>;
  onStep: (n: number) => void;
  onBackToCur: () => void;
  onOpenGrid: () => void;
  onError?: (e: unknown) => void;
  /** 下钻页流水行的交互（和明细页一致：点行改一笔，左滑 / 读屏删除） */
  rows: RowHandlers;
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
export function StatsPage({ month, now, cats, onStep, onBackToCur, onOpenGrid, onError, rows }: Props) {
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
      <StatsMain
        month={month}
        now={now}
        cats={cats}
        onStep={onStep}
        onBackToCur={onBackToCur}
        onOpenGrid={onOpenGrid}
        onError={onError}
        mainRef={mainRef}
        hidden={drill !== null}
        onDrill={open}
        onPick={rows.onTap}
      />
      {drill && (
        <Suspense fallback={<main className="scroll drill" aria-busy="true" />}>
          <CategoryDrill target={drill} cats={cats} now={now} onBack={() => setDrill(null)} rows={rows} />
        </Suspense>
      )}
    </>
  );
}

interface MainProps extends Pick<
  Props,
  'month' | 'now' | 'cats' | 'onStep' | 'onBackToCur' | 'onOpenGrid' | 'onError'
> {
  mainRef: React.RefObject<HTMLElement | null>;
  hidden: boolean;
  onDrill: (t: DrillTarget) => void;
  /** 不计入列表里点一行：和明细页点行一样（打开改一笔；退款冲减只提示） */
  onPick: RowHandlers['onTap'];
}
function StatsMain({
  month,
  now,
  cats,
  onStep,
  onBackToCur,
  onOpenGrid,
  onError,
  mainRef,
  hidden,
  onDrill,
  onPick,
}: MainProps) {
  const cur = monthKey(now);
  const [type, setType] = useState<TxType>('expense');
  // 选中的分类 / 日子跟着月份走：换月后自然回到默认（不用 effect 清状态）
  const [selAt, setSelAt] = useState<{ m: string; k: string | null }>({ m: month, k: null });
  const [dayAt, setDayAt] = useState<{ m: string; d: number } | null>(null);
  const sel = selAt.m === month ? selAt.k : null;
  const day = dayAt?.m === month ? dayAt.d : null;
  const setSel = (k: string | null) => setSelAt({ m: month, k });
  const setDay = (d: number) => setDayAt({ m: month, d });
  const [xl, setXl] = useState(false);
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
    const excluded = excludedIn(inMonth, [s, e], type);
    return { totals, total, slices, cmp, series, avg, mt, recorded, prevFull, excluded };
  }, [txs, month, type, now]);

  const elapsed = daysElapsedInMonth(month, now);
  const thin = isCur && (elapsed < 7 || d.recorded < 7);
  const loading = txs === undefined;
  const empty = !loading && d.total <= 0;
  const label = TYPE_LABEL[type];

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
        <MonthNav month={month} cur={cur} onStep={onStep} onBackToCur={onBackToCur} onOpenGrid={onOpenGrid} />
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
        <>
          <EmptyState
            glyph="统"
            title={`这个月还没有${label}`}
            desc={`记上几笔之后，这里会出现分类占比和每日走势`}
            art={statsArt}
            testId="stats-empty"
          />
          {!loading && d.excluded.items.length > 0 && (
            <ExcludedLink n={d.excluded.items.length} type={type} onOpen={() => setXl(true)} />
          )}
        </>
      ) : (
        <>
          <Overview
            loading={loading}
            type={type}
            label={label}
            month={month}
            isCur={isCur}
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
          {!loading && d.excluded.items.length > 0 && (
            <ExcludedLink n={d.excluded.items.length} type={type} onOpen={() => setXl(true)} />
          )}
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
      {xl && d.excluded.items.length > 0 && (
        <ExcludedSheet
          month={month}
          type={type}
          list={d.excluded}
          cats={cats}
          onClose={() => setXl(false)}
          onPick={(t) => {
            setXl(false);
            onPick(t);
          }}
        />
      )}
    </main>
  );
}

/** 「另有 N 笔支出/收入不计入统计」：总览卡下面一条可点的虚线纸条（US-14），只算当前类型，N 为 0 时不渲染 */
function ExcludedLink({ n, type, onOpen }: { n: number; type: TxType; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="st-excl rise"
      style={{ '--i': 3 } as CSSProperties}
      aria-haspopup="dialog"
      data-testid="excluded-open"
      onClick={onOpen}
    >
      <span>{excludedLine(n, type)}</span>
      <span className="go" aria-hidden>
        查看
        <Icon name="right" />
      </span>
    </button>
  );
}

/* ---------- 总览 + 环形图（丙 · 古籍圈点，几何见 core/donut-layout） ---------- */

const PATTERN: Record<Texture, ReactNode> = {
  solid: null,
  diag: <path d="M-1 1l2-2M0 6l6-6M5 7l2-2" />,
  dots: <circle cx="3" cy="3" r="0.9" />,
  hline: <path d="M0 3h6" />,
  cross: <path d="M0 0l6 6M6 0l-6 6" />,
  vline: <path d="M3 0v6" />,
  anti: <path d="M-1 5l2 2M0 0l6 6M5 -1l2 2" />,
  grain: <circle cx="1.5" cy="1.5" r="0.6" />,
};
const texture = (i: number, key: string): Texture => (key === OTHER ? 'grain' : TEXTURES[i % TEXTURES.length]!);
const baseHex = (i: number, key: string) => (key === OTHER ? OTHER_HEX : CHART_HEX[Math.min(i, CHART_HEX.length - 1)]!);
/** 古籍淡彩：系列色向纸色混；选中段更浓。“其他”本身已很浅，少混一些 */
const tint = (i: number, key: string, on: boolean) =>
  mixHex(baseHex(i, key), PAPER_HI, key === OTHER ? (on ? 0 : 0.25) : on ? 0.22 : 0.5);
/** 圆心金额字号分档：内圈可用宽度约 86px（r0 − 墨线 − 留白），按字符数缩小，保证不压内墨线 */
const amtSize = (y: string) => (y.length <= 6 ? '' : y.length <= 8 ? ' s' : y.length <= 10 ? ' xs' : ' xxs');
const deg = (r: number) => ((r * 180) / Math.PI).toFixed(6);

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
  isCur: boolean;
}) {
  const { loading, type, label, month, total, slices, cats, sel, onSel } = props;
  const name = (k: string) => (k === OTHER ? '其他' : (cats.get(k)?.name ?? '未分类'));
  const picked = slices.find((s) => s.key === sel) ?? null;
  const g = GEOM;
  const rm = midRadius(g);
  const lay = useMemo(() => layoutDonut(slices.map((s) => s.cents)), [slices]);
  const yuan = formatYuan(total);
  const aria = slices
    .slice(0, 3)
    .map((s) => `${name(s.key)} ${formatPermille(s.share, { decimals: 1 })}`)
    .join('，');
  const toggle = (k: string) => onSel(k === sel ? null : k);
  return (
    <section
      className="card st-ov rise"
      style={{ '--i': 2 } as CSSProperties}
      aria-label={`${props.isCur ? '本月' : `${Number(month.slice(5))} 月`}${label}`}
    >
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
          <svg
            viewBox={`0 0 ${g.c * 2} ${g.c * 2}`}
            role="img"
            aria-label={loading ? '加载中' : aria}
            data-c={g.c}
            data-r0={g.r0}
            data-r1={g.r1}
            data-rule={g.rule}
          >
            {loading ? (
              <path className="dn-base" d={ringPath(g, 0, 2 * Math.PI)} fill="var(--paper-2)" />
            ) : (
              <g className="dn-g">
                <defs>
                  {slices.map((s, i) => {
                    const t = texture(i, s.key);
                    return PATTERN[t] ? (
                      <pattern key={s.key} id={`dn-tx-${i}`} width="6" height="6" patternUnits="userSpaceOnUse">
                        {PATTERN[t]}
                      </pattern>
                    ) : null;
                  })}
                </defs>
                {/* 底环：整圈垫第 1 段的颜色，扇区接缝处即使抗锯齿也只会透出色带，不会透出白纸 */}
                <path className="dn-base" d={ringPath(g, 0, 2 * Math.PI)} fill={tint(0, slices[0]?.key ?? '', false)} />
                {slices.map((s, i) => {
                  const { a0, a1 } = lay[i]!;
                  const on = s.key === sel;
                  const d = ringPath(g, a0, a1);
                  return (
                    <g key={s.key} className={`sl${on ? ' on' : ''}`} onClick={() => toggle(s.key)}>
                      <path
                        className="dn-fill"
                        d={d}
                        fill={tint(i, s.key, on)}
                        data-key={s.key}
                        data-a0={deg(a0)}
                        data-a1={deg(a1)}
                      />
                      {PATTERN[texture(i, s.key)] && <path className="dn-tx" d={d} fill={`url(#dn-tx-${i})`} />}
                    </g>
                  );
                })}
                {/* 界行：分界用墨线画在扇区上面，不留纸色缝 */}
                {slices.length > 1 &&
                  lay.map(({ a0 }, i) => {
                    const [x0, y0] = polar(g, g.r0, a0);
                    const [x1, y1] = polar(g, g.r1, a0);
                    return <line key={i} className="dn-div" x1={x0} y1={y0} x2={x1} y2={y1} />;
                  })}
                {/* 墨线双栏：内外边缘描在色带边界上，盖住扇区的抗锯齿边 */}
                <circle className="dn-rule" cx={g.c} cy={g.c} r={g.r1} strokeWidth={g.rule} />
                <circle className="dn-rule" cx={g.c} cy={g.c} r={g.r0} strokeWidth={g.rule} />
                <circle className="dn-rule2" cx={g.c} cy={g.c} r={g.r1 + 3} />
                <circle className="dn-rule2" cx={g.c} cy={g.c} r={g.r0 - 3} />
                {picked &&
                  (() => {
                    const i = slices.indexOf(picked);
                    const { a0, a1 } = lay[i]!;
                    const pad = slices.length > 1 ? Math.min(0.05, (a1 - a0) / 6) : 0;
                    return <path className="dn-mark" d={arcStroke(g, g.r1 + 6, a0 + pad, a1 - pad)} />;
                  })()}
                {/* 朱圈：每段一个，落在环宽正中、段中线上；最小角度保证两两不重叠 */}
                {slices.map((s, i) => {
                  const on = s.key === sel;
                  const { x, y } = lay[i]!;
                  return (
                    <g key={s.key} className={`qd${on ? ' on' : ''}`} data-key={s.key}>
                      <circle
                        className="qd-o"
                        cx={x.toFixed(2)}
                        cy={y.toFixed(2)}
                        r={on ? g.dot : g.dot - 1.2}
                        strokeWidth={g.dotStroke}
                        data-rm={rm}
                      />
                      {on && <circle className="qd-i" cx={x.toFixed(2)} cy={y.toFixed(2)} r={1.5} />}
                    </g>
                  );
                })}
              </g>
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
                  <b className={`num${amtSize(yuan)}`}>
                    <span className="yen">¥</span>
                    {yuan}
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
                <button type="button" aria-pressed={s.key === sel} onClick={() => toggle(s.key)}>
                  <i style={{ backgroundColor: tint(i, s.key, false) }} className={`tx-${texture(i, s.key)}`} />
                  <span className="ln">
                    {name(s.key)}
                    {s.merged && s.merged.length > 1 && <span className="sr-only">（含 {s.merged.length} 类）</span>}
                  </span>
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
            <span className="days">
              {props.recorded}/{props.elapsed} 天
            </span>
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

  // 点击 / 拖动吸附到最近一根柱（柱只有 8–12px 宽，手指落在缝里、柱上方、未来区都选最近的已过日子）。
  // 轻点在抬起时选；横向拖动（|dx|≥6 且 |dx|>|dy|）接管并逐日扫读；纵向滚动页面（pointercancel）不选。
  const barsRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ id: number; x: number; y: number; scrub: boolean } | null>(null);
  const pick = (clientX: number) => {
    const el = barsRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const d = nearestDay(clientX, r.left, r.width, n, elapsed);
    if (d !== null) props.onDay(d);
  };
  const onDown = (e: PE<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, scrub: false };
  };
  const onMove = (e: PE<HTMLDivElement>) => {
    const s = press.current;
    if (!s || s.id !== e.pointerId) return;
    if (!s.scrub) {
      const dx = Math.abs(e.clientX - s.x);
      if (dx < 6 || dx <= Math.abs(e.clientY - s.y)) return;
      s.scrub = true;
      barsRef.current?.setPointerCapture(e.pointerId);
    }
    pick(e.clientX);
  };
  const onUp = (e: PE<HTMLDivElement>) => {
    const s = press.current;
    press.current = null;
    if (s && s.id === e.pointerId) pick(e.clientX);
  };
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
      {/* 指针选日是对按钮选日的补充：键盘和读屏仍走每根柱自己的按钮（onClick） */}
      <div
        ref={barsRef}
        className="bars"
        role="group"
        aria-roledescription="按日柱状图"
        aria-label={`每日${label}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => (press.current = null)}
      >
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
