// A reproducible rendering workload, separate from browser launch and network latency.
const { chromium } = require('playwright');
const fs = require('node:fs'),
  path = require('node:path');
const median = (nums) => nums.slice().sort((a, b) => a - b)[Math.floor(nums.length / 2)];
async function run(folder) {
  const ctx = await chromium.launchPersistentContext('', {
    executablePath: require('./chrome.cjs'),
    headless: true,
    viewport: { width: 1366, height: 850 },
    args: [
      '--disable-background-networking',
      '--no-proxy-server',
      ...(folder ? ['--disable-extensions-except=' + folder, '--load-extension=' + folder] : []),
    ],
  });
  try {
    const p = await ctx.newPage();
    await p.route('https://perf.example.org/**', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><style>body{margin:auto;width:900px}article{display:flex;gap:1rem}main{font:16px/1.5 sans-serif}div{padding:2px}</style><div class="ad-slot">ad</div><main></main>',
      }),
    );
    await p.goto('https://perf.example.org/home');
    if (folder) await p.waitForSelector('.ad-slot', { state: 'hidden', timeout: 6000 });
    const sample = await p.evaluate(async () => {
      const main = document.querySelector('main');
      const article =
        '<article class="story"><div class="author"><span>Topic</span></div><div class="headline"><a href="/post">An ordinary article headline</a><time>12:20</time></div><span class="views">123</span></article>';
      const test = [];
      for (let round = 0; round < 9; round++) {
        main.replaceChildren();
        void main.offsetHeight;
        await new Promise(requestAnimationFrame);
        const start = performance.now();
        for (let i = 0; i < 10; i++) {
          main.insertAdjacentHTML(
            'beforeend',
            article.repeat(160) + '<div class="ad-banner">ad</div>',
          );
          void main.offsetHeight;
        }
        const built = performance.now();
        for (let i = 0; i < 10; i++) {
          main.lastElementChild.classList.toggle('ad-banner');
          void main.offsetHeight;
        }
        test.push([built - start, performance.now() - built]);
      }
      return {
        test,
        articles: main.querySelectorAll('article').length,
        visibleAds: [...main.querySelectorAll('.ad-banner')].filter((el) => el.offsetHeight).length,
      };
    });
    if (sample.articles !== 1600 || sample.visibleAds !== (folder ? 0 : 10))
      throw Error('Unexpected page contents');
    const measured = sample.test.slice(2);
    return {
      ...sample,
      buildMedianMs: median(measured.map((row) => row[0])),
      updateMedianMs: median(measured.map((row) => row[1])),
    };
  } finally {
    await ctx.close();
  }
}
(async () => {
  const targets = {
    clean: null,
    previous: process.env.PREVIOUS_PATH,
    current: path.resolve(process.env.EXTENSION_PATH || 'extension'),
  };
  const result = {};
  const keys = Object.keys(targets).filter((k) => targets[k] !== undefined);
  for (let i = 0; i < 3; i++) {
    for (const label of keys) {
      const data = await run(targets[label]);
      (result[label] ??= { rounds: [] }).rounds.push(data);
      console.log(
        i + 1,
        label,
        data.buildMedianMs.toFixed(1),
        data.updateMedianMs.toFixed(1),
        data.visibleAds,
      );
    }
    keys.push(keys.shift());
  }
  for (const r of Object.values(result)) {
    const all = r.rounds.flatMap((t) => t.test.slice(2));
    r.medianMs = +median(all.map((row) => row[0])).toFixed(2);
    r.updateMs = +median(all.map((row) => row[1])).toFixed(2);
  }
  if (process.env.RESULT) fs.writeFileSync(process.env.RESULT, JSON.stringify(result, null, 2));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
