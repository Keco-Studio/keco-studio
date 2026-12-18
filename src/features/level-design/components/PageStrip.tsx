'use client';

import type { LevelDesignPage } from '../services/levelDesignService';
import styles from '../LevelDesignWorkspace.module.css';

type Props = {
  pages: LevelDesignPage[];
  activePageId: string;
  readOnly: boolean;
  onSelectPage: (id: string) => void;
  onCreatePage: () => void;
  onDuplicatePage: (id: string) => void;
  onRenamePage: (page: LevelDesignPage) => void;
  onDeletePage: (id: string) => void;
  onReorderPages: (ids: string[]) => void;
};

export function PageStrip(props: Props) {
  const activeIndex = props.pages.findIndex((page) => page.id === props.activePageId);
  const move = (offset: number) => {
    const target = activeIndex + offset;
    if (activeIndex < 0 || target < 0 || target >= props.pages.length) return;
    const ids = props.pages.map((page) => page.id);
    [ids[activeIndex], ids[target]] = [ids[target], ids[activeIndex]];
    props.onReorderPages(ids);
  };
  const active = props.pages[activeIndex];
  return (
    <div className={styles.pageStrip}>
      <div role="tablist" aria-label="Level pages" className={styles.pageTabs}>
        {props.pages.map((page) => <button key={page.id} type="button" role="tab" aria-selected={page.id === props.activePageId} className={page.id === props.activePageId ? styles.pageTabActive : styles.pageTab} onClick={() => props.onSelectPage(page.id)}>{page.name}</button>)}
      </div>
      <div className={styles.pageActions}>
        <button type="button" aria-label="Move page left" disabled={props.readOnly || activeIndex <= 0} onClick={() => move(-1)}>←</button>
        <button type="button" aria-label="Move page right" disabled={props.readOnly || activeIndex < 0 || activeIndex >= props.pages.length - 1} onClick={() => move(1)}>→</button>
        <button type="button" aria-label="Rename page" disabled={props.readOnly || !active} onClick={() => active && props.onRenamePage(active)}>Rename</button>
        <button type="button" aria-label="Duplicate page" disabled={props.readOnly || !active} onClick={() => active && props.onDuplicatePage(active.id)}>Duplicate</button>
        <button type="button" aria-label="Delete page" disabled={props.readOnly || !active || props.pages.length <= 1} onClick={() => active && props.onDeletePage(active.id)}>Delete</button>
        <button type="button" aria-label="Add page" disabled={props.readOnly} onClick={props.onCreatePage}>+</button>
      </div>
    </div>
  );
}
