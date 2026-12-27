# Clearleaf

A Manifest V3 extension for Chrome that blocks ad requests, collapses empty ad slots, and lets you hide individual distractions. Settings stay in your browser.

[Download Clearleaf 1.3.0](https://github.com/CalvinKirs/clearleaf/releases/download/v1.3.0/Clearleaf-1.3.0.zip) · [Releases](https://github.com/CalvinKirs/clearleaf/releases) · [Report a problem](https://github.com/CalvinKirs/clearleaf/issues)

<img align="right" src="preview.png" alt="Clearleaf showing per-site controls and the element picker" width="300">

## Install

1. Download the release ZIP and extract it to a permanent folder.
2. Open `chrome://extensions` in Chrome 120 or later and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted `Clearleaf` folder containing `manifest.json`.
4. Pin Clearleaf to the toolbar and reload any open pages.

If you cloned this repository, select the [extension](extension) directory directly. The compiled rules are included.

To update, replace the files in the same folder, click **Reload** on the extension card, and refresh your tabs. Keep the folder in place to preserve your site settings.

## Use Clearleaf

- **Site protection** pauses or resumes filtering on the current hostname. Reload to apply network changes.
- **Collapse ad slots** removes leftover ad containers. Turn it off if content disappears.
- **Hide promotions** reduces app prompts and promotional overlays. Turn it on only where you want it.
- **Block third-party trackers** applies across all protected sites.

<br clear="right">

### See what was blocked

Click **Activity** on a regular website. **This page** groups blocked requests by destination and shows whether an ad or tracker rule matched. **Today** shows local-day totals and the ten sites with the most blocks. The numbers count network requests, including repeats. Hidden page elements and allowed requests are excluded.

Choose **Allow** beside a destination, check the scope, confirm and reload. This allows that exact destination on the current hostname and its subdomains. Use **Revoke** to undo it. Scoped exceptions require Chrome 145 or later. **Clear stats** resets all activity without removing exceptions or other settings.

Detailed feedback uses Chrome's [unpacked extension API](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest#event-onRuleMatchedDebug). Reload open pages after installing or updating. Requests blocked before the listener starts cannot be recovered.

[View the Activity panel with sample requests](activity.png)

### Hide an element

Click **Pick an element to hide** and select an item. Use **Select parent** to expand the highlighted area. Press **Esc** to cancel.

Choose **Hide once** for the current page or **Always hide here** to save a selector for this hostname. You have eight seconds to undo either action. Remove a saved rule at any time under **Hidden on this site**.

## Privacy and limits

Chrome applies packaged network rules through `declarativeNetRequest`. Clearleaf uses HTTP and HTTPS site access to apply styles and identify elements you select. It stores preferences, site exceptions, and custom selectors locally. A selector can contain element IDs or class names.

Clearleaf has no analytics, remote filtering service, or paid allowlist. The extension does not upload browsing history or page content.

Activity skips incognito tabs. It keeps up to 150 destination hostnames per page in session memory until the tab reloads, navigates or closes. Today's totals and the first 2,000 site hostnames with blocks stay in local storage until the next use after local midnight or until cleared. Counts continue past the display limits. Activity never saves URL paths, queries or page titles. Chrome restricts extensions on internal pages and the Chrome Web Store. Native promotions and ads embedded in video streams may remain visible.

## Develop

Use Node.js 22 or later, npm, and the `zip` and `unzip` utilities. The browser tests run in isolated profiles.

```sh
npm ci
npx playwright install chromium
npm test
```

`npm test` builds the rules, packages a temporary ZIP, extracts it, and checks the extracted extension against local fixtures. Set `CHROME` to the executable path of a Chrome for Testing build to use a specific browser.

| Command | Purpose |
| --- | --- |
| `npm run build` | Rebuild packaged rules from the pinned snapshots. |
| `npm run package` | Create a versioned ZIP from the current extension directory. |
| `npm test -- /path/to/archive.zip` | Test an existing ZIP. |
| `npm run preview` | Capture the popup on a simulated example site. |
| `npm run bench` | Measure a synthetic long page. Set `PREVIOUS_PATH` to compare an older unpacked build. |
| `npm run live` | Visit public sites and record screenshots and network observations. |
| `npm run live:quiet` | Compare promotion controls on the same live document. |

The two live commands contact external websites and save their output under the ignored `research/` directory. Review screenshots and request details before sharing them.

## Filter data and license

The [MIT License](LICENSE) covers Clearleaf's original code. The bundled EasyList, EasyList China, and EasyPrivacy snapshots and derived filter data carry separate [CC BY-SA 3.0 terms and attribution](extension/rules/NOTICE.txt).

The [build script](tools/build.mjs) reads the compressed snapshots in [sources](sources), selects supported filters, groups compatible domains, and preserves site-specific exceptions. Multilingual match strings remain intact so the English interface can filter sites in other languages. The browser never downloads replacement lists on its own.
