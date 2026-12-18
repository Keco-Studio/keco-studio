import type { StoryboardContent } from '@/lib/storyboard-system/schema';
import styles from './StoryboardEditor.module.css';

export function DialogueTab({ content }: { content: StoryboardContent }) {
  return (
    <section className={styles.tabPanel} role="tabpanel" aria-label="Dialogue panel">
      <header className={styles.sectionHeader}>
        <div><span className={styles.kicker}>Source snapshot</span><h2>Dialogue</h2></div>
        <p>Read-only. Make wording changes in Script, then update this Storyboard.</p>
      </header>
      {content.dialogue.length ? (
        <ol className={styles.dialogueList}>
          {content.dialogue.map((line) => (
            <li key={line.sourceRowId}>
              <span>{line.speaker || 'Narrator'}</span>
              <p>{line.text}</p>
              {line.emotion ? <small>{line.emotion}</small> : null}
            </li>
          ))}
        </ol>
      ) : <div className={styles.empty}>No dialogue imported yet. Choose a saved Script to begin.</div>}
    </section>
  );
}
