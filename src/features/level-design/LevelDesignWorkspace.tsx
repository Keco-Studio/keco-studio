'use client';

import styles from './LevelDesignWorkspace.module.css';

export function LevelDesignWorkspace() {
  return (
    <main className={styles.workspace} data-testid="level-design-workspace">
      <aside className={styles.sidebar} aria-label="Level design drafts">
        <div className={styles.identity} aria-hidden="true">
          <span className={styles.identityMark}>LD</span>
          <span className={styles.identityRule} />
        </div>
        <h1>Level Design</h1>
        <p>Project blockouts</p>
      </aside>
      <section className={styles.editor} aria-label="Level design editor">
        <div className={styles.emptyCard}>
          <span className={styles.emptyEyebrow}>No draft open</span>
          <h2>Create a level draft</h2>
          <p>Block out terrain, markers, and notes across multiple level pages.</p>
        </div>
      </section>
    </main>
  );
}
