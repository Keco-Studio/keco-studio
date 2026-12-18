export function isLevelDesignPath(pathname: string | null): boolean {
  return pathname === '/level-design' || Boolean(pathname?.startsWith('/level-design/'));
}
