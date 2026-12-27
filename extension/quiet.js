// Only applied when the current host has explicitly opted in. A standard login
// form, consent control, menu, or generic overlay is never a match by itself.
function quietCSS(host) {
  const banner =
    '.app-download-banner,.open-app-banner,.download-app-banner,.smart-app-banner,.app-install-banner,.open-in-app-bar,.app-promo-banner';
  const promo = ':is(.promo-modal,.app-promotion-modal,.app-download-popup,.open-app-popup)';
  const sensitive =
    'form,input,textarea,select,dialog,[role="dialog"],[aria-modal="true"],[role="main"],main,[contenteditable="true"]';
  const guard = `:not(${sensitive}):not(:has(${sensitive}))`;
  const lock = 'body:is(.promo-open,.app-promo-open,.app-download-open)';
  // Only undo a named promotion lock if its own dedicated direct-child overlay
  // exists. Restore the site's lock as soon as another modal or form is present.
  const canScroll = `${lock}:has(> ${promo}):not(:has(dialog[open],[aria-modal="true"],[role="dialog"],[popover]:popover-open,> ${promo} :is(${sensitive}))):not(:has(> ${promo}:is(${sensitive})))`;
  let css = `
    :is(${banner})${guard}, ${promo}${guard},
    ${promo}${guard} + .promo-backdrop${guard},
    ${lock} > .promo-backdrop${guard}:has(+ ${promo}):not(:has(+ ${promo} :is(${sensitive}))):not(:has(+ ${promo}:is(${sensitive}))) {
      display:none!important
    }
    ${canScroll} { overflow-y:auto!important }
  `;
  if (host === 'www.bilibili.com')
    css += `
    .header-avatar-unlogin-wrap:not(:hover):not(:focus-within) .v-popover:has(.login-panel-popover)${guard} {
      display:none!important
    }`;
  if (host === 'news.qq.com') css += `#download-btn-wrapid:has(a)${guard}{display:none!important}`;
  if (host === 'www.w3schools.com')
    css += `
    #tnb-adventure-badge.tnb-adventure-badge,
    #main .quest-nextprev > a.quest-entry[href^="/adventure/"],
    #main .cert-section:has(> .cert-card) > .cert-info.adv-promo${guard},
    #right a#upperfeatureshowcaselink:has(#upperfeatureshowcase) {
      display:none!important
    }`;
  return css;
}
