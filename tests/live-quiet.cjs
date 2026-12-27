// Each pair is the same document. Toggle through the toolbar, never use a real profile.
const fs = require('node:fs'),
  path = require('node:path'),
  start = require('./start.cjs');
const dir = path.resolve(process.env.OUT || 'research/latest-quiet');
fs.mkdirSync(dir, { recursive: true });
(async () => {
  const { ctx, base } = await start(
    '--lang=en-US',
    '--mute-audio',
    '--autoplay-policy=user-gesture-required',
  );
  const results = {};
  try {
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 1366, height: 850 });
    const popup = async () => {
      const ui = await ctx.newPage();
      await page.bringToFront();
      await ui.goto(base + 'popup.html');
      await ui.waitForSelector('#quiet:enabled', { timeout: 3500 });
      return ui;
    };
    for (const [id, url, selector, entry] of [
      ['bili', 'https://www.bilibili.com/', '.login-panel-popover', '.header-avatar-unlogin-wrap'],
      ['qq', 'https://news.qq.com/', '#download-btn-wrapid', '#topnav-wrapper'],
      ['w3', 'https://www.w3schools.com/html/', '#main .cert-info.adv-promo', '#main h1'],
    ]) {
      const r = (results[id] = { url, selector, entry });
      try {
        const response = await page.goto(url, { waitUntil: 'commit', timeout: 16000 });
        r.status = response.status();
        await page.mouse.move(10, 350);
        await page.waitForSelector(selector, { state: 'attached', timeout: 11500 }).catch(() => {});
        await page.waitForTimeout(1350);
        const measure = async (name) => {
          await page.waitForTimeout(230);
          r[name] = {
            shown: await page.locator(selector).first().isVisible(),
            entry: await page.locator(entry).first().isVisible(),
            count: await page.locator(selector).count(),
          };
          if (name === 'before' || name === 'after')
            await page.screenshot({
              path: path.join(dir, id + '-' + name + '.jpg'),
              quality: 78,
              scale: 'css',
              timeout: 6000,
            });
        };
        await measure('before');
        const toggle = async (on) => {
          const ui = await popup();
          try {
            await ui.locator('#quiet').setChecked(on);
            await ui.waitForSelector('#notice:visible', { timeout: 3000 });
            if (id === 'bili' && on)
              await ui.locator('body').screenshot({ path: path.join(dir, 'popup.png') });
          } finally {
            await ui.close();
          }
        };
        await toggle(true);
        await measure('after');
        if (id === 'w3')
          r.w3 = {
            next: await page.locator('#main .nextprev a.w3-right').first().isVisible(),
            article: await page.locator('#main .cert-card').first().isVisible(),
            upsell: await page.locator('#upperfeatureshowcaselink').first().isVisible(),
          };
        if (id === 'bili' && r.after.entry) {
          await page.locator(entry).first().hover({ timeout: 2000 });
          await page.waitForTimeout(450);
          await measure('hover');
          await page.mouse.move(10, 350);
        }
        await toggle(false);
        await measure('restored');
        await page.mouse.move(640, 440);
        await page.mouse.wheel(0, 700);
        await page.waitForTimeout(450);
        r.scroll = await page.evaluate(() => scrollY);
      } catch (e) {
        r.error = e.message.slice(0, 150);
      }
      console.log(id, JSON.stringify(r));
    }
  } finally {
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(results, null, 2));
    await ctx.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
