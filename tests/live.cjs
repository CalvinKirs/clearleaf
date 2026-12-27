// BENCH contains official unpacked builds. Use temporary profiles, no sign-in or clicks on ads.
const { chromium } = require('playwright');
const fs = require('node:fs'),
  path = require('node:path');
const out = path.resolve(process.env.OUT || 'research/latest-live');
fs.mkdirSync(out, { recursive: true });
const urls = {
  it: 'https://www.ithome.com/',
  sina: 'https://www.sina.com.cn/',
  runoob: 'https://www.runoob.com/js/js-tutorial.html',
  bili: 'https://www.bilibili.com/',
  csdn: 'https://www.csdn.net/',
  blogs: 'https://www.cnblogs.com/',
  w3: 'https://www.w3schools.com/html/',
  mdn: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript',
  qq: 'https://news.qq.com/',
  bbc: 'https://www.bbc.com/news',
};
async function test(ctx, name, id) {
  const p = await ctx.newPage(),
    blocked = [],
    errors = {},
    url = urls[id],
    base = path.join(out, name + '-' + id);
  const data = { name, id, url, started: new Date().toISOString(), blocked, errors };
  p.on('requestfailed', (r) => {
    const e = r.failure()?.errorText || 'unknown';
    if (e.includes('BLOCKED_BY_CLIENT')) {
      const u = new URL(r.url());
      blocked.push([u.hostname, u.pathname.slice(0, 80), r.resourceType()]);
    } else errors[e] = (errors[e] || 0) + 1;
  });
  try {
    const r = await p.goto(url, { waitUntil: 'commit', timeout: 17000 });
    data.status = r.status();
    await p
      .waitForLoadState('domcontentloaded', { timeout: 7000 })
      .catch(() => (data.timeout = true));
    await p.waitForTimeout(3200);
    const snapshot = () =>
      p.evaluate(() => {
        const all = [...document.querySelectorAll('body *')];
        const show = (el) =>
          el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
          el.offsetWidth > 1 &&
          el.offsetHeight > 1;
        const info = (el) => [
          el.localName,
          el.id,
          el.className?.toString().slice(0, 75),
          el.innerText?.slice(0, 36),
          el.offsetWidth,
          el.offsetHeight,
          Math.round(el.getBoundingClientRect().y),
        ];
        const ads = all.filter(
          (el) =>
            /((^|[-_\s])ads?($|[-_\s\d])|adsbygoogle|doubleclick|advert|sponsor|adslot|adcard|adbox|adbanner|google_ads)/i.test(
              el.id + ' ' + el.className,
            ) ||
            (el.childElementCount === 0 &&
              /^(\u5e7f\u544a|\u63a8\u5e7f|\u8d5e\u52a9|Sponsored|Advertisement)$/i.test(
                el.textContent.trim(),
              )),
        );
        return {
          title: document.title,
          text: document.body.innerText.length,
          links: [...document.links].filter((el) => el.getClientRects().length).length,
          body: document.body.innerText.slice(0, 125),
          height: document.documentElement.scrollHeight,
          headings: [...document.querySelectorAll('h1,h2')]
            .filter(show)
            .map((n) => n.innerText.slice(0, 50))
            .slice(0, 5),
          candidates: ads.filter(show).slice(0, 35).map(info),
          hidden: ads.filter((n) => !show(n)).length,
          fixed: all
            .filter(
              (el) =>
                el.offsetWidth > 135 &&
                el.offsetHeight > 50 &&
                ['fixed', 'sticky'].includes(getComputedStyle(el).position) &&
                show(el),
            )
            .slice(0, 12)
            .map(info),
          y: window.scrollY,
        };
      });
    data.before = await snapshot();
    await p.screenshot({ path: base + '.jpg', quality: 77, timeout: 5000 }).catch(() => {});
    await p.mouse.move(670, 420);
    await p.mouse.wheel(0, 1060);
    await p.waitForTimeout(1350);
    data.after = await snapshot();
    await p.screenshot({ path: base + '-scroll.jpg', quality: 72, timeout: 5000 }).catch(() => {});
  } catch (e) {
    data.error = e.message.slice(0, 130);
  } finally {
    await p.close().catch(() => {});
    fs.writeFileSync(base + '.json', JSON.stringify(data, null, 1));
  }
  console.log(
    name,
    id,
    data.status,
    data.before?.title.slice(0, 28),
    data.before?.text,
    data.before?.links,
    data.before?.candidates.length,
    data.after?.y,
    blocked.length,
    data.error || '',
  );
}
async function run(name) {
  const dir =
    name === 'clean'
      ? null
      : name === 'net' || name === 'leaf'
        ? path.resolve(process.env.EXTENSION_PATH || 'extension')
        : path.resolve(process.env.BENCH, name);
  const ctx = await chromium.launchPersistentContext('', {
    executablePath: require('./chrome.cjs'),
    headless: true,
    locale: 'en-US',
    viewport: { width: 1366, height: 850 },
    args: [
      '--lang=en-US',
      '--mute-audio',
      '--autoplay-policy=user-gesture-required',
      '--disable-background-networking',
      ...(dir ? ['--disable-extensions-except=' + dir, '--load-extension=' + dir] : []),
    ],
  });
  try {
    if (dir) {
      const sw =
        ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 13000 }));
      await new Promise((r) => setTimeout(r, 5500));
      const state = await sw.evaluate(async () => ({
        version: chrome.runtime.getManifest().version,
        lang: chrome.i18n.getUILanguage(),
        rules: await chrome.declarativeNetRequest.getEnabledRulesets(),
        dynamic: (await chrome.declarativeNetRequest.getDynamicRules()).length,
      }));
      fs.writeFileSync(path.join(out, name + '-config.json'), JSON.stringify(state, null, 1));
      console.log(name, state.version, state.lang, state.rules.slice(0, 15), state.dynamic);
      if (!state.rules.length) throw Error('No rules');
      for (const page of ctx.pages()) if (page.url() !== 'about:blank') await page.close();
    }
    const ids = process.env.SITES?.split(',') || Object.keys(urls);
    async function loop() {
      while (ids.length) await test(ctx, name, ids.shift());
    }
    await Promise.all([loop(), loop()]);
  } finally {
    await ctx.close();
  }
}
(async () => {
  for (const name of process.argv.slice(2)) await run(name);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
