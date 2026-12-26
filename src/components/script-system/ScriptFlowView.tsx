'use client';

import type { FlowGraph } from '@/lib/script-system/buildScriptFlowGraph';
import type { FlowRow } from '@/lib/script-system/flow-editing/model';
import { FlowChartPanel } from './FlowChartPanel';
import styles from './ScriptFlowView.module.css';

export type ScriptFlowViewProps = {
  graph: FlowGraph;
  rows: FlowRow[];
  selectedNodeId: string;
  onSelectNode: (nodeId: string) => void;
  onFocusDialogue?: (rowId: string) => void | Promise<void>;
  projectId?: string;
  libraryId: string;
  previewNodeIds?: string[];
  readOnly?: boolean;
  sourceVersion?: string;
  characters?: string[];
  duplicateUrl?: (id: string) => string;
  beforeOpen: () => Promise<boolean>;
  onSaved: () => void | Promise<void>;
};

export function ScriptFlowView({
  graph,
  selectedNodeId,
  onSelectNode,
  previewNodeIds = [],
  readOnly = false,
}: ScriptFlowViewProps) {
  return (
    <div className={styles.root} data-flow-workspace="true">
      <FlowChartPanel
        graph={graph}
        title="Branch Structure"
        selectedPlotNodeId={selectedNodeId}
        previewNodeIds={previewNodeIds}
        readOnly={readOnly}
        referenceLabel={readOnly ? 'Agent preview' : undefined}
        onSelectPlotNode={onSelectNode}
      />
    </div>
  );
}
