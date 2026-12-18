'use client';

import { useParams } from 'next/navigation';
import styles from './page.module.css';

export default function StoryboardProjectPage() {
  const { projectId } = useParams<{ projectId: string }>();
  return (
    <main className={styles.page}>
      <section className={styles.stage}>
        <div className={styles.frameRail} aria-hidden><i /><i /><i /><i /></div>
        <span className={styles.eyebrow}>Design / Storyboard</span>
        <h1>Turn dialogue into a scene you can run.</h1>
        <p>Select a Storyboard from the left, or create one inside a project folder. Each file keeps its own cast, shot direction, branches, and preview.</p>
        <div className={styles.steps}>
          <span><b>Dialogue</b><small>Read the saved Script snapshot</small></span>
          <span><b>Characters</b><small>Prepare reusable references</small></span>
          <span><b>Shot Script</b><small>Stage and play every branch</small></span>
        </div>
        <small className={styles.projectId}>Project {projectId}</small>
      </section>
    </main>
  );
}
