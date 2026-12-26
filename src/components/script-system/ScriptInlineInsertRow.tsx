'use client';

import { useEffect, useRef, useState } from 'react';
import { CloseOutlined, PlusOutlined } from '@ant-design/icons';
import type { ScriptDialogueCharacter } from '@/lib/script-system/scriptDialogueBlocks';
import type { ConversationInsert, ScriptChoiceInsertOption } from './useScriptConversationEditor';
import { ScriptPixelAvatar, type ScriptCharacterProfile } from './ScriptCharacterPicker';
import styles from './ScriptDialogueView.module.css';

type ScriptInlineInsertRowProps = {
  kind: ConversationInsert['kind'];
  label: string;
  text: string;
  choiceOptions?: ScriptChoiceInsertOption[];
  speaker: string;
  characters: ScriptDialogueCharacter[];
  characterProfiles: ScriptCharacterProfile[];
  speakerNames: string[];
  disabled: boolean;
  onChange(text: string): void;
  onChangeChoiceOptions(options: ScriptChoiceInsertOption[]): void;
  onChangeSpeaker(speaker: string): void;
  onSave(): void;
  onCancel(): void;
};

export function ScriptInlineInsertRow({
  kind, label, text, choiceOptions = [], speaker, characters, characterProfiles, speakerNames, disabled,
  onChange, onChangeChoiceOptions, onChangeSpeaker, onSave, onCancel,
}: ScriptInlineInsertRowProps) {
  const [choosingSpeaker, setChoosingSpeaker] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  useEffect(() => {
    rootRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  const cancelling = useRef(false);
  const cancel = () => {
    cancelling.current = true;
    onCancel();
  };
  const character = characters.find((candidate) => candidate.name === speaker);
  const profile = characterProfiles.find((candidate) => candidate.name === speaker);
  const className = kind === 'dialogue' ? styles.dialogueRow
    : kind === 'scene' ? styles.sceneCard
      : kind === 'choice' ? styles.choiceCard : styles.narrationCard;
  const input = (
    <textarea
      autoFocus
      rows={1}
      aria-label={`New ${kind} below ${label}`}
      placeholder={kind === 'scene' ? 'Scene name' : kind === 'choice' ? 'Option' : kind === 'dialogue' ? 'Dialogue' : 'Narration'}
      value={text}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          if (text.trim()) onSave();
        }
      }}
    />
  );

  return (
    <section
      ref={rootRef}
      className={`${className} ${styles.insertDraft} ${kind === 'dialogue' && character?.speechType === '1' ? styles.dialogueRight : ''}`}
      aria-label={`New ${kind} row`}
      data-insert-draft={kind}
      onBlur={(event) => {
        if (!cancelling.current && !event.currentTarget.contains(event.relatedTarget) && text.trim()) onSave();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
      }}
    >
      {kind === 'dialogue' ? (
        <>
          <button type="button" className={styles.portrait} aria-label="Change speaker for new dialogue" disabled={disabled} onClick={() => setChoosingSpeaker(true)}>
            <ScriptPixelAvatar name={speaker} portraitUrl={profile?.portraitUrl}
              avatarPreset={profile?.avatarPreset} hairColor={profile?.hairColor} clothingColor={profile?.clothingColor} />
          </button>
          <div className={styles.dialogueContent}>
            <div className={styles.speakerLine}>
              {choosingSpeaker ? (
                <select autoFocus className={styles.speakerSelect} aria-label="Speaker for new dialogue" value={speaker} disabled={disabled} onChange={(event) => {
                  onChangeSpeaker(event.target.value);
                  setChoosingSpeaker(false);
                }}>
                  {Array.from(new Set([speaker, ...speakerNames])).filter(Boolean).map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              ) : <button type="button" className={styles.speakerName} disabled={disabled} onClick={() => setChoosingSpeaker(true)}>{speaker}</button>}
            </div>
            <div className={styles.bubble}>{input}</div>
          </div>
        </>
      ) : kind === 'choice' ? (
        <div className={styles.choiceOptions}>
          {choiceOptions.map((option, index) => (
            <div key={index} className={styles.choiceOption} data-choice-option-card="true">
              <input
                autoFocus={index === 0}
                aria-label={index === 0 ? `New choice below ${label}` : `New choice option ${index + 1}`}
                placeholder="Option"
                value={option.text}
                disabled={disabled}
                onFocus={(event) => { if (index === 0) event.currentTarget.select(); }}
                onChange={(event) => onChangeChoiceOptions(choiceOptions.map((current, position) => position === index ? { ...current, text: event.target.value } : current))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                    event.preventDefault();
                    if (text.trim()) onSave();
                  }
                }}
              />
              <input
                aria-label={`Destination for new option ${index + 1}`}
                placeholder="What happens next"
                title="Destination scene label; leave empty to end the conversation"
                value={option.targetLabel ?? ''}
                disabled={disabled}
                onChange={(event) => onChangeChoiceOptions(choiceOptions.map((current, position) => position === index ? { ...current, targetLabel: event.target.value } : current))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                    event.preventDefault();
                    if (text.trim()) onSave();
                  }
                }}
              />
              {choiceOptions.length > 1 ? <button type="button" className={styles.choiceRemove} aria-label={`Remove new option ${index + 1}`} disabled={disabled}
                onClick={() => onChangeChoiceOptions(choiceOptions.filter((_, position) => position !== index))}><CloseOutlined aria-hidden /></button> : null}
            </div>
          ))}
          <button type="button" className={styles.addOption} aria-label="Add option" disabled={disabled}
            onClick={() => onChangeChoiceOptions([...choiceOptions, { text: `Option ${String.fromCharCode(65 + choiceOptions.length)}`, targetLabel: '', commands: '' }])}><PlusOutlined aria-hidden /> Add option</button>
        </div>
      ) : input}
      <button type="button" className={styles.cancelInsert} aria-label="Cancel insertion" disabled={disabled} onPointerDown={(event) => event.preventDefault()} onClick={cancel}><CloseOutlined aria-hidden /></button>
    </section>
  );
}
