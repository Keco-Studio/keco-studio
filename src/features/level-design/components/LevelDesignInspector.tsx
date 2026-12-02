'use client';

import type { LevelDesignCommand } from '../model/editorReducer';
import type { LevelDesignSceneV1 } from '../model/scene';
import styles from '../LevelDesignWorkspace.module.css';

type Props = { scene: LevelDesignSceneV1; selectionIds: string[]; readOnly: boolean; onCommand: (command: LevelDesignCommand) => void };

export function LevelDesignInspector(props: Props) {
  const selected = props.scene.elements.filter((element) => props.selectionIds.includes(element.id));
  const first = selected[0];
  const patch = (value: Record<string, unknown>) => props.onCommand({ type: 'update', ids: props.selectionIds, patch: value });
  if (!first) {
    const terrainCount = props.scene.elements.filter((element) => element.kind === 'terrain').length;
    const markerAndNoteCount = props.scene.elements.filter((element) => element.kind !== 'terrain').length;
    return <aside className={styles.inspector} aria-label="Properties">
      <h2>Page</h2>
      <dl>
        <dt>Terrain blocks</dt><dd>{terrainCount}</dd>
        <dt>Markers &amp; notes</dt><dd>{markerAndNoteCount}</dd>
        <dt>Canvas</dt><dd>{props.scene.size.width} × {props.scene.size.height}</dd>
      </dl>
      <p className={styles.inspectorHint}>Select an element on the canvas to edit its properties.</p>
    </aside>;
  }
  return <aside className={styles.inspector} aria-label="Properties"><h2>{selected.length > 1 ? `${selected.length} selected` : first.kind === 'terrain' ? 'Terrain block' : first.kind === 'marker' ? 'Marker' : 'Text label'}</h2>
    {first.kind === 'terrain' ? <><label>Traversal<select value={first.traversal} disabled={props.readOnly} onChange={(event) => patch({ traversal: event.target.value })}><option value="neutral">Neutral</option><option value="passable">Passable</option><option value="blocked">Blocked</option><option value="conditional">Conditional</option></select></label><label>Notes<textarea maxLength={500} value={first.notes} disabled={props.readOnly} onChange={(event) => patch({ notes: event.target.value })} /></label></> : null}
    {first.kind === 'marker' ? <><label>Type<select value={first.markerType} disabled={props.readOnly} onChange={(event) => patch({ markerType: event.target.value })}>{['spawn', 'player', 'npc', 'door', 'portal'].map((type) => <option key={type}>{type}</option>)}</select></label><label>Name<input maxLength={160} value={first.name} disabled={props.readOnly} onChange={(event) => patch({ name: event.target.value })} /></label><label>Notes<textarea maxLength={500} value={first.notes} disabled={props.readOnly} onChange={(event) => patch({ notes: event.target.value })} /></label></> : null}
    {first.kind === 'label' ? <><label>Text<textarea maxLength={500} value={first.text} disabled={props.readOnly} onChange={(event) => patch({ text: event.target.value || 'Note' })} /></label><label>Size<input type="number" min="10" max="72" value={first.fontSize} disabled={props.readOnly} onChange={(event) => patch({ fontSize: Number(event.target.value) })} /></label><label>Color<input type="color" value={first.color} disabled={props.readOnly} onChange={(event) => patch({ color: event.target.value })} /></label></> : null}
  </aside>;
}
