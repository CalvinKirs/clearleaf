// Only the unpacked build can receive Chrome's per-rule feedback events.
const activity = (() => {
  const session = chrome.storage.session;
  const prefix = 'blocks:';
  const available = !!dnr.onRuleMatchedDebug;
  const day = () => new Date().toDateString();
  const empty = () => ({ ads: 0, privacy: 0 });
  const total = (row) => row.ads + row.privacy;
  const sort = (rows) => rows.sort((a, b) => total(b) - total(a) || a.host.localeCompare(b.host));
  const canAllow = Number(/Chrome\/(\d+)/.exec(navigator.userAgent)?.[1]) >= 145;
  let queue = Promise.resolve(),
    exclusions;
  const enqueue = (task) => {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  };
  async function daily() {
    const { daily } = await local.get('daily');
    if (daily?.date === day()) return daily;
    if (daily) await local.remove('daily');
    return { date: day(), ...empty(), sites: [] };
  }
  async function page(tabId, host) {
    const key = prefix + tabId;
    const row = (await session.get(key))[key];
    return row?.host === host ? row : { host, ...empty(), domains: [] };
  }
  const badge = (tabId, n) =>
    chrome.action
      .setBadgeText({
        tabId,
        text: n ? String(n) : '',
      })
      .catch(() => {});
  function increment(group, field, host, kind, cap) {
    group[kind]++;
    let row = group[field].find((r) => r.host === host);
    if (!row) {
      if (group[field].length >= cap) return;
      row = { host, ...empty() };
      group[field].push(row);
    }
    row[kind]++;
  }

  // Strip URLs immediately. Batch bursts into a single write per storage area.
  let pending = new Map(),
    timer;
  function flush() {
    if (!pending.size) return;
    clearTimeout(timer);
    const batch = pending;
    pending = new Map();
    enqueue(async () => {
      exclusions ??= fetch(chrome.runtime.getURL('rules/allow-ids.json'))
        .then((r) => r.json())
        .then((ids) => ({ ads: new Set(ids.ads), privacy: new Set(ids.privacy) }));
      const skip = await exclusions;
      const today = await daily();
      const pages = {};
      for (const [tabId, { tab, hits }] of batch) {
        const source = await tab;
        if (!source) continue;
        const current = await page(tabId, source);
        for (const { host, kind, id, date } of hits) {
          if (skip[kind].has(id)) continue;
          increment(current, 'domains', host, kind, 150);
          if (date === today.date) increment(today, 'sites', source, kind, 2000);
        }
        if (total(current)) {
          pages[prefix + tabId] = current;
          await badge(tabId, total(current));
        }
      }
      if (Object.keys(pages).length) {
        await local.set({ daily: today });
        await session.set(pages);
      }
    });
  }
  function matched({ request, rule }) {
    const { tabId, url } = request;
    const kind = rule.rulesetId;
    if (tabId < 0 || !['ads', 'privacy'].includes(kind)) return;
    const host = new URL(url).hostname;
    if (!host || host.length > 253) return;
    if (!pending.size) timer = setTimeout(flush, 120);
    if (!pending.has(tabId)) {
      const tab = chrome.tabs
        .get(tabId)
        .then((t) => (t.incognito ? null : hostOf(t.url)))
        .catch(() => null);
      pending.set(tabId, { tab, hits: [] });
    }
    pending.get(tabId).hits.push({ host, kind, id: rule.ruleId, date: day() });
  }
  function reset(tabId, closed) {
    flush();
    enqueue(async () => {
      await session.remove(prefix + tabId);
      if (!closed) await badge(tabId, 0);
    });
  }
  if (available) {
    dnr.onRuleMatchedDebug.addListener(matched);
    chrome.tabs.onUpdated.addListener((tabId, change) => {
      if (change.status === 'loading') reset(tabId, false);
    });
    chrome.tabs.onRemoved.addListener((tabId) => reset(tabId, true));
    chrome.runtime.onStartup.addListener(() => enqueue(daily));
  }
  function clear() {
    flush();
    return enqueue(async () => {
      const keys = Object.keys(await session.get()).filter((k) => k.startsWith(prefix));
      await session.remove(keys);
      await local.remove('daily');
      await Promise.all(keys.map((k) => badge(Number(k.slice(prefix.length)), 0)));
    });
  }
  // topDomains includes subdomains. Never install an unscoped rule on older Chrome.
  const valid = (host) =>
    typeof host === 'string' && host.length <= 253 && /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(host);
  const exception = (r) => r.action.type === 'allow' && r.condition.topDomains?.length === 1;
  async function read(tabId, host) {
    flush();
    return enqueue(async () => {
      const current = await page(tabId, host);
      const today = await daily();
      sort(current.domains);
      today.sites = sort(today.sites).slice(0, 10);
      const exceptions = (await dnr.getDynamicRules())
        .filter(exception)
        .map((r) => ({
          site: r.condition.topDomains[0],
          host: r.condition.requestDomains[0],
          id: r.id,
        }));
      return { current, today, exceptions, available, canAllow: canAllow && valid(host) };
    });
  }
  async function allow(tabId, host, target) {
    const { current, exceptions } = await read(tabId, host);
    if (
      !canAllow ||
      !valid(host) ||
      !valid(target) ||
      !current.domains.some((r) => r.host === target)
    )
      throw Error('Unknown destination');
    if (exceptions.some((r) => r.site === host && r.host === target)) return;
    const rules = await dnr.getDynamicRules();
    const id = Math.max(0, ...rules.map((r) => r.id)) + 1;
    await dnr.updateDynamicRules({
      addRules: [
        {
          id,
          priority: 50,
          action: { type: 'allow' },
          condition: {
            topDomains: [host],
            requestDomains: [target],
            regexFilter: '^(https?|wss?)://' + target.replaceAll('.', '\\.') + '(:[0-9]+)?/',
            excludedResourceTypes: ['main_frame'],
          },
        },
      ],
    });
  }
  async function revoke({ id, site, target }) {
    const rule = (await dnr.getDynamicRules()).find((r) => r.id === id);
    if (
      !rule ||
      !exception(rule) ||
      rule.condition.topDomains[0] !== site ||
      rule.condition.requestDomains[0] !== target
    )
      throw Error('Unknown exception');
    await dnr.updateDynamicRules({ removeRuleIds: [id] });
  }
  return { read, clear, allow, revoke, available };
})();
