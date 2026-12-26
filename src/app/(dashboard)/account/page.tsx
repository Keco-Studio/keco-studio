import { AccountCreditsSection } from '@/components/account/AccountCreditsSection';
import { AccountEmailSettings } from '@/components/account/AccountEmailSettings';
import { AccountStorageSection } from '@/components/account/AccountStorageSection';
import { AccountPreferencesSection } from '@/components/account/AccountPreferencesSection';
import styles from '@/components/account/AccountEmailSettings.module.css';

export default function AccountPage() {
  return (
    <main className={styles.page}>
      <div className={styles.content}>
        <header className={`${styles.pageHeader} ${styles.narrow}`}>
          <h1>Account &amp; preferences</h1>
          <p>Manage your account, credits, storage, notifications, and privacy across all projects.</p>
        </header>
        <div id="profile" className={styles.narrow}><AccountEmailSettings /></div>
        <div id="credits" className={styles.narrow}><AccountCreditsSection /></div>
        <div id="storage"><AccountStorageSection /></div>
        <div className={styles.narrow}><AccountPreferencesSection /></div>
      </div>
    </main>
  );
}
