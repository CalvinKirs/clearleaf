const { chromium } = require('playwright');
const path = require('node:path');
const location = process.env.EXTENSION_PATH || path.resolve(__dirname, '../extension');
module.exports = async (...args) => {
  const ctx = await chromium.launchPersistentContext('', {
    executablePath: require('./chrome.cjs'),
    headless: true,
    viewport: { width: 1100, height: 760 },
    deviceScaleFactor: 2,
    args: [
      '--disable-extensions-except=' + location,
      '--load-extension=' + location,
      '--disable-background-networking',
      '--no-proxy-server',
      ...args,
    ],
  });
  const sw =
    ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 8000 }));
  return { ctx, sw, base: sw.url().replace('worker.js', '') };
};
