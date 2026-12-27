const assert = require('node:assert/strict');
const start = require('./start.cjs');
(async () => {
  const { ctx, sw } = await start();
  const failures = [];
  try {
    const p = await ctx.newPage();
    const expect = async (selector, visible) => {
      if (
        (await p.locator(selector).count()) !== 1 ||
        (await p.locator(selector).isVisible()) !== visible
      )
        failures.push([new URL(p.url()).hostname, selector, visible]);
    };
    async function open(host, html) {
      const url = 'https://' + host + '/fixture';
      await p.route(url, (r) =>
        r.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><meta charset="utf-8">' + html,
        }),
      );
      await p.goto(url);
      await p.waitForTimeout(350);
    }
    await open(
      'www.bilibili.com',
      '<div class="adcard"><div class="fixed-card-inner"><div class="palette-button-adcard"><picture class="ad-img">Promotion</picture></div></div></div><div class="bili-video-card">Video</div><button id="login">Sign in</button>',
    );
    await expect('.adcard', false);
    await expect('.bili-video-card', true);
    await expect('#login', true);
    await open(
      'www.sina.com.cn',
      '<div class="part-b-l"><div class="mod-djjp">News</div><div class="mod-08"><div id="ad_16827"><ins class="sinaads" data-ad-pdps="A"></ins></div></div></div><div class="mod-43"><div id="ad_45990"><ins class="sinaads" data-ad-pdps="B"></ins></div></div><div id="ad_other"><ins class="sinaads" data-ad-pdps="C"></ins><a href="#">Article link</a></div>',
    );
    for (const s of ['.mod-08', '.mod-43']) await expect(s, false);
    await expect('#ad_other a', true);
    await expect('.mod-djjp', true);
    await open(
      'wowcalc.net',
      '<aside><div class="ad-slot" data-ad-position="right-sidebar">Sidebar</div></aside><div class="ad-slot" data-ad-position="header">Advertisement</div>',
    );
    await expect('aside .ad-slot', true);
    await expect('[data-ad-position=header]', false);
    await open('www.10086.cn', '<div class="ad-slot">Generic exception</div>');
    await expect('.ad-slot', true);
    await open(
      'news.example.org',
      '<div id="ad_1">Banner</div><div class="ad-container"><form><input type="password"><button>Sign in</button></form></div><button aria-label="Advertisement">Settings</button><main>Document</main><video controls></video><a href="/checkout">Pay</a>',
    );
    await expect('#ad_1', false);
    for (const s of ['input', 'form button', 'button[aria-label]', 'main', 'video', 'a'])
      await expect(s, true);
    await p.evaluate(() => {
      history.pushState({}, '', '/article');
      document.body.insertAdjacentHTML('beforeend', '<section id="ad-slot">Late ad</section>');
    });
    await expect('#ad-slot', false);
    await open(
      'www.runoob.com',
      '<div class="article-heading-ad"><style></style><ins class="adsbygoogle"></ins></div><div class="sidebar-box"><div id="ad-336280">Advertisement</div></div><div class="article-body">Article</div>',
    );
    await expect('.article-heading-ad', false);
    await expect('.sidebar-box', false);
    await expect('.article-body', true);
    // No credentials, payment details or external submissions. Check the controls
    // still work after a form is dynamically added to an ad-like container.
    await open(
      'app.example.org',
      '<div class="ad-wrapper"></div><button id="open">Sign in</button><dialog><form method="dialog"><button>Continue</button></form></dialog>',
    );
    await expect('.ad-wrapper', false);
    await p.evaluate(() => {
      document.querySelector('.ad-wrapper').innerHTML =
        '<form><input name="search"><button>Search</button></form><output></output>';
      document.querySelector('form').onsubmit = (e) => {
        e.preventDefault();
        document.querySelector('output').value = e.target.elements.search.value;
      };
      document.querySelector('#open').onclick = () => document.querySelector('dialog').showModal();
    });
    await p.locator('input').fill('Clearleaf', { timeout: 2000 });
    await p.locator('input').press('Enter');
    assert.equal(await p.locator('output').textContent(), 'Clearleaf');
    await p.locator('#open').click();
    await expect('dialog', true);
    await p.locator('dialog button').click();
    await expect('dialog', false);
    const cases = [
      [
        'https://static.example.test/ads/banner.js?version=2',
        'script',
        'https://news.example.org',
        true,
      ],
      [
        'https://static.example.test/ads/banner.js',
        'xmlhttprequest',
        'https://news.example.org',
        false,
      ],
      [
        'https://static.example.test/ads/banner.js.map',
        'script',
        'https://news.example.org',
        false,
      ],
      [
        'https://static.example.test/ads/banner.js',
        'main_frame',
        'https://news.example.org',
        false,
      ],
      ['https://connect.facebook.net/en_US/fbevents.js', 'script', 'https://example.org', true],
      ['https://connect.facebook.net/en_US/fbevents.js', 'script', 'https://elinoi.com', false],
      [
        'https://connect.facebook.net/en_US/fbevents.js',
        'script',
        'https://www.facebook.net',
        false,
      ],
      ['https://connect.facebook.net/en_US/sdk.js', 'script', 'https://example.org', false],
      ['https://static.example.org/checkout.js', 'script', 'https://news.example.org', false],
    ];
    const hits = await sw.evaluate(async (rows) => {
      const dnr = chrome.declarativeNetRequest;
      const sets = Object.fromEntries(
        await Promise.all(
          ['ads', 'privacy'].map(async (id) => [
            id,
            await (await fetch(chrome.runtime.getURL('rules/' + id + '.json'))).json(),
          ]),
        ),
      );
      return Promise.all(
        rows.map(async ([url, type, initiator]) => {
          const result = await dnr.testMatchOutcome({ url, type, initiator });
          return result.matchedRules.some(
            (m) => sets[m.rulesetId]?.[m.ruleId - 1]?.action.type === 'block',
          );
        }),
      );
    }, cases);
    assert.deepEqual(
      hits,
      cases.map((c) => c[3]),
    );
    assert.deepEqual(failures, []);
    console.log('PASS site ads, SPA inserts, layout, exceptions, forms and controls');
  } finally {
    await ctx.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
