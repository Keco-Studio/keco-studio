import { createDemoState } from '@/features/system-designer/demoData';
import {
  SYSTEM_DESIGNER_STORAGE_KEY,
  readSystemDesignerState,
  writeSystemDesignerState,
} from '@/features/system-designer/storage';

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

describe('System Designer storage', () => {
  it('returns a fresh seeded demo when storage is empty', () => {
    const result = readSystemDesignerState(new MemoryStorage());

    expect(result.source).toBe('seed');
    expect(result.state.systems.map((item) => item.name)).toContain('Combat System');
  });

  it('round-trips a valid versioned state', () => {
    const storage = new MemoryStorage();
    const state = createDemoState();
    state.selectedSystemId = 'currency';

    expect(writeSystemDesignerState(storage, state)).toEqual({ ok: true });
    const result = readSystemDesignerState(storage);

    expect(result.source).toBe('storage');
    expect(result.state.selectedSystemId).toBe('currency');
    expect(JSON.parse(storage.getItem(SYSTEM_DESIGNER_STORAGE_KEY) ?? '{}').version).toBe(1);
  });

  it.each([
    ['malformed JSON', '{'],
    ['wrong envelope version', JSON.stringify({ version: 2, state: createDemoState() })],
    ['structurally invalid state', JSON.stringify({ version: 1, state: { systems: 'bad' } })],
  ])('falls back to seeded data for %s', (_label, value) => {
    const storage = new MemoryStorage();
    storage.setItem(SYSTEM_DESIGNER_STORAGE_KEY, value);

    const result = readSystemDesignerState(storage);

    expect(result.source).toBe('seed');
    expect(result.state.systems.length).toBeGreaterThan(2);
  });

  it('reports write errors without throwing away in-memory state', () => {
    const storage = new MemoryStorage();
    storage.setItem = () => { throw new Error('quota exceeded'); };

    expect(writeSystemDesignerState(storage, createDemoState())).toEqual({
      ok: false,
      message: 'Demo changes could not be saved in this browser.',
    });
  });
});
