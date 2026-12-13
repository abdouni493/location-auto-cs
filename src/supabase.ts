import { createClient } from '@supabase/supabase-js'

/**
 * Supabase project used by the whole application (back-office + public site).
 *
 * The anon key is a PUBLIC key (it is shipped to every browser anyway); what a
 * visitor or a worker may read/write is decided by the Row Level Security
 * policies created by `supabase_full_setup.sql`.
 *
 * The project is fixed here on purpose: an old VITE_SUPABASE_URL left in a
 * hosting dashboard (Vercel…) must not silently reconnect the app to the
 * previous database. To point the app at another project, change these two
 * constants.
 */
export const SUPABASE_URL = 'https://cbcnhbhqhzcaswzoxclu.supabase.co'
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNiY25oYmhxaHpjYXN3em94Y2x1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcxNzI0ODIsImV4cCI6MjExMjc0ODQ4Mn0.J_mx8z6Sms9yTzfx0_CB5viCCRyov4w8XZjs6wgJ-kc'

/** localStorage key of the Supabase Auth session. */
export const SUPABASE_AUTH_STORAGE_KEY = 'sb-cbcnhbhqhzcaswzoxclu-auth-token'

/**
 * Standard Supabase Auth client: the session (admin or worker) is persisted in
 * localStorage and its token is refreshed automatically, so every request is
 * sent as the logged-in user and RLS recognises him — even after a page reload.
 */
export const supabase: any = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: SUPABASE_AUTH_STORAGE_KEY,
    storage: typeof window !== 'undefined' ? window.localStorage : undefined,
  },
})

// The configuration is embedded, so it is always present.
export const supabaseConfigured = true
