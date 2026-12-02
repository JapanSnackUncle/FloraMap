// Social media accounts (`social_urls` on places and festivals): the platform comes from the
// URL's domain, so the data holds only the profile URL. Used by the schema (a URL on any other
// domain fails the build) and by the place page (the link's label).

/** Domain → the platform's name as shown on the link. Subdomains (m., www., page.line.me) count. */
const PLATFORMS: Record<string, string> = {
  'x.com': 'X',
  'twitter.com': 'X',
  'instagram.com': 'Instagram',
  'facebook.com': 'Facebook',
  'youtube.com': 'YouTube',
  'line.me': 'LINE',
  // LINE official accounts' short links.
  'lin.ee': 'LINE',
  'tiktok.com': 'TikTok',
};

/** The platform name for a social media URL, or undefined for any other site. */
export function socialPlatform(url: string): string | undefined {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  for (const [domain, name] of Object.entries(PLATFORMS)) {
    if (host === domain || host.endsWith(`.${domain}`)) return name;
  }
  return undefined;
}

export const SOCIAL_DOMAINS = Object.keys(PLATFORMS);
