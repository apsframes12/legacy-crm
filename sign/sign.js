import { DOCUSEAL_LINK } from './config.js?v=3';
const $ = id => document.getElementById(id);
const ok = /^https:\/\/(www\.)?docuseal\.(com|co|eu)\/d\/[A-Za-z0-9_-]+$/.test(DOCUSEAL_LINK);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The agreement, shown read-only through DocuSeal so no copy sits on this site
$('doc').innerHTML = ok
  ? '<div class="intro"><p><b>What you\'re signing:</b> the Legacy Sports Advisors NIL Management Agreement.</p><p>Tap <b>Sign now</b> and the agreement opens in DocuSeal, our signing service. Enter your email, read the full agreement, then sign. The date fills in by itself.</p></div>'
  : '<div class="empty">The agreement opens here once signing is set up.</div>';

// Sign now: DocuSeal's free plan won't load inside another site, so the signing form opens in a new tab
$('signnow').onclick = () => {
  if (!ok) { $('signnote').textContent = 'Signing is being set up. Your agent at Legacy will let you know when it opens.'; return; }
  const w = window.open(DOCUSEAL_LINK, '_blank', 'noopener');
  if (!w) location.href = DOCUSEAL_LINK;
  $('signnote').textContent = 'The agreement opened in a new tab. Come back here any time to open it again.';
};
