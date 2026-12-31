// Public connection details for the signing page. The anon key is public by design:
// the agreement function only lets this page read the blank agreement and submit a signature.
export const SUPABASE_URL = 'https://vjfmgwshksvrwzeufgtf.supabase.co';
export const ANON_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZqZm1nd3Noa3N2cnd6ZXVmZ3RmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgwNTIwMzYsImV4cCI6MjExMzYyODAzNn0.J52vgGoGbJgf1CXMkrRU7AJTJBV-um8hgwFxkvtS9G4';
// DocuSeal shared link for the same agreement, kept as a backup way to sign
export const DOCUSEAL_LINK = 'https://docuseal.com/d/egXgXqfLdTj9FR';
