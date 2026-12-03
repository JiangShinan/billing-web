import { useEffect, useRef } from 'react';

interface Props {
  /** 复述改了什么（core/edit.ts describeChanges） */
  text: string;
  onDiscard: () => void;
  onKeep: () => void;
}

/** 编辑有改动时点“取消”：放弃 / 继续（继续修改是默认焦点，设计稿 1d）。按钮写成要发生的事，不用“确定 / 取消”。 */
export function DiscardSheet({ text, onDiscard, onKeep }: Props) {
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => keep.current?.focus(), []);
  return (
    <>
      <div className="scrim" onClick={onKeep} aria-hidden />
      <div
        className="action discard"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="discard-t"
        aria-describedby="discard-d"
        data-toast-anchor
        data-testid="discard-sheet"
      >
        <h2 id="discard-t">放弃这次修改？</h2>
        <p id="discard-d">{text}</p>
        <button type="button" className="btn danger" onClick={onDiscard}>
          放弃修改
        </button>
        <button type="button" className="btn" ref={keep} onClick={onKeep}>
          继续修改
        </button>
      </div>
    </>
  );
}
