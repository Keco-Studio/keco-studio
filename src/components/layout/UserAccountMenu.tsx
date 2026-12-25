'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Avatar } from 'antd';
import {
  ApiOutlined, CheckOutlined, DatabaseOutlined, LogoutOutlined,
  SafetyOutlined, SettingOutlined, ThunderboltOutlined, UserAddOutlined, UserOutlined,
} from '@ant-design/icons';
import type { UserProfileDisplay } from '@/lib/types/user';
import { getUserAvatarColor } from '@/lib/utils/avatarColors';
import { showErrorToast } from '@/lib/utils/toast';
import styles from './UserAccountMenu.module.css';

type UserAccountMenuProps = {
  userProfile: UserProfileDisplay | null;
  projectId: string | null;
  projectName: string | null;
  canInvite: boolean;
  isKecoAdmin: boolean;
  onSignOut: () => Promise<void>;
};

export function UserAccountMenu({
  userProfile, projectId, projectName, canInvite, isKecoAdmin, onSignOut,
}: UserAccountMenuProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const displayName = userProfile?.username || userProfile?.full_name || userProfile?.email || 'Guest';

  useEffect(() => {
    const handleShortcut = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === ',') {
        event.preventDefault();
        setOpen(false);
        router.push('/account');
      }
    };
    document.addEventListener('keydown', handleShortcut);
    return () => document.removeEventListener('keydown', handleShortcut);
  }, [router]);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const dismiss = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', dismiss);
    return () => document.removeEventListener('mousedown', dismiss);
  }, [open]);

  const navigate = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      setOpen(false);
      triggerRef.current?.focus();
      if (event.key === 'Escape') event.preventDefault();
      return;
    }
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = current;
    if (event.key === 'ArrowDown') next = (current + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault();
    items[next]?.focus();
  };

  const logout = async () => {
    setOpen(false);
    try {
      await onSignOut();
      router.push('/projects');
    } catch {
      showErrorToast('Unable to sign out. Please try again.');
    }
  };

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        ref={triggerRef}
        className={styles.trigger}
        type="button"
        aria-label="User menu"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        data-testid="user-menu"
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Avatar
          size={30}
          src={userProfile?.avatar_url || undefined}
          style={{ backgroundColor: userProfile ? getUserAvatarColor(userProfile.id) : '#999999', fontWeight: 600 }}
          icon={!userProfile ? <UserOutlined aria-label="User" /> : undefined}
        >
          {userProfile ? displayName.charAt(0).toUpperCase() : null}
        </Avatar>
      </button>
      {open && (
        <div id={menuId} className={styles.menu} role="menu" aria-label="Account menu" ref={menuRef} onKeyDown={handleMenuKeyDown}>
          <div className={styles.email}>{userProfile?.email || 'Guest'}</div>
          <div className={styles.identity}><strong>{displayName}</strong><span>Personal account</span></div>
          {projectId && (
            <button type="button" role="menuitem" className={`${styles.item} ${styles.project}`} onClick={() => navigate(`/${projectId}/admin`)}>
              <span className={styles.projectName}><strong>{projectName || 'Project'}</strong><small>Current project · Project settings</small></span>
              <CheckOutlined aria-hidden />
            </button>
          )}
          <div className={styles.divider} role="separator" />
          <button type="button" role="menuitem" className={styles.item} onClick={() => navigate('/account')} aria-keyshortcuts="Control+, Meta+,">
            <SettingOutlined aria-hidden /><span>Settings</span><kbd aria-hidden>⌘ / Ctrl ,</kbd>
          </button>
          <button type="button" role="menuitem" className={styles.item} onClick={() => navigate('/account#profile')}>
            <UserOutlined aria-hidden /><span>Personal profile</span>
          </button>
          <button type="button" role="menuitem" className={styles.item} onClick={() => navigate('/account#credits')}>
            <ThunderboltOutlined aria-hidden /><span>Credits</span>
          </button>
          <button type="button" role="menuitem" className={styles.item} onClick={() => navigate('/account#storage')}>
            <DatabaseOutlined aria-hidden /><span>Storage</span>
          </button>
          <div className={styles.divider} role="separator" />
          <button type="button" role="menuitem" className={styles.item} onClick={() => navigate('/billing')} data-testid="user-menu-billing">
            <ThunderboltOutlined aria-hidden /><span>View all plans</span>
          </button>
          {projectId && canInvite && (
            <button type="button" role="menuitem" className={styles.item} onClick={() => navigate(`/${projectId}/admin/collaborators`)}>
              <UserAddOutlined aria-hidden /><span>Invite members</span>
            </button>
          )}
          <div className={styles.divider} role="separator" />
          <button type="button" role="menuitem" className={styles.item} onClick={() => navigate('/mcp')}>
            <ApiOutlined aria-hidden /><span>MCP</span>
          </button>
          {isKecoAdmin && (
            <button type="button" role="menuitem" className={styles.item} onClick={() => navigate('/keco-admin')} data-testid="user-menu-keco-admin">
              <SafetyOutlined aria-hidden /><span>Keco Admin</span>
            </button>
          )}
          <div className={styles.divider} role="separator" />
          <button type="button" role="menuitem" className={styles.item} onClick={() => void logout()}>
            <LogoutOutlined aria-hidden /><span>Logout</span>
          </button>
        </div>
      )}
    </div>
  );
}
