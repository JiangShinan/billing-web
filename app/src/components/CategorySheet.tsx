import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { isSystemCategoryId } from '@jizhang/schema/system-categories';
import type { Category, TxType } from '../core/types';
import {
  CATEGORY_NAME_MAX,
  categoriesOfType,
  charCount,
  checkCategoryName,
  clampCategoryName,
  defaultSealGlyph,
  isSubsetGlyph,
  nameGlyphs,
  SUBSET_SEAL_GLYPHS,
} from '../core/categories';
import { useLive } from '../hooks';
import { countCategoryTx } from '../category-store';
import { subscribeVisualViewport } from '../core/visual-viewport';
import { Icon } from './Icon';

/** 新增 / 编辑分类面板（design-system §11.3、§11.4；v1.2.8 类型只读，db713c7 系统分类不能删除或隐藏） */
export type CategorySheetMode = { kind: 'new'; type: TxType } | { kind: 'edit'; cat: Category };
export interface CategoryDraft {
  name: string;
  icon: string;
  hidden: 0 | 1;
}
interface Props {
  mode: CategorySheetMode;
  all: readonly Category[];
  /** 保存失败时的人话（§3A.5 ②，面板内联显示） */
  error: string | null;
  busy: boolean;
  onSave: (d: CategoryDraft) => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
  onClose: () => void;
}
const TYPE_LABEL: Record<TxType, string> = { expense: '支出', income: '收入' };

export function CategorySheet({ mode, all, error, busy, onSave, onMove, onDelete, onClose }: Props) {
  const editing = mode.kind === 'edit' ? mode.cat : null;
  const type = editing ? editing.type : (mode as { type: TxType }).type;
  const system = !!editing && isSystemCategoryId(editing.id);
  const [name, setName] = useState(editing?.name ?? '');
  const [icon, setIcon] = useState(editing?.icon ?? '');
  /** 用户手动选过印章字以后，就不再跟着名称变（§11.3） */
  const [iconPicked, setIconPicked] = useState(!!editing);
  const [hidden, setHidden] = useState<0 | 1>(editing?.hidden ?? 0);
  const [picker, setPicker] = useState(false);
  const [custom, setCustom] = useState('');
  const [inset, setInset] = useState(0);
  const titleId = useId();
  const nameId = useId();
  const errId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const total = useLive(() => (editing ? countCategoryTx(editing.id) : Promise.resolve(0)), [editing?.id]);

  useEffect(() => subscribeVisualViewport((px) => setInset(px)), []);
  useEffect(() => {
    if (!editing) inputRef.current?.focus({ preventScroll: true });
  }, [editing]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const glyph = iconPicked ? icon : defaultSealGlyph(name);
  const problem = checkCategoryName(name, type, all, editing?.id);
  const dirty = !editing || name.trim() !== editing.name || glyph !== editing.icon || hidden !== editing.hidden;
  const canSave = !problem && dirty && !busy;
  const group = useMemo(
    () => (editing ? categoriesOfType(all, type).filter((c) => c.hidden === editing.hidden) : []),
    [all, type, editing],
  );
  const pos = editing ? group.findIndex((c) => c.id === editing.id) : -1;
  const title = editing ? '编辑分类' : `新增${TYPE_LABEL[type]}分类`;
  const pick = (g: string) => {
    setIcon(g);
    setIconPicked(true);
    setPicker(false);
    setCustom('');
  };

  return (
    <>
      <div className="scrim" onClick={() => !busy && onClose()} aria-hidden />
      <div
        className="csheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-toast-anchor
        data-testid="category-sheet"
        style={inset ? { bottom: inset } : undefined}
      >
        <div className="csheet-top">
          <button type="button" className="x" onClick={onClose} disabled={busy}>
            取消
          </button>
          <div className="ttl">
            <h2 id={titleId}>{title}</h2>
            {editing && <span className="sub">{`${TYPE_LABEL[type]}分类`}</span>}
          </div>
          <button
            type="button"
            className="ok"
            onClick={() => onSave({ name, icon: glyph, hidden })}
            disabled={!canSave}
          >
            保存
          </button>
        </div>
        <div className="csheet-body">
          {error && (
            <div className="sheet-err" role="alert" data-testid="category-error">
              <span>{error}</span>
            </div>
          )}
          <div className="c-prev">
            <span className={`seal big on${type === 'income' ? ' in' : ''}`} aria-hidden>
              {glyph}
            </span>
            <div className="m">
              <b>{name.trim() || '分类名'}</b>
              <button type="button" className="link" aria-expanded={picker} onClick={() => setPicker((p) => !p)}>
                换一个字
                <Icon name="right" />
              </button>
            </div>
          </div>
          {picker && (
            <div className="picker" role="group" aria-label="印章字">
              <p className="pk-h">内置宋体</p>
              <div className="pk-grid">
                {SUBSET_SEAL_GLYPHS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={g === glyph}
                    aria-label={`印章字 ${g}`}
                    onClick={() => pick(g)}
                  >
                    {g}
                  </button>
                ))}
              </div>
              {nameGlyphs(name).length > 0 && (
                <>
                  <p className="pk-h">名称里的字</p>
                  <div className="pk-grid">
                    {nameGlyphs(name).map((g) => (
                      <button
                        key={g}
                        type="button"
                        aria-pressed={g === glyph}
                        aria-label={`印章字 ${g}`}
                        onClick={() => pick(g)}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <label className="pk-custom">
                <span>自定义</span>
                <input
                  value={custom}
                  aria-label="自定义印章字"
                  onChange={(e) => setCustom([...e.target.value.trim()].slice(-1).join(''))}
                />
                <button type="button" disabled={!custom} onClick={() => pick(custom)}>
                  用这个字
                </button>
              </label>
              {!isSubsetGlyph(custom || glyph) && (
                <p className="pk-note">这个字不在内置宋体里，会用系统字体显示（iPhone 上通常是苹方）</p>
              )}
            </div>
          )}
          <label className="field" htmlFor={nameId}>
            名称
          </label>
          <div className={`field-in${problem?.kind === 'duplicate' ? ' bad' : ''}`}>
            <input
              id={nameId}
              ref={inputRef}
              value={name}
              autoComplete="off"
              enterKeyHint="done"
              aria-invalid={problem?.kind === 'duplicate' || undefined}
              aria-describedby={problem?.kind === 'duplicate' ? errId : undefined}
              onChange={(e) => setName(clampCategoryName(e.target.value))}
              onKeyDown={(e) => e.key === 'Enter' && canSave && onSave({ name, icon: glyph, hidden })}
            />
            <span className="cnt" aria-hidden>{`${charCount(name.trim())}/${CATEGORY_NAME_MAX}`}</span>
          </div>
          {problem?.kind === 'duplicate' && (
            <p className="field-err" id={errId} role="alert">
              {`已有「${problem.name}」`}
            </p>
          )}
          {editing && !system && (
            <div className="c-row">
              <span className="m">
                在记一笔里显示
                <small>{total === undefined ? '' : `共 ${total} 笔记录`}</small>
              </span>
              <button
                type="button"
                role="switch"
                className="switch"
                aria-checked={hidden === 0}
                aria-label="在记一笔里显示"
                onClick={() => setHidden((h) => (h ? 0 : 1))}
              />
            </div>
          )}
          {editing && (
            <div className="c-row">
              <span className="m">顺序</span>
              <div className="mv">
                <button type="button" onClick={() => onMove(-1)} disabled={busy || pos <= 0}>
                  上移
                </button>
                <button type="button" onClick={() => onMove(1)} disabled={busy || pos < 0 || pos >= group.length - 1}>
                  下移
                </button>
              </div>
            </div>
          )}
          {editing &&
            (system ? (
              <p className="c-sys">系统分类，用来兜底，不能删除或隐藏</p>
            ) : (
              <button
                type="button"
                className="c-del"
                onClick={onDelete}
                disabled={busy}
                aria-label={`删除分类「${editing.name}」`}
              >
                删除分类
              </button>
            ))}
        </div>
      </div>
    </>
  );
}
