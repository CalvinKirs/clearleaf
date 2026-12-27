const assert = require('node:assert/strict');
const path = require('node:path');
const start = require('./start.cjs');

(async () => {
  const { ctx, base } = await start();
  try {
    const tab = await ctx.newPage();
    await tab.route('**/*', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Example</title><main>Test page</main>',
      }),
    );
    await tab.goto('https://example.org/');
    const popup = await ctx.newPage();
    await tab.bringToFront();
    await popup.goto(base + 'popup.html');
    await popup.waitForSelector('#site:enabled', { timeout: 3000 });
    assert.equal(await popup.locator('#status').innerText(), 'Protection on');
    const box = await popup.locator('body').boundingBox();
    assert(box.width <= 400 && box.height <= 600);
    await popup.screenshot({
      path: path.resolve('preview.png'),
      clip: box,
      animations: 'disabled',
    });
    await popup.locator('#quiet').click();
    await popup.waitForSelector('#notice:visible');
    await popup.locator('summary').click();
    assert.equal(
      await popup.evaluate(() => document.body.scrollWidth > document.body.offsetWidth),
      false,
    );
    await popup.goto(base + 'about.html');
    await popup.waitForSelector('#version:not(:empty)');
    assert.match(await popup.locator('#version').innerText(), /^Version /);
    console.log('Verified the popup and privacy page and saved preview.png');
  } finally {
    await ctx.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
