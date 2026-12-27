import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { common } from './common.mjs';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const read = (name) => {
  const path = 'sources/' + name + '.txt';
  const data = ['local', 'paths'].includes(name)
    ? readFileSync(path)
    : gunzipSync(readFileSync(path + '.gz'));
  return data.toString('utf8').split(/\r?\n/);
};
// Serialize multilingual URL and CSS matches without changing their runtime values.
const ascii = (data) =>
  JSON.stringify(data).replace(
    /[^\x20-\x7e]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  );
const write = (name, data) =>
  writeFileSync('extension/rules/' + name + '.json', ascii(data) + '\n');
const ads = [...read('china'), ...read('easylist'), ...read('local')];
const privacy = [...read('privacy'), ...read('paths')];
const validHost = (h) => /^(?:[a-z0-9_-]+\.)+[a-z0-9-]+$/.test(h);
const types = {
  script: 'script',
  stylesheet: 'stylesheet',
  image: 'image',
  object: 'object',
  xmlhttprequest: 'xmlhttprequest',
  subdocument: 'sub_frame',
  ping: 'ping',
  font: 'font',
  media: 'media',
  websocket: 'websocket',
  other: 'other',
};

// Only translate filters whose options can be preserved. Never block a navigation.
function parse(line) {
  const allow = line.startsWith('@@');
  const [pattern, options = '', extra] = line.slice(allow ? 2 : 0).split('$');
  if (
    extra !== undefined ||
    !/^[!-~]+$/.test(pattern) ||
    pattern.startsWith('||*') ||
    /^\/.*\/$/.test(pattern) ||
    pattern.includes('##') ||
    pattern.includes('#@#') ||
    pattern.includes('#?#') ||
    pattern.includes('#$#') ||
    pattern.length > 500
  )
    return;
  const condition = { urlFilter: pattern };
  const include = [],
    exclude = [];
  for (const opt of options.split(',').filter(Boolean)) {
    if (opt === 'third-party' || opt === '~third-party')
      condition.domainType = opt[0] === '~' ? 'firstParty' : 'thirdParty';
    else if (opt === 'match-case') condition.isUrlFilterCaseSensitive = true;
    else if (opt.startsWith('domain=')) {
      for (const domain of opt.slice(7).split('|')) {
        const h = domain.replace(/^~/, '');
        if (!validHost(h)) return;
        (condition[domain === h ? 'initiatorDomains' : 'excludedInitiatorDomains'] ??= []).push(h);
      }
    } else {
      const t = types[opt.replace(/^~/, '')];
      if (typeof t !== 'string') return;
      (opt[0] === '~' ? exclude : include).push(t);
    }
  }
  if (include.length && exclude.length) return;
  if (include.length) condition.resourceTypes = [...new Set(include)];
  if (exclude.length) condition.excludedResourceTypes = ['main_frame', ...new Set(exclude)];
  return { priority: allow ? 2 : 1, action: { type: allow ? 'allow' : 'block' }, condition };
}

function network(lines, tracking) {
  const groups = new Map(),
    out = [];
  let domains = 0;
  for (const line of new Set(lines)) {
    if (!line || /^[![]/.test(line)) continue;
    const rule = parse(line);
    if (!rule) continue;
    const c = rule.condition;
    const host = /^\|\|([a-z0-9_.-]+)\^$/.exec(c.urlFilter)?.[1];
    if (tracking && rule.action.type === 'block') {
      if (c.domainType === 'firstParty' || c.initiatorDomains || c.excludedInitiatorDomains)
        continue;
      // Keep narrowly scoped telemetry endpoints on hosts that also serve ordinary assets.
      if (
        !host &&
        !/^\|\|[a-z0-9_.-]+(?:\/|\^\*\/).*(?:fbevents|analytics|beacon|pixel|tracker|tracking|telemetry|hm\.gif)/i.test(
          c.urlFilter,
        )
      )
        continue;
      c.domainType = 'thirdParty';
    }
    if (host && validHost(host) && !c.initiatorDomains && !c.excludedInitiatorDomains) {
      delete c.urlFilter;
      const key = JSON.stringify(rule);
      if (!groups.has(key)) groups.set(key, new Set());
      groups.get(key).add(host);
    } else {
      if (
        rule.action.type === 'block' &&
        !c.initiatorDomains &&
        !c.urlFilter.startsWith('||') &&
        !/ad[sxv]?[-._/=?^&]|banner|sponsor|guanggao|\/gg\//i.test(c.urlFilter)
      )
        continue;
      out.push(rule);
    }
  }
  for (const [key, set] of groups) {
    const list = [...set].sort();
    if (JSON.parse(key).action.type === 'block') domains += list.length;
    for (let i = 0; i < list.length; i += 500) {
      const rule = JSON.parse(key);
      rule.condition.requestDomains = list.slice(i, i + 500);
      out.push(rule);
    }
  }
  out.forEach((r, i) => (r.id = i + 1));
  if (!out.length || out.length > 29000) throw Error('Unexpected ruleset size');
  const name = tracking ? 'privacy' : 'ads';
  write(name, out);
  allowIds[name] = out.filter((r) => r.action.type === 'allow').map((r) => r.id);
  const filters = out.filter((r) => r.action.type === 'block' && r.condition.urlFilter).length;
  return { domains, filters, rules: out.length };
}

// Do not turn a site exception into a global exclusion. Skip unsupported exception
// syntax conservatively rather than widening the matching rule.
const exceptions = Object.create(null),
  sites = Object.create(null);
const generic = new Set(common),
  skip = new Set(),
  noGeneric = [],
  noHide = [];
for (const line of ads) {
  const mode = /^@@\|\|([a-z0-9_.-]+)\^\$(generichide|elemhide)$/.exec(line);
  if (mode && validHost(mode[1])) (mode[2] === 'generichide' ? noGeneric : noHide).push(mode[1]);
  const [names, s] = line.split('#@#');
  if (!s) continue;
  const hosts = names.split(',');
  if (!hosts.every(validHost)) {
    skip.add(s);
    continue;
  }
  for (const h of hosts) (exceptions[h] ??= []).push(s);
}
const narrow =
  /^[.#](?:ads?[-_](?:slot|container|banner|wrapper|placeholder|unit|box|popup|overlay|[0-9]+)|(?:top|bottom|sticky|floating|popup|sidebar|footer)[-_]ads?)$/i;
let count = 0;
for (const line of new Set(ads)) {
  const [names, selector, extra] = line.split('##');
  if (
    !selector ||
    extra !== undefined ||
    skip.has(selector) ||
    selector.length > 240 ||
    /[{};\\\n]|\/\*|:style\(|:has-text\(|:-abp-|:xpath\(/i.test(selector) ||
    /^(?:body|html|main|#content|#container|#root|\*)$/i.test(selector)
  )
    continue;
  if (!names) {
    if (narrow.test(selector)) generic.add(selector);
    continue;
  }
  const hosts = names.split(',');
  if (!hosts.every(validHost)) continue;
  for (const h of hosts) (sites[h] ??= []).push(selector);
  count++;
}
for (const s of skip) generic.delete(s);
write('sites', { sites, generic: [...generic], exceptions, noGeneric, noHide });
const allowIds = {};
const meta = {
  ads: network(ads, false),
  privacy: network(privacy, true),
  selectors: count,
  sites: Object.keys(sites).length,
  generic: generic.size,
  exceptions: Object.keys(exceptions).length,
  noGeneric: noGeneric.length,
  noHide: noHide.length,
  versions: ['easylist', 'china', 'privacy'].map((name) =>
    read(name)
      .find((l) => l.startsWith('! Version:'))
      .slice(11),
  ),
};
if (meta.ads.rules + meta.privacy.rules > 30000) throw Error('Too many static rules');
write('meta', meta);
write('allow-ids', allowIds);
console.log(meta);
