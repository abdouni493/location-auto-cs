import { supabase, SUPABASE_ANON_KEY } from '../supabase';

/**
 * Session helpers.
 *
 * The Supabase client now persists and refreshes its own session (admin and
 * workers alike, see src/supabase.ts), so this service is a thin wrapper kept
 * for the components that already call it.
 */
class SessionService {
  /** Current Supabase session, or null. */
  async getCurrentSession() {
    const { data: { session } } = await supabase.auth.getSession();
    return session || null;
  }

  /**
   * Makes sure requests go out as the logged-in user (needed by RLS for
   * uploads and writes). Refreshes the token when it is about to expire.
   */
  async ensureSupabaseSession(): Promise<boolean> {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return false;
      const now = Math.floor(Date.now() / 1000);
      if ((session.expires_at || 0) > now + 30) return true;
      const { data, error } = await supabase.auth.refreshSession();
      return !error && !!data.session;
    } catch (error) {
      console.warn('[SessionService] ensureSupabaseSession error:', error);
      return false;
    }
  }

  /** Signs the current account out. */
  async invalidateSession(): Promise<void> {
    try {
      await supabase.auth.signOut();
    } catch (error) {
      console.warn('[SessionService] signOut error:', error);
    }
  }

  /** Headers for a raw fetch() made as the logged-in user. */
  async getAuthHeaders(): Promise<Record<string, string>> {
    const session = await this.getCurrentSession();
    return {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${session?.access_token || SUPABASE_ANON_KEY}`,
    };
  }
}

export const sessionService = new SessionService();
