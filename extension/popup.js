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
  for (const control of document.querySelectorAll('input,button')) control.disabled = busy;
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
    $('saved').hidden = true;
    return;
  }
  host = url.hostname;
  $('host').textContent = $('host').title = host;
  state = await request('state');
  render();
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
