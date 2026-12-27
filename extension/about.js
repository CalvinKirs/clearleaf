fetch('rules/meta.json')
  .then((r) => r.json())
  .then((meta) => {
    const date = meta.versions[0].replace(/^(....)(..)(..).*$/, '$1-$2-$3');
    const version = chrome.runtime.getManifest().version;
    document.getElementById('version').textContent = `Version ${version} · Filter snapshot ${date}`;
    document.getElementById('coverage').textContent =
      `The bundle also includes ${meta.generic} general hiding rules and ${meta.privacy.filters} tracker path rules. It includes element-specific exceptions for ${meta.exceptions} hostnames.`;
    for (const [key, n] of Object.entries({
      ads: meta.ads.domains,
      privacy: meta.privacy.domains,
      css: meta.selectors,
    })) {
      document.getElementById(key).textContent = n.toLocaleString('en-US');
    }
  });
