/** Short customer link for a campaign, when the deployment configures one (SHORT_LINKS, see next.config.mjs). */
export function campaignBasePath(slug: string): string {
  for (const pair of (process.env.NEXT_PUBLIC_SHORT_LINKS ?? '').split(',')) {
    const [path, target] = pair.split('=');
    if (path && target === slug) return `/${path}`;
  }
  return `/c/${slug}`;
}
