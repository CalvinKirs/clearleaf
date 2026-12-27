importScripts('quiet.js');
const dnr = chrome.declarativeNetRequest;
const local = chrome.storage.local;
importScripts('activity.js');
const panel = chrome.runtime.getURL('popup.html');
let sites,
  operations = Promise.resolve();

async function initialize() {
  await local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  await chrome.action.setBadgeBackgroundColor({ color: '#14654d' });
  await dnr.setExtensionActionOptions({ displayActionCountAsBadgeText: !activity.available });
  const { privacy = true } = await local.get('privacy');
  await setPrivacy(privacy);
}
chrome.runtime.onInstalled.addListener(initialize);

async function setPrivacy(on) {
  await dnr.updateEnabledRulesets(
    on ? { enableRulesetIds: ['privacy'] } : { disableRulesetIds: ['privacy'] },
  );
  await local.set({ privacy: on });
}

// Dynamic allowances are the sole source of truth. Match only this host, including ports.
const filters = (host) => ['http', 'https'].map((s) => '|' + s + '://' + host + '^');
async function allowances(host) {
  const patterns = filters(host);
  return (await dnr.getDynamicRules()).filter((r) => patterns.includes(r.condition.urlFilter));
}
async function toggleSite(host, enabled) {
  const rules = await dnr.getDynamicRules();
  const patterns = filters(host);
  const removeRuleIds = rules
    .filter((r) => patterns.includes(r.condition.urlFilter))
    .map((r) => r.id);
  const max = rules.reduce((n, r) => Math.max(n, r.id), 0);
  const addRules = enabled
    ? []
    : patterns.map((urlFilter, i) => ({
        id: max + 1 + i,
        priority: 100,
        action: { type: 'allowAllRequests' },
        condition: { urlFilter, resourceTypes: ['main_frame'] },
      }));
  await dnr.updateDynamicRules({ removeRuleIds, addRules });
}

function hostOf(url) {
  const u = new URL(url);
  if (!['http:', 'https:'].includes(u.protocol)) throw Error('Unsupported page');
  return u.hostname;
}
async function config(host) {
  const key = 'site:' + host;
  const [allowed, stored] = await Promise.all([allowances(host), local.get(key)]);
  const { cosmetic = true, quiet = false, custom = [] } = stored[key] || {};
  return { enabled: !allowed.length, cosmetic, quiet, custom };
}
// The sports feed truncates each story to one line. Use the vacant space for
// complete headlines only if this section still contains the dedicated ad slot.
const sports = '.part-b-l:has(> .mod-08 > #ad_16827 > ins.sinaads) > .mod-djjp';
const sinaLayout = `
${sports}, ${sports} .mod-bd, ${sports} ul.list-b {
  height:auto!important; max-height:none!important;
}
${sports} ul.list-b > li {
  height:auto!important; line-height:22px!important; white-space:normal!important;
  padding-block:3px!important;
}
${sports} ul.list-b > li > a { white-space:normal!important; }
`;
const hide = (selector) => selector + '{display:none!important}\n';
const safeTarget =
  ':not(main,form,dialog,button,input,textarea,select,[role="main"],[role="dialog"],[role="button"]):not(:has(main,form,input[type=password],input[autocomplete="one-time-code"],[role="main"]))';
// Flat selectors allow Chrome to index each class/ID rather than matching a
// large nested selector against every node. Reuse the common sheet in memory.
let defaultCSS;
function genericCSS(selectors) {
  return selectors.length ? hide(selectors.map((s) => s + safeTarget).join(',')) : '';
}
async function automaticCSS(host) {
  sites ??= fetch(chrome.runtime.getURL('rules/sites.json')).then((res) => res.json());
  const map = await sites;
  const parts = host.replace(/\.$/, '').split('.');
  const names = parts.slice(0, -1).map((_, i) => parts.slice(i).join('.'));
  if (names.some((h) => map.noHide.includes(h))) return '';
  const omit = new Set(names.flatMap((h) => map.exceptions[h] || []));
  const match = names.flatMap((h) => map.sites[h] || []).filter((s) => !omit.has(s));
  let css = '';
  if (!names.some((h) => map.noGeneric.includes(h))) {
    if (omit.size) css += genericCSS(map.generic.filter((s) => !omit.has(s)));
    else css += defaultCSS ??= genericCSS(map.generic);
  }
  // CSS parses each rule independently, so unsupported selectors cannot break the others.
  css += match.map(hide).join('');
  if (host === 'www.sina.com.cn') css += sinaLayout;
  return css;
}
async function sheet(host, state) {
  if (!state?.enabled) return '';
  const auto = state.cosmetic ? await automaticCSS(host) : '';
  return auto + (state.quiet ? quietCSS(host) : '') + state.custom.map(hide).join('');
}
async function applyPage(sender, host, state, previous) {
  // Keep only settings in the isolated script. Rebuild the old sheet on demand
  // for removeCSS, including after the service worker goes to sleep.
  const [css, prior] = await Promise.all([sheet(host, state), sheet(host, previous)]);
  const target = { tabId: sender.tab.id, documentIds: [sender.documentId] };
  if (css !== prior) {
    if (css) await chrome.scripting.insertCSS({ target, css, origin: 'USER' });
    if (prior) await chrome.scripting.removeCSS({ target, css: prior, origin: 'USER' });
  }
  return state;
}

async function handle(msg, sender) {
  const isPanel = sender.url === panel;
  if (isPanel && msg.type === 'privacy') return setPrivacy(msg.on);
  if (!isPanel && (!sender.tab || sender.frameId !== 0)) throw Error('Unsupported sender');
  const tab = isPanel ? await chrome.tabs.get(msg.tabId) : sender.tab;
  const host = hostOf(isPanel ? tab.url : sender.url);
  if (isPanel && host !== msg.host) throw Error('Site changed');
  if (isPanel && !tab.incognito) {
    if (msg.type === 'activity') return activity.read(msg.tabId, host);
    if (msg.type === 'clearStats') return activity.clear();
    if (msg.type === 'allow') return activity.allow(msg.tabId, host, msg.target);
    if (msg.type === 'revoke') return activity.revoke(msg);
  }
  const state = await config(host);
  const { enabled, custom, cosmetic, quiet } = state;
  if (isPanel) {
    switch (msg.type) {
      case 'state':
        return { ...state, privacy: (await dnr.getEnabledRulesets()).includes('privacy') };
      case 'site':
        return toggleSite(host, msg.on);
      case 'cosmetic':
      case 'quiet':
        return local.set({ ['site:' + host]: { custom, cosmetic, quiet, [msg.type]: msg.on } });
      case 'remove':
        return local.set({
          ['site:' + host]: { cosmetic, quiet, custom: custom.filter((r) => r !== msg.selector) },
        });
    }
  } else {
    if (msg.type === 'sync') return applyPage(sender, host, state, msg.previous);
    if (msg.type === 'undo' && custom.includes(msg.selector)) {
      return local.set({
        ['site:' + host]: { cosmetic, quiet, custom: custom.filter((r) => r !== msg.selector) },
      });
    }
    if (
      msg.type === 'save' &&
      enabled &&
      typeof msg.selector === 'string' &&
      msg.selector.length <= 512 &&
      !/[{};\r\n]/.test(msg.selector)
    ) {
      if (custom.length >= 100) throw Error('Rule limit');
      return local.set({
        ['site:' + host]: { cosmetic, quiet, custom: [...new Set([...custom, msg.selector])] },
      });
    }
  }
  throw Error('Invalid operation');
}
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  const run = () => handle(msg, sender);
  const changes = [
    'save',
    'undo',
    'remove',
    'site',
    'cosmetic',
    'quiet',
    'privacy',
    'allow',
    'revoke',
    'clearStats',
  ].includes(msg.type);
  const result = changes ? operations.then(run) : run();
  if (changes) operations = result.catch(() => {});
  result.then(
    (data) => respond({ ok: true, data }),
    () => respond({ ok: false }),
  );
  return true;
});
