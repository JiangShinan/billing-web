import type { ReactNode } from 'react';

interface Props {
  glyph: string;
  title: string;
  desc?: string;
  testId?: string;
  /** v1.3 空状态插画（构建期静态 WebP，离线预缓存；运行时不调用任何生成服务） */
  art?: string;
  /** 插画下方的额外内容（如按钮）；底部留白里的装饰（如指向「记」的箭头）用 hint */
  children?: ReactNode;
  hint?: ReactNode;
}

/** 通用空状态：上下不对称弹性留白，把插画+文案放到内容区中间略偏上。 */
export function EmptyState({ glyph, title, desc, testId, art, children, hint }: Props) {
  return (
    <div className="empty-slot">
      <div className="empty-space-top" aria-hidden />
      <div className="empty rise" data-testid={testId}>
        {art ? (
          <img className="art" src={art} alt="" aria-hidden width={188} height={188} decoding="async" />
        ) : (
          <div className="seal" aria-hidden>
            {glyph}
          </div>
        )}
        <h2>{title}</h2>
        {desc ? <p>{desc}</p> : null}
        {children}
      </div>
      <div className="empty-space-bot" aria-hidden>
        {hint}
      </div>
    </div>
  );
}
