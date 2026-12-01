import { z } from 'zod';
import { LevelDesignSceneV1Schema, type LevelDesignSceneV1 } from './scene';

const RecoverySchema = z.object({
  scene: LevelDesignSceneV1Schema,
  revision: z.number().int().positive(),
  savedAt: z.string().datetime(),
}).strict();

export type LevelDesignRecovery = {
  scene: LevelDesignSceneV1;
  revision: number;
  savedAt: string;
};

export function readLevelDesignRecovery(key: string): LevelDesignRecovery | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = RecoverySchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data as LevelDesignRecovery : null;
  } catch {
    return null;
  }
}

export function writeLevelDesignRecovery(key: string, value: LevelDesignRecovery): void {
  if (typeof window === 'undefined') return;
  const parsed = RecoverySchema.safeParse(value);
  if (!parsed.success) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(parsed.data));
  } catch {
    // Editing must remain available when browser storage is unavailable.
  }
}

export function clearLevelDesignRecovery(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage cleanup is best-effort.
  }
}
