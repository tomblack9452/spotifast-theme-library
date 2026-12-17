// Browser, device type and system, in the broad groups the analytics page shows.
export function visitorKind(ua = navigator.userAgent, touch = navigator.maxTouchPoints || 0) {
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1); // iPads say "Macintosh"
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
      : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
        : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
          : /Chrome\/|CriOS/.test(ua) ? 'Chrome'
            : /Safari\//.test(ua) ? 'Safari' : 'Other';
  const os = /Windows/.test(ua) ? 'Windows'
    : /iPhone|iPod/.test(ua) || ipad ? 'iOS'
      : /Android/.test(ua) ? 'Android'
        : /CrOS/.test(ua) ? 'ChromeOS'
          : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
            : /Linux/.test(ua) ? 'Linux' : 'Other';
  const device = ipad || /Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'Tablet'
    : /Mobi|iPhone|iPod|Android/.test(ua) ? 'Mobile' : 'Desktop';
  return { browser, device, os };
}

const SOURCES = [
  [/(^|\.)reddit\.com$|^redd\.it$/, 'Reddit'],
  [/(^|\.)google\.[a-z.]+$|^com\.google\./, 'Google'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
  [/(^|\.)github\.(com|io)$/, 'GitHub'],
  [/(^|\.)youtube\.com$|^youtu\.be$/, 'YouTube'],
  [/(^|\.)(twitter|x)\.com$|^t\.co$/, 'X'],
  [/(^|\.)facebook\.com$|^fb\.me$/, 'Facebook'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'LinkedIn'],
  [/(^|\.)discord(app)?\.com$|^discord\.gg$/, 'Discord'],
  [/(^|\.)spotifast\.rocks$/, 'Spotifast'],
];

/**
 * Where a visitor came from, from document.referrer: a site from the list
 * above, 'Other site', or '' when there's no referrer or it's this site.
 * Only the site's name is ever sent, never the full address.
 */
export function visitSource(referrer = document.referrer, ownHost = location.hostname) {
  let host;
  try {
    const url = new URL(referrer);
    host = url.protocol === 'android-app:' ? url.host : url.hostname;
  } catch {
    return '';
  }
  host = host.toLowerCase().replace(/^www\./, '');
  if (!host || host === ownHost.toLowerCase().replace(/^www\./, '')) return '';
  const hit = SOURCES.find(([re]) => re.test(host));
  return hit ? hit[1] : 'Other site';
}
