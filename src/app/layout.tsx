import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SupabaseProvider } from '@/lib/SupabaseContext';
import { AuthProvider } from '@/lib/contexts/AuthContext';
import { NavigationProvider } from '@/lib/contexts/NavigationContext';
import { QueryProvider } from '@/lib/providers/QueryProvider';
import { DesktopModeMarker } from '@/components/desktop/DesktopModeMarker';
import { DesktopUpdateGate } from '@/components/desktop/DesktopUpdateGate';
import './globals.css';

export const metadata: Metadata = {
  title: 'Keco Studio',
  description: 'Collaborative game design workspace',
  other: { google: 'notranslate' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // translate="no" keeps browser auto-translate from rewriting React text
    // nodes, which otherwise surfaces as removeChild NotFoundError on route
    // changes (Next.js route announcer / React 19 commit deletion).
    <html lang="en" translate="no">
      <body suppressHydrationWarning>
        <Suspense fallback={null}>
          <DesktopModeMarker />
          <DesktopUpdateGate />
        </Suspense>
        <QueryProvider>
          <SupabaseProvider>
            <AuthProvider>
              <NavigationProvider>
                {children}
              </NavigationProvider>
            </AuthProvider>
          </SupabaseProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
