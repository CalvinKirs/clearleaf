// Use only Playwright's test builds. Never reuse a personal browser profile.
const fs = require('node:fs'),
  path = require('node:path');
const { chromium } = require('playwright');
function executable() {
  if (process.env.CHROME) return process.env.CHROME;
  const expected = chromium.executablePath();
  if (fs.existsSync(expected)) return expected;
  const match = /^(.*[\\/])chromium-\d+([\\/].+)$/.exec(expected);
  if (match && fs.existsSync(match[1])) {
    const versions = fs
      .readdirSync(match[1])
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
    for (const v of versions) {
      const file = path.resolve(match[1] + v + match[2]);
      if (fs.existsSync(file)) return file;
    }
  }
  throw new Error(
    'No Chrome for Testing found. Set CHROME or run npx playwright install chromium.',
  );
}
module.exports = executable();
