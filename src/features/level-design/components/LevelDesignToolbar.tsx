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

function ToolIcon({ name }: { name: 'select' | 'brush' | 'rectangle' | 'eraser' | 'label' }) {
  if (name === 'brush') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5-8 8H6v-5l8-8Zm-6 13h12" /></svg>;
  if (name === 'rectangle') return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="1" /></svg>;
  if (name === 'eraser') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 11-4 4H8l-4-4L15 5h4" /></svg>;
  if (name === 'label') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14M12 5v14M8 19h8" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3 19 13l-7 1-3 7L5 3Z" /></svg>;
}

export function LevelDesignToolbar(props: Props) {
  return <div className={styles.toolbar} role="toolbar" aria-label="Level design tools">
    {([['select', 'Select'], ['brush', 'Brush'], ['rectangle', 'Rectangle'], ['eraser', 'Eraser'], ['label', 'Text label']] as const).map(([tool, label]) => <button key={tool} type="button" aria-label={`${label} tool`} aria-pressed={props.tool === tool} disabled={props.readOnly && tool !== 'select'} onClick={() => props.onToolChange(tool)}><ToolIcon name={tool} /><span>{label}</span></button>)}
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
