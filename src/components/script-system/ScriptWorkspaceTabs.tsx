'use client';

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type { ScriptWorkspaceView } from '@/lib/script-system/scriptWorkspaceView';
import styles from './ScriptWorkspaceTabs.module.css';

export type ScriptWorkspaceTabsProps = {
  value: ScriptWorkspaceView;
  onChange: (view: ScriptWorkspaceView) => void;
  disabled?: boolean;
};

const VIEWS: Array<[ScriptWorkspaceView, string]> = [
  ['dialogue', 'Dialogue'],
  ['flow', 'Flow Chart'],
  ['board', 'Storyboard'],
];

export function ScriptWorkspaceTabs({
  value,
  onChange,
  disabled = false,
}: ScriptWorkspaceTabsProps) {
  const [focusedView, setFocusedView] = useState<ScriptWorkspaceView>(value);
  const refs = useRef<Partial<Record<ScriptWorkspaceView, HTMLButtonElement | null>>>({});

  useEffect(() => {
    setFocusedView(value);
  }, [value]);

  const onKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
    view: ScriptWorkspaceView,
  ) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onChange(view);
      return;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const offset = event.key === 'ArrowRight' ? 1 : -1;
    const nextIndex = (index + offset + VIEWS.length) % VIEWS.length;
    const nextView = VIEWS[nextIndex][0];
    setFocusedView(nextView);
    refs.current[nextView]?.focus();
  };

  return (
    <nav className={styles.navigation} aria-label="Script workspace views">
      <div className={styles.segmentedControl} role="group">
        {VIEWS.map(([view, label], index) => (
          <button
            key={view}
            ref={(element) => {
              refs.current[view] = element;
            }}
            type="button"
            className={`${styles.button} ${value === view ? styles.active : ''}`}
            aria-pressed={value === view}
            tabIndex={focusedView === view ? 0 : -1}
            disabled={disabled}
            onFocus={() => setFocusedView(view)}
            onKeyDown={(event) => onKeyDown(event, index, view)}
            onClick={() => onChange(view)}
          >
            {label}
          </button>
        ))}
      </div>
    </nav>
  );
}
