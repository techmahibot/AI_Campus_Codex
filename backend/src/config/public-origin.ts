type Platform = Record<string, string | undefined>;
export function platformOrigin(platform: Platform): string {
  if (platform.RENDER_EXTERNAL_URL) return platform.RENDER_EXTERNAL_URL;
  const domain = platform.VERCEL_ENV === 'production'
    ? platform.VERCEL_PROJECT_PRODUCTION_URL ?? platform.VERCEL_URL
    : platform.VERCEL_URL;
  return domain ? `https://${domain}` : 'http://localhost:5173';
}
