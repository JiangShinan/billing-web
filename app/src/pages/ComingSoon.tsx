import { EmptyState } from '../components/EmptyState';

export function ComingSoon({ title, glyph, desc, art }: { title: string; glyph: string; desc: string; art?: string }) {
  return (
    <main className="scroll" aria-labelledby="cs-title">
      <header className="hd rise">
        <h1 id="cs-title">{title}</h1>
      </header>
      <EmptyState glyph={glyph} title="迭代 1 开放" desc={desc} art={art} />
    </main>
  );
}
