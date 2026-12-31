import { DOCUSEAL_LINK } from './config.js?v=3';
const $ = id => document.getElementById(id);
const ok = /^https:\/\/(www\.)?docuseal\.(com|co|eu)\/d\/[A-Za-z0-9_-]+$/.test(DOCUSEAL_LINK);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The agreement, shown read-only through DocuSeal so no copy sits on this site
$('doc').innerHTML = ok
  ? '<div class="intro"><p><b>What you\'re signing:</b> the Legacy Sports Advisors NIL Management Agreement.</p><p>Tap <b>Sign now</b>, enter your email, and the full agreement opens for you to read before you sign. The date fills in by itself.</p></div>'
  : '<div class="empty">The agreement opens here once signing is set up.</div>';

// Sign now: DocuSeal's signing form opens on this page
const dlg = $('signdlg');
$('sdclose').onclick = () => dlg.close();
$('signnow').onclick = () => {
  if (!ok) { $('signnote').textContent = 'Signing is being set up. Your agent at Legacy will let you know when it opens.'; return; }
  $('sdbody').innerHTML = `<iframe id="dsform" src="${esc(DOCUSEAL_LINK)}" title="Sign the NIL Management Agreement" allow="clipboard-write"></iframe>`;
  $('sdtab').href = DOCUSEAL_LINK; $('sdtab').hidden = false;
  dlg.showModal();
};
