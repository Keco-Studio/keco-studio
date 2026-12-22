'use client';

import { useState } from 'react';
import {
  installSkill,
  refreshSkillCatalog,
  setSkillEnabled,
  uninstallSkill,
  type DesktopSkillView,
} from '@/lib/desktopRuntime';
import styles from '@/app/(dashboard)/mcp/page.module.css';

const officialSkills = [
  {
    id: 'keco-create-map',
    name: 'Keco Create Map',
    description: 'Create and revise complete Keco maps.',
  },
  {
    id: 'keco-build-tables-from-document',
    name: 'Build Tables from Document',
    description: 'Turn a Keco project document into structured tables.',
  },
  {
    id: 'keco-create-character-animation',
    name: 'Create Character Animation',
    description: 'Create verified pixel-character animation spritesheets.',
  },
] as const;

type Props = {
  skills: DesktopSkillView[];
  onChanged: () => Promise<void> | void;
};

export default function DesktopSkillsManager({ skills, onChanged }: Props) {
  const [busy, setBusy] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const installedIds = new Set(skills.map((skill) => skill.id));

  const run = async (key: string, operation: () => Promise<unknown>, refresh = true) => {
    setBusy(key);
    setError(undefined);
    setNotice(undefined);
    try {
      await operation();
      if (refresh) await onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The Skill operation could not be completed.');
    } finally {
      setBusy(undefined);
    }
  };

  const refreshCatalog = async () => {
    await run('catalog', async () => {
      await refreshSkillCatalog();
      setNotice('Official Skills catalog checked.');
    }, false);
  };

  return (
    <div className={styles.skillManager}>
      <div className={styles.skillManagerHeading}>
        <div>
          <h3>Official Skills</h3>
          <p>Install verified Keco workflows on this device.</p>
        </div>
        <button
          className={styles.agentCheckButton}
          type="button"
          disabled={Boolean(busy)}
          onClick={() => void refreshCatalog()}
          aria-label="Refresh official Skills"
        >
          {busy === 'catalog' ? 'Checking…' : 'Refresh catalog'}
        </button>
      </div>

      {notice && <p className={styles.skillNotice} role="status">{notice}</p>}
      {error && <p className={styles.skillError} role="alert">{error}</p>}

      <ul className={styles.officialSkillList} aria-label="Official Skills">
        {officialSkills.map((skill) => {
          const installed = installedIds.has(skill.id);
          return (
            <li className={styles.officialSkillRow} key={skill.id}>
              <div>
                <span className={styles.officialSkillName}>{skill.name}</span>
                <span className={styles.officialSkillDescription}>{skill.description}</span>
              </div>
              <button
                className={styles.skillActionButton}
                type="button"
                disabled={installed || Boolean(busy)}
                aria-label={installed ? `${skill.name} installed` : `Install ${skill.name}`}
                onClick={() => void run(skill.id, () => installSkill(skill.id))}
              >
                {installed ? 'Installed' : busy === skill.id ? 'Installing…' : 'Install'}
              </button>
            </li>
          );
        })}
      </ul>

      {skills.length > 0 && (
        <div className={styles.installedSkillActions} aria-label="Installed Skill actions">
          {skills.map((skill) => (
            <div className={styles.installedSkillActionRow} key={skill.id}>
              <span>{skill.id}</span>
              <div>
                <button
                  className={styles.skillActionButton}
                  type="button"
                  disabled={Boolean(busy)}
                  aria-label={`${skill.enabled ? 'Disable' : 'Enable'} ${skill.id}`}
                  onClick={() => void run(
                    `${skill.id}:enabled`,
                    () => setSkillEnabled(skill.id, !skill.enabled),
                  )}
                >
                  {skill.enabled ? 'Disable' : 'Enable'}
                </button>
                <button
                  className={styles.skillDangerButton}
                  type="button"
                  disabled={Boolean(busy)}
                  aria-label={`Uninstall ${skill.id}`}
                  onClick={() => void run(
                    `${skill.id}:uninstall`,
                    () => uninstallSkill(skill.id),
                  )}
                >
                  Uninstall
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
