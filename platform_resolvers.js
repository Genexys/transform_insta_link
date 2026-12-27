"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPlatformResolvers = createPlatformResolvers;
const runtime_1 = require("./runtime");
const db_1 = require("./db");
const link_utils_1 = require("./link_utils");
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const INSTA_HEALTH_TIMEOUT_MS = 8000;
async function fetchWithRetry(url, opts) {
    try {
        return await fetch(url, opts);
    }
    catch {
        await sleep(300);
        return await fetch(url, opts);
    }
}
const INSTA_HEALTH_OK_TTL_MS = 30_000;
function createPlatformResolvers(sendAdminAlert) {
    let instaHealthyUntil = 0;
    let instaSelfHostedDown = false;
    let lastWorkingTikTok;
    let lastWorkingTwitter;
    async function getWorkingInstaFixUrl(originalUrl, chatId, userId) {
        const reelPreview = (0, link_utils_1.rewriteInstagramReelToPreview)(originalUrl);
        const pagePath = originalUrl.replace(link_utils_1.instaRegex, link_utils_1.INSTA_FIX_DOMAIN);
        const selfHostedUrl = reelPreview ?? pagePath;
        try {
            if (Date.now() >= instaHealthyUntil) {
                const res = await fetchWithRetry(`https://${link_utils_1.INSTA_FIX_DOMAIN}/health`, {
                    method: 'GET',
                    redirect: 'manual',
                    signal: AbortSignal.timeout(INSTA_HEALTH_TIMEOUT_MS),
                });
                if (!res.ok)
                    throw new Error(`health ${res.status}`);
                instaHealthyUntil = Date.now() + INSTA_HEALTH_OK_TTL_MS;
                instaSelfHostedDown = false;
            }
        }
        catch {
            instaSelfHostedDown = true;
            runtime_1.log.warn('Instagram self-hosted unreachable, using fallback', {
                url: originalUrl,
            });
            const fallbackUrl = originalUrl.replace(link_utils_1.instaRegex, link_utils_1.INSTA_FIX_FALLBACK);
            try {
                await fetchWithRetry(`https://${link_utils_1.INSTA_FIX_FALLBACK}/`, {
                    method: 'HEAD',
                    redirect: 'manual',
                    signal: AbortSignal.timeout(INSTA_HEALTH_TIMEOUT_MS),
                });
                (0, db_1.logLinkEvent)('instagram', link_utils_1.INSTA_FIX_FALLBACK, true, chatId, userId);
                return fallbackUrl;
            }
            catch { }
            runtime_1.log.error('Both Instagram services are unreachable', {
                url: originalUrl,
            });
            (0, db_1.logLinkEvent)('instagram', 'none', true, chatId, userId);
            sendAdminAlert(`[INSTAGRAM] Оба сервиса недоступны\nURL: ${originalUrl}`).catch(() => { });
            return fallbackUrl;
        }
        const warmupUrl = reelPreview ?? pagePath;
        try {
            await fetch(warmupUrl, {
                method: 'HEAD',
                signal: AbortSignal.timeout(25000),
            });
        }
        catch {
            runtime_1.log.warn('Instagram extraction warmup failed or timed out', {
                url: originalUrl,
            });
        }
        (0, db_1.logLinkEvent)('instagram', link_utils_1.INSTA_FIX_DOMAIN, false, chatId, userId);
        return selfHostedUrl;
    }
    async function getWorkingTikTokUrl(originalUrl, chatId, userId) {
        const checks = link_utils_1.TIKTOK_FIXERS.map(async (fixer) => {
            const fixedUrl = originalUrl.replace(link_utils_1.tiktokRegex, fixer);
            const res = await fetchWithRetry(fixedUrl, {
                method: 'HEAD',
                redirect: 'manual',
                signal: AbortSignal.timeout(3000),
            });
            if (res.status !== 200)
                throw new Error(`${fixer}: ${res.status}`);
            return fixedUrl;
        });
        try {
            const result = await Promise.any(checks);
            const service = link_utils_1.TIKTOK_FIXERS.find(f => result.includes(f)) ?? link_utils_1.TIKTOK_FIXERS[0];
            lastWorkingTikTok = service;
            (0, db_1.logLinkEvent)('tiktok', service, service !== link_utils_1.TIKTOK_FIXERS[0], chatId, userId);
            return result;
        }
        catch {
            runtime_1.log.warn('All TikTok fixers failed', { url: originalUrl });
            (0, db_1.logLinkEvent)('tiktok', 'none', true, chatId, userId);
            return originalUrl.replace(link_utils_1.tiktokRegex, link_utils_1.TIKTOK_FIXERS[0]);
        }
    }
    async function getWorkingTwitterUrl(originalUrl, chatId, userId) {
        const checks = link_utils_1.TWITTER_FIXERS.map(async (fixer) => {
            const fixedUrl = originalUrl.replace(link_utils_1.twitterRegex, fixer);
            const res = await fetchWithRetry(fixedUrl, {
                method: 'HEAD',
                redirect: 'manual',
                signal: AbortSignal.timeout(3000),
            });
            if (res.status >= 500)
                throw new Error(`${fixer}: ${res.status}`);
            return fixedUrl;
        });
        try {
            const result = await Promise.any(checks);
            const service = link_utils_1.TWITTER_FIXERS.find(f => result.includes(f)) ?? link_utils_1.TWITTER_FIXERS[0];
            lastWorkingTwitter = service;
            (0, db_1.logLinkEvent)('twitter', service, service !== link_utils_1.TWITTER_FIXERS[0], chatId, userId);
            return result;
        }
        catch {
            runtime_1.log.warn('All Twitter fixers failed', { url: originalUrl });
            (0, db_1.logLinkEvent)('twitter', 'none', true, chatId, userId);
            return originalUrl.replace(link_utils_1.twitterRegex, link_utils_1.TWITTER_FIXERS[0]);
        }
    }
    function getPreferredFixers() {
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
