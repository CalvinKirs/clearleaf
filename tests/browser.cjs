const assert = require('node:assert/strict');
const http = require('node:http');
const start = require('./start.cjs');
const seen = [];
const server = http.createServer((req, res) => {
  const host = req.headers.host.split(':')[0];
  seen.push(host + req.url);
  res.setHeader('cache-control', 'no-store');
  if (req.url.endsWith('.js')) {
    res.setHeader('content-type', 'text/javascript');
    res.end('window.requests.push(' + JSON.stringify(host) + ')');
    return;
  }
  res.setHeader('content-type', 'text/html;charset=utf-8');
  res.end(`<!doctype html><meta charset="utf-8"><title>Clearleaf test page</title>
    <div class="ad-container">Banner</div><div id="adCard">Site ad</div>
    <div id="promo"><a href="/unexpected">Promotional overlay</a></div>
    <iframe id="sponsored-frame" srcdoc="<a href='/unexpected'>Link</a>"></iframe>
    <main><h1>Article</h1><button id="login">Sign in</button><video controls></video></main>
    <script>window.requests=[];</script>
    ${['cpro.baidu.com', 'pagead2.googlesyndication.com', 'www.google-analytics.com', 'static.example.org'].map((h) => '<script src="http://' + h + ':' + server.address().port + '/probe.js"></script>').join('')}
    <script>setTimeout(()=>document.body.insertAdjacentHTML('beforeend','<div class="ad-slot">later</div>'),40)</script>`);
});
const report = (msg) => console.log('PASS', msg);
(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { ctx, sw, base } = await start('--host-resolver-rules=MAP * 127.0.0.1');
  try {
    const page = await ctx.newPage();
    const origin = (host) => 'http://' + host + ':' + server.address().port + '/read';
    const load = async (host = 'www.baidu.com') => {
      seen.length = 0;
      await page.goto(origin(host));
      await page.waitForSelector('.ad-slot', { state: 'attached' });
      await page.waitForTimeout(130);
      return page.evaluate(() => window.requests);
    };
    const popup = async () => {
      const p = await ctx.newPage();
      await page.bringToFront();
      await p.goto(base + 'popup.html');
      await p.waitForSelector('#site:enabled', { timeout: 3000 });
      return p;
    };
    const flip = async (id) => {
      const p = await popup();
      await p.locator('#' + id).click();
      await p.waitForSelector(id === 'cosmetic' ? '#notice:visible' : '#reload:visible', {
        timeout: 3000,
      });
      if (id === 'cosmetic') assert(await p.locator('#reload').isHidden());
      await p.close();
    };
    const visible = async (s, expected) =>
      assert.equal(await page.locator(s).isVisible(), expected, s);
    const normal = ['static.example.org'];
    const all = [
      'cpro.baidu.com',
      'pagead2.googlesyndication.com',
      'www.google-analytics.com',
      ...normal,
    ];
    const requests = await load();
    console.log('Server received', seen);
    assert.deepEqual(requests, normal);
    assert.deepEqual(
      seen.filter((x) => x.endsWith('/probe.js')),
      ['static.example.org/probe.js'],
    );
    report('Chrome blocked Chinese and global ads and third-party tracking before server contact');
    for (const s of ['.ad-container', '.ad-slot', '#adCard']) await visible(s, false);
    for (const s of ['h1', '#login', 'video', '#promo']) await visible(s, true);
    report('Generic, dynamic and host-specific hiding with content retained');
    await flip('site');
    assert.deepEqual(await load(), all);
    await visible('.ad-container', true);
    await visible('#adCard', true);
    assert.deepEqual(await load('news.example.org'), normal);
    await visible('#adCard', true);
    await visible('.ad-container', false);
    assert.deepEqual(await load(), all);
    report('Site pause is persistent and scoped to exact hostname');
    await flip('site');
    assert.deepEqual(await load(), normal);
    await flip('cosmetic');
    await visible('.ad-container', true);
    assert.deepEqual(await load(), normal);
    await visible('.ad-container', true);
    await flip('cosmetic');
    await visible('.ad-container', false);
    await flip('privacy');
    assert.deepEqual(await load(), ['www.google-analytics.com', ...normal]);
    await flip('privacy');
    assert.deepEqual(await load(), normal);
    report('Independent cosmetic and global tracking controls');
    const pick = async (selector = '#promo a') => {
      const p = await popup();
      await p.locator('#pick').click();
      await p.waitForEvent('close', { timeout: 1500 }).catch(() => assert(p.isClosed()));
      const box = await page.locator(selector).boundingBox();
      await page.mouse.click(box.x + 12, box.y + 12);
      assert.equal(page.url(), origin('www.baidu.com'));
    };
    await pick();
    await page.keyboard.press('Escape');
    await visible('#promo', true);
    await pick();
    // Interact with the extension's closed shadow root via Chrome's accessibility tree.
    const client = await ctx.newCDPSession(page);
    async function hit(name) {
      const { nodes } = await client.send('Accessibility.getFullAXTree');
      const node = nodes.find((n) => n.name?.value === name && n.role?.value === 'button');
      assert(node, name);
      const { model } = await client.send('DOM.getBoxModel', {
        backendNodeId: node.backendDOMNodeId,
      });
      const [x1, y1, , , x2, y2] = model.border;
      await page.mouse.click((x1 + x2) / 2, (y1 + y2) / 2);
    }
    await hit('Hide once');
    await visible('#promo a', false);
    await hit('Undo');
    await visible('#promo a', true);
    await pick();
    await hit('Hide once');
    await load();
    await visible('#promo a', true);
    const noRule = await popup();
    assert.equal(await noRule.locator('#count').innerText(), '0');
    await noRule.close();
    await pick();
    await hit('Always hide here');
    await page.waitForSelector('#promo a', { state: 'hidden', timeout: 2000 });
    await hit('Undo');
    await page.waitForSelector('#promo a', { state: 'visible', timeout: 2000 });
    report('One-time hide and undo, refresh, no stored temporary rule, undo permanent choice');
    await pick();
    await hit('Select parent');
    await hit('Always hide here');
    await page.waitForSelector('#promo', { state: 'hidden', timeout: 2200 });
    await load();
    await visible('#promo', false);
    await load('news.example.org');
    await visible('#promo', true);
    await load();
    const p = await popup();
    assert.equal(await p.locator('#count').innerText(), '1');
    await p.locator('summary').click();
    await p.locator('#list button').click();
    await p.waitForSelector('#notice:visible', { timeout: 3000 });
    assert(await p.locator('#reload').isHidden());
    await visible('#promo', true);
    await p.close();
    await load();
    await page.waitForSelector('#promo', { state: 'visible', timeout: 3000 });
    report(
      'Picker cancel, link interception, parent selection, persistence, isolation, removal, refresh',
    );
    await pick('#sponsored-frame');
    await hit('Always hide here');
    await page.waitForSelector('#sponsored-frame', { state: 'hidden', timeout: 2000 });
    assert(!seen.some((s) => s.includes('/unexpected')));
    report('Picker works across iframe boundary without following ad link');
    const about = await ctx.newPage();
    await about.goto(base + 'about.html');
    await about.waitForSelector('#privacy:not(:empty)', { timeout: 2000 });
    assert(
      (await about.locator('#version').innerText()).includes(
        await sw.evaluate(() => chrome.runtime.getManifest().version),
      ),
    );
    await about.close();
    const opened = await sw.evaluate(async () => {
      await chrome.action.openPopup();
      return (await chrome.runtime.getContexts({ contextTypes: ['POPUP'] })).some((c) =>
        c.documentUrl.endsWith('popup.html'),
      );
    });
    assert(opened);
    report('Rule information and Chrome toolbar popup load');
    const check = await ctx.newPage();
    await check.goto('chrome://extensions');
    await check.waitForSelector('extensions-item');
    const errors = await check
      .locator('extensions-item')
      .evaluateAll((els) =>
        els.flatMap((e) => [
          ...e.data.installWarnings,
          ...e.data.manifestErrors,
          ...e.data.runtimeErrors,
        ]),
      );
    assert.deepEqual(errors, []);
    assert.deepEqual(
      (await sw.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets())).sort(),
      ['ads', 'privacy'],
    );
    report('No Chrome extension installation, manifest, or runtime errors');
  } finally {
    await ctx.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
