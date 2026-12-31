import { DOCUSEAL_LINK } from './config.js?v=3';
const $ = id => document.getElementById(id);
const ok = /^https:\/\/(www\.)?docuseal\.(com|co|eu)\/d\/[A-Za-z0-9_-]+$/.test(DOCUSEAL_LINK);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The agreement, shown read-only through DocuSeal so no copy sits on this site
if (ok) $('doc').innerHTML = `<docuseal-form data-src="${esc(DOCUSEAL_LINK)}" data-preview="true" data-with-title="false" data-with-download-button="false"></docuseal-form>`;
else $('doc').innerHTML = '<div class="empty">The agreement opens here once signing is set up.</div>';

// Sign now: DocuSeal's signing form opens on this page
const dlg = $('signdlg');
$('sdclose').onclick = () => dlg.close();
$('signnow').onclick = () => {
  if (!ok) { $('signnote').textContent = 'Signing is being set up. Your agent at Legacy will let you know when it opens.'; return; }
  $('sdbody').innerHTML = `<docuseal-form id="dsform" data-src="${esc(DOCUSEAL_LINK)}" data-with-title="false" data-go-to-last="true"></docuseal-form>`;
  $('sdtab').href = DOCUSEAL_LINK; $('sdtab').hidden = false;
  dlg.showModal();
  $('dsform').addEventListener('completed', () => {
    setTimeout(() => { dlg.close(); document.querySelector('main').innerHTML = '<div class="done"><h2>Signed. <em>Thank you.</em></h2><p>Legacy Sports Advisors will countersign and send you the final copy.</p></div>'; }, 1500);
  });
};
