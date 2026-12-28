import { log } from './runtime';
import { logLinkEvent } from './db';
import {
  type FixerPreferences,
  INSTA_FIX_DOMAIN,
  INSTA_FIX_FALLBACK,
  instaRegex,
  rewriteInstagramReelToPreview,
  TIKTOK_FIXERS,
  tiktokRegex,
  TWITTER_FIXERS,
  twitterRegex,
} from './link_utils';

type SendAdminAlert = (message: string) => Promise<void>;

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// The preview service /health is a cheap static check (~0.3s). A 3s budget
// was tight enough that any transient Railway latency spike (or a redeploy
// restart) tripped the "both services unavailable" fallback + admin alert and
// degraded otherwise-working reels onto the vxinstagram fallback. 8s leaves ample
// headroom while still catching a genuine outage.
const INSTA_HEALTH_TIMEOUT_MS = 8000;

async function fetchWithRetry(
  url: string,
  opts: RequestInit
): Promise<Response> {
  try {
    return await fetch(url, opts);
  } catch {
    await sleep(300);
    return await fetch(url, opts);
  }
}

// A reachable preview service is remembered briefly, so a burst of Instagram
// links costs one probe instead of one per link. Only success is cached: a
// failure is re-probed on the very next link so recovery is picked up at once.
const INSTA_HEALTH_OK_TTL_MS = 30_000;

export function createPlatformResolvers(sendAdminAlert: SendAdminAlert) {
  let instaHealthyUntil = 0;
  // Last observed state, exposed to inline mode via getPreferredFixers().
  let instaSelfHostedDown = false;
  let lastWorkingTikTok: string | undefined;
  let lastWorkingTwitter: string | undefined;

  async function getWorkingInstaFixUrl(
    originalUrl: string,
    chatId?: number,
    userId?: number
  ): Promise<string> {
    const reelPreview = rewriteInstagramReelToPreview(originalUrl);
    const pagePath = originalUrl.replace(instaRegex, INSTA_FIX_DOMAIN);
    const selfHostedUrl = reelPreview ?? pagePath;

    try {
      if (Date.now() >= instaHealthyUntil) {
        const res = await fetchWithRetry(`https://${INSTA_FIX_DOMAIN}/health`, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(INSTA_HEALTH_TIMEOUT_MS),
        });
        // A stopped Railway service still answers, with 404 "Application not
        // found"; only the service itself says 200.
        if (!res.ok) throw new Error(`health ${res.status}`);
        instaHealthyUntil = Date.now() + INSTA_HEALTH_OK_TTL_MS;
        instaSelfHostedDown = false;
      }
    } catch {
      instaSelfHostedDown = true;
      log.warn('Instagram self-hosted unreachable, using fallback', {
        url: originalUrl,
      });
      const fallbackUrl = originalUrl.replace(instaRegex, INSTA_FIX_FALLBACK);
      try {
        await fetchWithRetry(`https://${INSTA_FIX_FALLBACK}/`, {
          method: 'HEAD',
          redirect: 'manual',
          signal: AbortSignal.timeout(INSTA_HEALTH_TIMEOUT_MS),
        });
        logLinkEvent('instagram', INSTA_FIX_FALLBACK, true, chatId, userId);
        return fallbackUrl;
      } catch {}
      log.error('Both Instagram services are unreachable', {
        url: originalUrl,
      });
      logLinkEvent('instagram', 'none', true, chatId, userId);
      sendAdminAlert(
        `[INSTAGRAM] Оба сервиса недоступны\nURL: ${originalUrl}`
      ).catch(() => {});
      return fallbackUrl;
    }

    const warmupUrl = reelPreview ?? pagePath;
    try {
      await fetch(warmupUrl, {
        method: 'HEAD',
        signal: AbortSignal.timeout(25000),
      });
    } catch {
      log.warn('Instagram extraction warmup failed or timed out', {
        url: originalUrl,
      });
    }
    logLinkEvent('instagram', INSTA_FIX_DOMAIN, false, chatId, userId);
    return selfHostedUrl;
  }

  async function getWorkingTikTokUrl(
    originalUrl: string,
    chatId?: number,
    userId?: number
  ): Promise<string> {
    const checks = TIKTOK_FIXERS.map(async fixer => {
      const fixedUrl = originalUrl.replace(tiktokRegex, fixer);
      const res = await fetchWithRetry(fixedUrl, {
        method: 'HEAD',
        redirect: 'manual',
        signal: AbortSignal.timeout(3000),
      });
      if (res.status !== 200) throw new Error(`${fixer}: ${res.status}`);
      return fixedUrl;
    });
    try {
      const result = await Promise.any(checks);
      const service =
        TIKTOK_FIXERS.find(f => result.includes(f)) ?? TIKTOK_FIXERS[0];
      lastWorkingTikTok = service;
      logLinkEvent(
        'tiktok',
        service,
        service !== TIKTOK_FIXERS[0],
        chatId,
        userId
      );
      return result;
    } catch {
      log.warn('All TikTok fixers failed', { url: originalUrl });
      logLinkEvent('tiktok', 'none', true, chatId, userId);
      return originalUrl.replace(tiktokRegex, TIKTOK_FIXERS[0]);
    }
  }

  async function getWorkingTwitterUrl(
    originalUrl: string,
    chatId?: number,
    userId?: number
  ): Promise<string> {
    const checks = TWITTER_FIXERS.map(async fixer => {
      const fixedUrl = originalUrl.replace(twitterRegex, fixer);
      const res = await fetchWithRetry(fixedUrl, {
        method: 'HEAD',
        redirect: 'manual',
        signal: AbortSignal.timeout(3000),
      });
      if (res.status >= 500) throw new Error(`${fixer}: ${res.status}`);
      return fixedUrl;
    });
    try {
      const result = await Promise.any(checks);
      const service =
        TWITTER_FIXERS.find(f => result.includes(f)) ?? TWITTER_FIXERS[0];
      lastWorkingTwitter = service;
      logLinkEvent(
        'twitter',
        service,
        service !== TWITTER_FIXERS[0],
        chatId,
        userId
      );
      return result;
    } catch {
      log.warn('All Twitter fixers failed', { url: originalUrl });
      logLinkEvent('twitter', 'none', true, chatId, userId);
      return originalUrl.replace(twitterRegex, TWITTER_FIXERS[0]);
    }
  }

  function getPreferredFixers(): FixerPreferences {
    return {
      instagramUseFallback: instaSelfHostedDown,
      tiktok: lastWorkingTikTok,
      twitter: lastWorkingTwitter,
    };
  }

  return {
    getPreferredFixers,
    getWorkingInstaFixUrl,
    getWorkingTikTokUrl,
    getWorkingTwitterUrl,
  };
}
