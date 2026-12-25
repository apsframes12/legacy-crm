// Google Drive for the Legacy apps: pick photos and videos from Drive and open them without copying them into Supabase.
// The same file lives in legacy-studio and legacy-crm. Change it in one, copy it to the other.
// Needs a free Google Cloud OAuth client ID and a browser API key (both public, restricted to apsframes12.github.io).
// Uses the drive.file permission: the apps only see files the person picks, never the rest of their Drive.
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
let token = null, tokenExp = 0, loading = null;

export const driveReady = cfg => !!(cfg?.clientId && cfg?.apiKey);
export const driveView = id => `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;
export const driveThumb = (id, w = 400) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${w}`;
export const isDrivePath = p => /^drive:/.test(p || '');
export const drivePathId = p => String(p || '').replace(/^drive:/, '');

function script(src) {
  return new Promise((ok, no) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const s = document.createElement('script'); s.src = src; s.async = true; s.onload = ok; s.onerror = () => no(new Error('Google didn\'t load. Check your connection.')); document.head.appendChild(s);
  });
}
function load() {
  return loading ||= (async () => {
    await Promise.all([script('https://accounts.google.com/gsi/client'), script('https://apis.google.com/js/api.js')]);
    await new Promise((ok, no) => window.gapi.load('picker', { callback: ok, onerror: () => no(new Error('Google Picker didn\'t load.')) }));
  })().catch(e => { loading = null; throw e; });
}
/* Ask Google for a short-lived access token. Must start from a click, since Google opens a sign-in popup. */
export async function driveToken(cfg, { quiet = false } = {}) {
  if (token && Date.now() < tokenExp) return token;
  if (quiet) return null;
  await load();
  return new Promise((ok, no) => {
    const tc = window.google.accounts.oauth2.initTokenClient({
      client_id: cfg.clientId, scope: SCOPE,
      callback: r => { if (r.error) return no(new Error(r.error === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in failed: ' + r.error)); token = r.access_token; tokenExp = Date.now() + (Number(r.expires_in || 3600) - 60) * 1000; ok(token); },
      error_callback: e => no(new Error(e?.type === 'popup_closed' ? 'Google sign-in was closed.' : 'Google sign-in didn\'t open. Allow pop-ups for this site and try again.'))
    });
    tc.requestAccessToken({ prompt: '' });
  });
}
/* Open the Google Picker. Returns [{ id, name, mimeType, size, url }]. kinds: 'image', 'video' or both. */
export async function pickFromDrive(cfg, { kinds = ['image', 'video'], multiple = true } = {}) {
  if (!driveReady(cfg)) throw new Error('Google Drive isn\'t set up yet.');
  const tok = await driveToken(cfg);
  const G = window.google.picker;
  const mimes = [...(kinds.includes('image') ? ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/gif'] : []), ...(kinds.includes('video') ? ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v'] : [])].join(',');
  const appId = String(cfg.clientId).split('-')[0];
  return new Promise(ok => {
    const view = new G.DocsView(G.ViewId.DOCS).setMimeTypes(mimes).setIncludeFolders(true).setSelectFolderEnabled(false);
    let b = new G.PickerBuilder().addView(view).addView(new G.DocsUploadView()).setOAuthToken(tok).setDeveloperKey(cfg.apiKey).setAppId(appId)
      .setOrigin(location.protocol + '//' + location.host).setTitle('Pick from Google Drive')
      .setCallback(d => {
        if (d.action === G.Action.PICKED) ok((d.docs || []).map(x => ({ id: x.id, name: x.name, mimeType: x.mimeType, size: Number(x.sizeBytes || 0), url: x.url })));
        else if (d.action === G.Action.CANCEL) ok([]);
      });
    if (multiple) b = b.enableFeature(G.Feature.MULTISELECT_ENABLED);
    b.build().setVisible(true);
  });
}
/* Download a Drive file into the browser. */
export async function driveBlob(cfg, id, { quiet = false } = {}) {
  const tok = await driveToken(cfg, { quiet }); if (!tok) return null;
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: 'Bearer ' + tok } });
  if (r.status === 401) { token = null; if (quiet) return null; return driveBlob(cfg, id); }
  if (!r.ok) throw new Error(r.status === 404 ? 'Google Drive won\'t open that file for this Google account. Pick it once with Pick from Google Drive, or ask whoever owns it to share it.' : 'Google Drive didn\'t send the file (' + r.status + ').');
  return r.blob();
}
