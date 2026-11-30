export function ComingSoon({ title, glyph, desc }: { title: string; glyph: string; desc: string }) {
  return (
    <main className="scroll" aria-labelledby="cs-title">
      <header className="hd">
        <h1 id="cs-title">{title}</h1>
      </header>
      <div className="empty">
        <div className="seal" aria-hidden>
          {glyph}
        </div>
        <h2>迭代 1 开放</h2>
        <p>{desc}</p>
      </div>
    </main>
  );
}
