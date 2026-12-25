// Public connection details for the Legacy CRM database.
// The publishable key is meant to be public: every table is protected by
// logins and row-level security, so it can't read anything on its own.
export const SUPABASE_URL = 'https://vjfmgwshksvrwzeufgtf.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_EQAbk-kvdyF48vTxjY6bdA_fvrD7hY8';
export const PF_URL = '../programfit/';
export const STUDIO_URL = '../legacy-studio/';

// Google Drive (optional). Public IDs from a free Google Cloud project, restricted to apsframes12.github.io.
// The same two values go in Legacy Studio's config. Leave empty and the Drive button explains how to turn it on.
export const GOOGLE = { clientId: '', apiKey: '' };
