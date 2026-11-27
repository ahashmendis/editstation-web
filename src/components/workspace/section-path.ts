export type SectionNavItem = {
  href: string;
  label: string;
  /** Current only on this exact path (the overview); others also match their sub-paths. */
  exact?: boolean;
};

export function isCurrentSection(pathname: string, item: SectionNavItem) {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (item.exact) return path === item.href;
  return path === item.href || path.startsWith(`${item.href}/`);
}
