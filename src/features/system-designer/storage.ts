import { createDemoState } from './demoData';
import type { SystemDesignerState } from './model';

export const SYSTEM_DESIGNER_STORAGE_KEY = 'keco.system-designer.demo.v1';

type ReadResult = {
  state: SystemDesignerState;
  source: 'seed' | 'storage';
};

export type WriteResult =
  | { ok: true }
  | { ok: false; message: string };

function isState(value: unknown): value is SystemDesignerState {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<SystemDesignerState>;
  if (!Array.isArray(candidate.systems) || !Array.isArray(candidate.templates)) return false;
  if (candidate.selectedSystemId !== null && typeof candidate.selectedSystemId !== 'string') return false;
  return candidate.systems.every((system) =>
    Boolean(system)
    && typeof system === 'object'
    && typeof (system as { id?: unknown }).id === 'string'
    && typeof (system as { name?: unknown }).name === 'string'
    && Array.isArray((system as { dependencies?: unknown }).dependencies));
}

export function readSystemDesignerState(storage: Storage): ReadResult {
  try {
    const raw = storage.getItem(SYSTEM_DESIGNER_STORAGE_KEY);
    if (!raw) return { state: createDemoState(), source: 'seed' };
    const parsed = JSON.parse(raw) as { version?: unknown; state?: unknown };
    if (parsed.version !== 1 || !isState(parsed.state)) {
      return { state: createDemoState(), source: 'seed' };
    }
    return { state: parsed.state, source: 'storage' };
  } catch {
    return { state: createDemoState(), source: 'seed' };
  }
}

export function writeSystemDesignerState(
  storage: Storage,
  state: SystemDesignerState,
): WriteResult {
  try {
    storage.setItem(SYSTEM_DESIGNER_STORAGE_KEY, JSON.stringify({ version: 1, state }));
    return { ok: true };
  } catch {
    return { ok: false, message: 'Demo changes could not be saved in this browser.' };
  }
}
