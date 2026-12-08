import { getDesktopBridge } from '@/lib/desktopRuntime';

export async function beginDesktopGoogleOAuth(): Promise<void> {
  const bridge = getDesktopBridge();
  if (!bridge) {
    throw new Error('Desktop sign-in is unavailable. Please restart Keco Studio.');
  }

  await bridge.invoke('desktop.begin_google_oauth', {});
}
