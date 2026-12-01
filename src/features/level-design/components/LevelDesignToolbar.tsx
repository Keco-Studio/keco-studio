'use client';

import type { LevelDesignTool } from './LevelDesignCanvas';
import styles from '../LevelDesignWorkspace.module.css';

type Props = {
  tool: LevelDesignTool;
  readOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  gridVisible: boolean;
  saveStatus: string;
  onToolChange: (tool: LevelDesignTool) => void;
  onUndo: () => void;
  onRedo: () => void;
  onGridChange: (visible: boolean) => void;
  onSave: () => void;
  exportStatus?: 'idle' | 'exporting' | 'complete' | 'failed';
  onExportCurrent?: () => void;
  onExportAll?: () => void;
};

export function LevelDesignToolbar(props: Props) {
  return <div className={styles.toolbar} role="toolbar" aria-label="Level design tools">
    {([['select', 'Select'], ['rectangle', 'Rectangle'], ['eraser', 'Eraser'], ['label', 'Text label']] as const).map(([tool, label]) => <button key={tool} type="button" aria-label={`${label} tool`} aria-pressed={props.tool === tool} disabled={props.readOnly && tool !== 'select'} onClick={() => props.onToolChange(tool)}>{label}</button>)}
    <span className={styles.toolbarDivider} />
    <button type="button" aria-label="Undo" disabled={!props.canUndo || props.readOnly} onClick={props.onUndo}>↶</button>
    <button type="button" aria-label="Redo" disabled={!props.canRedo || props.readOnly} onClick={props.onRedo}>↷</button>
    <label className={styles.gridToggle}><input type="checkbox" checked={props.gridVisible} disabled={props.readOnly} onChange={(event) => props.onGridChange(event.target.checked)} /> Grid</label>
    <span className={styles.saveStatus}>{props.saveStatus}</span>
    <button type="button" className={styles.saveButton} disabled={props.readOnly || props.saveStatus === 'Saving…'} onClick={props.onSave}>Save</button>
    {props.onExportCurrent ? <button type="button" disabled={props.exportStatus === 'exporting'} onClick={props.onExportCurrent}>Export PNG</button> : null}
    {props.onExportAll ? <button type="button" disabled={props.exportStatus === 'exporting'} onClick={props.onExportAll}>Export all ZIP</button> : null}
  </div>;
}
