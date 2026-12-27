(() => {
  async function call(type, body = {}) {
    const result = await chrome.runtime.sendMessage({ type, ...body });
    if (!result?.ok) throw Error(type);
    return result.data;
  }
  let applied = null,
    ready = Promise.resolve(false);
  // Serialize updates per document. A toolbar action can arrive during first paint.
  function sync() {
    ready = ready
      .then(async () => {
        applied = await call('sync', { previous: applied });
        return applied.enabled;
      })
      .catch(() => false);
    return ready;
  }
  sync();
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) sync();
  });

  // Use stable, readable hooks. Structural fallback includes ancestor names and classes.
  function selectorFor(el) {
    const safe = (s) => /^[a-zA-Z_][\w-]{0,79}$/.test(s);
    const unique = (s) => document.querySelectorAll(s).length === 1 && el.matches(s);
    const path = [];
    let hasClass = false;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (safe(n.id)) {
        const candidate = ['#' + n.id, ...path].join(' > ');
        if (unique(candidate)) return candidate;
      }
      let part = n.localName;
      if (!safe(part)) return;
      const classes = [...n.classList]
        .filter(safe)
        .filter((c) => !/^(?:active|selected|hover|focus|open|show|visible)$/i.test(c))
        .slice(0, 3);
      if (classes.length) {
        part += '.' + classes.join('.');
        hasClass = true;
      }
      path.unshift(part);
      if (classes.length && unique(path.join(' > '))) return path.join(' > ');
      const peers = [...n.parentElement.children].filter((x) => x.localName === n.localName);
      if (peers.length > 1) path[0] += ':nth-of-type(' + (peers.indexOf(n) + 1) + ')';
    }
    const fallback = 'body > ' + path.join(' > ');
    return path.length && hasClass && unique(fallback) ? fallback : null;
  }

  // Temporary choices never enter extension storage. Only restore a display value
  // if the page hasn't already changed it while the undo prompt was open.
  function temporary(el) {
    const value = el.style.getPropertyValue('display');
    const priority = el.style.getPropertyPriority('display');
    el.style.setProperty('display', 'none', 'important');
    return () => {
      if (el.style.display === 'none' && el.style.getPropertyPriority('display') === 'important') {
        el.style.setProperty('display', value, priority);
      }
    };
  }

  let cancel, dismiss;
  function confirmation(text, undo) {
    dismiss?.();
    const host = document.createElement('div');
    host.style.cssText =
      'all:initial!important;display:block!important;position:fixed!important;bottom:22px!important;left:50%!important;transform:translateX(-50%)!important;z-index:2147483647!important';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      div{font:14px/1.5 system-ui,sans-serif;display:flex;align-items:center;gap:18px;
      padding:10px 16px;color:#fff;background:#103e36;border-radius:14px;box-shadow:0 5px 25px #001c2633;white-space:nowrap}
      button{font:inherit;font-weight:600;border:0;padding:4px;cursor:pointer;background:none;color:#c6f6ad}
    </style><div role="status"><span></span><button>Undo</button></div>`;
    root.querySelector('span').textContent = text;
    document.documentElement.append(host);
    const close = () => {
      clearTimeout(timer);
      host.remove();
      if (dismiss === close) dismiss = null;
    };
    const timer = setTimeout(close, 8000);
    dismiss = close;
    root.querySelector('button').onclick = async (e) => {
      if (!e.isTrusted) return;
      e.currentTarget.disabled = true;
      try {
        await undo();
        close();
      } catch {
        root.querySelector('span').textContent = 'Restore this item in Clearleaf.';
      }
    };
  }

  function pick() {
    cancel?.();
    dismiss?.();
    const box = document.createElement('div');
    box.style.cssText =
      'all:initial!important;display:block!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important';
    const root = box.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      *{box-sizing:border-box}
      #shield{position:fixed;inset:0;pointer-events:auto;cursor:crosshair}
      #ring{position:fixed;display:none;outline:2px solid #16ad7b;background:#32ce8e29;border-radius:5px;box-shadow:0 0 0 99999px #0a29292e}
      aside{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);display:flex;align-items:center;
        width:max-content;max-width:96vw;flex-wrap:wrap;gap:9px;padding:10px 12px 10px 18px;
        background:#103e36;color:white;border-radius:16px;box-shadow:0 6px 30px #001c2666;
        pointer-events:auto;font:14px/1.5 system-ui,sans-serif}
      span{padding-right:6px}button{font:inherit;cursor:pointer;padding:6px 11px;border:0;border-radius:9px;
        color:white;background:#ffffff20}button:hover{background:#ffffff40}#save{background:#c6f6ad;color:#144031}
      button:disabled{opacity:.5}button[hidden]{display:none}
    </style><div id="shield"></div><div id="ring"></div><aside><span>Click an element to hide</span><button id="up" hidden>Select parent</button>
      <button id="again" hidden>Pick again</button><button id="once" hidden>Hide once</button><button id="save" hidden>Always hide here</button><button id="exit">Cancel · Esc</button></aside>`;
    document.documentElement.append(box);
    const $ = (s) => root.querySelector(s);
    const controller = new AbortController();
    const listen = (event, fn) =>
      window.addEventListener(event, fn, { capture: true, signal: controller.signal });
    let chosen, hovered;
    const shield = $('#shield');
    cancel = () => {
      controller.abort();
      box.remove();
      cancel = null;
    };
    const eligible = (el) =>
      el &&
      el !== box &&
      el !== document.body &&
      el !== document.documentElement &&
      !el.matches('main,[role="main"]') &&
      !el.contains(box) &&
      !el.querySelector('main,[role="main"]');
    function paint(el) {
      const ring = $('#ring');
      ring.style.display = el ? 'block' : 'none';
      if (!el) return;
      const r = el.getBoundingClientRect();
      Object.assign(ring.style, {
        top: r.top + 'px',
        left: r.left + 'px',
        width: r.width + 'px',
        height: r.height + 'px',
      });
    }
    function select(el) {
      chosen = el;
      paint(el);
      for (const button of root.querySelectorAll('button:not(#exit)')) button.hidden = !el;
      $('#up').disabled = !eligible(el?.parentElement);
      $('span').textContent = el ? 'Selected' : 'Click an element to hide';
    }
    function hit(e) {
      const el = document.elementsFromPoint(e.clientX, e.clientY).find((node) => node !== box);
      return eligible(el) ? el : null;
    }
    shield.addEventListener('pointermove', (e) => {
      if (!chosen) {
        hovered = hit(e);
        paint(hovered);
      }
    });
    for (const evt of [
      'pointerdown',
      'pointerup',
      'mousedown',
      'mouseup',
      'click',
      'auxclick',
      'touchstart',
    ]) {
      shield.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (evt === 'click' && e.isTrusted) select(hit(e));
      });
    }
    listen('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        cancel();
      }
    });
    for (const evt of ['scroll', 'resize']) listen(evt, () => paint(chosen || hovered));
    $('#exit').onclick = cancel;
    $('#up').onclick = () => select(chosen.parentElement);
    $('#again').onclick = () => select(null);
    $('#once').onclick = (e) => {
      if (!e.isTrusted || !chosen?.isConnected) return;
      const undo = temporary(chosen);
      cancel();
      confirmation('Hidden until you reload.', undo);
    };
    $('#save').onclick = async (e) => {
      if (!e.isTrusted) return;
      if (!chosen?.isConnected) return select(null);
      const selector = selectorFor(chosen);
      if (!selector || selector.length > 512) {
        $('span').textContent = 'Select a parent or hide once.';
        return;
      }
      $('#save').disabled = $('#once').disabled = true;
      const closePicker = cancel;
      try {
        await call('save', { selector });
        if (!(await sync())) throw Error('Update failed');
        if (cancel === closePicker) {
          closePicker();
          confirmation('Hidden on this site.', async () => {
            await call('undo', { selector });
            await sync();
          });
        }
      } catch {
        $('span').textContent = 'Could not hide this item. Check rules or reload.';
        $('#save').disabled = $('#once').disabled = false;
      }
    };
  }
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.url !== chrome.runtime.getURL('popup.html') || msg.host !== location.hostname)
      return;
    if (msg.type === 'sync') {
      sync().then(respond);
      return true;
    }
    if (msg.type === 'pick') {
      ready.then((ok) => {
        if (ok) pick();
        respond(ok);
      });
      return true;
    }
  });
})();
