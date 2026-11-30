import { EmptyState } from '../components/EmptyState';

export function ComingSoon({ title, glyph, desc }: { title: string; glyph: string; desc: string }) {
  return (
    <main className="scroll" aria-labelledby="cs-title">
      <header className="hd">
        <h1 id="cs-title">{title}</h1>
      </header>
      <EmptyState glyph={glyph} title="迭代 1 开放" desc={desc} />
    </main>
  );
}
