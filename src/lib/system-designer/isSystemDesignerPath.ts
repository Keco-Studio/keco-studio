export function isSystemDesignerPath(pathname: string | null): boolean {
  return pathname === '/system-designer' || (pathname?.startsWith('/system-designer/') ?? false);
}
