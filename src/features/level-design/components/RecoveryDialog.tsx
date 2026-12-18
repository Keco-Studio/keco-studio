'use client';

import styles from '../LevelDesignWorkspace.module.css';

type Props = {
  mode: 'recovery' | 'conflict';
  onRestore: () => void;
  onDiscard: () => void;
};

export function RecoveryDialog({ mode, onRestore, onDiscard }: Props) {
  return <div className={styles.recoveryBanner} role="alertdialog" aria-label={mode === 'conflict' ? 'Save conflict' : 'Recover local changes'}>
    <span>{mode === 'conflict' ? 'This page changed elsewhere. Keep your local work as a new page or reload the server copy.' : 'Unsaved local changes are available for this page.'}</span>
    <button type="button" onClick={onRestore}>{mode === 'conflict' ? 'Keep local as new page' : 'Restore local changes'}</button>
    <button type="button" onClick={onDiscard}>{mode === 'conflict' ? 'Reload server' : 'Discard local changes'}</button>
  </div>;
}
