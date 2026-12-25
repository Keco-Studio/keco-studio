'use client';

import { useState } from 'react';
import { ScriptCharacterPicker, type ScriptCharacterProfile } from '@/components/script-system/ScriptCharacterPicker';
import type { StoryboardContent } from '@/lib/storyboard-system/schema';
import styles from './StoryboardEditor.module.css';

export function CharactersTab({
  content,
  onChange,
  onGenerate,
  onGenerateMissing,
  onUpload,
  busyKey,
  storyboardId,
  revision,
  generationError,
  uploadError,
  onContinue,
}: {
  content: StoryboardContent;
  onChange: (content: StoryboardContent) => void;
  onGenerate: (characterId: string) => void;
  onGenerateMissing: (characterIds: string[]) => void;
  onUpload: (characterId: string, file: File) => void | Promise<void>;
  busyKey: string;
  storyboardId: string;
  revision: number;
  generationError: string;
  uploadError: string;
  onContinue: () => void;
}) {
  const [selectedName, setSelectedName] = useState(content.characters[0]?.name ?? '');
  const missing = content.characters.filter((character) => !character.reference && !character.scriptCharacterId);

  const changeProfile = (profile: ScriptCharacterProfile) => {
    const existing = content.characters.some((character) => character.id === profile.id);
    onChange({
      ...content,
      characters: existing
        ? content.characters.map((character) => character.id === profile.id ? profile : character)
        : [...content.characters, profile],
    });
    setSelectedName(profile.name);
  };

  return (
    <section className={styles.tabPanel} role="tabpanel" aria-label="Characters panel">
      <header className={styles.sectionHeader}>
        <div><span className={styles.kicker}>Shared visual cast</span><h2>Characters</h2></div>
        <p>Character names and available descriptions are brought in automatically from the parsed Script. Add art or refine the profiles here.</p>
      </header>
      <div className={styles.actionBar}>
        <button type="button" disabled={!missing.length || Boolean(busyKey)} onClick={() => onGenerateMissing(missing.map((character) => character.id))}>Generate missing references ({missing.length})</button>
      </div>
      {generationError ? <p className={styles.generationError} role="alert">{generationError}</p> : null}
      <ScriptCharacterPicker
        characters={content.characters}
        selectedName={selectedName}
        onSelect={setSelectedName}
        onChangeProfile={changeProfile}
        onGenerateReference={onGenerate}
        onUploadReference={(characterId, file) => onUpload(characterId, file)}
        storyboardId={storyboardId}
        revision={revision}
        busyKey={busyKey}
        generationError={generationError}
        uploadError={uploadError}
        openByDefault
        showInlineActions
        generateLabel="Generate reference"
      />
      <div className={styles.footerActions}><button type="button" onClick={onContinue}>Continue to Shot Script</button></div>
    </section>
  );
}
