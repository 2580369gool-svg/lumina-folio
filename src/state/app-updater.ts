import {
  buildApkDownloadCandidates,
  buildReleaseApiCandidates,
  GITHUB_LATEST_RELEASE_API,
  UPDATE_CHECK_TIMEOUT_MS,
} from './update-sources';

export const APP_FALLBACK_VERSION = '2.0.2';
export { GITHUB_LATEST_RELEASE_API };

export interface ReleaseUpdateInfo {
  tagName: string;
  version: string;
  releaseTitle?: string;
  releaseNotes: string;
  publishedAt?: string;
  apkUrl: string;
  candidateApkUrls: string[];
  apkName: string;
  apkSize: number;
  htmlUrl: string;
}

export interface ParsedReleaseNotes {
  headline: string;
  items: Array<{ lead?: string; text: string }>;
}

/**
 * Converts GitHub Release Markdown body into clean human-readable sections & bullet items
 * (strips raw ###, **, backticks and bullet markers).
 */
export function parseReleaseNotes(rawBody?: string): ParsedReleaseNotes {
  const lines = String(rawBody || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let headline = '';
  const items: Array<{ lead?: string; text: string }> = [];

  const stripInlineMd = (s: string) =>
    s
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .trim();

  for (const line of lines) {
    if (/^#{1,6}\s+/.test(line)) {
      const heading = stripInlineMd(line.replace(/^#{1,6}\s+/, '').replace(/\*\*/g, ''));
      if (!headline && heading) {
        headline = heading;
      } else if (heading) {
        items.push({ text: heading });
      }
      continue;
    }

    const cleanedBullet = line.replace(/^([-*•]|\d+[.)、])\s+/, '').trim();
    const boldLeadMatch = /^\*\*([^*]+)\*\*\s*[:：\-—]?\s*(.*)$/.exec(cleanedBullet);
    if (boldLeadMatch) {
      const lead = stripInlineMd(boldLeadMatch[1]);
      const rest = stripInlineMd(boldLeadMatch[2].replace(/\*\*/g, ''));
      if (lead || rest) {
        items.push(rest ? { lead, text: rest } : { text: lead });
      }
    } else {
      const plain = stripInlineMd(cleanedBullet.replace(/\*\*/g, ''));
      if (plain) items.push({ text: plain });
    }
  }

  return { headline, items };
}

export type UpdateCheckResult =
  | { status: 'update-available'; currentVersion: string; release: ReleaseUpdateInfo }
  | { status: 'up-to-date'; currentVersion: string; latestVersion: string }
  | { status: 'error'; currentVersion: string; message: string };

/**
 * Normalizes a tag or version string (strips leading v/V and pre-release/build suffix).
 */
export function normalizeVersion(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^[vV]+/, '')
    .split(/[-+]/)[0]
    .trim();
}

/**
 * Compares two semantic versions (compatible with leading 'v').
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareVersions(a: string, b: string): number {
  const partsA = normalizeVersion(a)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const partsB = normalizeVersion(b)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(partsA.length, partsB.length, 3);

  for (let i = 0; i < len; i += 1) {
    const va = partsA[i] ?? 0;
    const vb = partsB[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function parseLatestReleasePayload(payload: unknown): ReleaseUpdateInfo | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const tagName = typeof obj.tag_name === 'string' ? obj.tag_name.trim() : '';
  const version = normalizeVersion(tagName);
  if (!version) return null;

  const assets = Array.isArray(obj.assets) ? (obj.assets as Array<Record<string, unknown>>) : [];
  const apkAsset =
    assets.find(
      (a) =>
        typeof a?.name === 'string' &&
        a.name.toLowerCase().endsWith('.apk') &&
        typeof a.browser_download_url === 'string' &&
        a.browser_download_url.startsWith('https://')
    ) ?? null;

  if (!apkAsset) return null;

  const rawApkUrl = String(apkAsset.browser_download_url);
  return {
    tagName,
    version,
    releaseTitle: typeof obj.name === 'string' ? obj.name.trim() : undefined,
    releaseNotes: typeof obj.body === 'string' ? obj.body.trim() : '',
    publishedAt: typeof obj.published_at === 'string' ? obj.published_at.trim() : undefined,
    apkUrl: rawApkUrl,
    candidateApkUrls: buildApkDownloadCandidates(rawApkUrl),
    apkName: String(apkAsset.name),
    apkSize: typeof apkAsset.size === 'number' && Number.isFinite(apkAsset.size) ? apkAsset.size : 0,
    htmlUrl: typeof obj.html_url === 'string' ? obj.html_url : '',
  };
}

export async function checkForAppUpdate(options?: {
  currentVersion?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  apiSources?: readonly string[];
}): Promise<UpdateCheckResult> {
  const currentVersion =
    normalizeVersion(options?.currentVersion || APP_FALLBACK_VERSION) || APP_FALLBACK_VERSION;
  const timeoutMs = options?.timeoutMs ?? UPDATE_CHECK_TIMEOUT_MS;
  const fetchFn = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);

  if (!fetchFn) {
    return { status: 'error', currentVersion, message: '当前环境不支持网络检查' };
  }

  const endpoints = buildReleaseApiCandidates(options?.apiSources);
  if (endpoints.length === 0) {
    return { status: 'error', currentVersion, message: '未配置可用的更新检查源' };
  }

  let sawTimeout = false;
  let lastHttpStatus: number | null = null;

  for (const endpoint of endpoints) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const resp = await fetchFn(endpoint, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
        },
        signal: controller?.signal,
      });

      if (!resp.ok) {
        lastHttpStatus = resp.status;
        continue;
      }

      const json = await resp.json();
      const release = parseLatestReleasePayload(json);
      if (!release) {
        continue;
      }

      if (compareVersions(release.version, currentVersion) > 0) {
        return { status: 'update-available', currentVersion, release };
      }

      return {
        status: 'up-to-date',
        currentVersion,
        latestVersion: release.version,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        sawTimeout = true;
      }
      // Silently fall through to next configured source
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  if (sawTimeout) {
    return { status: 'error', currentVersion, message: '检查更新超时，请稍后再试' };
  }
  if (lastHttpStatus !== null) {
    return { status: 'error', currentVersion, message: `检查更新失败 (HTTP ${lastHttpStatus})` };
  }
  return { status: 'error', currentVersion, message: '网络连接失败，已跳过更新检查' };
}
