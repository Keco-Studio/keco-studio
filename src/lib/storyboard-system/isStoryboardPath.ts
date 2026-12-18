export function isStoryboardPath(pathname: string | null | undefined) {
  return pathname === '/storyboard-system'
    || Boolean(pathname?.startsWith('/storyboard-system/'));
}
