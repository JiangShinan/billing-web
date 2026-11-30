interface Props {
  glyph: string;
  title: string;
  desc?: string;
  testId?: string;
}

/** 通用空状态：上下不对称弹性留白，把印章+文案放到内容区中间略偏上。 */
export function EmptyState({ glyph, title, desc, testId }: Props) {
  return (
    <div className="empty-slot">
      <div className="empty-space-top" aria-hidden />
      <div className="empty" data-testid={testId}>
        <div className="seal" aria-hidden>
          {glyph}
        </div>
        <h2>{title}</h2>
        {desc ? <p>{desc}</p> : null}
      </div>
      <div className="empty-space-bot" aria-hidden />
    </div>
  );
}
