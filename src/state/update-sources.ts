/**
 * Centralized In-App Update Source Configuration (Ordered Fallback).
 *
 * To switch to a self-hosted reverse proxy (e.g. Cloudflare Worker) or OSS/COS direct link
 * in the future, simply prepend your custom URL here — no other code changes needed.
 */

export const GITHUB_REPO_SLUG = '2580369gool-svg/lumina-folio';

export const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO_SLUG}/releases/latest`;

/**
 * Ordered endpoints for checking latest GitHub Release metadata.
 * Tried sequentially with short per-source timeout; official GitHub API acts as final fallback.
 */
export const RELEASE_API_SOURCES: readonly string[] = [
  `https://gh-proxy.org/${GITHUB_LATEST_RELEASE_API}`,
  `https://edgeone.gh-proxy.com/${GITHUB_LATEST_RELEASE_API}`,
  `https://hk.gh-proxy.com/${GITHUB_LATEST_RELEASE_API}`,
  `https://gh-proxy.com/${GITHUB_LATEST_RELEASE_API}`,
  `https://cdn.gh-proxy.com/${GITHUB_LATEST_RELEASE_API}`,
  GITHUB_LATEST_RELEASE_API,
];

/**
 * Ordered acceleration proxy prefixes for GitHub Releases `.apk` downloads.
 * Native downloader probes these concurrently to pick the fastest valid APK source first.
 * Empty string '' at the end represents direct official GitHub download fallback.
 */
export const APK_DOWNLOAD_PROXY_PREFIXES: readonly string[] = [
  'https://gh-proxy.org/',
  'https://edgeone.gh-proxy.com/',
  'https://hk.gh-proxy.com/',
  'https://gh-proxy.com/',
  'https://cdn.gh-proxy.com/',
  '',
];

export const UPDATE_CHECK_TIMEOUT_MS = 6000;

function isGitHubDownloadUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'github.com' || host.endsWith('.github.com') || host.endsWith('.githubusercontent.com');
  } catch {
    return false;
  }
}

export function buildReleaseApiCandidates(customSources?: readonly string[]): string[] {
  const raw = customSources && customSources.length > 0 ? customSources : RELEASE_API_SOURCES;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const trimmed = String(item || '').trim();
    if (!trimmed.startsWith('https://') || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/**
 * Expands a GitHub Release APK URL into an ordered list of mirrored + direct download URLs.
 * If the provided URL is already a non-GitHub custom/OSS direct link, returns it untouched.
 */
export function buildApkDownloadCandidates(
  rawApkUrl: string,
  proxyPrefixes: readonly string[] = APK_DOWNLOAD_PROXY_PREFIXES
): string[] {
  const cleanUrl = String(rawApkUrl || '').trim();
  if (!cleanUrl.startsWith('https://')) return [];
  if (!isGitHubDownloadUrl(cleanUrl)) {
    return [cleanUrl];
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const prefix of proxyPrefixes) {
    const trimmed = String(prefix || '').trim();
    const candidate = trimmed
      ? `${trimmed.endsWith('/') ? trimmed : `${trimmed}/`}${cleanUrl}`
      : cleanUrl;
    if (!seen.has(candidate)) {
      seen.add(candidate);
      out.push(candidate);
    }
  }
  if (!seen.has(cleanUrl)) {
    out.push(cleanUrl);
  }
  return out;
}
