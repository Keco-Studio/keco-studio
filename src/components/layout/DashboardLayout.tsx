'use client';

import { Sidebar } from './Sidebar';
import { LeftNav } from './LeftNav';
import { TopBar } from './TopBar';
import { useAuth } from '@/lib/contexts/AuthContext';
import { useNavigation } from '@/lib/contexts/NavigationContext';
import AuthForm from '@/components/authform/AuthForm';
import { AssistantHost } from '@/components/agent/AssistantHost';
import { AgentImportBridge } from '@/components/agent/AgentImportBridge';
import { ScriptSidebar } from '@/components/script-system/ScriptSidebar';
import { StoryboardSidebar } from '@/components/storyboard-system/StoryboardSidebar';
import { RecentVisitTracker } from '@/components/layout/RecentVisitTracker';
import { getCreateMapDashboardChrome } from '@/lib/create-map/dashboardChrome';
import { isScriptSystemPath } from '@/lib/script-system/isScriptSystemPath';
import { isStoryboardPath } from '@/lib/storyboard-system/isStoryboardPath';
import { isKeco101Path } from '@/lib/keco-101/isKeco101Path';
import { isLevelDesignPath } from '@/lib/level-design/isLevelDesignPath';
import { isSystemDesignerPath } from '@/lib/system-designer/isSystemDesignerPath';
import styles from './DashboardLayout.module.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  CREATE_MAP_PROJECT_EVENT,
  readCreateMapProjectPreference,
  type CreateMapProjectPreference,
} from '@/lib/create-map/projectPreference';
import { deriveAgentWorkspaceContext } from '@/lib/agent/client-workspace';

type DashboardLayoutProps = {
  children: React.ReactNode;
};

export function DashboardLayout({ children }: DashboardLayoutProps) {
  const pathname = usePathname();
  const { isAuthenticated, isLoading, userProfile, signOut } = useAuth();
  const navigation = useNavigation();
  const { currentProjectId } = navigation;
  const prevAuthenticatedRef = useRef<boolean | null>(null);
  const [showAuthForm, setShowAuthForm] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantOpenKey, setAssistantOpenKey] = useState<string | null>(null);
  const [createMapPreference, setCreateMapPreference] = useState<CreateMapProjectPreference | null>(null);
  const assistantContext = deriveAgentWorkspaceContext(pathname, navigation, createMapPreference);
  const assistantContextKey = assistantContext
    ? `${pathname}|${assistantContext.workspace}|${assistantContext.projectId ?? ''}|${assistantContext.currentFolderId ?? ''}|${assistantContext.currentLibraryId ?? ''}`
    : null;
  const assistantVisible = assistantOpen && assistantOpenKey === assistantContextKey;
  const hideSidebarForSimulation = pathname?.startsWith('/simulation-system') ?? false;
  const hideSidebarForGameDesignSystems = pathname?.startsWith('/gdd')
    || pathname?.startsWith('/game-design-systems')
    || false;
  const onSystemDesigner = isSystemDesignerPath(pathname);
  const onScriptSystem = isScriptSystemPath(pathname);
  const onStoryboardSystem = isStoryboardPath(pathname);
  const createMapChrome = getCreateMapDashboardChrome(pathname);
  const hideSidebarForCreateMap = !createMapChrome.showStudioSidebar;
  const onKeco101 = isKeco101Path(pathname);
  const onLevelDesign = isLevelDesignPath(pathname);
  const isKecoAdminPage = pathname === '/keco-admin';
  const showLeftNav = Boolean(assistantContext) || createMapChrome.showLeftNav || hideSidebarForGameDesignSystems || onSystemDesigner || isKecoAdminPage;
  // Dedicated product workspaces hide Studio resource chrome.
  // Script mounts ScriptSidebar as a left sibling of TopBar/main.
  const showStudioSidebar =
    !hideSidebarForSimulation &&
    !hideSidebarForGameDesignSystems &&
    !onSystemDesigner &&
    !onScriptSystem &&
    !onStoryboardSystem &&
    !hideSidebarForCreateMap &&
    !onLevelDesign &&
    !onKeco101 &&
    !isKecoAdminPage;
  const showScriptSidebar = onScriptSystem && Boolean(currentProjectId);
  const showStoryboardSidebar = onStoryboardSystem && Boolean(currentProjectId);
  const isMcpAccountPage = pathname === '/mcp' || pathname === '/account' || pathname === '/billing';

  useEffect(() => {
    if (!pathname?.startsWith('/create-map')) return;
    const update = () => setCreateMapPreference(readCreateMapProjectPreference());
    update();
    window.addEventListener(CREATE_MAP_PROJECT_EVENT, update);
    return () => window.removeEventListener(CREATE_MAP_PROJECT_EVENT, update);
  }, [pathname]);

  useEffect(() => {
    if (assistantOpen && assistantOpenKey !== assistantContextKey) {
      setAssistantOpen(false);
      setAssistantOpenKey(null);
    }
  }, [assistantOpen, assistantOpenKey, assistantContextKey]);

  const changeAssistantOpen = useCallback((open: boolean) => {
    setAssistantOpen(open);
    setAssistantOpenKey(open ? assistantContextKey : null);
  }, [assistantContextKey]);

  useEffect(() => {
    if (isLoading) return;

    if (prevAuthenticatedRef.current === null) {
      prevAuthenticatedRef.current = isAuthenticated;
      if (!isAuthenticated) {
        // Keep the form mounted for explicit login/register flows. An automatic
        // sign-in after registration must not unmount it before its success message.
        setShowAuthForm(true);
      }
      return;
    }

    let timer: NodeJS.Timeout | null = null;

    if (isAuthenticated && prevAuthenticatedRef.current === false) {
      timer = setTimeout(() => {
        setShowAuthForm(false);
      }, 800);
      prevAuthenticatedRef.current = isAuthenticated;
    } else if (!isAuthenticated) {
      setShowAuthForm(true);
      prevAuthenticatedRef.current = isAuthenticated;
    } else if (isAuthenticated && prevAuthenticatedRef.current === true) {
      setShowAuthForm(false);
    }

    return () => {
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [isAuthenticated, isLoading]);

  // Do not show the login form while an existing browser session is being restored.
  // Rendering it during this async gap causes a visible login -> dashboard flash on refresh.
  if (isLoading) {
    return null;
  }

  if (!isAuthenticated || showAuthForm) {
    return <AuthForm />;
  }

  return (
    <div className={styles.dashboard}>
      {showLeftNav ? (
        <LeftNav
          userId={userProfile?.id}
          assistantAvailable={Boolean(assistantContext)}
          assistantOpen={assistantVisible}
          onAssistantToggle={() => changeAssistantOpen(!assistantVisible)}
        />
      ) : null}
      {showStudioSidebar ? (
        <div className={isMcpAccountPage ? styles.mcpSidebarSlot : styles.sidebarSlot}>
          <Sidebar userProfile={userProfile} onAuthRequest={signOut} />
        </div>
      ) : null}
      {showScriptSidebar && currentProjectId ? (
        <div className={styles.sidebarSlot}>
          <ScriptSidebar projectId={currentProjectId} />
        </div>
      ) : null}
      {showStoryboardSidebar && currentProjectId ? (
        <div className={styles.sidebarSlot}>
          <StoryboardSidebar projectId={currentProjectId} />
        </div>
      ) : null}
      {hideSidebarForSimulation ? (
        <div className={styles.simulationSidebarSlot} data-simulation-sidebar-slot data-simulation-root />
      ) : null}
      <div className={styles.main}>
        {createMapChrome.showTopBar && !onKeco101 ? <TopBar /> : null}
        <div className={styles.workspace}>
          <div className={styles.content}>
            {children}
          </div>
          <AssistantHost context={assistantContext} open={assistantVisible} onOpenChange={changeAssistantOpen} />
        </div>
      </div>
      <AgentImportBridge />
      <RecentVisitTracker />
    </div>
  );
}
