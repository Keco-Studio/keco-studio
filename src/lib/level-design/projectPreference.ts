import {
  readActiveProjectPreference,
  writeActiveProjectPreference,
} from '@/lib/projects/activeProjectPreference';

export type LevelDesignProjectPreference = {
  projectId: string;
  projectName: string;
};

const STORAGE_KEY = 'keco.level-design.projectPreference';
export const LEVEL_DESIGN_PROJECT_EVENT = 'keco-level-design-project';

export function writeLevelDesignProjectPreference(preference: LevelDesignProjectPreference) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preference));
    writeActiveProjectPreference(preference);
    window.dispatchEvent(new CustomEvent(LEVEL_DESIGN_PROJECT_EVENT, { detail: preference }));
  } catch {
    // Project preference persistence is best effort.
  }
}

export function readLevelDesignProjectPreference(): LevelDesignProjectPreference | null {
  const activeProject = readActiveProjectPreference();
  if (activeProject) return activeProject;
  if (typeof window === 'undefined') return null;
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) ?? 'null',
    ) as LevelDesignProjectPreference | null;
    return parsed?.projectId && parsed.projectName ? parsed : null;
  } catch {
    return null;
  }
}
