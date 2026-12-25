export const APP_FALLBACK_VERSION = '2.0.1';
export const GITHUB_LATEST_RELEASE_API =
  'https://api.github.com/repos/2580369gool-svg/lumina-folio/releases/latest';

export interface ReleaseUpdateInfo {
  tagName: string;
  version: string;
  releaseNotes: string;
  apkUrl: string;
  apkName: string;
  apkSize: number;
  htmlUrl: string;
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

  return {
    tagName,
    version,
    releaseNotes: typeof obj.body === 'string' ? obj.body.trim() : '',
    apkUrl: String(apkAsset.browser_download_url),
    apkName: String(apkAsset.name),
    apkSize: typeof apkAsset.size === 'number' && Number.isFinite(apkAsset.size) ? apkAsset.size : 0,
    htmlUrl: typeof obj.html_url === 'string' ? obj.html_url : '',
  };
}

export async function checkForAppUpdate(options?: {
  currentVersion?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<UpdateCheckResult> {
  const currentVersion = normalizeVersion(options?.currentVersion || APP_FALLBACK_VERSION) || APP_FALLBACK_VERSION;
  const timeoutMs = options?.timeoutMs ?? 6500;
  const fetchFn = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);

  if (!fetchFn) {
    return { status: 'error', currentVersion, message: '当前环境不支持网络检查' };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const resp = await fetchFn(GITHUB_LATEST_RELEASE_API, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      signal: controller?.signal,
    });

    if (!resp.ok) {
      return { status: 'error', currentVersion, message: `检查更新失败 (HTTP ${resp.status})` };
    }

    const json = await resp.json();
    const release = parseLatestReleasePayload(json);
    if (!release) {
      return { status: 'error', currentVersion, message: '未找到可用的 APK 安装包' };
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
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      status: 'error',
      currentVersion,
      message: isAbort ? '检查更新超时，请稍后再试' : '网络连接失败，已跳过更新检查',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
