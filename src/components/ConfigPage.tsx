/**
 * ══════════════════════════════════════════════════════════════════════════
 * SETTINGS — agence · profil & sécurité · base de données
 * ──────────────────────────────────────────────────────────────────────────
 * L'écran s'appelait « Configuration » et criait en émojis : un titre 🛠️,
 * trois bandeaux dégradés (rouge, bleu, vert) qui se disputaient l'attention,
 * et des labels préfixés 📞 📱 🏦 🖼️ 🔑 🔐. Il est renommé « Settings » et
 * repose maintenant sur les briques du système.
 *
 * TROIS DÉCISIONS :
 *
 *  1. UN SEUL ACCENT PAR ÉCRAN. Les en-têtes de section ne sont plus des
 *     aplats colorés : la couleur est réservée à ce qui agit (le bouton) et
 *     à ce qui prévient (le bandeau d'alerte).
 *
 *  2. L'APERÇU EST LE CONTRÔLE. Logo et photo de profil se changent en
 *     cliquant sur la vignette elle-même ; le bouton reste pour qui ne
 *     devinerait pas. Le cadre est en pointillé tant qu'il est vide.
 *
 *  3. LE DANGER SE DIT AVANT LE CLIC. La restauration écrase la base : son
 *     avertissement est sous le bouton, pas dans la notification d'après.
 *
 * Les formulaires sont en deux colonnes à partir de `lg` : l'ancienne
 * colonne unique faisait défiler sur deux écrans ce qui tient sur un.
 * ══════════════════════════════════════════════════════════════════════════
 */
import React, { useState, useEffect, useRef } from 'react';
import { Language, User } from '../types';
import { motion, AnimatePresence } from 'motion/react';
import {
  Settings,
  Building2,
  ShieldCheck,
  Database,
  Store,
  MessageSquareQuote,
  MapPin,
  Phone,
  Smartphone,
  Landmark,
  Image as ImageIcon,
  Camera,
  UserRound,
  UserCog,
  KeyRound,
  AtSign,
  Lock,
  Save,
  RotateCcw,
  Download,
  Upload,
  CheckCircle2,
  AlertCircle,
  Info,
  CloudUpload,
  History,
  FileJson,
} from 'lucide-react';
import { DatabaseService } from '../services/DatabaseService';
import { supabase } from '../supabase';
import { sessionService } from '../utils/sessionService';
import { hasPermission } from '../permissions';
import {
  PageHeader,
  Section,
  Toolbar,
  SegmentedTabs,
  Field,
  Input,
  Textarea,
  Button,
  Badge,
  Notice,
  LoadingState,
  pageVariants,
  staggerContainer,
  staggerItem,
  springSnappy,
} from './ui';

interface ConfigPageProps {
  lang: Language;
  user: User;
}

export const ConfigPage: React.FC<ConfigPageProps> = ({ lang, user }) => {
  // Agency-wide settings follow the "Paramètres de l'agence" permission;
  // every account can always manage its own profile and password.
  const showAgencyTabs = user.role === 'admin' || (user.permissions?.config?.length ?? 0) > 0;
  const canEditAgency = hasPermission(user, 'config', 'edit');
  const [activeTab, setActiveTab] = useState<'general' | 'profile' | 'database'>(
    showAgencyTabs ? 'general' : 'profile'
  );
  const [loading, setLoading] = useState(true);
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // General Settings - Load from website settings
  const [generalData, setGeneralData] = useState({
    agencyName: '',
    slogan: '',
    address: '',
    phone: '',
    phoneNumber2: '',
    bankNumber: '',
    logo: '',
  });
  /** Copie des valeurs telles qu'elles sont en base : « Annuler » y revient.
      L'ancien bouton Annuler n'avait aucun gestionnaire — il ne faisait rien. */
  const pristineGeneral = useRef(generalData);

  // Deux natures de comptes, deux chemins d'écriture :
  //  • admin   → compte Supabase Auth (auth.users + `profiles`). Une fois sa
  //              session SDK restaurée, il écrit directement dans les tables.
  //  • employé → ligne de `workers`. Sa session applicative n'est pas une session
  //              Supabase : le client reste `anon`, pour qui RLS interdit `workers`.
  //              Lecture et écriture passent donc par des RPC SECURITY DEFINER
  //              qui vérifient le mot de passe actuel (cf. migration
  //              20260711_profile_and_security_update.sql).
  const isAdmin = user.role === 'admin';

  // Profile Settings
  const [profileData, setProfileData] = useState({
    name: user.name,
    profilePhoto: user.avatar,
  });
  /** Mot de passe actuel exigé de l'employé pour écrire via la RPC. */
  const [profilePassword, setProfilePassword] = useState('');

  // Security Settings
  const [securityData, setSecurityData] = useState({
    username: '',
    email: user.email,
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingSecurity, setSavingSecurity] = useState(false);

  // Database
  const [lastBackup] = useState('Aujourd\'hui à 10:45');

  // Load data from database
  useEffect(() => {
    const loadData = async () => {
      try {
        setLoading(true);

        // Load website settings for general tab.
        // Aucune valeur de démonstration ici : le formulaire est réenvoyé tel
        // quel à la sauvegarde, et ces exemples ("Luxdrive Premium", un logo
        // picsum.photos…) finissaient enregistrés comme identité de l'agence.
        const websiteSettings = await DatabaseService.getWebsiteSettings();
        const loadedGeneral = {
          agencyName: websiteSettings.name || '',
          slogan: websiteSettings.description || '',
          address: websiteSettings.address || '',
          phone: websiteSettings.phone || '',
          phoneNumber2: websiteSettings.phone_number_2 || '',
          bankNumber: websiteSettings.bank_number || '',
          logo: websiteSettings.logo || '',
        };
        pristineGeneral.current = loadedGeneral;
        setGeneralData(loadedGeneral);

        // Profil + sécurité.
        // Admin : sa ligne `profiles` est lisible par tous (policy profiles_public_read).
        // Employé : sa fiche `workers` n'est lisible qu'en présentant son mot de
        // passe, qu'on n'a pas ici — on part donc des valeurs de la session, et le
        // nom d'utilisateur reste vide jusqu'à ce qu'il le saisisse (la RPC de
        // mise à jour conserve l'existant quand un champ est laissé vide).
        if (user.email) {
          try {
            const { data: profile, error } = await supabase
              .from('profiles')
              .select('*')
              .eq(user.id ? 'id' : 'email', user.id || user.email)
              .maybeSingle();

            if (!error && profile) {
              setProfileData({
                name: profile.full_name || user.name,
                profilePhoto: profile.profile_photo || user.avatar || '',
              });

              setSecurityData(prev => ({
                ...prev,
                username: profile.username || '',
                email: profile.email || user.email,
              }));
            }
          } catch (profileError) {
            console.warn('Could not load profile data:', profileError);
          }
        }

        setLoading(false);
      } catch (error) {
        console.error('Error loading config data:', error);
        setLoading(false);
      }
    };

    loadData();
  }, [user.email, isAdmin]);

  const handleGeneralChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setGeneralData(prev => ({ ...prev, [name]: value }));
  };

  const handleProfileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setProfileData(prev => ({ ...prev, [name]: value }));
  };

  const handleSecurityChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setSecurityData(prev => ({ ...prev, [name]: value }));
  };

  const handleSaveAgencyInfo = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canEditAgency) {
      setNotification({ type: 'error', message: lang === 'fr' ? "Vous n'avez pas la permission de modifier les paramètres de l'agence." : 'ليست لديك صلاحية تعديل إعدادات الوكالة.' });
      setTimeout(() => setNotification(null), 4000);
      return;
    }
    try {
      // Save to website settings
      await DatabaseService.updateWebsiteSettings({
        name: generalData.agencyName,
        description: generalData.slogan,
        logo: generalData.logo,
        phone_number_2: generalData.phoneNumber2,
        bank_number: generalData.bankNumber,
        address: generalData.address,
        phone: generalData.phone,
      });

      // Ce qui vient d'être écrit devient la nouvelle référence : « Annuler »
      // ne doit pas ramener les valeurs d'avant la sauvegarde.
      pristineGeneral.current = generalData;
      setNotification({ type: 'success', message: lang === 'fr' ? 'Informations de l\'agence mises à jour avec succès!' : 'تم تحديث معلومات الوكالة بنجاح!' });
      setTimeout(() => setNotification(null), 4000);
    } catch (error: any) {
      console.error('Error updating agency info:', error);
      const detail = error?.code === 'DB_PATCH_REQUIRED' ? error.message : (error?.message || '');
      setNotification({
        type: 'error',
        message: lang === 'fr'
          ? `Erreur lors de la mise à jour des informations${detail ? ` — ${detail}` : ''}`
          : `خطأ في تحديث المعلومات${detail ? ` — ${detail}` : ''}`,
      });
      setTimeout(() => setNotification(null), error?.code === 'DB_PATCH_REQUIRED' ? 12000 : 6000);
    }
  };

  /** Affiche une notification et la retire au bout de quelques secondes. */
  const notify = (type: 'success' | 'error', message: string, ms = 5000) => {
    setNotification({ type, message });
    setTimeout(() => setNotification(null), ms);
  };

  const tr = (fr: string, ar: string) => (lang === 'fr' ? fr : ar);

  /**
   * `profiles.profile_photo` manque tant que la migration n'a pas été jouée.
   * PostgREST répond PGRST204 (colonne absente du cache de schéma) ; PostgreSQL
   * répond 42703 quand la requête atteint la base.
   */
  const isMissingPhotoColumn = (error: { code?: string; message?: string } | null): boolean =>
    !!error && (error.code === 'PGRST204' || error.code === '42703') && /profile_photo/.test(error.message || '');

  /** Traduit les erreurs métier levées par les RPC en message lisible. */
  const rpcErrorMessage = (message: string): string => {
    if (message.includes('WRONG_PASSWORD')) return tr('Mot de passe actuel incorrect.', 'كلمة المرور الحالية غير صحيحة.');
    if (message.includes('EMAIL_TAKEN')) return tr('Cet e-mail est déjà utilisé par un autre compte.', 'هذا البريد الإلكتروني مستخدم بالفعل.');
    if (message.includes('WORKER_NOT_FOUND')) return tr('Compte introuvable.', 'الحساب غير موجود.');
    if (message.includes('update_worker_account')) {
      return tr(
        "La fonction update_worker_account n'existe pas encore. Exécutez le script supabase_full_setup.sql.",
        'دالة update_worker_account غير موجودة بعد. نفّذ ملف الترحيل.'
      );
    }
    return message;
  };

  /**
   * Restaure la session Supabase de l'admin (le client tourne en
   * `persistSession: false`, donc après un rechargement le SDK repasse en `anon`
   * et RLS rejette silencieusement toute écriture).
   */
  const requireAdminSession = async (): Promise<boolean> => {
    if (await sessionService.ensureSupabaseSession()) return true;
    notify('error', tr(
      'Votre session a expiré. Reconnectez-vous avant de modifier vos informations.',
      'انتهت صلاحية جلستك. أعد تسجيل الدخول قبل تعديل معلوماتك.'
    ));
    return false;
  };

  // ─── Profil : nom affiché + photo ────────────────────────────────────────────
  const handleSaveProfile = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = profileData.name.trim();
    if (!name) {
      notify('error', tr('Le nom complet ne peut pas être vide.', 'لا يمكن أن يكون الاسم الكامل فارغًا.'));
      return;
    }
    if (!isAdmin && !profilePassword) {
      notify('error', tr(
        'Saisissez votre mot de passe actuel pour enregistrer votre profil.',
        'أدخل كلمة المرور الحالية لحفظ ملفك الشخصي.'
      ));
      return;
    }

    setSavingProfile(true);
    try {
      let photoSkipped = false;

      if (isAdmin) {
        if (!(await requireAdminSession())) return;

        const { error } = await supabase
          .from('profiles')
          .update({ full_name: name, profile_photo: profileData.profilePhoto || null })
          .eq('email', user.email);

        // `profiles.profile_photo` n'existe que depuis la migration
        // 20260711_profile_and_security_update.sql. Tant qu'elle n'est pas jouée,
        // le nom doit tout de même pouvoir être enregistré.
        if (isMissingPhotoColumn(error)) {
          photoSkipped = true;
          const { error: retryError } = await supabase
            .from('profiles')
            .update({ full_name: name })
            .eq('email', user.email);
          if (retryError) throw retryError;
        } else if (error) {
          throw error;
        }

        // Garde auth.users aligné : c'est ce que la page de connexion relit.
        const { error: metaError } = await supabase.auth.updateUser({ data: { full_name: name } });
        if (metaError) console.warn('Auth metadata update failed:', metaError);
      } else {
        const { error } = await supabase.rpc('update_worker_account', {
          p_email: user.email,
          p_current_password: profilePassword,
          p_full_name: name,
          p_profile_photo: profileData.profilePhoto || null,
        });
        if (error) throw error;
        setProfilePassword('');
      }

      notify(
        photoSkipped ? 'error' : 'success',
        photoSkipped
          ? tr(
              "Nom enregistré, mais la photo n'a pas pu l'être : exécutez le script supabase_full_setup.sql.",
              'تم حفظ الاسم، لكن تعذر حفظ الصورة: نفّذ ملف الترحيل 20260711_profile_and_security_update.sql.'
            )
          : tr(
              'Profil mis à jour. Le nouveau nom apparaîtra à la prochaine connexion.',
              'تم تحديث الملف الشخصي. سيظهر الاسم الجديد عند تسجيل الدخول التالي.'
            ),
        photoSkipped ? 8000 : 5000
      );
    } catch (error: any) {
      console.error('Error updating profile:', error);
      notify('error', rpcErrorMessage(error?.message || tr('erreur inconnue', 'خطأ غير معروف')));
    } finally {
      setSavingProfile(false);
    }
  };

  // ─── Sécurité : nom d'utilisateur, e-mail, mot de passe ──────────────────────
  const handleSaveSecurity = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const username = securityData.username.trim();
    const newEmail = securityData.email.trim().toLowerCase();
    const { currentPassword, newPassword, confirmPassword } = securityData;

    const wantsNewPassword = newPassword.length > 0;
    const emailChanged = newEmail !== (user.email || '').toLowerCase();

    if (!newEmail) {
      notify('error', tr("L'e-mail ne peut pas être vide.", 'لا يمكن أن يكون البريد الإلكتروني فارغًا.'));
      return;
    }
    if (wantsNewPassword && newPassword.length < 6) {
      notify('error', tr('Le mot de passe doit contenir au moins 6 caractères.', 'يجب أن تحتوي كلمة المرور على 6 أحرف على الأقل.'));
      return;
    }
    if (wantsNewPassword && newPassword !== confirmPassword) {
      notify('error', tr('Les deux mots de passe ne correspondent pas.', 'كلمتا المرور غير متطابقتين.'));
      return;
    }
    // Modifier un identifiant exige de prouver qu'on est bien le titulaire du compte.
    if (!currentPassword) {
      notify('error', tr(
        'Saisissez votre mot de passe actuel pour modifier vos informations de connexion.',
        'أدخل كلمة المرور الحالية لتعديل معلومات تسجيل الدخول.'
      ));
      return;
    }

    setSavingSecurity(true);
    try {
      if (isAdmin) {
        // `signInWithPassword` vérifie le mot de passe actuel ET ouvre la session
        // dont `updateUser` a besoin. On la laisse ouverte : c'est exactement
        // l'état que `ensureSupabaseSession` rétablirait de toute façon.
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: user.email,
          password: currentPassword,
        });
        if (signInError) {
          notify('error', tr('Mot de passe actuel incorrect.', 'كلمة المرور الحالية غير صحيحة.'));
          return;
        }

        const payload: { email?: string; password?: string; data: Record<string, string> } = {
          data: { username, full_name: profileData.name.trim() },
        };
        if (emailChanged) payload.email = newEmail;
        if (wantsNewPassword) payload.password = newPassword;

        const { error: updateError } = await supabase.auth.updateUser(payload);
        if (updateError) throw updateError;

        // Miroir applicatif (rôle, recherche par e-mail) — non bloquant.
        const { error: profileError } = await supabase
          .from('profiles')
          .update({ username, email: newEmail })
          .eq('email', user.email);
        if (profileError) console.warn('Profile mirror update failed:', profileError);
      } else {
        const { error } = await supabase.rpc('update_worker_account', {
          p_email: user.email,
          p_current_password: currentPassword,
          p_username: username,
          p_new_email: newEmail,
          p_new_password: wantsNewPassword ? newPassword : null,
        });
        if (error) throw error;
      }

      // Les champs de mot de passe ne survivent jamais à une sauvegarde.
      setSecurityData(prev => ({ ...prev, currentPassword: '', newPassword: '', confirmPassword: '' }));

      // Un admin qui change d'e-mail doit confirmer via le lien reçu : tant qu'il
      // ne l'a pas fait, l'ancienne adresse reste celle qui permet de se connecter.
      const emailNotice = emailChanged && isAdmin
        ? tr(
            " Un e-mail de confirmation a été envoyé à la nouvelle adresse : la modification ne prendra effet qu'après validation.",
            ' تم إرسال رسالة تأكيد إلى العنوان الجديد: لن يسري التغيير إلا بعد التحقق.'
          )
        : '';
      const reloginNotice = wantsNewPassword || emailChanged
        ? tr(' Reconnectez-vous avec vos nouveaux identifiants.', ' أعد تسجيل الدخول ببياناتك الجديدة.')
        : '';

      notify(
        'success',
        tr('Informations de connexion mises à jour.', 'تم تحديث معلومات تسجيل الدخول.') + emailNotice + reloginNotice,
        7000
      );
    } catch (error: any) {
      console.error('Error updating security info:', error);
      notify('error', rpcErrorMessage(error?.message || tr('erreur inconnue', 'خطأ غير معروف')));
    } finally {
      setSavingSecurity(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Validate file type
      if (!file.type.startsWith('image/')) {
        setNotification({ type: 'error', message: lang === 'fr' ? 'Veuillez sélectionner une image valide' : 'يرجى تحديد صورة صحيحة' });
        setTimeout(() => setNotification(null), 4000);
        return;
      }

      // Validate file size (max 5MB)
      if (file.size > 5 * 1024 * 1024) {
        setNotification({ type: 'error', message: lang === 'fr' ? 'La taille du fichier ne doit pas dépasser 5MB' : 'حجم الملف لا يجب أن يتجاوز 5MB' });
        setTimeout(() => setNotification(null), 4000);
        return;
      }

      const reader = new FileReader();
      reader.onload = async (event) => {
        const imageData = event.target?.result as string;

        try {
          // Update local state
          setGeneralData(prev => ({
            ...prev,
            logo: imageData,
          }));

          // Sauvegarde partielle : `updateWebsiteSettings` fusionne avec la
          // ligne existante, inutile de renvoyer le nom et le slogan (qui
          // peuvent avoir été modifiés sans être encore validés).
          await DatabaseService.updateWebsiteSettings({ logo: imageData });

          setNotification({ type: 'success', message: lang === 'fr' ? 'Logo mis à jour avec succès!' : 'تم تحديث الشعار بنجاح!' });
          setTimeout(() => setNotification(null), 4000);
        } catch (error) {
          console.error('Error updating logo:', error);
          setNotification({ type: 'error', message: lang === 'fr' ? 'Erreur lors de la mise à jour du logo' : 'خطأ في تحديث الشعار' });
          setTimeout(() => setNotification(null), 4000);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleProfilePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Validate file type
      if (!file.type.startsWith('image/')) {
        setNotification({ type: 'error', message: lang === 'fr' ? 'Veuillez sélectionner une image valide' : 'يرجى تحديد صورة صحيحة' });
        setTimeout(() => setNotification(null), 4000);
        return;
      }

      // Validate file size (max 5MB)
      if (file.size > 5 * 1024 * 1024) {
        setNotification({ type: 'error', message: lang === 'fr' ? 'La taille du fichier ne doit pas dépasser 5MB' : 'حجم الملف لا يجب أن يتجاوز 5MB' });
        setTimeout(() => setNotification(null), 4000);
        return;
      }

      try {
        // Un admin écrit dans le Storage sous le rôle `authenticated` : sa session
        // SDK doit être rétablie, sinon RLS rejette l'upload.
        await sessionService.ensureSupabaseSession();

        // Upload to Supabase storage
        const fileExt = file.name.split('.').pop();
        const fileName = `${user.email}_profile.${fileExt}`;
        const filePath = `workers/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('workers')
          .upload(filePath, file, { upsert: true });

        if (uploadError) throw uploadError;

        // Get public URL
        const { data: urlData } = supabase.storage
          .from('workers')
          .getPublicUrl(filePath);

        // La photo n'est que téléversée ici : elle est enregistrée sur le compte
        // avec le reste du profil (un employé doit d'abord saisir son mot de passe).
        setProfileData(prev => ({
          ...prev,
          profilePhoto: urlData.publicUrl,
        }));

        notify('success', tr(
          'Photo téléversée. Cliquez sur « Enregistrer » pour l\'appliquer à votre profil.',
          'تم رفع الصورة. اضغط على «حفظ» لتطبيقها على ملفك الشخصي.'
        ));
      } catch (error) {
        console.error('Error uploading profile photo:', error);
        notify('error', tr('Erreur lors du téléversement de la photo', 'خطأ في رفع الصورة'));
      }
    }
  };

  const handleExportDatabase = async () => {
    try {
      setNotification({ type: 'success', message: lang === 'fr' ? 'Exportation en cours...' : 'جاري التصدير...' });
      setTimeout(() => setNotification(null), 2000);

      // Export all data from main tables
      const [
        cars,
        clients,
        agencies,
        workers,
        specialOffers,
        storeExpenses,
        vehicleExpenses,
        websiteContacts,
        websiteSettings
      ] = await Promise.all([
        DatabaseService.getCars(),
        DatabaseService.getClients(),
        DatabaseService.getAgencies(),
        DatabaseService.getWorkers(),
        DatabaseService.getSpecialOffers(),
        DatabaseService.getStoreExpenses(),
        DatabaseService.getVehicleExpenses(),
        DatabaseService.getWebsiteContacts(),
        DatabaseService.getWebsiteSettings(),
      ]);

      const backupData = {
        timestamp: new Date().toISOString(),
        version: '1.0',
        data: {
          cars,
          clients,
          agencies,
          workers,
          specialOffers,
          storeExpenses,
          vehicleExpenses,
          websiteContacts,
          websiteSettings,
        }
      };

      // Create and download JSON file
      const dataStr = JSON.stringify(backupData, null, 2);
      const dataUri = 'data:application/json;charset=utf-8,'+ encodeURIComponent(dataStr);

      // Nom du fichier tiré du nom de l'agence (sans accents ni espaces)
      const agencySlug = (generalData.agencyName || 'agence')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'agence';
      const exportFileDefaultName = `sauvegarde_${agencySlug}_${new Date().toISOString().split('T')[0]}.json`;

      const linkElement = document.createElement('a');
      linkElement.setAttribute('href', dataUri);
      linkElement.setAttribute('download', exportFileDefaultName);
      linkElement.click();

      setNotification({ type: 'success', message: lang === 'fr' ? 'Sauvegarde téléchargée avec succès!' : 'تم تنزيل النسخة الاحتياطية بنجاح!' });
      setTimeout(() => setNotification(null), 4000);
    } catch (error) {
      console.error('Error exporting database:', error);
      setNotification({ type: 'error', message: lang === 'fr' ? 'Erreur lors de l\'exportation' : 'خطأ في التصدير' });
      setTimeout(() => setNotification(null), 4000);
    }
  };

  const handleRestoreDatabase = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const backupData = JSON.parse(event.target?.result as string);

          if (!backupData.data) {
            throw new Error('Invalid backup file format');
          }

          setNotification({ type: 'success', message: lang === 'fr' ? 'Restauration en cours...' : 'جاري الاستعادة...' });
          setTimeout(() => setNotification(null), 2000);

          // Restore data in order (respecting foreign key constraints)
          const { data } = backupData;

          // Clear existing data first (optional - uncomment if you want to replace all data)
          // await clearAllData();

          // Restore agencies first (no dependencies)
          if (data.agencies?.length > 0) {
            for (const agency of data.agencies) {
              await DatabaseService.createAgency(agency);
            }
          }

          // Restore workers (no dependencies)
          if (data.workers?.length > 0) {
            for (const worker of data.workers) {
              await DatabaseService.createWorker(worker);
            }
          }

          // Restore cars (no dependencies)
          if (data.cars?.length > 0) {
            for (const car of data.cars) {
              await DatabaseService.createCar(car);
            }
          }

          // Restore clients (depends on agencies)
          if (data.clients?.length > 0) {
            for (const client of data.clients) {
              await DatabaseService.createClient(client);
            }
          }

          // Les "offres ordinaires" (data.offers) des anciennes sauvegardes sont
          // dépréciées : les voitures s'affichent automatiquement sur le site,
          // il n'y a donc plus rien à restaurer pour elles.

          // Restore special offers (depends on cars)
          if (data.specialOffers?.length > 0) {
            for (const specialOffer of data.specialOffers) {
              await DatabaseService.createSpecialOffer(specialOffer);
            }
          }

          // Restore store expenses (no dependencies)
          if (data.storeExpenses?.length > 0) {
            for (const expense of data.storeExpenses) {
              await DatabaseService.createStoreExpense(expense);
            }
          }

          // Restore vehicle expenses (depends on cars)
          if (data.vehicleExpenses?.length > 0) {
            for (const expense of data.vehicleExpenses) {
              await DatabaseService.createVehicleExpense(expense);
            }
          }

          // Restore website settings
          if (data.websiteSettings) {
            await DatabaseService.updateWebsiteSettings(data.websiteSettings);
          }

          // Restore website contacts
          if (data.websiteContacts) {
            await DatabaseService.updateWebsiteContacts(data.websiteContacts);
          }

          setNotification({ type: 'success', message: lang === 'fr' ? 'Restauration terminée avec succès!' : 'تمت الاستعادة بنجاح!' });
          setTimeout(() => setNotification(null), 4000);

          // Reload page to reflect changes
          setTimeout(() => window.location.reload(), 2000);
        } catch (error) {
          console.error('Error restoring database:', error);
          setNotification({ type: 'error', message: lang === 'fr' ? 'Erreur lors de la restauration' : 'خطأ في الاستعادة' });
          setTimeout(() => setNotification(null), 4000);
        }
      };
      reader.readAsText(file);
    } catch (error) {
      console.error('Error reading backup file:', error);
      setNotification({ type: 'error', message: lang === 'fr' ? 'Fichier de sauvegarde invalide' : 'ملف نسخة احتياطية غير صالح' });
      setTimeout(() => setNotification(null), 4000);
    }
  };

  /* ── Onglets ───────────────────────────────────────────────────────────── */
  const tabs = [
    ...(showAgencyTabs ? [{ value: 'general' as const, label: { fr: 'Général', ar: 'عام' }[lang], icon: Building2 }] : []),
    { value: 'profile' as const, label: { fr: 'Profil & Sécurité', ar: 'الملف والأمان' }[lang], icon: ShieldCheck },
    // Export / import of the whole database: admin only.
    ...(isAdmin ? [{ value: 'database' as const, label: { fr: 'Base de données', ar: 'قاعدة البيانات' }[lang], icon: Database }] : []),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Settings}
        title={{ fr: 'Paramètres', ar: 'الإعدادات' }[lang]}
        subtitle={
          { fr: 'Agence · profil · données', ar: 'الوكالة · الملف · البيانات' }[lang]
        }
        meta={
          <Badge tone={isAdmin ? 'primary' : 'neutral'} icon={isAdmin ? ShieldCheck : UserRound}>
            {isAdmin
              ? { fr: 'Administrateur', ar: 'مدير' }[lang]
              : { fr: 'Employé', ar: 'موظف' }[lang]}
          </Badge>
        }
      />

      {/* Les trois onglets : le curseur glisse d'un onglet à l'autre
          (élément partagé `layoutId`) au lieu de clignoter. */}
      <Toolbar>
        <SegmentedTabs value={activeTab} onChange={setActiveTab} options={tabs} />
      </Toolbar>

      {/* Bandeau de résultat. `mode="popLayout"` évite que l'arrivée du
          bandeau pousse la page d'un coup : il se superpose puis s'installe. */}
      <AnimatePresence mode="popLayout">
        {notification && (
          <Notice
            key={notification.message}
            tone={notification.type === 'success' ? 'success' : 'error'}
            icon={notification.type === 'success' ? CheckCircle2 : AlertCircle}
          >
            {notification.message}
          </Notice>
        )}
      </AnimatePresence>

      {loading ? (
        <LoadingState
          message={
            { fr: 'Chargement des paramètres…', ar: 'جاري تحميل الإعدادات…' }[lang]
          }
        />
      ) : (
        /* `mode="wait"` : l'onglet sortant s'efface AVANT que le suivant
           n'entre — deux formulaires superposés seraient illisibles. */
        <AnimatePresence mode="wait">
          {/* ══════════════════════════════════════════════════════════════
              ONGLET GÉNÉRAL — identité de l'agence
              ══════════════════════════════════════════════════════════════ */}
          {activeTab === 'general' && showAgencyTabs && (
            <motion.div
              key="general"
              variants={pageVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              <Section
                title={{ fr: "Informations de l'agence", ar: 'معلومات الوكالة' }[lang]}
                icon={Building2}
              >
                {/* L'espacement est porté par le fieldset (seul enfant du formulaire) */}
                <form className="p-5" onSubmit={handleSaveAgencyInfo}>
                  <fieldset disabled={!canEditAgency} className="space-y-5 min-w-0">
                  {/* Identité — ce qui s'imprime en tête des contrats. */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <Field
                      label={{ fr: "Nom de l'enseigne", ar: 'اسم الإشارة' }[lang]}
                      required
                      className="lg:col-span-2"
                    >
                      <Input
                        type="text"
                        name="agencyName"
                        value={generalData.agencyName}
                        onChange={handleGeneralChange}
                        placeholder={{ fr: 'Ex : Location Auto Alger', ar: 'مثال: وكالة كراء السيارات' }[lang]}
                      />
                    </Field>

                    <Field
                      label={{ fr: 'Slogan commercial', ar: 'الشعار التجاري' }[lang]}
                      className="lg:col-span-2"
                      hint={
                        {
                          fr: 'Apparaît sous le nom sur les documents imprimés.',
                          ar: 'يظهر تحت الاسم في المستندات المطبوعة.',
                        }[lang]
                      }
                    >
                      <Textarea
                        name="slogan"
                        value={generalData.slogan}
                        onChange={handleGeneralChange}
                        rows={2}
                        className="resize-none min-h-0"
                        placeholder={
                          {
                            fr: 'Votre partenaire de confiance en location de véhicules',
                            ar: 'شريكك الموثوق في تأجير السيارات',
                          }[lang]
                        }
                      />
                    </Field>

                    <Field
                      label={{ fr: 'Adresse du siège', ar: 'عنوان المقر' }[lang]}
                      className="lg:col-span-2"
                    >
                      <Input
                        type="text"
                        name="address"
                        value={generalData.address}
                        onChange={handleGeneralChange}
                      />
                    </Field>

                    <Field label={{ fr: 'Téléphone', ar: 'الهاتف' }[lang]}>
                      <Input
                        type="tel"
                        name="phone"
                        value={generalData.phone}
                        onChange={handleGeneralChange}
                      />
                    </Field>

                    <Field label={{ fr: 'Deuxième numéro', ar: 'رقم الهاتف الثاني' }[lang]}>
                      <Input
                        type="tel"
                        name="phoneNumber2"
                        value={generalData.phoneNumber2}
                        onChange={handleGeneralChange}
                      />
                    </Field>

                    <Field
                      label={{ fr: 'Numéro de compte bancaire', ar: 'رقم الحساب البنكي' }[lang]}
                      className="lg:col-span-2"
                      hint={
                        {
                          fr: 'Imprimé sur les factures pour le règlement par virement.',
                          ar: 'يُطبع على الفواتير للدفع بالتحويل.',
                        }[lang]
                      }
                    >
                      <Input
                        type="text"
                        name="bankNumber"
                        value={generalData.bankNumber}
                        onChange={handleGeneralChange}
                      />
                    </Field>
                  </div>

                  {/* Logo — l'aperçu EST le contrôle : on clique dessus. */}
                  <div className="ds-well p-4">
                    <p className="ds-label mb-3 flex items-center gap-1.5">
                      <ImageIcon size={13} />
                      {{ fr: "Logo de l'agence", ar: 'شعار الوكالة' }[lang]}
                    </p>
                    <div className="flex flex-wrap items-center gap-4">
                      <motion.label
                        whileHover={{ scale: 1.04 }}
                        whileTap={{ scale: 0.97 }}
                        transition={springSnappy}
                        className={`ds-avatar-frame w-20 h-20 rounded-xl cursor-pointer ${
                          generalData.logo ? 'ds-avatar-frame-filled' : ''
                        }`}
                      >
                        <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                        {generalData.logo ? (
                          <img
                            src={generalData.logo}
                            alt="Logo"
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <ImageIcon size={24} />
                        )}
                      </motion.label>

                      <div className="min-w-0 flex-1">
                        <label className="inline-block">
                          <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                          <span className="ds-btn ds-btn-outline h-9 px-3.5 text-xs gap-2 rounded-lg cursor-pointer inline-flex">
                            <CloudUpload size={14} />
                            {{ fr: 'Changer le logo', ar: 'تغيير الشعار' }[lang]}
                          </span>
                        </label>
                        <p className="ds-field-hint mt-2">
                          {
                            {
                              fr: 'PNG ou JPG, idéalement carré (500 × 500 px).',
                              ar: 'PNG أو JPG، مربع بشكل مثالي (500 × 500).',
                            }[lang]
                          }
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5 pt-4 border-t border-saas-border">
                    <Button
                      type="button"
                      variant="outline"
                      icon={RotateCcw}
                      block
                      onClick={() => setGeneralData(pristineGeneral.current)}
                    >
                      {{ fr: 'Annuler', ar: 'إلغاء' }[lang]}
                    </Button>
                    <Button type="submit" variant="primary" icon={Save} block>
                      {{ fr: 'Enregistrer les modifications', ar: 'حفظ التغييرات' }[lang]}
                    </Button>
                  </div>
                  </fieldset>
                </form>
              </Section>
            </motion.div>
          )}

          {/* ══════════════════════════════════════════════════════════════
              ONGLET PROFIL & SÉCURITÉ — deux sections distinctes, parce que
              ce sont deux écritures distinctes (profil / identifiants).
              ══════════════════════════════════════════════════════════════ */}
          {activeTab === 'profile' && (
            <motion.div
              key="profile"
              variants={pageVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="space-y-4"
            >
              <Section title={{ fr: 'Mon profil', ar: 'ملفي الشخصي' }[lang]} icon={UserCog}>
                <form className="p-5 space-y-5" onSubmit={handleSaveProfile}>
                  <div className="flex flex-wrap items-center gap-4">
                    <motion.label
                      whileHover={{ scale: 1.04 }}
                      whileTap={{ scale: 0.97 }}
                      transition={springSnappy}
                      className={`ds-avatar-frame w-20 h-20 rounded-full cursor-pointer ${
                        profileData.profilePhoto ? 'ds-avatar-frame-filled' : ''
                      }`}
                    >
                      <input type="file" accept="image/*" onChange={handleProfilePhotoUpload} className="hidden" />
                      {profileData.profilePhoto ? (
                        <img
                          src={profileData.profilePhoto}
                          alt="Profile"
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <UserRound size={26} />
                      )}
                    </motion.label>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-saas-text-main truncate">{profileData.name || user.name}</p>
                      <p className="ds-field-hint mt-0.5 truncate">{user.email}</p>
                      <label className="inline-block mt-2.5">
                        <input type="file" accept="image/*" onChange={handleProfilePhotoUpload} className="hidden" />
                        <span className="ds-btn ds-btn-outline h-9 px-3.5 text-xs gap-2 rounded-lg cursor-pointer inline-flex">
                          <Camera size={14} />
                          {{ fr: 'Changer la photo', ar: 'تغيير الصورة' }[lang]}
                        </span>
                      </label>
                    </div>
                  </div>

                  <Field label={{ fr: 'Nom complet', ar: 'الاسم الكامل' }[lang]}>
                    <Input type="text" name="name" value={profileData.name} onChange={handleProfileChange} />
                  </Field>

                  {/* Un employé n'a pas de session Supabase : son mot de passe est
                      la seule preuve d'identité acceptée par la RPC de mise à jour. */}
                  {!isAdmin && (
                    <Field
                      label={{ fr: 'Mot de passe actuel', ar: 'كلمة المرور الحالية' }[lang]}
                      hint={
                        {
                          fr: 'Requis pour confirmer les modifications de votre profil.',
                          ar: 'مطلوب لتأكيد تعديلات ملفك الشخصي.',
                        }[lang]
                      }
                    >
                      <Input
                        type="password"
                        value={profilePassword}
                        onChange={(e) => setProfilePassword(e.target.value)}
                        placeholder="••••••••"
                        autoComplete="current-password"
                      />
                    </Field>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5 pt-4 border-t border-saas-border">
                    <Button
                      type="button"
                      variant="outline"
                      icon={RotateCcw}
                      block
                      disabled={savingProfile}
                      onClick={() => {
                        setProfileData((prev) => ({ ...prev, name: user.name }));
                        setProfilePassword('');
                      }}
                    >
                      {{ fr: 'Annuler', ar: 'إلغاء' }[lang]}
                    </Button>
                    <Button type="submit" variant="primary" icon={Save} block loading={savingProfile}>
                      {savingProfile
                        ? { fr: 'Enregistrement…', ar: 'جاري الحفظ…' }[lang]
                        : { fr: 'Enregistrer', ar: 'حفظ' }[lang]}
                    </Button>
                  </div>
                </form>
              </Section>

              <Section
                title={{ fr: 'Informations de connexion', ar: 'معلومات تسجيل الدخول' }[lang]}
                icon={KeyRound}
              >
                <form className="p-5 space-y-5" onSubmit={handleSaveSecurity}>
                  <Notice tone="info" icon={Info}>
                    {
                      {
                        fr: "Ces champs décident de la façon dont vous vous connectez. Le mot de passe actuel est exigé pour chaque changement.",
                        ar: 'هذه الحقول تحدد طريقة تسجيل دخولك. كلمة المرور الحالية مطلوبة لكل تغيير.',
                      }[lang]
                    }
                  </Notice>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <Field label={{ fr: "Nom d'utilisateur", ar: 'اسم المستخدم' }[lang]}>
                      <Input
                        type="text"
                        name="username"
                        value={securityData.username}
                        onChange={handleSecurityChange}
                        autoComplete="username"
                      />
                    </Field>

                    <Field label={{ fr: 'E-mail de récupération', ar: 'البريد الإلكتروني للاستعادة' }[lang]}>
                      <Input
                        type="email"
                        name="email"
                        value={securityData.email}
                        onChange={handleSecurityChange}
                        autoComplete="email"
                      />
                    </Field>

                    <Field
                      label={{ fr: 'Mot de passe actuel', ar: 'كلمة المرور الحالية' }[lang]}
                      className="lg:col-span-2"
                      hint={
                        {
                          fr: "Requis pour changer l'e-mail ou le mot de passe.",
                          ar: 'مطلوب لتغيير البريد الإلكتروني أو كلمة المرور.',
                        }[lang]
                      }
                    >
                      <Input
                        type="password"
                        name="currentPassword"
                        value={securityData.currentPassword}
                        onChange={handleSecurityChange}
                        placeholder="••••••••"
                        autoComplete="current-password"
                      />
                    </Field>

                    <Field
                      label={{ fr: 'Nouveau mot de passe', ar: 'كلمة المرور الجديدة' }[lang]}
                      hint={
                        {
                          fr: 'Laissez vide pour le conserver (6 caractères minimum).',
                          ar: 'اتركه فارغًا للاحتفاظ به (6 أحرف على الأقل).',
                        }[lang]
                      }
                    >
                      <Input
                        type="password"
                        name="newPassword"
                        value={securityData.newPassword}
                        onChange={handleSecurityChange}
                        placeholder="••••••••"
                        autoComplete="new-password"
                      />
                    </Field>

                    <Field label={{ fr: 'Confirmer le mot de passe', ar: 'تأكيد كلمة المرور' }[lang]}>
                      <Input
                        type="password"
                        name="confirmPassword"
                        value={securityData.confirmPassword}
                        onChange={handleSecurityChange}
                        placeholder="••••••••"
                        autoComplete="new-password"
                      />
                    </Field>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5 pt-4 border-t border-saas-border">
                    <Button
                      type="button"
                      variant="outline"
                      icon={RotateCcw}
                      block
                      disabled={savingSecurity}
                      onClick={() =>
                        setSecurityData((prev) => ({
                          ...prev,
                          email: user.email,
                          currentPassword: '',
                          newPassword: '',
                          confirmPassword: '',
                        }))
                      }
                    >
                      {{ fr: 'Annuler', ar: 'إلغاء' }[lang]}
                    </Button>
                    <Button type="submit" variant="danger" icon={Lock} block loading={savingSecurity}>
                      {savingSecurity
                        ? { fr: 'Mise à jour…', ar: 'جاري التحديث…' }[lang]
                        : { fr: 'Mettre à jour', ar: 'تحديث' }[lang]}
                    </Button>
                  </div>
                </form>
              </Section>
            </motion.div>
          )}

          {/* ══════════════════════════════════════════════════════════════
              ONGLET BASE DE DONNÉES — deux blocs teintés : vert on sort,
              bleu on rentre. La couleur dit le sens avant le libellé.
              ══════════════════════════════════════════════════════════════ */}
          {activeTab === 'database' && isAdmin && (
            <motion.div
              key="database"
              variants={pageVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              <Section title={{ fr: 'Gestion des données', ar: 'إدارة البيانات' }[lang]} icon={Database}>
                <motion.div
                  variants={staggerContainer}
                  initial="hidden"
                  animate="visible"
                  className="p-5 space-y-4"
                >
                  {/* ── Sauvegarder ── */}
                  <motion.div variants={staggerItem} className="ds-panel ds-panel-success">
                    <div className="flex items-start gap-3.5">
                      <span className="ds-panel-icon">
                        <Download size={18} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="ds-panel-title">
                          {{ fr: 'Sauvegarder', ar: 'نسخة احتياطية' }[lang]}
                        </h3>
                        <p className="ds-panel-text mt-1.5">
                          {
                            {
                              fr: 'Téléchargez une copie complète de vos données au format JSON.',
                              ar: 'قم بتنزيل نسخة كاملة من بياناتك بصيغة JSON.',
                            }[lang]
                          }
                        </p>
                        <div className="flex flex-wrap items-center gap-2.5 mt-3.5">
                          <Button variant="success" icon={Download} onClick={handleExportDatabase}>
                            {{ fr: "Lancer l'exportation", ar: 'ابدأ التصدير' }[lang]}
                          </Button>
                          <Badge tone="neutral" icon={History}>
                            {{ fr: 'Dernière : ', ar: 'الأخيرة : ' }[lang]}
                            {lastBackup}
                          </Badge>
                        </div>
                      </div>
                    </div>
                  </motion.div>

                  {/* ── Restaurer ── */}
                  <motion.div variants={staggerItem} className="ds-panel ds-panel-info">
                    <div className="flex items-start gap-3.5">
                      <span className="ds-panel-icon">
                        <Upload size={18} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="ds-panel-title">
                          {{ fr: 'Restaurer une sauvegarde', ar: 'استعادة نسخة احتياطية' }[lang]}
                        </h3>
                        <p className="ds-panel-text mt-1.5">
                          {
                            {
                              fr: 'Importez un fichier de sauvegarde pour restaurer vos informations.',
                              ar: 'استيراد ملف نسخة احتياطية لاستعادة معلوماتك.',
                            }[lang]
                          }
                        </p>
                        <div className="flex flex-wrap items-center gap-2.5 mt-3.5">
                          <motion.label
                            whileHover={{ y: -1.5, scale: 1.015 }}
                            whileTap={{ scale: 0.97, y: 0 }}
                            transition={springSnappy}
                            className="ds-btn ds-btn-fill ds-btn-print h-10 px-4 text-xs gap-2 rounded-xl cursor-pointer inline-flex"
                          >
                            <input
                              type="file"
                              accept=".json,.sql"
                              onChange={handleRestoreDatabase}
                              className="hidden"
                            />
                            <Upload size={15} />
                            {{ fr: 'Choisir un fichier', ar: 'اختر ملف' }[lang]}
                          </motion.label>
                          <Badge tone="info" icon={FileJson}>
                            .json · .sql
                          </Badge>
                        </div>
                      </div>
                    </div>
                  </motion.div>

                  {/* La restauration écrase : le dire AVANT le clic, pas après. */}
                  <motion.div variants={staggerItem}>
                    <Notice tone="warning" icon={AlertCircle}>
                      {
                        {
                          fr: "La restauration remplace les données existantes et recharge l'application. Exportez une sauvegarde avant d'importer.",
                          ar: 'الاستعادة تستبدل البيانات الحالية وتعيد تحميل التطبيق. قم بالتصدير قبل الاستيراد.',
                        }[lang]
                      }
                    </Notice>
                  </motion.div>
                </motion.div>
              </Section>
            </motion.div>
          )}
        </AnimatePresence>
      )}
    </div>
  );
};
