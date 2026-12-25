/** @jest-environment jsdom */

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccountPreferencesSection } from './AccountPreferencesSection';
import { readNotificationPrefs, readPrivacyPrefs, writeNotificationPrefs } from '@/lib/adminPrefs/storage';

let currentUserId = 'user-1';
jest.mock('@/lib/contexts/AuthContext', () => ({
  useAuth: () => ({ userProfile: { id: currentUserId } }),
}));
jest.mock('@/lib/utils/toast', () => ({ showSuccessToast: jest.fn() }));

beforeEach(() => { localStorage.clear(); currentUserId = 'user-1'; });
afterEach(cleanup);

it('loads existing account preferences and saves them under the same user keys', async () => {
  writeNotificationPrefs('user-1', {
    emailAlerts: false, inAppAlerts: true, collaboratorInvites: true, libraryUpdates: false,
  });
  render(<AccountPreferencesSection />);
  const email = await screen.findByRole('checkbox', { name: 'Email alerts' });
  expect((email as HTMLInputElement).checked).toBe(false);
  await userEvent.click(email);
  await userEvent.click(screen.getByRole('button', { name: 'Save notifications' }));
  expect(readNotificationPrefs('user-1').emailAlerts).toBe(true);
  await userEvent.click(screen.getByRole('checkbox', { name: 'Share usage analytics' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save privacy' }));
  expect(readPrivacyPrefs('user-1').shareUsageAnalytics).toBe(true);
  expect(readPrivacyPrefs('user-2').shareUsageAnalytics).toBe(false);
});

it('discards unsaved changes and keeps user preferences isolated after account changes', async () => {
  const view = render(<AccountPreferencesSection />);
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Email alerts' }));
  await userEvent.click(screen.getByRole('button', { name: 'Cancel notification changes' }));
  expect((screen.getByRole('checkbox', { name: 'Email alerts' }) as HTMLInputElement).checked).toBe(true);
  await userEvent.click(screen.getByRole('checkbox', { name: 'Share usage analytics' }));
  currentUserId = 'user-2';
  view.rerender(<AccountPreferencesSection />);
  expect((await screen.findByRole('checkbox', { name: 'Share usage analytics' }) as HTMLInputElement).checked).toBe(false);
});
