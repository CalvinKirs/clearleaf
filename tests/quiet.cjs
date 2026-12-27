const assert = require('node:assert/strict');
const start = require('./start.cjs');
(async () => {
  const { ctx, base } = await start();
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(4000);
    const html = `<!doctype html><meta charset="utf-8"><style>
   main{min-height:3200px}body{margin:0}body.promo-open,body.locked{overflow:hidden!important}
   .promo-modal{position:fixed;inset:0;background:#fff8}.app-download-banner{height:60px}
   .header-avatar-unlogin-wrap{width:90px;min-height:30px}
  </style><div class="header-avatar-unlogin-wrap"><button id="login">Sign in</button>
  <div class="v-popover"><div class="login-panel-popover">Sign in to continue</div></div></div>
  <div id="download-btn-wrapid"><a href="#download">Install desktop app</a></div>
  <div class="app-download-banner">Download app</div><button id="start">Open</button>
  <main>Article text</main><dialog><form method="dialog"><input name="email"><button>Close</button></form></dialog>
  <script>document.querySelector('#start').onclick=()=>document.querySelector('dialog').showModal();</script>`;
    await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: html }));
    async function visit(host) {
      await page.goto('https://' + host + '/test');
      await page.mouse.move(650, 350);
      await page.waitForTimeout(250);
    }
    async function toggle(on) {
      const p = await ctx.newPage();
      await page.bringToFront();
      try {
        await p.goto(base + 'popup.html');
        await p.waitForSelector('#quiet:enabled', { timeout: 2000 });
        assert.equal(await p.isChecked('#quiet'), !on);
        await p.click('#quiet');
        await p.waitForSelector('#notice:visible', { timeout: 2000 });
        assert.equal(await p.isChecked('#quiet'), on);
        assert(await p.locator('#reload').isHidden());
      } finally {
        await p.close();
      }
    }
    const shown = async (s, value) => assert.equal(await page.locator(s).isVisible(), value, s);
    await visit('www.bilibili.com');
    await shown('.app-download-banner', true);
    await toggle(true);
    await shown('.app-download-banner', false);
    await shown('.login-panel-popover', false);
    await shown('#login', true);
    await page.locator('#login').hover();
    await shown('.login-panel-popover', true);
    await page.mouse.move(600, 400);
    await shown('.login-panel-popover', false);
    await page.focus('#login');
    await shown('.login-panel-popover', true);
    await shown('#download-btn-wrapid', true);
    await page.reload();
    await page.waitForTimeout(250);
    await shown('.app-download-banner', false);
    await visit('news.qq.com');
    await shown('#download-btn-wrapid', true);
    await toggle(true);
    await shown('#download-btn-wrapid', false);
    await shown('.login-panel-popover', true);
    await visit('news.example.org');
    await shown('.app-download-banner', true);
    await toggle(true);
    await page.evaluate(() => {
      document.body.classList.add('promo-open');
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div class="promo-modal">Install app</div><div class="promo-backdrop"></div>',
      );
    });
    await shown('.promo-modal', false);
    await shown('.promo-backdrop', false);
    await page.mouse.wheel(0, 700);
    await page.waitForFunction(() => scrollY > 200);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      document.querySelector('dialog').showModal();
    });
    await shown('dialog', true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflowY), 'hidden');
    await page.fill('dialog input', 'example');
    await page.click('dialog button');
    await shown('dialog', false);
    await page.evaluate(() => {
      document.querySelector('.promo-modal').innerHTML = '<form><input type=password></form>';
    });
    await shown('.promo-modal', true);
    await shown('input[type=password]', true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflowY), 'hidden');
    await page.evaluate(() => {
      document.querySelector('.promo-modal').textContent = 'Promotion';
      document.body.className = 'locked';
    });
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflowY), 'hidden');
    await toggle(false);
    await shown('.promo-modal', true);
    await shown('.app-download-banner', true);
    await visit('www.w3schools.com');
    await page.evaluate(() =>
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div id="main"><h1>HTML Tutorial</h1><div class="cert-section"><div class="cert-card">Learn HTML</div><div class="cert-info adv-promo">Promotion</div></div><div class="quest-nextprev"><a href="/adventure/index.php" class="quest-entry">App</a><a href="/next">Next</a></div></div>',
      ),
    );
    await toggle(true);
    await shown('.adv-promo', false);
    await shown('.quest-entry', false);
    for (const s of ['h1', '.cert-card', 'a[href="/next"]']) await shown(s, true);
    console.log(
      'PASS quiet mode opt-in, instant toggle, host isolation, persistence, promotional overlay, scrolling, dialog, hover and keyboard access',
    );
  } finally {
    await ctx.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
