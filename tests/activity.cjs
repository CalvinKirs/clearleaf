const assert = require('node:assert/strict');
const http = require('node:http');
const start = require('./start.cjs');
const ad = 'pagead2.googlesyndication.com';
const tracker = 'www.google-analytics.com';
const server = http.createServer((req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.url.startsWith('/asset')) {
    res.setHeader('content-type', 'text/javascript');
    return res.end('window.loaded.push(' + JSON.stringify(req.headers.host.split(':')[0]) + ')');
  }
  res.setHeader('content-type', 'text/html');
  res.end(
    '<!doctype html><script>window.loaded=[]</script>' +
      [ad, ad, tracker, 'static.example.org']
        .map(
          (host, i) =>
            '<script src="http://' +
            host +
            ':' +
            server.address().port +
            '/asset' +
            i +
            '?secret=private-marker"></script>',
        )
        .join(''),
  );
});
(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { ctx, sw, base } = await start('--host-resolver-rules=MAP * 127.0.0.1');
  try {
    // Chrome can start applying static rules before the new extension has registered its listeners.
    assert(await sw.evaluate(() => chrome.declarativeNetRequest.onRuleMatchedDebug.hasListeners()));
    const page = await ctx.newPage();
    const load = async (host = 'news.example.org') => {
      await page.goto('http://' + host + ':' + server.address().port + '/private-marker');
      return page.evaluate(() => window.loaded);
    };
    const panel = await ctx.newPage();
    const open = async () => {
      await page.bringToFront();
      await panel.goto(base + 'popup.html');
      await panel.waitForSelector('#activity:enabled', { timeout: 3000 });
    };
    const count = async (id, n) =>
      assert.equal(await panel.locator('#' + id).textContent(), String(n), id);
    assert.deepEqual(await load(), ['static.example.org']);
    await open();
    await count('pageTotal', 3);
    await count('dayTotal', 3);
    await panel.locator('#activity').click();
    await count('adCount', 2);
    await count('trackerCount', 1);
    assert.equal(await panel.locator('#domains .entry').count(), 2);
    assert.match(await panel.locator('#domains').innerText(), /pagead2\.googlesyndication\.com/);
    const data = await sw.evaluate(async () => [
      await chrome.storage.local.get(),
      await chrome.storage.session.get(),
    ]);
    assert(!JSON.stringify(data).includes('private-marker'));
    assert(!JSON.stringify(data[0]).includes('googlesyndication'));
    console.log('PASS per-page counts, rule categories, domain grouping and storage minimization');
    if (process.env.SCREEN) await panel.locator('body').screenshot({ path: process.env.SCREEN });
    await panel
      .locator('#domains .entry')
      .filter({ hasText: ad })
      .getByRole('button', { name: 'Allow' })
      .click();
    await panel.locator('#confirmAllow').click();
    await panel.waitForSelector('#exceptions .entry');
    assert.deepEqual(await load(), [ad, ad, 'static.example.org']);
    await open();
    await count('pageTotal', 1);
    await count('dayTotal', 4);
    assert.deepEqual(await load('unrelated.example.org'), ['static.example.org']);
    await open();
    await count('pageTotal', 3);
    await count('dayTotal', 7);
    await panel.locator('#activity').click();
    await panel.locator('#today').click();
    assert.equal(await panel.locator('#ranking .entry').count(), 2);
    assert.match(await panel.locator('#ranking .entry').first().innerText(), /news\.example\.org/);
    console.log('PASS scoped allow, reload reset, excluded allow actions, ranked sites');
    await load();
    await open();
    await panel.locator('#activity').click();
    await panel.locator('#clearStats').click();
    await panel.waitForFunction(() => document.querySelector('#dayTotal').textContent === '0');
    await count('pageTotal', 0);
    assert.deepEqual(await load(), [ad, ad, 'static.example.org']);
    await open();
    await count('dayTotal', 1);
    await panel.locator('#activity').click();
    await panel.locator('#exceptions button').click();
    await panel.waitForSelector('#exceptions .entry', { state: 'detached' });
    assert.deepEqual(await load(), ['static.example.org']);
    await open();
    await count('dayTotal', 4);
    const day = await sw.evaluate(async () => (await chrome.storage.local.get('daily')).daily);
    assert.equal(day.sites.length, 1);
    await sw.evaluate(
      (daily) => chrome.storage.local.set({ daily: { ...daily, date: 'previous day' } }),
      day,
    );
    await open();
    await count('dayTotal', 0);
    await count('pageTotal', 3);
    await page.close();
    await panel.waitForFunction(
      async () => Object.keys(await chrome.storage.session.get()).length === 0,
    );
    assert.equal(
      await sw.evaluate(async () => (await chrome.storage.local.get('daily')).daily),
      undefined,
    );
    console.log('PASS day rollover and cleanup after tab closure');
    console.log('PASS clear statistics preserves settings, undo restores blocking');
  } finally {
    await ctx.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
