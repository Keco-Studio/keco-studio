'use client';

import { useCallback, useState, useSyncExternalStore, type ReactNode } from 'react';
import { BellOutlined, SafetyOutlined } from '@ant-design/icons';
import { useAuth } from '@/lib/contexts/AuthContext';
import {
  readNotificationPrefs, readPrivacyPrefs, writeNotificationPrefs, writePrivacyPrefs,
  type AdminNotificationPrefs, type AdminPrivacyPrefs,
} from '@/lib/adminPrefs/storage';
import { showSuccessToast } from '@/lib/utils/toast';
import styles from './AccountEmailSettings.module.css';

function subscribeToStorage(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

const getServerSnapshot = () => null;

function PreferenceForm<Value extends Record<string, boolean>>({
  id, title, icon, initialValue, fields, onSave,
}: {
  id: string;
  title: string;
  icon: ReactNode;
  initialValue: Value;
  fields: ReadonlyArray<readonly [keyof Value, string]>;
  onSave: (value: Value) => void;
}) {
  const [saved, setSaved] = useState(initialValue);
  const [draft, setDraft] = useState(initialValue);
  const dirty = fields.some(([key]) => draft[key] !== saved[key]);

  return (
    <section id={id} className={styles.section} aria-labelledby={`${id}-heading`}>
      <div className={styles.sectionHeading}>
        <span className={styles.icon} aria-hidden>{icon}</span>
        <div><h2 id={`${id}-heading`}>{title}</h2><p>Applies to your account across all projects. Saved in this browser.</p></div>
      </div>
      <form onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
        setSaved(draft);
      }}>
        <div className={styles.preferenceFields}>
          {fields.map(([key, label]) => (
            <label className={styles.preferenceOption} key={String(key)}>
              <input type="checkbox" checked={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.checked })} />
              {label}
            </label>
          ))}
        </div>
        <div className={styles.preferenceActions}>
          <button type="button" disabled={!dirty} onClick={() => setDraft(saved)} aria-label={`Cancel ${id === 'notifications' ? 'notification' : 'privacy'} changes`}>Cancel</button>
          <button type="submit" disabled={!dirty}>Save {id}</button>
        </div>
      </form>
    </section>
  );
}

export function AccountPreferencesSection() {
  const { userProfile } = useAuth();
  const userId = userProfile?.id;
  const getSnapshot = useCallback(() => userId ? JSON.stringify({
    notifications: readNotificationPrefs(userId), privacy: readPrivacyPrefs(userId),
  }) : null, [userId]);
  const snapshot = useSyncExternalStore(subscribeToStorage, getSnapshot, getServerSnapshot);
  if (!userId || !snapshot) return null;
  const preferences = JSON.parse(snapshot) as {
    notifications: AdminNotificationPrefs;
    privacy: AdminPrivacyPrefs;
  };

  return (
    <>
      <PreferenceForm
        key={`${userId}:notifications`}
        id="notifications"
        title="Notifications"
        icon={<BellOutlined />}
        initialValue={preferences.notifications}
        fields={[
          ['emailAlerts', 'Email alerts'], ['inAppAlerts', 'In-app alerts'],
          ['collaboratorInvites', 'Collaborator invites'], ['libraryUpdates', 'Library update digests'],
        ]}
        onSave={(value) => { writeNotificationPrefs(userId, value); showSuccessToast('Alert settings saved'); }}
      />
      <PreferenceForm
        key={`${userId}:privacy`}
        id="privacy"
        title="Privacy"
        icon={<SafetyOutlined />}
        initialValue={preferences.privacy}
        fields={[
          ['shareUsageAnalytics', 'Share usage analytics'],
          ['allowProjectDiscovery', 'Allow project discovery suggestions'],
          ['retainActivityHistory', 'Retain activity history'],
        ]}
        onSave={(value) => { writePrivacyPrefs(userId, value); showSuccessToast('Privacy settings saved'); }}
      />
    </>
  );
}
