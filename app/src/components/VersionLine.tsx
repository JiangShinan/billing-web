import { useCallback, useEffect, useMemo, useState } from 'react';
import { COPY_TOAST, copyText, createPressCopy, versionAriaLabel, versionLine } from '../core/app-version';

interface Props {
  version: string;
  notify: (text: string) => void;
}

export function VersionLine({ version, notify }: Props) {
  const [selectable, setSelectable] = useState(false);

  const copy = useCallback(() => {
    void copyText(version, { onCopied: () => notify(COPY_TOAST) }).then((r) => {
      if (r === 'select') setSelectable(true);
    });
  }, [version, notify]);

  const press = useMemo(() => createPressCopy({ onCopy: copy }), [copy]);
  useEffect(() => () => press.cancel(), [press]);

  return (
    <button
      type="button"
      className={`ver${selectable ? ' selectable' : ''}`}
      aria-label={versionAriaLabel(version)}
      data-testid="app-version"
      data-toast-anchor
      onPointerDown={press.onPointerDown}
      onPointerUp={press.onPointerUp}
      onPointerCancel={press.onPointerCancel}
      onPointerLeave={press.onPointerUp}
      onClick={(e) => press.onClick(e)}
      onKeyDown={press.onKeyDown}
      onContextMenu={selectable ? undefined : (e) => e.preventDefault()}
    >
      {versionLine(version)}
    </button>
  );
}
