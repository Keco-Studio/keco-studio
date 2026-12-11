'use client';

import type { LevelDesignCommand } from '../model/editorReducer';
import type { LevelDesignSceneV1 } from '../model/scene';
import type { LevelDesignTool } from './LevelDesignCanvas';
import styles from '../LevelDesignWorkspace.module.css';

type Props = { scene: LevelDesignSceneV1; tool: LevelDesignTool; readOnly: boolean; onToolChange: (tool: LevelDesignTool) => void; onCommand: (command: LevelDesignCommand) => void };
const markers = [['spawn', 'Spawn'], ['player', 'Player'], ['npc', 'NPC'], ['door', 'Door'], ['portal', 'Portal']] as const;

export function LevelDesignToolRail(props: Props) {
  return <aside className={styles.toolRail} aria-label="Markers and layers">
    <strong>Markers</strong>
    {markers.map(([type, label]) => <button key={type} type="button" aria-pressed={props.tool === `marker:${type}`} disabled={props.readOnly} onClick={() => props.onToolChange(`marker:${type}`)}>{label}</button>)}
    <strong>Layers</strong>
    {(['terrain', 'markers'] as const).map((layer) => <div key={layer} className={styles.layerRow}><span>{layer === 'terrain' ? 'Terrain' : 'Markers'}</span><button type="button" aria-label={`${props.scene.layers[layer].visible ? 'Hide' : 'Show'} ${layer}`} onClick={() => props.onCommand({ type: 'set-layer', layer, patch: { visible: !props.scene.layers[layer].visible } })}>{props.scene.layers[layer].visible ? '◉' : '○'}</button><button type="button" aria-label={`${props.scene.layers[layer].locked ? 'Unlock' : 'Lock'} ${layer}`} disabled={props.readOnly} onClick={() => props.onCommand({ type: 'set-layer', layer, patch: { locked: !props.scene.layers[layer].locked } })}>{props.scene.layers[layer].locked ? '▣' : '□'}</button></div>)}
  </aside>;
}
