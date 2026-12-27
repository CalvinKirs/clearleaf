const $ = (id) => document.getElementById(id);
let tabId,
  host,
  state,
  needsReload = false;
async function request(type, body = {}) {
  const result = await chrome.runtime.sendMessage({ type, tabId, host, ...body });
  if (!result?.ok) throw Error(type);
  return result.data;
}
function notice(message, refresh = true, applied = false) {
  $('notice').classList.toggle('applied', applied);
  $('notice').hidden = false;
  $('message').textContent = message;
  $('reload').hidden = !refresh;
}
function render() {
  $('status').textContent = state.enabled ? 'Protection on' : 'Site paused';
  $('site').checked = state.enabled;
  $('cosmetic').checked = state.cosmetic;
  $('quiet').checked = state.quiet;
  $('privacy').checked = state.privacy;
  $('count').textContent = state.custom.length;
  const list = $('list');
  list.replaceChildren();
  if (!state.custom.length) {
    const empty = document.createElement('div');
    empty.textContent = 'Elements you hide on this site will appear here.';
    list.append(empty);
  }
  for (const selector of state.custom.slice().reverse()) {
    const row = document.createElement('div');
    const code = document.createElement('code');
    code.textContent = code.title = selector;
    const button = document.createElement('button');
    button.textContent = 'Restore';
    button.onclick = () => change('remove', { selector });
    row.append(code, button);
    list.append(row);
  }
  lock(false);
}
function lock(busy) {
  for (const control of document.querySelectorAll('#controls input,#controls button,#reload'))
    control.disabled = busy;
  if (!busy) {
    $('cosmetic').disabled = $('quiet').disabled = !state.enabled;
    $('pick').disabled = !state.enabled || needsReload;
  }
}
async function change(type, body) {
  lock(true);
  try {
    await request(type, body);
    state = await request('state');
    if (['quiet', 'cosmetic', 'remove'].includes(type)) {
      const updated = await chrome.tabs
        .sendMessage(tabId, { type: 'sync', host }, { frameId: 0 })
        .catch(() => false);
      needsReload ||= !updated;
    } else needsReload = true;
    if (needsReload) notice('Reload to apply all changes.');
    else notice(type === 'remove' ? 'Rule removed.' : 'Applied to this page.', false, true);
  } catch {
    notice('Could not save. Reopen Clearleaf and try again.', false);
  }
  render();
}
async function setup() {
  $('version').textContent = 'v' + chrome.runtime.getManifest().version;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab.id;
  const url = new URL(tab.url || 'about:blank');
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.hostname === 'chromewebstore.google.com' ||
    (url.hostname === 'chrome.google.com' && url.pathname.startsWith('/webstore'))
  ) {
    $('status').textContent = 'Unavailable';
    $('host').textContent = 'Open an HTTP or HTTPS page.';
    $('activity').hidden = $('saved').hidden = true;
    return;
  }
  host = url.hostname;
  $('host').textContent = $('host').title = host;
  state = await request('state');
  render();
  if (!tab.incognito)
    await refreshStats().catch(() => {
      $('activity').hidden = true;
    });
  else $('activity').hidden = true;
}
for (const type of ['site', 'privacy', 'cosmetic', 'quiet']) {
  $(type).onchange = () => change(type, { on: $(type).checked });
}
$('pick').onclick = async () => {
  try {
    if (!(await chrome.tabs.sendMessage(tabId, { type: 'pick', host }, { frameId: 0 })))
      throw Error();
    window.close();
  } catch {
    notice('Reload the page and try again.');
  }
};
$('reload').onclick = async () => {
  try {
    if (new URL((await chrome.tabs.get(tabId)).url).hostname !== host) throw Error();
    await chrome.tabs.reload(tabId);
    window.close();
  } catch {
    notice('The page changed. Reopen Clearleaf.', false);
  }
};
setup().catch(() => {
  $('status').textContent = 'Disconnected';
  notice('Reopen Clearleaf or check site access.', false);
});

let stats,
  todayView = false,
  selected,
  working = false;
const sum = (r) => r.ads + r.privacy;
const number = (n) => n.toLocaleString('en-US');
function node(tag, text, cls = '') {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}
function breakdown(row) {
  return [
    row.ads && number(row.ads) + (row.ads === 1 ? ' ad' : ' ads'),
    row.privacy && number(row.privacy) + (row.privacy === 1 ? ' tracker' : ' trackers'),
  ]
    .filter(Boolean)
    .join(' · ');
}
function entry(row, detail, action, fn) {
  const el = node('div', '', 'entry');
  const info = node('div', '');
  info.append(node('div', row.host), node('small', detail));
  el.append(info);
  if (action) {
    const btn = node('button', action);
    btn.onclick = fn;
    el.append(btn);
  } else el.append(node('b', number(sum(row))));
  return el;
}
function displayStats() {
  const { current, today, exceptions, canAllow } = stats;
  $('pageTotal').textContent = number(sum(current));
  $('dayTotal').textContent = number(sum(today));
  if ($('report').hidden) return;
  const row = todayView ? today : current;
  $('adLabel').textContent = row.ads === 1 ? 'Ad' : 'Ads';
  $('trackerLabel').textContent = row.privacy === 1 ? 'Tracker' : 'Trackers';
  $('adCount').textContent = number(row.ads);
  $('trackerCount').textContent = number(row.privacy);
  $('meter').classList.toggle('zero', !sum(row));
  $('meter').firstElementChild.style.width = (100 * row.ads) / (sum(row) || 1) + '%';
  $('current').setAttribute('aria-pressed', !todayView);
  $('today').setAttribute('aria-pressed', todayView);
  $('heading').textContent = todayView ? 'Top sites by blocked requests' : 'Blocked domains';
  $('domains').hidden = todayView;
  $('ranking').hidden = !todayView;
  $('approval').hidden = !selected;
  $('allowed').hidden = !exceptions.length;
  $('exceptions').replaceChildren(
    ...exceptions.map((r) =>
      entry(r, 'On ' + r.site + ' and subdomains', 'Revoke', () =>
        editStats('revoke', { id: r.id, site: r.site, target: r.host }),
      ),
    ),
  );
  const list = todayView ? $('ranking') : $('domains');
  const items = todayView ? today.sites : current.domains;
  list.replaceChildren(
    ...items.map((r) => {
      const allowed = exceptions.some(
        (e) => e.host === r.host && (host === e.site || host.endsWith('.' + e.site)),
      );
      const allow =
        !todayView && canAllow && !allowed && /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(r.host);
      const reason = todayView
        ? breakdown(r)
        : [
            r.ads && 'Ad filter × ' + number(r.ads),
            r.privacy && 'Tracker filter × ' + number(r.privacy),
          ]
            .filter(Boolean)
            .join(' · ');
      return entry(
        r,
        reason + (allowed && !todayView ? ' · Allowed now' : ''),
        allow ? 'Allow' : '',
        () => {
          selected = r.host;
          $('scope').textContent =
            'Allow all requests to ' +
            selected +
            ' on ' +
            host +
            ' and its subdomains? This can let ads or trackers through.';
          $('approval').hidden = false;
          $('cancelAllow').focus();
        },
      );
    }),
  );
  if (!items.length)
    list.append(
      node('p', todayView ? 'No requests blocked today.' : 'No requests blocked on this page.'),
    );
  else if (!todayView && items.reduce((s, r) => s + sum(r), 0) < sum(row))
    list.append(node('p', 'Showing the first 150 domains.'));
}
async function refreshStats() {
  const next = await request('activity');
  if (!next.available) {
    $('activity').hidden = true;
    return;
  }
  $('activity').disabled = false;
  if (JSON.stringify(next) === JSON.stringify(stats)) return;
  stats = next;
  displayStats();
}
async function editStats(type, body = {}) {
  if (working) return;
  working = true;
  $('report').inert = true;
  try {
    await request(type, body);
    selected = null;
    $('approval').hidden = true;
    if (type !== 'clearStats') needsReload = true;
    notice(
      type === 'clearStats' ? 'Statistics cleared.' : 'Reload to apply the change.',
      needsReload,
      !needsReload,
    );
    await refreshStats();
  } catch {
    notice('Could not update. Reopen Clearleaf and try again.', false);
  } finally {
    $('report').inert = false;
    working = false;
  }
}
$('activity').onclick = () => {
  const opening = $('report').hidden;
  $('activityTitle').textContent = opening ? 'Back' : 'Activity';
  $('report').hidden = !opening;
  $('controls').hidden = opening;
  $('activity').setAttribute('aria-expanded', opening);
  selected = null;
  todayView = false;
  displayStats();
};
for (const view of ['current', 'today'])
  $(view).onclick = () => {
    selected = null;
    todayView = view === 'today';
    displayStats();
  };
$('clearStats').onclick = () => editStats('clearStats');
$('cancelAllow').onclick = () => {
  selected = null;
  $('approval').hidden = true;
};
$('confirmAllow').onclick = () => editStats('allow', { target: selected });
setInterval(() => {
  if (stats && !working && !selected && !document.hidden) refreshStats().catch(() => {});
}, 1500);
