import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as RE,
  type ReactNode,
} from 'react';
import {
  actionWidth,
  follow,
  isEdgeStart,
  isFullSwipe,
  labelOpacity,
  open as OPEN,
  release,
  shouldLock,
  type SwipeState,
} from '../core/swipe';

interface Props {
  /** 用来保证同一时间只开一行 */
  id: string;
  openId: string | null;
  onOpenId: (id: string | null) => void;
  onDelete: () => void;
  children: ReactNode;
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 左滑删除（设计稿 02 / §3A.6）。
 * 行本身仍是可点的（点行打开改一笔），左滑露出右侧朱红「删除」；滑过行宽 50% 松手即删。
 */
export function SwipeRow({ id, openId, onOpenId, onDelete, children }: Props) {
  const [s, setS] = useState<SwipeState>({ phase: 'idle', x: 0 });
  const [rowW, setRowW] = useState(390);
  const xRef = useRef(0);
  const start = useRef({ x: 0, y: 0, t: 0, origin: 0, locked: false, ignored: false, pid: -1 });
  /** 最近一次指针手势是否拖动过（或从已展开开始）。只用来拦这次手势松手后紧跟的那次 click；
   *  键盘 Enter / 读屏激活产生的 click（detail 为 0）不经过指针手势，不受它影响 */
  const dragClick = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const anim = !reduced();

  const setBoth = (next: SwipeState) => {
    xRef.current = next.x;
    setS(next);
  };

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const sync = () => setRowW(el.getBoundingClientRect().width || 390);
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 另一行打开、或自己被要求收起时回弹
  useEffect(() => {
    if (openId === id) return;
    if (xRef.current !== 0) setBoth({ phase: 'idle', x: 0 });
  }, [openId, id]);

  const snap = useCallback(
    (next: SwipeState) => {
      setBoth(next);
      onOpenId(next.phase === 'open' ? id : openId === id ? null : openId);
    },
    [id, onOpenId, openId],
  );

  const onPointerDown = (e: RE<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragClick.current = false;
    start.current = {
      x: e.clientX,
      y: e.clientY,
      t: e.timeStamp,
      origin: xRef.current,
      locked: s.phase === 'open' || s.phase === 'dragging',
      ignored: isEdgeStart(e.clientX),
      pid: e.pointerId,
    };
  };
  const onPointerMove = (e: RE<HTMLDivElement>) => {
    const st = start.current;
    if (st.pid !== e.pointerId || st.ignored) return;
    const dx = e.clientX - st.x + st.origin;
    const dy = e.clientY - st.y;
    if (!st.locked) {
      if (!shouldLock(e.clientX - st.x, dy)) return;
      st.locked = true;
      // 必须在绑定了 pointer 监听的节点上 capture，否则后续 move/up 打到外层，行会停在拖了 10px 的 dragging。
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    e.preventDefault();
    setBoth({ phase: 'dragging', x: follow(dx, rowW) });
  };
  const onPointerUp = (e: RE<HTMLDivElement>) => {
    const st = start.current;
    if (st.pid !== e.pointerId) return;
    st.pid = -1;
    dragClick.current = st.locked;
    if (st.ignored || !st.locked) return;
    const dt = Math.max(1, e.timeStamp - st.t);
    const vx = (e.clientX - st.x) / dt;
    const x = xRef.current;
    const act = release(x, vx, rowW);
    if (act === 'delete') {
      setBoth({ phase: 'gone', x });
      onOpenId(null);
      onDelete();
      return;
    }
    snap(act === 'open' ? OPEN : { phase: 'idle', x: 0 });
  };

  const full = isFullSwipe(s.x, rowW);

  return (
    <div
      ref={root}
      className={`swipe${s.phase === 'gone' ? ' gone' : ''}${s.phase === 'dragging' ? ' dragging' : ''}`}
      data-testid="swipe-row"
    >
      <button
        type="button"
        className={`swipe-del${full ? ' full' : ''}`}
        tabIndex={-1}
        aria-hidden
        data-testid="swipe-del"
        style={{ width: Math.max(actionWidth(s.x, rowW), 0), opacity: s.x === 0 ? 0 : 1 }}
        onClick={(e) => {
          e.stopPropagation();
          onOpenId(null);
          onDelete();
        }}
      >
        <span style={{ opacity: labelOpacity(s.x, rowW) }}>{full ? '松手删除' : '删除'}</span>
      </button>
      <div
        className="swipe-body"
        style={
          {
            transform: `translateX(${s.x}px)`,
            transition: s.phase === 'dragging' || !anim ? 'none' : 'transform var(--d-base) var(--ease)',
          } as CSSProperties
        }
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={(e) => {
          // 指针点击 detail ≥ 1；键盘 / 读屏激活的 click detail 为 0
          const blockDrag = dragClick.current && e.detail !== 0;
          dragClick.current = false;
          if (blockDrag || s.phase === 'open') {
            e.preventDefault();
            e.stopPropagation();
            if (s.phase === 'open' && !start.current.locked) snap({ phase: 'idle', x: 0 });
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
