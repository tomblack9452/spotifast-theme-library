import { test } from 'node:test';
import assert from 'node:assert/strict';

import { visitorKind } from '../src/js/visitor-kind.js';

const cases = [
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 0, 'Chrome', 'Desktop', 'Windows'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', 0, 'Edge', 'Desktop', 'Windows'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', 0, 'Safari', 'Desktop', 'macOS'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', 5, 'Safari', 'Tablet', 'iOS'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 5, 'Safari', 'Mobile', 'iOS'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1', 5, 'Chrome', 'Mobile', 'iOS'],
  ['Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36', 5, 'Samsung Internet', 'Mobile', 'Android'],
  ['Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 5, 'Chrome', 'Tablet', 'Android'],
  ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 0, 'Firefox', 'Desktop', 'Linux'],
  ['Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 0, 'Chrome', 'Desktop', 'ChromeOS'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0', 0, 'Opera', 'Desktop', 'Windows'],
];

test('visitorKind sorts common user agents', () => {
  for (const [ua, touch, browser, device, os] of cases) {
    assert.deepEqual(visitorKind(ua, touch), { browser, device, os }, ua);
  }
});

test('visitSource names the site a visitor came from', async () => {
  const { visitSource } = await import('../src/js/visitor-kind.js');
  const own = 'spotifast-themes.tomblack.online';
  const cases = [
    ['https://www.reddit.com/', 'Reddit'], ['https://old.reddit.com/r/truespotify/', 'Reddit'],
    ['https://www.google.co.uk/', 'Google'], ['android-app://com.google.android.gm/', 'Google'],
    ['https://github.com/', 'GitHub'], ['https://t.co/abc', 'X'], ['https://spotifast.rocks/', 'Spotifast'],
    ['https://duckduckgo.com/', 'DuckDuckGo'], ['https://someblog.example/', 'Other site'],
    ['https://notreddit.com/', 'Other site'], ['', ''], ['not a url', ''],
    [`https://${own}/t/katsu/`, ''],
  ];
  for (const [ref, want] of cases) assert.equal(visitSource(ref, own), want, ref);
});
