"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.twitterRegex = exports.tiktokRegex = exports.instaReelRegex = exports.instaRegex = exports.REDDIT_EMBED_DOMAIN = exports.REDDIT_FIXER = exports.TWITTER_FIXERS = exports.TIKTOK_FIXERS = exports.INSTA_FIX_FALLBACK = exports.INSTA_FIX_DOMAIN_LEGACY = exports.INSTA_FIX_DOMAIN = void 0;
exports.legacyRedditRedirect = legacyRedditRedirect;
exports.rewriteInstagramReelToPreview = rewriteInstagramReelToPreview;
exports.revertUrlForDownload = revertUrlForDownload;
exports.convertToInstaFix = convertToInstaFix;
exports.convertToInlineFix = convertToInlineFix;
exports.classifySocialLink = classifySocialLink;
exports.findsocialLinks = findsocialLinks;
exports.isInstagramShareLink = isInstagramShareLink;
exports.resolveInstagramShareLink = resolveInstagramShareLink;
exports.youTubeVideo = youTubeVideo;
exports.isYouTubeVideoUrl = isYouTubeVideoUrl;
exports.canonicalYouTubeUrl = canonicalYouTubeUrl;
exports.findYouTubeVideo = findYouTubeVideo;
exports.INSTA_FIX_DOMAIN = process.env.INSTA_PREVIEW_HOST || 'previewlinkbot.xyz';
exports.INSTA_FIX_DOMAIN_LEGACY = 'instapreviewservice-production.up.railway.app';
exports.INSTA_FIX_FALLBACK = 'kkinstagram.com';
exports.TIKTOK_FIXERS = ['tnktok.com'];
exports.TWITTER_FIXERS = ['fxtwitter.com', 'fixupx.com'];
exports.REDDIT_FIXER = 'vxreddit.com';
exports.REDDIT_EMBED_DOMAIN = 'transforminstalink-production.up.railway.app';
const REDDIT_POST_PATH_REGEX = /^\/r\/([A-Za-z0-9_]+)\/comments\/([A-Za-z0-9]+)/;
const REDDIT_SHORT_PATH_REGEX = /^\/comments\/([A-Za-z0-9]+)/;
function legacyRedditRedirect(path) {
    const post = path.match(REDDIT_POST_PATH_REGEX);
    if (post)
        return `https://${exports.REDDIT_FIXER}/r/${post[1]}/comments/${post[2]}`;
    const short = path.match(REDDIT_SHORT_PATH_REGEX);
    if (short)
        return `https://${exports.REDDIT_FIXER}/comments/${short[1]}`;
    return `https://www.reddit.com${path.startsWith('/') ? path : `/${path}`}`;
}
exports.instaRegex = /(?:(?:www|m)\.)?(?:instagram\.com|instagr\.am)/;
exports.instaReelRegex = /(?:www\.)?(?:instagram\.com|instagr\.am)\/reels?\/([A-Za-z0-9_-]+)/;
exports.tiktokRegex = /(?:(?:www|vm|vt|m)\.)?tiktok\.com/;
exports.twitterRegex = /(?:(?:www|mobile)\.)?(?:x|twitter)\.com/;
function rewriteInstagramReelToPreview(url) {
    const match = url.match(exports.instaReelRegex);
    if (!match)
        return null;
    return `https://${exports.INSTA_FIX_DOMAIN}/reel/${match[1]}`;
}
function revertUrlForDownload(url) {
    let result = url
        .replace(exports.INSTA_FIX_DOMAIN, 'instagram.com')
        .replace(exports.INSTA_FIX_DOMAIN_LEGACY, 'instagram.com')
        .replace(exports.INSTA_FIX_FALLBACK, 'instagram.com')
        .replace(exports.REDDIT_EMBED_DOMAIN, 'reddit.com')
        .replace(exports.REDDIT_FIXER, 'reddit.com')
        .replace('vxthreads.net', 'threads.net')
        .replace('bskx.app', 'bsky.app')
        .replace('fixdeviantart.com', 'deviantart.com')
        .replace('vxvk.com', 'vk.com')
        .replace('phixiv.net', 'pixiv.net');
    for (const fixer of exports.TIKTOK_FIXERS) {
        if (!result.includes(fixer))
            continue;
        const fixerEsc = fixer.replace(/\./g, '\\.');
        const isShortCode = new RegExp(`${fixerEsc}/[A-Za-z0-9._-]+/?(?:[?#]|$)`).test(result);
        result = result.replace(new RegExp(`(?:www\\.)?${fixerEsc}`), isShortCode ? 'vt.tiktok.com' : 'www.tiktok.com');
    }
    for (const fixer of exports.TWITTER_FIXERS) {
        result = result.replace(fixer, 'x.com');
    }
    return result;
}
function convertToInstaFix(url) {
    const reelPreview = rewriteInstagramReelToPreview(url);
    if (reelPreview)
        return reelPreview;
    let convertedUrl = url
        .replace(/(?:(?:www|m)\.)?instagram\.com/g, exports.INSTA_FIX_DOMAIN)
        .replace(/(?:(?:www|m)\.)?instagr\.am/g, exports.INSTA_FIX_DOMAIN)
        .replace(/^(https?:\/\/)?(?:[A-Za-z0-9-]+\.)*reddit\.com/, `$1${exports.REDDIT_FIXER}`)
        .replace(/^(https?:\/\/)?redd\.it\//, `$1${exports.REDDIT_FIXER}/comments/`)
        .replace(/^(https?:\/\/)?((?:[A-Za-z0-9-]+\.)*)bsky\.app\b/, '$1$2bskx.app')
        .replace(/^(https?:\/\/)?((?:[A-Za-z0-9-]+\.)*)deviantart\.com\b/, '$1$2fixdeviantart.com')
        .replace(/^(https?:\/\/)?((?:[A-Za-z0-9-]+\.)*)pixiv\.net\b/, '$1$2phixiv.net');
    if (url.includes('reddit.com') && url.includes('/s/')) {
        convertedUrl += ' ⚠️ (кросспост - видео может быть в оригинальном посте)';
    }
    return convertedUrl;
}
function convertToInlineFix(url, prefs = {}) {
    const platform = classifySocialLink(url);
    if (platform === 'pinterest') {
        return url;
    }
    if (platform === 'instagram') {
        if (prefs.instagramUseFallback) {
            return url.replace(exports.instaRegex, exports.INSTA_FIX_FALLBACK);
        }
        const reelPreviewInline = rewriteInstagramReelToPreview(url);
        if (reelPreviewInline)
            return reelPreviewInline;
        return url.replace(exports.instaRegex, exports.INSTA_FIX_DOMAIN);
    }
    if (platform === 'tiktok') {
        return url.replace(exports.tiktokRegex, prefs.tiktok ?? exports.TIKTOK_FIXERS[0]);
    }
    if (platform === 'twitter') {
        return url.replace(exports.twitterRegex, prefs.twitter ?? exports.TWITTER_FIXERS[0]);
    }
    return convertToInstaFix(url);
}
const URL_CANDIDATE_REGEX = /(?:https?:\/\/)?(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?:[/?#]\S*)?/i;
const TRAILING_PUNCTUATION_REGEX = /[.,!?;:)\]}>»"']*$/;
function splitHostAndPath(url) {
    const withoutScheme = url.replace(/^https?:\/\//i, '');
    const cut = withoutScheme.search(/[/?#]/);
    return cut === -1
        ? { host: withoutScheme.toLowerCase(), path: '' }
        : {
            host: withoutScheme.slice(0, cut).toLowerCase(),
            path: withoutScheme.slice(cut),
        };
}
function hostIs(host, domain) {
    return host === domain || host.endsWith(`.${domain}`);
}
function classifySocialLink(url) {
    const { host, path } = splitHostAndPath(url);
    if (hostIs(host, 'instagram.com') || hostIs(host, 'instagr.am')) {
        if (path.startsWith('/share/'))
            return null;
        return /\/(?:p|reel|reels|tv)\//.test(path) ? 'instagram' : null;
    }
    if (hostIs(host, 'x.com') || hostIs(host, 'twitter.com')) {
        return /^\/[A-Za-z0-9_]+\/(?:status\/[0-9]+|replies)/.test(path)
            ? 'twitter'
            : null;
    }
    if (hostIs(host, 'tiktok.com')) {
        if (host === 'vt.tiktok.com' || host === 'vm.tiktok.com')
            return 'tiktok';
        return /^\/@[A-Za-z0-9_.-]+\/video\/[0-9]+/.test(path) ||
            /^\/t\/[A-Za-z0-9_-]+/.test(path)
            ? 'tiktok'
            : null;
    }
    if (hostIs(host, 'reddit.com')) {
        return /^\/r\/[A-Za-z0-9_]+\/comments/.test(path) ||
            /^\/r\/[A-Za-z0-9_]+\/s\/[A-Za-z0-9_]+/.test(path)
            ? 'reddit'
            : null;
    }
    if (host === 'redd.it') {
        return /^\/[A-Za-z0-9]+\/?(?:[?#]|$)/.test(path) ? 'reddit' : null;
    }
    if (hostIs(host, 'bsky.app')) {
        return path.includes('/post/') ? 'bluesky' : null;
    }
    if (hostIs(host, 'deviantart.com')) {
        return path.includes('/art/') ? 'deviantart' : null;
    }
    if (hostIs(host, 'pixiv.net')) {
        return path.includes('/artworks/') ? 'pixiv' : null;
    }
    if ((hostIs(host, 'pinterest.com') && path.startsWith('/pin/')) ||
        (host === 'pin.it' && path.startsWith('/'))) {
        return 'pinterest';
    }
    return null;
}
function findsocialLinks(text, { instagramShare = false } = {}) {
    const socialLinks = [];
    for (const word of text.split(/\s+/)) {
        const candidate = word.match(URL_CANDIDATE_REGEX);
        if (!candidate)
            continue;
        const link = candidate[0].replace(TRAILING_PUNCTUATION_REGEX, '');
        if (classifySocialLink(link) ||
            (instagramShare && isInstagramShareLink(link))) {
            socialLinks.push(link);
        }
    }
    return socialLinks;
}
const INSTAGRAM_SHARE_PATH_REGEX = /^\/share\/(?:(?:reel|reels|p|tv)\/)?[A-Za-z0-9_-]+\/?(?:[?#]|$)/;
const INSTAGRAM_POST_PATH_REGEX = /^\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/;
function isInstagramShareLink(url) {
    const { host, path } = splitHostAndPath(url);
    return ((hostIs(host, 'instagram.com') || hostIs(host, 'instagr.am')) &&
        INSTAGRAM_SHARE_PATH_REGEX.test(path));
}
async function resolveInstagramShareLink(url, timeoutMs = 5000) {
    const fullUrl = url.startsWith('http') ? url : `https://${url}`;
    try {
        const res = await fetch(fullUrl, {
            method: 'GET',
            redirect: 'manual',
            headers: {
                'user-agent': 'Mozilla/5.0',
                accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
            },
            signal: AbortSignal.timeout(timeoutMs),
        });
        await res.body?.cancel();
        const location = res.headers.get('location');
        if (!location)
            return null;
        const target = new URL(location, fullUrl);
        const { host } = splitHostAndPath(target.href);
        if (!hostIs(host, 'instagram.com'))
            return null;
        const post = target.pathname.match(INSTAGRAM_POST_PATH_REGEX);
        if (!post)
            return null;
        const kind = post[1] === 'reels' ? 'reel' : post[1];
        return `https://www.instagram.com/${kind}/${post[2]}/`;
    }
    catch {
        return null;
    }
}
const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
function youTubeVideo(url) {
    let parsed;
    try {
        parsed = new URL(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`);
    }
    catch {
        return null;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
        return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be') {
        const id = parsed.pathname.split('/')[1] ?? '';
        return YOUTUBE_ID_REGEX.test(id) ? { id, isShorts: false } : null;
    }
    if (!YOUTUBE_HOSTS.has(host))
        return null;
    const shorts = parsed.pathname.match(/^\/shorts\/([^/]+)\/?$/);
    if (shorts) {
        return YOUTUBE_ID_REGEX.test(shorts[1])
            ? { id: shorts[1], isShorts: true }
            : null;
    }
    if (parsed.pathname === '/watch' || parsed.pathname === '/watch/') {
        const id = parsed.searchParams.get('v') ?? '';
        return YOUTUBE_ID_REGEX.test(id) ? { id, isShorts: false } : null;
    }
    return null;
}
function isYouTubeVideoUrl(url) {
    return youTubeVideo(url) !== null;
}
function canonicalYouTubeUrl(video) {
    return video.isShorts
        ? `https://www.youtube.com/shorts/${video.id}`
        : `https://www.youtube.com/watch?v=${video.id}`;
}
function findYouTubeVideo(text) {
    for (const word of text.split(/\s+/)) {
        const candidate = word.match(URL_CANDIDATE_REGEX);
        if (!candidate)
            continue;
        const video = youTubeVideo(candidate[0].replace(TRAILING_PUNCTUATION_REGEX, ''));
        if (video)
            return video;
    }
    return null;
}
