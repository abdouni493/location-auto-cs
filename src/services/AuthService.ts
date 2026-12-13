/**
 * Authentication for the back-office.
 *
 * Admin AND workers are real Supabase Authentication accounts (auth.users),
 * created by the SQL functions `create_first_admin` (login page button) and
 * `admin_create_worker` (Team interface). Everybody signs in with
 * supabase.auth.signInWithPassword; the role and the permissions are then read
 * from the database with the `get_my_access()` RPC.
 */
import { supabase } from '../supabase';
import type { Language, User, UserRole } from '../types';
import { normalizePermissions } from '../permissions';

interface AccessRow {
  user_id: string;
  email?: string;
  role: string;
  full_name?: string;
  username?: string;
  avatar?: string;
  worker_id?: string;
  is_active?: boolean;
  permissions?: unknown;
}

const STAFF_ROLES: UserRole[] = ['admin', 'worker', 'driver'];

const toUser = (a: AccessRow): User => ({
  id: a.user_id,
  workerId: a.worker_id || undefined,
  name: a.full_name || a.username || a.email || '',
  email: a.email || '',
  username: a.username || '',
  role: a.role as UserRole,
  avatar: a.avatar || '',
  permissions: a.role === 'admin' ? {} : normalizePermissions(a.permissions),
});

/** Maps the RPC/auth error codes to a readable message. */
export const authErrorMessage = (raw: string | undefined, lang: Language): string => {
  const m = raw || '';
  const tr = (fr: string, ar: string) => (lang === 'fr' ? fr : ar);
  if (m.includes('ADMIN_ALREADY_EXISTS'))
    return tr('Un compte administrateur existe déjà. Connectez-vous.', 'يوجد حساب مدير بالفعل. سجّل الدخول.');
  if (m.includes('EMAIL_TAKEN'))
    return tr('Cet e-mail est déjà utilisé par un autre compte.', 'هذا البريد الإلكتروني مستخدم بالفعل.');
  if (m.includes('USERNAME_TAKEN'))
    return tr("Ce nom d'utilisateur est déjà pris.", 'اسم المستخدم مستخدم بالفعل.');
  if (m.includes('PASSWORD_TOO_SHORT'))
    return tr('Le mot de passe doit contenir au moins 6 caractères.', 'يجب أن تحتوي كلمة المرور على 6 أحرف على الأقل.');
  if (m.includes('PASSWORD_REQUIRED'))
    return tr('Saisissez un mot de passe pour créer le compte de connexion.', 'أدخل كلمة مرور لإنشاء حساب الدخول.');
  if (m.includes('INVALID_EMAIL'))
    return tr('Adresse e-mail invalide.', 'بريد إلكتروني غير صالح.');
  if (m.includes('PERMISSION_DENIED'))
    return tr("Vous n'avez pas la permission d'effectuer cette action.", 'ليست لديك صلاحية القيام بهذا الإجراء.');
  if (m.includes('CANNOT_DELETE_SELF'))
    return tr('Vous ne pouvez pas supprimer votre propre compte.', 'لا يمكنك حذف حسابك الخاص.');
  if (m.includes('WORKER_NOT_FOUND'))
    return tr('Compte introuvable.', 'الحساب غير موجود.');
  if (m.includes('WRONG_PASSWORD') || m.includes('Invalid login credentials'))
    return tr('Email / nom d\'utilisateur ou mot de passe incorrect.', 'البريد الإلكتروني أو كلمة المرور غير صحيحة.');
  if (m.includes('Email not confirmed'))
    return tr("Ce compte n'est pas encore confirmé.", 'هذا الحساب غير مؤكد بعد.');
  if (m.includes('ACCOUNT_DISABLED'))
    return tr('Ce compte est désactivé. Contactez l\'administrateur.', 'هذا الحساب معطل. اتصل بالمدير.');
  if (m.includes('NO_ACCESS'))
    return tr("Ce compte n'a accès à aucune interface. Contactez l'administrateur.", 'هذا الحساب ليس له صلاحية الوصول. اتصل بالمدير.');
  if (/Failed to fetch|NetworkError|Load failed/i.test(m))
    return tr('Impossible de joindre le serveur Supabase. Vérifiez votre connexion internet.', 'تعذر الاتصال بخادم Supabase. تحقق من اتصالك بالإنترنت.');
  if (/function .* does not exist|Could not find the function|PGRST202/i.test(m))
    return tr(
      "La base de données n'est pas encore initialisée : exécutez le fichier supabase_full_setup.sql dans l'éditeur SQL de Supabase.",
      'قاعدة البيانات غير مهيأة بعد: نفّذ الملف supabase_full_setup.sql في محرر SQL الخاص بـ Supabase.'
    );
  return m || tr('Une erreur est survenue.', 'حدث خطأ.');
};

export const AuthService = {
  /**
   * true / false once known; null when the database cannot answer
   * (e.g. the SQL setup has not been run yet).
   */
  async adminExists(): Promise<{ exists: boolean | null; error?: string }> {
    const { data, error } = await supabase.rpc('admin_exists');
    if (error) return { exists: null, error: error.message };
    return { exists: data === true };
  },

  /** Reads the role + permissions of the account currently signed in. */
  async loadCurrentUser(): Promise<User | null> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    const { data, error } = await supabase.rpc('get_my_access');
    if (error || !data) {
      console.warn('[Auth] get_my_access failed:', error?.message);
      return null;
    }
    const access = data as AccessRow;
    if (!STAFF_ROLES.includes(access.role as UserRole) || access.is_active === false) {
      return null;
    }
    return toUser(access);
  },

  /** Login with an email OR a username, for the admin and the workers. */
  async signIn(identifier: string, password: string): Promise<User> {
    let email = identifier.trim().toLowerCase();
    if (!email.includes('@')) {
      const { data, error } = await supabase.rpc('get_login_email', { p_identifier: identifier.trim() });
      if (error) throw new Error(error.message);
      if (!data) throw new Error('Invalid login credentials');
      email = data as string;
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);

    const user = await AuthService.loadCurrentUser();
    if (!user) {
      // Valid password but no active staff account behind it.
      const { data } = await supabase.rpc('get_my_access');
      await supabase.auth.signOut();
      throw new Error((data as AccessRow | null)?.is_active === false && (data as AccessRow)?.role !== 'pending'
        ? 'ACCOUNT_DISABLED'
        : 'NO_ACCESS');
    }
    return user;
  },

  /** Login page: creates the very first admin account, then signs it in. */
  async createFirstAdmin(params: { email: string; password: string; fullName: string; username: string }): Promise<User> {
    const { error } = await supabase.rpc('create_first_admin', {
      p_email: params.email.trim(),
      p_password: params.password,
      p_full_name: params.fullName.trim(),
      p_username: params.username.trim(),
    });
    if (error) throw new Error(error.message);
    return AuthService.signIn(params.email, params.password);
  },

  async signOut(): Promise<void> {
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('[Auth] signOut failed:', err);
    }
  },
};
