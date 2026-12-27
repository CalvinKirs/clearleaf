// No remote content. Loopback host resolution for reproducible synthetic probes.
const http = require('node:http'),
  path = require('node:path'),
  fs = require('node:fs');
const { chromium } = require('playwright');
const output = process.env.OUT || 'research/latest-fixed';
fs.mkdirSync(output, { recursive: true });
const src = [
  ['ad', 'cpro.baidu.com/slot.js'],
  ['ad', 'pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'],
  ['ad', 'd3.sina.com.cn/litong/zhitou/sinaads/release/sinaads.js'],
  ['ad', 'securepubads.g.doubleclick.net/tag/js/gpt.js'],
  ['ad', 'static.example.org/ads/banner.js'],
  ['tracker', 'hm.baidu.com/hm.js'],
  ['tracker', 'www.google-analytics.com/analytics.js'],
  ['tracker', 'www.googletagmanager.com/gtag/js'],
  ['tracker', 'connect.facebook.net/en_US/fbevents.js'],
  ['tracker', 'static.chartbeat.com/js/chartbeat.js'],
  ['keep', 'static.example.org/reader.js'],
  ['keep', 'static.example.org/address.js'],
  ['keep', 'static.example.org/video-player.js'],
  ['keep', 'static.example.org/login.js'],
  ['keep', 'static.example.org/checkout.js'],
];
const fixtures = [
  [
    'news.example.org',
    '<div class="ad-slot">Advertisement</div><div id="ad_1">Advertisement</div><ins class="adsbygoogle">Advertisement</ins><div class="ad-container">Advertisement</div><div class="advertisement">Advertisement</div><main>Article</main><button>Sign in</button><button class="address">Shipping address</button><video controls></video><a href="/pay">Checkout</a>',
  ],
  [
    'www.bilibili.com',
    '<div class="adcard"><div class="palette-button-adcard is-bottom"><picture class="v-img ad-img">Game promotion</picture></div></div><div class="bili-video-card">Video</div>',
  ],
  [
    'www.zhihu.com',
    '<div class="TopstoryItem--advertCard">Promotion</div><div class="TopstoryItem">Answer</div>',
  ],
  ['wowcalc.net', '<div class="ad-slot">Exception test</div>'],
  ['www.spanishdict.com', '<div class="ad-wrapper">Exception test</div>'],
];
let seen = new Set();
const server = http.createServer((req, res) => {
  const host = req.headers.host.split(':')[0];
  res.setHeader('cache-control', 'no-store');
  if (req.url !== '/fixture') {
    seen.add(host + req.url);
    res.setHeader('content-type', 'text/javascript');
    return res.end('/* local stub */');
  }
  const addr = server.address().port;
  const scripts =
    host === 'news.example.org'
      ? src
          .map(
            ([, p]) =>
              '<script async src="http://' + p.replace('/', ':' + addr + '/') + '"></script>',
          )
          .join('')
      : '';
  res.setHeader('Content-Type', 'text/html;charset=utf-8');
  const body = fixtures.find((f) => f[0] === host)[1];
  res.end(
    '<!doctype html><html><body>' +
      body +
      scripts +
      '<script>if(location.hostname==="news.example.org")setTimeout(()=>document.body.insertAdjacentHTML("beforeend",\'<div class="ad-banner">Delayed ad</div>\'),180)</script></body></html>',
  );
});
async function run(name) {
  const folder =
    name === 'clean'
      ? null
      : name === 'leaf'
        ? path.resolve(process.env.EXTENSION_PATH || 'extension')
        : path.resolve(process.env.BENCH, name);
  const ctx = await chromium.launchPersistentContext('', {
    executablePath: require('./chrome.cjs'),
    headless: true,
    locale: 'en-US',
    args: [
      '--lang=en-US',
      '--disable-background-networking',
      '--no-proxy-server',
      '--host-resolver-rules=MAP * 127.0.0.1',
      ...(folder ? ['--disable-extensions-except=' + folder, '--load-extension=' + folder] : []),
    ],
  });
  try {
    const result = { name, css: {}, requests: [] };
    if (folder) {
      const sw =
        ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 30000 }));
      await new Promise((r) => setTimeout(r, 6500));
      result.config = await sw.evaluate(async () => ({
        version: chrome.runtime.getManifest().version,
        rules: await chrome.declarativeNetRequest.getEnabledRulesets(),
      }));
      if (!result.config.rules.length) throw Error('no rules');
    }
    const p = await ctx.newPage();
    for (const [host] of fixtures) {
      seen.clear();
      await p.goto('http://' + host + ':' + server.address().port + '/fixture', { timeout: 12000 });
      await p.waitForTimeout(900);
      if (host === 'news.example.org')
        result.requests = src.map(([kind, url]) => ({ kind, url, arrived: seen.has(url) }));
      result.css[host] = await p.evaluate(() =>
        [...document.querySelectorAll('body > :not(script)')].map((el) => ({
          id: el.className || el.id || el.localName,
          shown:
            el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
            el.offsetHeight > 0,
        })),
      );
    }
    fs.writeFileSync(path.join(output, name + '.json'), JSON.stringify(result, null, 1));
    console.log(
      name,
      result.requests.map((o) => (o.arrived ? 'Y' : '-')).join(''),
      Object.values(result.css)
        .map((s) => s.map((o) => (o.shown ? 'Y' : '-')).join(''))
        .join(' '),
    );
  } finally {
    await ctx.close();
  }
}
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    for (const name of process.argv.slice(2)) await run(name);
  } finally {
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
