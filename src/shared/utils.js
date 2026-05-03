/**
 * utils.js — Shared utility functions.
 * @module utils
 */

/**
 * Returns a debounced version of a function.
 * @param {Function} fn
 * @param {number} delayMs
 * @returns {Function}
 */
function debounce(fn, delayMs) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delayMs);
  };
}

/**
 * Clamps a number between min and max.
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/**
 * Classifies a page type based on the current URL hostname.
 * Returns 'unknown' if the URL cannot be parsed (e.g. chrome://, file://).
 * @param {string} [url=window.location.href]
 * @returns {string} PAGE_TYPES value
 */
function classifyPageType(url = window.location.href) {
  let hostname, path;
  try {
    const parsed = new URL(url);
    // Non-http(s) protocols (chrome://, about:, file://, etc.) are not classifiable
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'unknown';
    hostname = parsed.hostname.replace(/^www\./, '');
    path     = parsed.pathname;
  } catch (_) {
    return 'unknown';
  }

  const VIDEO_DOMAINS    = ['youtube.com', 'vimeo.com', 'twitch.tv', 'netflix.com'];
  const SOCIAL_DOMAINS   = ['twitter.com', 'x.com', 'instagram.com', 'facebook.com', 'reddit.com', 'tiktok.com'];
  const DOCS_DOMAINS     = ['docs.google.com', 'notion.so', 'confluence.atlassian.com', 'github.com'];
  const SHOPPING_DOMAINS = ['amazon.com', 'ebay.com', 'etsy.com', 'shopify.com'];
  const NEWS_DOMAINS     = ['bbc.com', 'cnn.com', 'theguardian.com', 'nytimes.com', 'reuters.com'];
  const SEARCH_DOMAINS   = ['google.com', 'bing.com', 'duckduckgo.com', 'yahoo.com'];

  if (VIDEO_DOMAINS.some(d => hostname.includes(d)))    return 'video';
  if (SOCIAL_DOMAINS.some(d => hostname.includes(d)))   return 'social';
  if (DOCS_DOMAINS.some(d => hostname.includes(d)))     return 'docs';
  if (SHOPPING_DOMAINS.some(d => hostname.includes(d))) return 'shopping';
  if (NEWS_DOMAINS.some(d => hostname.includes(d)))     return 'news';
  if (SEARCH_DOMAINS.some(d => hostname.includes(d)))   return 'search';

  // Article heuristic: path suggests a blog/article
  if (/\/\d{4}\/|\/article\/|\/post\/|\/blog\//.test(path)) return 'article';

  return 'unknown';
}
