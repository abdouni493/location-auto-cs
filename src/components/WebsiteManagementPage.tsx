import React, { useState, useEffect } from 'react';
import { Language, Car, SpecialOffer, ContactInfo, WebsiteSettings, PromoCode } from '../types';
import { motion, AnimatePresence } from 'motion/react';
import {
  X, Eye, EyeOff, Tag, Calendar, Ticket, RefreshCw, Trash2, Copy, Loader2,
  ImageIcon, UploadCloud, CheckCircle2, AlertTriangle, Layout,
  Globe, Gift, Star, Phone, Settings,
} from 'lucide-react';
import {
  PageHeader, Toolbar, SegmentedTabs, Button, Notice, LoadingState,
} from './ui';
import { DatabaseService } from '../services/DatabaseService';
import { uploadWebsiteImage } from '../services/uploadWebsiteImage';
import { CarCard } from './CarCard';
import { SiteLogo } from './website/SiteLogo';

import { usePermissions } from '../permissions';
import { CarPicture } from './ui/CarPicture';
interface WebsiteManagementPageProps {
  lang: Language;
}

/**
 * Où le fichier a réellement atterri. Une data URL signifie que le bucket
 * « website » a refusé l'upload : le logo vit alors dans la ligne de settings,
 * rechargée à chaque affichage du site public. C'est un état à corriger, pas un
 * état normal — d'où l'avertissement explicite plutôt qu'un silence.
 */
const StorageBadge: React.FC<{ value?: string; lang: Language }> = ({ value, lang }) => {
  if (!value) return null;
  return value.startsWith('data:') ? (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
      <AlertTriangle size={12} />
      {{ fr: 'Stocké en local (bucket indisponible)', ar: 'مخزن محليًا (مساحة التخزين غير متاحة)' }[lang]}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
      <CheckCircle2 size={12} />
      {{ fr: 'Enregistré dans le bucket « website »', ar: 'محفوظ في مساحة التخزين «website»' }[lang]}
    </span>
  );
};

/** Zone de dépôt partagée par les deux logos : même comportement, même rendu. */
const LogoDropzone: React.FC<{
  busy: boolean;
  dragOver: boolean;
  hasValue: boolean;
  onDragOver: () => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent) => void;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  hint: string;
  lang: Language;
}> = ({ busy, dragOver, hasValue, onDragOver, onDragLeave, onDrop, onChange, hint, lang }) => (
  <label
    onDragOver={e => { e.preventDefault(); onDragOver(); }}
    onDragLeave={onDragLeave}
    onDrop={onDrop}
    className={`flex flex-col items-center justify-center gap-2 py-6 px-4 rounded-2xl border-2 border-dashed cursor-pointer transition-colors duration-200 ${
      busy ? 'opacity-60 pointer-events-none' : ''
    } ${
      dragOver
        ? 'border-saas-primary-via bg-saas-primary-via/10'
        : 'border-saas-border bg-saas-bg hover:border-saas-primary-via hover:bg-saas-primary-via/5'
    }`}
  >
    <input type="file" accept="image/*" onChange={onChange} className="hidden" disabled={busy} />
    {busy
      ? <Loader2 size={24} className="animate-spin text-saas-primary-via" />
      : <UploadCloud size={24} className="text-saas-primary-via" />}
    <p className="text-sm font-bold text-saas-text-main text-center">
      {busy
        ? { fr: 'Téléversement en cours…', ar: 'جارٍ التحميل…' }[lang]
        : hasValue
          ? { fr: 'Glissez une image ici ou cliquez pour remplacer', ar: 'اسحب صورة هنا أو انقر للاستبدال' }[lang]
          : { fr: 'Glissez une image ici ou cliquez pour choisir', ar: 'اسحب صورة هنا أو انقر للاختيار' }[lang]}
    </p>
    <p className="text-xs text-saas-text-muted text-center">{hint}</p>
  </label>
);

/** Code aléatoire lisible (sans 0/O/1/I) pour les codes promo. */
const generateRandomPromoCode = (length = 8): string => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  const rand = new Uint32Array(length);
  crypto.getRandomValues(rand);
  for (let i = 0; i < length; i++) code += alphabet[rand[i] % alphabet.length];
  return code;
};

export const WebsiteManagementPage: React.FC<WebsiteManagementPageProps> = ({ lang }) => {
  const { can, isAdmin } = usePermissions();
  const [activeTab, setActiveTab] = useState<'offers' | 'special' | 'promo' | 'contacts' | 'settings'>('offers');

  // OFFERS TAB — les voitures existantes s'affichent automatiquement
  // (même source de données que l'interface Voitures : la table cars).
  const [siteCars, setSiteCars] = useState<Car[]>([]);
  const [offerSearch, setOfferSearch] = useState('');

  // SPECIAL OFFERS STATE — la seule chose encore créable : une promotion liée à une voiture
  const [specialOffers, setSpecialOffers] = useState<SpecialOffer[]>([]);
  const [specialSearch, setSpecialSearch] = useState('');
  const [showSpecialModal, setShowSpecialModal] = useState(false);
  const [filteredCars, setFilteredCars] = useState<Car[]>([]);
  const [selectedCarSpecial, setSelectedCarSpecial] = useState<Car | null>(null);
  const [specialOldPrice, setSpecialOldPrice] = useState('');
  const [specialDiscountType, setSpecialDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [specialDiscountValue, setSpecialDiscountValue] = useState('');
  const [specialLabel, setSpecialLabel] = useState('');
  const [specialStartDate, setSpecialStartDate] = useState('');
  const [specialEndDate, setSpecialEndDate] = useState('');
  const [specialNote, setSpecialNote] = useState('');
  const [editingSpecial, setEditingSpecial] = useState<SpecialOffer | null>(null);

  // CONTACTS STATE
  const [contacts, setContacts] = useState<ContactInfo>({});
  const [settings, setSettings] = useState<WebsiteSettings>({
    name: '',
    description: '',
    logo: '',
    navbar_logo: '',
    landing_background: '',
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // SETTINGS — uploads (logo + image de fond, même bucket "website")
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingNavbarLogo, setUploadingNavbarLogo] = useState(false);
  const [uploadingBackground, setUploadingBackground] = useState(false);
  const [logoDragOver, setLogoDragOver] = useState(false);
  const [navbarLogoDragOver, setNavbarLogoDragOver] = useState(false);

  // PROMO CODES STATE
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [newPromoCode, setNewPromoCode] = useState(generateRandomPromoCode());
  const [newPromoPct, setNewPromoPct] = useState('10');
  const [creatingPromo, setCreatingPromo] = useState(false);

  const notify = (type: 'success' | 'error', message: string, ms = 4000) => {
    setNotification({ type, message });
    setTimeout(() => setNotification(null), ms);
  };

  // Load data from database
  useEffect(() => {
    const loadData = async () => {
      try {
        setLoading(true);

        const [carsData, specialOffersData, contactsData, settingsData] = await Promise.all([
          DatabaseService.getCars(),
          DatabaseService.getSpecialOffers(),
          DatabaseService.getWebsiteContacts(),
          DatabaseService.getWebsiteSettings(),
        ]);

        setSiteCars(carsData);
        setSpecialOffers(specialOffersData);
        setContacts(contactsData);
        setSettings(settingsData);
        setError(null);

        // Codes promo chargés à part : si la table n'existe pas encore
        // (migration non appliquée), le reste de la page fonctionne quand même.
        try {
          setPromoCodes(await DatabaseService.getPromoCodes());
          setPromoError(null);
        } catch (promoErr: any) {
          console.warn('Promo codes unavailable:', promoErr);
          setPromoError(promoErr.message || 'Table promo_codes indisponible');
        }
      } catch (error: any) {
        console.error('Error loading website data:', error);
        if (error.message?.includes('JWT') || error.message?.includes('auth') || error.code === 'PGRST301') {
          setError('Session expirée. Veuillez vous reconnecter.');
        } else {
          setError('Erreur lors du chargement des données du site web');
        }
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, []);

  // ─── CODES PROMO ────────────────────────────────────────────────────────────
  const handleCreatePromo = async () => {
    const pct = parseFloat(newPromoPct);
    const code = (newPromoCode || '').trim().toUpperCase();
    if (!code) {
      notify('error', lang === 'fr' ? 'Générez ou saisissez un code' : 'قم بإنشاء أو إدخال رمز');
      return;
    }
    if (!pct || pct <= 0 || pct > 100) {
      notify('error', lang === 'fr' ? 'Le pourcentage doit être entre 1 et 100' : 'يجب أن تكون النسبة بين 1 و 100');
      return;
    }
    setCreatingPromo(true);
    try {
      const created = await DatabaseService.createPromoCode(code, pct);
      setPromoCodes(prev => [created, ...prev]);
      setNewPromoCode(generateRandomPromoCode());
      setPromoError(null);
      notify('success', lang === 'fr' ? `Code ${created.code} créé (−${created.discountPercentage}%)` : `تم إنشاء الرمز ${created.code} (−${created.discountPercentage}%)`);
    } catch (err: any) {
      notify('error', err.message || (lang === 'fr' ? 'Erreur lors de la création du code' : 'خطأ في إنشاء الرمز'), 6000);
    } finally {
      setCreatingPromo(false);
    }
  };

  const handleDeletePromo = async (promo: PromoCode) => {
    if (!confirm(lang === 'fr' ? `Supprimer le code ${promo.code} ?` : `حذف الرمز ${promo.code}؟`)) return;
    try {
      await DatabaseService.deletePromoCode(promo.id);
      setPromoCodes(prev => prev.filter(p => p.id !== promo.id));
    } catch (err: any) {
      notify('error', err.message || (lang === 'fr' ? 'Erreur lors de la suppression' : 'خطأ في الحذف'));
    }
  };

  const handleTogglePromoActive = async (promo: PromoCode) => {
    try {
      await DatabaseService.setPromoCodeActive(promo.id, !promo.isActive);
      setPromoCodes(prev => prev.map(p => p.id === promo.id ? { ...p, isActive: !promo.isActive } : p));
    } catch (err: any) {
      notify('error', err.message || (lang === 'fr' ? 'Erreur lors du changement de statut' : 'خطأ في تغيير الحالة'));
    }
  };

  const handleCopyPromo = async (promo: PromoCode) => {
    try {
      await navigator.clipboard.writeText(promo.code);
      notify('success', lang === 'fr' ? `Code ${promo.code} copié !` : `تم نسخ الرمز ${promo.code}!`, 2000);
    } catch {
      /* clipboard indisponible : ignorer */
    }
  };

  // OFFERS TAB — toggle masquer/afficher une voiture sur le site
  // (mise à jour optimiste avec rollback si l'écriture échoue).
  const handleToggleCarVisibility = async (car: Car) => {
    const newHidden = !(car.isHiddenFromSite === true);
    setSiteCars(prev => prev.map(c => c.id === car.id ? { ...c, isHiddenFromSite: newHidden } : c));
    try {
      await DatabaseService.setCarVisibility(car.id, newHidden);
      setNotification({
        type: 'success',
        message: lang === 'fr'
          ? (newHidden ? `${car.brand} ${car.model} est maintenant masquée du site` : `${car.brand} ${car.model} est maintenant affichée sur le site`)
          : (newHidden ? `تم إخفاء ${car.brand} ${car.model} من الموقع` : `تم إظهار ${car.brand} ${car.model} على الموقع`),
      });
      setTimeout(() => setNotification(null), 3000);
    } catch (error: any) {
      setSiteCars(prev => prev.map(c => c.id === car.id ? { ...c, isHiddenFromSite: !newHidden } : c));
      console.error('Error toggling car visibility:', error);
      setNotification({ type: 'error', message: error.message || (lang === 'fr' ? 'Erreur lors du changement de visibilité' : 'خطأ في تغيير الرؤية') });
      setTimeout(() => setNotification(null), 6000);
    }
  };

  const offerTabCars = offerSearch.trim()
    ? siteCars.filter(car =>
        car.brand.toLowerCase().includes(offerSearch.toLowerCase()) ||
        car.model.toLowerCase().includes(offerSearch.toLowerCase()) ||
        car.registration.toLowerCase().includes(offerSearch.toLowerCase())
      )
    : siteCars;

  // SPECIAL OFFERS SEARCH
  const handleSpecialSearch = (query: string) => {
    setSpecialSearch(query);
    if (query.trim()) {
      const filtered = siteCars.filter(car =>
        car.brand.toLowerCase().includes(query.toLowerCase()) ||
        car.model.toLowerCase().includes(query.toLowerCase()) ||
        car.registration.toLowerCase().includes(query.toLowerCase()) ||
        car.vin.toLowerCase().includes(query.toLowerCase())
      );
      setFilteredCars(filtered);
    } else {
      setFilteredCars([]);
    }
  };

  const handleSelectCarSpecial = (car: Car) => {
    setSelectedCarSpecial(car);
    setSpecialSearch(`${car.brand} ${car.model}`);
    setFilteredCars([]);
    // Le prix original est proposé automatiquement depuis la voiture
    setSpecialOldPrice(String(car.priceDay));
  };

  // Prix promotionnel calculé à partir de la remise (pourcentage ou montant fixe)
  const computedSpecialNewPrice = (() => {
    const oldP = parseFloat(specialOldPrice);
    const val = parseFloat(specialDiscountValue);
    if (!oldP || !val || val <= 0) return null;
    const newP = specialDiscountType === 'percentage' ? oldP * (1 - val / 100) : oldP - val;
    return newP > 0 && newP < oldP ? Math.round(newP) : null;
  })();

  const specialDatesValid = !specialStartDate || !specialEndDate || specialStartDate <= specialEndDate;
  const isSpecialFormValid = !!selectedCarSpecial && !!computedSpecialNewPrice && specialDatesValid;

  const resetSpecialForm = () => {
    setShowSpecialModal(false);
    setEditingSpecial(null);
    setSelectedCarSpecial(null);
    setSpecialOldPrice('');
    setSpecialDiscountType('percentage');
    setSpecialDiscountValue('');
    setSpecialLabel('');
    setSpecialStartDate('');
    setSpecialEndDate('');
    setSpecialNote('');
    setSpecialSearch('');
    setFilteredCars([]);
  };

  const handleAddSpecial = async () => {
    if (!selectedCarSpecial || !computedSpecialNewPrice || !specialDatesValid) return;
    // La voiture liée doit toujours exister
    if (!siteCars.some(c => c.id === selectedCarSpecial.id)) {
      setNotification({ type: 'error', message: lang === 'fr' ? 'La voiture sélectionnée n\'existe plus' : 'السيارة المحددة لم تعد موجودة' });
      setTimeout(() => setNotification(null), 4000);
      return;
    }
    const payload = {
      carId: selectedCarSpecial.id,
      oldPrice: parseFloat(specialOldPrice),
      newPrice: computedSpecialNewPrice,
      note: specialNote,
      isActive: editingSpecial ? editingSpecial.isActive : true,
      label: specialLabel,
      discountType: specialDiscountType,
      discountValue: parseFloat(specialDiscountValue),
      startDate: specialStartDate,
      endDate: specialEndDate,
    };
    try {
      if (editingSpecial) {
        const updatedSpecial = await DatabaseService.updateSpecialOffer(editingSpecial.id, payload);
        setSpecialOffers(prev => prev.map(s => s.id === editingSpecial.id ? updatedSpecial : s));
      } else {
        const newSpecial = await DatabaseService.createSpecialOffer(payload);
        setSpecialOffers(prev => [newSpecial, ...prev]);
      }
      resetSpecialForm();
    } catch (error: any) {
      console.error('Error saving special offer:', error);
      setNotification({ type: 'error', message: error.message || (lang === 'fr' ? 'Erreur lors de la sauvegarde de l\'offre spéciale' : 'خطأ في حفظ العرض الخاص') });
      setTimeout(() => setNotification(null), 6000);
    }
  };

  const handleDeleteSpecial = async (id: string) => {
    if (confirm(lang === 'fr' ? 'Êtes-vous sûr?' : 'هل أنت متأكد؟')) {
      try {
        await DatabaseService.deleteSpecialOffer(id);
        setSpecialOffers(prev => prev.filter(s => s.id !== id));
      } catch (error) {
        console.error('Error deleting special offer:', error);
        setNotification({ type: 'error', message: lang === 'fr' ? 'Erreur lors de la suppression' : 'خطأ في الحذف' });
        setTimeout(() => setNotification(null), 4000);
      }
    }
  };

  const handleEditSpecial = (special: SpecialOffer) => {
    setEditingSpecial(special);
    setSelectedCarSpecial(special.car);
    setSpecialOldPrice(special.oldPrice.toString());
    // Retrouve la remise stockée, sinon la déduit des prix ancien/nouveau
    if (special.discountType && special.discountValue) {
      setSpecialDiscountType(special.discountType);
      setSpecialDiscountValue(special.discountValue.toString());
    } else {
      setSpecialDiscountType('fixed');
      setSpecialDiscountValue(String(Math.max(0, special.oldPrice - special.newPrice)));
    }
    setSpecialLabel(special.label || '');
    setSpecialStartDate(special.startDate ? special.startDate.substring(0, 10) : '');
    setSpecialEndDate(special.endDate ? special.endDate.substring(0, 10) : '');
    setSpecialNote(special.note || '');
    setSpecialSearch(`${special.car.brand} ${special.car.model}`);
    setShowSpecialModal(true);
  };

  const handleToggleSpecialStatus = async (id: string) => {
    try {
      const updatedSpecial = await DatabaseService.toggleSpecialOfferStatus(id);
      setSpecialOffers(prev => prev.map(s => s.id === id ? updatedSpecial : s));
    } catch (error) {
      console.error('Error toggling special offer status:', error);
      setNotification({ type: 'error', message: lang === 'fr' ? 'Erreur lors du changement de statut' : 'خطأ في تغيير الحالة' });
      setTimeout(() => setNotification(null), 4000);
    }
  };

  const handleSaveContacts = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await DatabaseService.updateWebsiteContacts(contacts);
      setNotification({ type: 'success', message: lang === 'fr' ? 'Contacts enregistrés avec succès!' : 'تم حفظ جهات الاتصال بنجاح!' });
      setTimeout(() => setNotification(null), 4000);
    } catch (error: any) {
      console.error('Error saving contacts:', error);
      setNotification({ type: 'error', message: lang === 'fr' ? 'Erreur lors de la sauvegarde des contacts' : 'خطأ في حفظ جهات الاتصال' });
      setTimeout(() => setNotification(null), 4000);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      // Ensure settings are properly prepared for saving
      const settingsToSave = {
        ...settings,
        name: settings.name || '',
        description: settings.description || '',
        logo: settings.logo || '',
        navbar_logo: settings.navbar_logo || '',
      };

      await DatabaseService.updateWebsiteSettings(settingsToSave);
      
      // Reload settings after save to confirm
      const updatedSettings = await DatabaseService.getWebsiteSettings();
      setSettings(updatedSettings);
      
      setNotification({ type: 'success', message: lang === 'fr' ? 'Paramètres enregistrés avec succès!' : 'تم حفظ الإعدادات بنجاح!' });
      setTimeout(() => setNotification(null), 4000);
    } catch (error: any) {
      console.error('Error saving settings:', error);
      if (error.message?.includes('JWT') || error.message?.includes('auth') || error.code === 'PGRST301') {
        setNotification({ type: 'error', message: lang === 'fr' ? 'Session expirée. Veuillez vous reconnecter.' : 'انتهت جلستك. يرجى تسجيل الدخول مرة أخرى.' });
        setTimeout(() => setNotification(null), 4000);
        setTimeout(() => window.location.reload(), 2000);
      } else {
        const detail = error?.message ? ` — ${error.message}` : '';
        setNotification({ type: 'error', message: (lang === 'fr' ? 'Erreur lors de la sauvegarde' : 'خطأ في الحفظ') + detail });
        setTimeout(() => setNotification(null), error?.code === 'DB_PATCH_REQUIRED' ? 12000 : 6000);
      }
    }
  };

  const handleContactChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setContacts(prev => ({ ...prev, [name]: value }));
  };

  const validateImageFile = (file: File): boolean => {
    if (!file.type.startsWith('image/')) {
      notify('error', lang === 'fr' ? 'Veuillez sélectionner une image valide' : 'يرجى تحديد صورة صحيحة');
      return false;
    }
    if (file.size > 5 * 1024 * 1024) {
      notify('error', lang === 'fr' ? 'La taille du fichier ne doit pas dépasser 5MB' : 'حجم الملف لا يجب أن يتجاوز 5MB');
      return false;
    }
    return true;
  };

  // Le logo part dans le bucket Supabase "website" (le même que l'image de fond)
  // et c'est son URL publique qui est stockée dans website_settings.logo.
  //
  // Repli base64 : uniquement pour les petits fichiers. Une data URL est
  // relue à CHAQUE affichage du site public depuis la ligne de settings ;
  // y coller un PNG de plusieurs Mo ralentirait tout le site. Au-delà du seuil
  // on refuse et on explique quoi corriger, plutôt que de dégrader en silence.
  const DATA_URL_FALLBACK_MAX = 512 * 1024; // 512 Ko

  /** Les deux logos suivent exactement le même chemin : même bucket, même repli. */
  type LogoField = 'logo' | 'navbar_logo';

  const saveLogo = async (file: File, field: LogoField) => {
    if (!validateImageFile(file)) return;

    const setBusy = field === 'logo' ? setUploadingLogo : setUploadingNavbarLogo;
    setBusy(true);
    try {
      let logoValue: string;
      const uploaded = await uploadWebsiteImage(file, field === 'logo' ? 'logo' : 'navbar-logo');

      if (uploaded.success && uploaded.url) {
        logoValue = uploaded.url;
      } else if (file.size <= DATA_URL_FALLBACK_MAX) {
        console.warn('Bucket "website" indisponible, repli data URL:', uploaded.error);
        logoValue = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = ev => resolve(ev.target?.result as string);
          reader.onerror = () => reject(new Error('read error'));
          reader.readAsDataURL(file);
        });
      } else {
        notify(
          'error',
          (uploaded.error || (lang === 'fr' ? 'Téléversement refusé' : 'تم رفض التحميل')) +
            (lang === 'fr'
              ? ' — image trop lourde pour le repli local. Corrigez le bucket "website", ou réessayez avec une image de moins de 512 Ko.'
              : ' — الصورة كبيرة جدًا للحفظ المحلي. أصلح مساحة التخزين "website" أو استخدم صورة أقل من 512 كيلوبايت.'),
          9000,
        );
        return;
      }

      const saved = await DatabaseService.updateWebsiteSettings({ ...settings, [field]: logoValue });

      // updateWebsiteSettings retombe sur un upsert SANS la colonne quand celle-ci
      // n'existe pas encore en base : les autres champs passent, mais la valeur
      // demandée est silencieusement perdue. On relit donc ce que la base a
      // réellement gardé — sans ça on afficherait « enregistré » alors que le
      // logo disparaîtrait au prochain rechargement.
      if (!saved[field]) {
        setSettings(prev => ({ ...prev, [field]: '' }));
        notify(
          'error',
          lang === 'fr'
            ? `La colonne « ${field} » n'existe pas encore dans votre base Supabase : le logo n'a PAS été enregistré. Exécutez le script supabase_full_setup.sql dans le SQL Editor de Supabase, puis réessayez.`
            : `العمود «${field}» غير موجود بعد في قاعدة بيانات Supabase: لم يتم حفظ الشعار. نفّذ السكربت supabase_full_setup.sql ثم أعد المحاولة.`,
          14000,
        );
        return;
      }

      setSettings(prev => ({ ...prev, [field]: saved[field] as string }));
      notify(
        'success',
        field === 'navbar_logo'
          ? (lang === 'fr'
              ? 'Logo de la barre de navigation enregistré — il apparaît maintenant sur le site.'
              : 'تم حفظ شعار شريط التنقل — يظهر الآن على الموقع.')
          : (lang === 'fr'
              ? 'Logo principal enregistré (barre latérale + documents imprimés).'
              : 'تم حفظ الشعار الرئيسي (الشريط الجانبي + المستندات المطبوعة).'),
        4000,
      );
    } catch (error: any) {
      console.error('Error auto-saving logo:', error);
      notify('error', error.message || (lang === 'fr' ? 'Erreur lors de la sauvegarde du logo' : 'خطأ في حفظ الشعار'));
    } finally {
      setBusy(false);
    }
  };

  const handleLogoUpload = (field: LogoField) => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await saveLogo(file, field);
  };

  const handleLogoDrop = (field: LogoField) => async (e: React.DragEvent) => {
    e.preventDefault();
    (field === 'logo' ? setLogoDragOver : setNavbarLogoDragOver)(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await saveLogo(file, field);
  };

  const handleRemoveLogo = async (field: LogoField) => {
    try {
      setSettings(prev => ({ ...prev, [field]: '' }));
      await DatabaseService.updateWebsiteSettings({ ...settings, [field]: '' });
      notify(
        'success',
        field === 'navbar_logo'
          ? (lang === 'fr'
              ? 'Logo de navigation retiré — le site réutilise le logo principal.'
              : 'تمت إزالة شعار التنقل — يعود الموقع إلى الشعار الرئيسي.')
          : (lang === 'fr' ? 'Logo principal retiré.' : 'تمت إزالة الشعار الرئيسي.'),
      );
    } catch (error: any) {
      notify('error', error.message || (lang === 'fr' ? 'Erreur' : 'خطأ'));
    }
  };

  // Image de fond du landing : MÊME bucket que le logo ("website"),
  // affichée floutée derrière le hero du site public.
  const handleBackgroundUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !validateImageFile(file)) return;

    setUploadingBackground(true);
    try {
      let bgValue: string | null = null;
      const uploaded = await uploadWebsiteImage(file, 'background');
      if (uploaded.success && uploaded.url) {
        bgValue = uploaded.url;
      } else {
        // Fallback: store as data URL (same pattern as logo upload)
        console.warn('Background storage upload failed, falling back to data URL:', uploaded.error);
        bgValue = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = ev => resolve(ev.target?.result as string);
          reader.onerror = () => reject(new Error('read error'));
          reader.readAsDataURL(file);
        });
      }
      setSettings(prev => ({ ...prev, landing_background: bgValue! }));
      await DatabaseService.updateWebsiteSettings({ ...settings, landing_background: bgValue! });
      notify('success', lang === 'fr' ? 'Image de fond enregistrée ! Elle apparaît floutée sur le landing.' : 'تم حفظ صورة الخلفية! ستظهر مموهة على الصفحة الرئيسية.');
    } catch (error: any) {
      console.error('Error saving background:', error);
      notify('error', error.message || (lang === 'fr' ? 'Erreur lors de la sauvegarde de l\'image de fond' : 'خطأ في حفظ صورة الخلفية'), 7000);
    } finally {
      setUploadingBackground(false);
    }
  };

  const handleRemoveBackground = async () => {
    try {
      setSettings(prev => ({ ...prev, landing_background: '' }));
      await DatabaseService.updateWebsiteSettings({ ...settings, landing_background: '' });
      notify('success', lang === 'fr' ? 'Image de fond retirée.' : 'تمت إزالة صورة الخلفية.');
    } catch (error: any) {
      notify('error', error.message || (lang === 'fr' ? 'Erreur' : 'خطأ'));
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Globe}
        title={{ fr: 'Gestion du site web', ar: 'إدارة الموقع الإلكتروني' }[lang]}
        subtitle={
          { fr: 'Offres · codes promo · contacts · paramètres', ar: 'العروض · رموز الخصم · جهات الاتصال · الإعدادات' }[lang]
        }
      />

      {error && (
        <Notice tone="error" icon={AlertTriangle}>
          <span className="flex items-center justify-between gap-4 w-full">
            <span className="min-w-0">{error}</span>
            {error.includes('Session expirée') && (
              <Button size="xs" variant="danger" onClick={() => window.location.reload()}>
                {lang === 'fr' ? 'Se reconnecter' : 'إعادة الاتصال'}
              </Button>
            )}
          </span>
        </Notice>
      )}

      <AnimatePresence>
        {notification && (
          <Notice
            key={notification.message}
            tone={notification.type === 'success' ? 'success' : 'error'}
            icon={notification.type === 'success' ? CheckCircle2 : AlertTriangle}
          >
            {notification.message}
          </Notice>
        )}
      </AnimatePresence>

      {loading ? (
        <LoadingState
          message={{ fr: 'Chargement des données…', ar: 'جاري تحميل البيانات…' }[lang]}
        />
      ) : (
          <>
            {/* ── Onglets ──
                Un seul contrôle segmenté plutôt qu'une grille de cinq pavés :
                le curseur actif glisse, on voit où l'on est sans compter. */}
            <Toolbar className="mb-4">
              <SegmentedTabs
                value={activeTab}
                onChange={setActiveTab}
                options={[
                  { value: 'offers'   as const, label: { fr: 'Offres',      ar: 'العروض' }[lang],        icon: Gift },
                  { value: 'special'  as const, label: { fr: 'Spéciales',   ar: 'خاصة' }[lang],          icon: Star },
                  { value: 'promo'    as const, label: { fr: 'Codes promo', ar: 'رموز الخصم' }[lang],    icon: Ticket },
                  { value: 'contacts' as const, label: { fr: 'Contacts',    ar: 'جهات الاتصال' }[lang],  icon: Phone },
                  { value: 'settings' as const, label: { fr: 'Paramètres',  ar: 'الإعدادات' }[lang],     icon: Settings },
                ]}
              />
            </Toolbar>

            <AnimatePresence mode="wait">
          {/* OFFERS TAB — les voitures existantes s'affichent automatiquement */}
          {activeTab === 'offers' && (
            <motion.div
              key="offers"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              {/* Header */}
              <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center gap-4">
                <div>
                  <h2 className="text-2xl font-black uppercase tracking-tighter text-saas-text-main flex items-center gap-3">
                    🎁 {{fr: 'Offres de Voitures', ar: 'عروض السيارات'}[lang]}
                  </h2>
                  <p className="text-saas-text-muted text-sm mt-1">
                    {{fr: 'Les voitures existantes sont affichées automatiquement sur le site. Utilisez le bouton pour masquer ou afficher une voiture.',
                      ar: 'تُعرض السيارات الموجودة تلقائيًا على الموقع. استخدم الزر لإخفاء أو إظهار سيارة.'}[lang]}
                  </p>
                </div>
                <input
                  type="text"
                  value={offerSearch}
                  onChange={e => setOfferSearch(e.target.value)}
                  placeholder={lang === 'fr' ? 'Rechercher une voiture...' : 'البحث عن سيارة...'}
                  className="input-saas lg:max-w-xs"
                />
              </div>

              {/* Compteur voitures visibles / masquées */}
              <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                <span className="flex items-center gap-1.5 bg-green-50 text-green-700 border border-green-200 px-3 py-1.5 rounded-lg">
                  <Eye size={13} />
                  {siteCars.filter(c => !c.isHiddenFromSite).length} {{fr: 'visibles sur le site', ar: 'ظاهرة على الموقع'}[lang]}
                </span>
                <span className="flex items-center gap-1.5 bg-slate-100 text-slate-600 border border-slate-200 px-3 py-1.5 rounded-lg">
                  <EyeOff size={13} />
                  {siteCars.filter(c => c.isHiddenFromSite === true).length} {{fr: 'masquées', ar: 'مخفية'}[lang]}
                </span>
              </div>

              {/* Grille de voitures — même carte que l'interface Voitures */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {offerTabCars.map(car => (
                  <CarCard
                    key={car.id}
                    car={car}
                    lang={lang}
                    onToggleVisibility={!(can('web-mgmt','edit')) ? undefined : handleToggleCarVisibility}
                  />
                ))}
              </div>

              {offerTabCars.length === 0 && (
                <div className="text-center py-20 bg-white rounded-3xl border-2 border-dashed border-saas-border">
                  <p className="text-saas-text-muted font-medium">
                    {{fr: 'Aucune voiture trouvée.', ar: 'لم يتم العثور على سيارات.'}[lang]}
                  </p>
                </div>
              )}
            </motion.div>
          )}


          {/* SPECIAL OFFERS TAB */}
          {activeTab === 'special' && (
            <motion.div
              key="special"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              {/* Header with Add Button */}
              <div className="flex justify-between items-center">
                <h2 className="text-2xl font-black uppercase tracking-tighter text-saas-text-main flex items-center gap-3">
                  ⭐ {{fr: 'Offres Spéciales', ar: 'عروض خاصة'}[lang]}
                </h2>
                {(can('web-mgmt','create')) && (
<button
                  onClick={() => {
                    resetSpecialForm();
                    setShowSpecialModal(true);
                  }}
                  className="btn-saas-primary px-6 py-3"
                >
                  ➕ {{fr: 'Créer une offre spéciale', ar: 'إنشاء عرض خاص'}[lang]}
                </button>
)}
              </div>

              {/* Special Offers Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {specialOffers.map(special => (
                  <motion.div
                    key={special.id}
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: special.isActive ? 1 : 0.6, scale: special.isActive ? 1 : 0.98 }}
                    transition={{ duration: 0.3 }}
                    className="bg-white rounded-2xl shadow-lg border border-saas-border overflow-hidden hover:shadow-xl transition-shadow relative group"
                  >
                    {/* Badge affichée / masquée du site */}
                    <div className="absolute top-3 right-3 flex items-center gap-2 bg-white rounded-full px-3 py-1 shadow-md z-10">
                      {special.isActive ? (
                        <>
                          <Eye size={14} className="text-green-500" />
                          <span className="text-xs font-bold text-green-500">
                            {{fr: 'Affichée', ar: 'ظاهرة'}[lang]}
                          </span>
                        </>
                      ) : (
                        <>
                          <EyeOff size={14} className="text-slate-500" />
                          <span className="text-xs font-bold text-slate-500">
                            {{fr: 'Masquée', ar: 'مخفية'}[lang]}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Car Image */}
                    <div className="relative h-48 overflow-hidden">
                      <CarPicture
                        src={special.car.images?.[0]}
                        alt={`${special.car.brand} ${special.car.model}`}
                        grayscale={!special.isActive}
                        className="w-full h-full transition-transform duration-700 group-hover:scale-110"
                        iconSize={40}
                      />
                      <div className="absolute top-2 left-2 bg-saas-primary-start/80 text-white text-[10px] font-bold px-2 py-1 rounded-lg backdrop-blur-sm shadow-lg">
                        {special.car.year}
                      </div>
                      {special.label && (
                        <div className="absolute bottom-2 left-2 flex items-center gap-1.5 bg-red-500 text-white text-[10px] font-bold px-2.5 py-1 rounded-lg shadow-lg">
                          <Tag size={11} />
                          {special.label}
                        </div>
                      )}
                    </div>

                    {/* Content */}
                    <div className="p-4 space-y-3">
                      <div>
                        <h3 className="font-black text-lg text-saas-text-main">
                          {special.car.brand} {special.car.model}
                        </h3>
                        <p className="text-sm text-saas-text-muted">{special.car.registration}</p>
                      </div>

                      {/* Price Comparison */}
                      <div className="bg-saas-bg p-3 rounded-lg space-y-2">
                        <div className="flex items-center justify-between">
                          <p className="text-xs text-saas-text-muted line-through">
                            💰 {special.oldPrice.toLocaleString('fr-FR')} {{fr: 'DA', ar: 'د.ج'}[lang]}
                          </p>
                          <span className="bg-red-500 text-white text-xs font-bold px-2 py-1 rounded">
                            -{Math.round((1 - special.newPrice / special.oldPrice) * 100)}%
                          </span>
                        </div>
                        <p className="font-black text-2xl text-green-600">
                          {special.newPrice.toLocaleString('fr-FR')} {{fr: 'DA', ar: 'د.ج'}[lang]}
                        </p>
                      </div>

                      {/* Période de validité (optionnelle) */}
                      {(special.startDate || special.endDate) && (
                        <div className="flex items-center gap-1.5 text-xs text-saas-text-muted font-medium">
                          <Calendar size={12} className="text-saas-primary-via" />
                          {special.startDate && special.endDate
                            ? (lang === 'fr'
                                ? `Du ${new Date(special.startDate).toLocaleDateString('fr-FR')} au ${new Date(special.endDate).toLocaleDateString('fr-FR')}`
                                : `من ${new Date(special.startDate).toLocaleDateString('fr-FR')} إلى ${new Date(special.endDate).toLocaleDateString('fr-FR')}`)
                            : special.startDate
                              ? (lang === 'fr' ? `À partir du ${new Date(special.startDate).toLocaleDateString('fr-FR')}` : `ابتداءً من ${new Date(special.startDate).toLocaleDateString('fr-FR')}`)
                              : (lang === 'fr' ? `Jusqu'au ${new Date(special.endDate!).toLocaleDateString('fr-FR')}` : `حتى ${new Date(special.endDate!).toLocaleDateString('fr-FR')}`)}
                        </div>
                      )}

                      {special.note && (
                        <div className="text-xs text-saas-text-muted">
                          <p className="font-bold">📝 {{fr: 'Note', ar: 'ملاحظة'}[lang]}</p>
                          <p>{special.note}</p>
                        </div>
                      )}

                      {/* Actions */}
                      <div className="flex gap-2 pt-3 border-t border-saas-border flex-wrap">
                        {(can('web-mgmt','edit')) && (
<button
                          onClick={() => handleToggleSpecialStatus(special.id)}
                          className={`flex-1 font-bold py-2 px-3 rounded-lg transition-colors text-sm flex items-center justify-center gap-1.5 ${
                            special.isActive
                              ? 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                              : 'bg-green-100 hover:bg-green-200 text-green-700'
                          }`}
                        >
                          {special.isActive ? <EyeOff size={14} /> : <Eye size={14} />}
                          {{fr: special.isActive ? 'Masquer du site' : 'Afficher sur le site', ar: special.isActive ? 'إخفاء من الموقع' : 'إظهار على الموقع'}[lang]}
                        </button>
)}
                        {(can('web-mgmt','edit')) && (
<button
                          onClick={() => handleEditSpecial(special)}
                          className="flex-1 btn-saas-secondary py-2 px-3 text-sm"
                        >
                          ✏️ {{fr: 'Éditer', ar: 'تحرير'}[lang]}
                        </button>
)}
                        {(can('web-mgmt','delete')) && (
<button
                          onClick={() => handleDeleteSpecial(special.id)}
                          className="flex-1 bg-red-100 hover:bg-red-200 text-red-700 font-bold py-2 px-3 rounded-lg transition-colors text-sm"
                        >
                          🗑️ {{fr: 'Supprimer', ar: 'حذف'}[lang]}
                        </button>
)}
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>

              {/* Add/Edit Special Modal */}
              <AnimatePresence>
                {showSpecialModal && (
                  <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95, y: 20 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      className="bg-white w-full max-w-2xl rounded-[2rem] shadow-2xl overflow-hidden flex flex-col max-h-[90vh] border border-saas-border"
                    >
                      <div className="p-8 border-b border-saas-border flex items-center justify-between bg-linear-to-r from-saas-primary-start via-saas-primary-via to-saas-primary-end text-white">
                        <div>
                          <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
                            {editingSpecial ? '✏️ Modifier l\'offre spéciale' : '⭐ Nouvelle offre spéciale'}
                          </h2>
                          <p className="text-white/70 text-[10px] font-bold uppercase tracking-widest mt-1">
                            {lang === 'fr' ? 'Gestion des offres spéciales' : 'إدارة العروض الخاصة'}
                          </p>
                        </div>
                        <button onClick={() => setShowSpecialModal(false)} className="p-2.5 hover:bg-white/20 rounded-xl transition-colors">
                          <X size={24} />
                        </button>
                      </div>

                      <div className="flex-1 overflow-y-auto p-8 space-y-8 custom-scrollbar bg-saas-bg">
                        {/* Sélection de Voiture */}
                        <section className="space-y-6">
                          <h3 className="text-xs font-black text-saas-primary-via flex items-center gap-3 uppercase tracking-[0.2em]">
                            <span className="p-2 bg-saas-primary-via/10 rounded-lg">🚗</span>
                            Sélection de Voiture
                          </h3>
                          <div className="space-y-4">
                            <div className="space-y-2">
                              <label className="label-saas">
                                {lang === 'fr' ? 'Rechercher une voiture' : 'البحث عن مركبة'}
                              </label>
                              <div className="relative">
                                <input
                                  type="text"
                                  value={specialSearch}
                                  onChange={e => handleSpecialSearch(e.target.value)}
                                  placeholder={lang === 'fr' ? 'Marque, modèle, immatriculation...' : 'الماركة، الموديل، رقم التسجيل...'}
                                  className="input-saas"
                                  autoComplete="off"
                                />
                                {filteredCars.length > 0 && (
                                  <div className="absolute top-full left-0 right-0 bg-white border border-saas-border rounded-lg mt-1 max-h-48 overflow-y-auto z-50 shadow-lg">
                                    {filteredCars.map(car => (
                                      <button
                                        key={car.id}
                                        onClick={() => handleSelectCarSpecial(car)}
                                        className="w-full text-left p-4 hover:bg-saas-bg transition-colors border-b border-saas-border last:border-b-0"
                                      >
                                        <div className="flex items-center gap-3">
                                          <CarPicture
                                            src={car.images?.[0]}
                                            alt={`${car.brand} ${car.model}`}
                                            className="w-12 h-12 rounded-lg shrink-0"
                                            iconSize={18}
                                          />
                                          <div>
                                            <p className="font-bold">{car.brand} {car.model}</p>
                                            <p className="text-xs text-saas-text-muted">{car.registration} • {car.year} • {car.priceDay.toLocaleString('fr-FR')} DZD/jour</p>
                                          </div>
                                        </div>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>

                            {selectedCarSpecial && (
                              <div className="bg-white p-4 rounded-2xl border border-saas-border">
                                <div className="flex items-center gap-4">
                                  <CarPicture
                                    src={selectedCarSpecial.images?.[0]}
                                    alt={`${selectedCarSpecial.brand} ${selectedCarSpecial.model}`}
                                    className="w-16 h-16 rounded-xl shrink-0"
                                    iconSize={22}
                                  />
                                  <div>
                                    <h4 className="font-black text-lg">{selectedCarSpecial.brand} {selectedCarSpecial.model}</h4>
                                    <p className="text-sm text-saas-text-muted">{selectedCarSpecial.registration}</p>
                                    <p className="text-xs text-saas-primary-via font-bold">{selectedCarSpecial.priceDay.toLocaleString('fr-FR')} DZD/jour</p>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        </section>

                        {/* Configuration de la Remise */}
                        <section className="space-y-6">
                          <h3 className="text-xs font-black text-saas-primary-via flex items-center gap-3 uppercase tracking-[0.2em]">
                            <span className="p-2 bg-saas-primary-via/10 rounded-lg">💰</span>
                            {lang === 'fr' ? 'Configuration de la Remise' : 'إعداد الخصم'}
                          </h3>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                            <div className="space-y-2">
                              <label className="label-saas">
                                {lang === 'fr' ? 'Prix original (DZD/jour)' : 'السعر الأصلي (دج/يوم)'}
                              </label>
                              <input
                                type="number"
                                value={specialOldPrice}
                                onChange={e => setSpecialOldPrice(e.target.value)}
                                placeholder="0"
                                className="input-saas"
                                min="0"
                              />
                              {selectedCarSpecial && (
                                <p className="text-xs text-saas-text-muted">
                                  {lang === 'fr' ? 'Prix normal' : 'السعر العادي'}: {selectedCarSpecial.priceDay.toLocaleString('fr-FR')} DZD/jour
                                </p>
                              )}
                            </div>

                            <div className="space-y-2">
                              <label className="label-saas">
                                {lang === 'fr' ? 'Type de remise' : 'نوع الخصم'}
                              </label>
                              <select
                                value={specialDiscountType}
                                onChange={e => setSpecialDiscountType(e.target.value as 'percentage' | 'fixed')}
                                className="input-saas"
                              >
                                <option value="percentage">{lang === 'fr' ? 'Pourcentage (%)' : 'نسبة مئوية (%)'}</option>
                                <option value="fixed">{lang === 'fr' ? 'Montant fixe (DZD)' : 'مبلغ ثابت (دج)'}</option>
                              </select>
                            </div>

                            <div className="space-y-2">
                              <label className="label-saas">
                                {lang === 'fr'
                                  ? (specialDiscountType === 'percentage' ? 'Remise (%)' : 'Remise (DZD)')
                                  : (specialDiscountType === 'percentage' ? 'الخصم (%)' : 'الخصم (دج)')}
                              </label>
                              <input
                                type="number"
                                value={specialDiscountValue}
                                onChange={e => setSpecialDiscountValue(e.target.value)}
                                placeholder="0"
                                className="input-saas"
                                min="0"
                                max={specialDiscountType === 'percentage' ? 99 : undefined}
                              />
                            </div>
                          </div>

                          {/* Prix promotionnel calculé */}
                          {computedSpecialNewPrice ? (
                            <motion.div
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="bg-green-50 border border-green-200 rounded-2xl p-4 flex items-center justify-between"
                            >
                              <div>
                                <p className="text-xs font-bold text-green-700 uppercase tracking-wider">
                                  {lang === 'fr' ? 'Prix promotionnel' : 'السعر الترويجي'}
                                </p>
                                <p className="font-black text-2xl text-green-600">
                                  {computedSpecialNewPrice.toLocaleString('fr-FR')} DZD/jour
                                  <span className="text-sm text-saas-text-muted line-through ml-3">
                                    {parseFloat(specialOldPrice).toLocaleString('fr-FR')} DZD
                                  </span>
                                </p>
                              </div>
                              <span className="bg-red-500 text-white text-sm font-bold px-3 py-1.5 rounded-lg">
                                -{Math.round((1 - computedSpecialNewPrice / parseFloat(specialOldPrice)) * 100)}%
                              </span>
                            </motion.div>
                          ) : (specialDiscountValue && specialOldPrice ? (
                            <p className="text-xs text-red-600 font-bold">
                              {lang === 'fr'
                                ? 'Remise invalide : le prix promotionnel doit rester supérieur à 0 et inférieur au prix original.'
                                : 'خصم غير صالح: يجب أن يبقى السعر الترويجي أكبر من 0 وأقل من السعر الأصلي.'}
                            </p>
                          ) : null)}
                        </section>

                        {/* Détails de la Promotion */}
                        <section className="space-y-6">
                          <h3 className="text-xs font-black text-saas-primary-via flex items-center gap-3 uppercase tracking-[0.2em]">
                            <span className="p-2 bg-saas-primary-via/10 rounded-lg">🏷️</span>
                            {lang === 'fr' ? 'Détails de la Promotion' : 'تفاصيل العرض'}
                          </h3>

                          <div className="space-y-2">
                            <label className="label-saas">
                              {lang === 'fr' ? 'Titre / label (optionnel)' : 'العنوان (اختياري)'}
                            </label>
                            <input
                              type="text"
                              value={specialLabel}
                              onChange={e => setSpecialLabel(e.target.value)}
                              placeholder={lang === 'fr' ? 'Ex : Promo été, Offre week-end...' : 'مثال: عرض الصيف...'}
                              className="input-saas"
                            />
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="space-y-2">
                              <label className="label-saas">
                                {lang === 'fr' ? 'Date de début (optionnel)' : 'تاريخ البدء (اختياري)'}
                              </label>
                              <input
                                type="date"
                                value={specialStartDate}
                                onChange={e => setSpecialStartDate(e.target.value)}
                                className="input-saas"
                              />
                            </div>
                            <div className="space-y-2">
                              <label className="label-saas">
                                {lang === 'fr' ? 'Date de fin (optionnel)' : 'تاريخ الانتهاء (اختياري)'}
                              </label>
                              <input
                                type="date"
                                value={specialEndDate}
                                onChange={e => setSpecialEndDate(e.target.value)}
                                className="input-saas"
                                min={specialStartDate || undefined}
                              />
                            </div>
                          </div>
                          {!specialDatesValid && (
                            <p className="text-xs text-red-600 font-bold">
                              {lang === 'fr'
                                ? 'La date de fin doit être postérieure ou égale à la date de début.'
                                : 'يجب أن يكون تاريخ الانتهاء بعد تاريخ البدء أو مساويًا له.'}
                            </p>
                          )}

                          <div className="space-y-2">
                            <label className="label-saas">
                              {lang === 'fr' ? 'Note (optionnel)' : 'ملاحظة (اختياري)'}
                            </label>
                            <textarea
                              value={specialNote}
                              onChange={e => setSpecialNote(e.target.value)}
                              placeholder={lang === 'fr' ? 'Ajouter une note pour cette offre spéciale...' : 'أضف ملاحظة لهذا العرض الخاص...'}
                              rows={3}
                              className="input-saas resize-none"
                            />
                          </div>
                        </section>
                      </div>

                      <div className="p-8 border-t border-saas-border flex items-center justify-between gap-4 bg-white">
                        <div>
                          {editingSpecial && (
                            ((can('web-mgmt','delete')) ? (
<button
                              onClick={() => handleDeleteSpecial(editingSpecial.id)}
                              className="btn-saas-danger px-6"
                            >
                              {lang === 'fr' ? 'Supprimer' : 'حذف'}
                            </button>
) : null)
                          )}
                        </div>
                        <div className="flex items-center gap-4">
                          <button
                            onClick={() => setShowSpecialModal(false)}
                            className="btn-saas-outline px-8"
                          >
                            {lang === 'fr' ? 'Annuler' : 'إلغاء'}
                          </button>
                          <button
                            onClick={handleAddSpecial}
                            disabled={!isSpecialFormValid}
                            className="btn-saas-primary px-12 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {editingSpecial ? (lang === 'fr' ? 'Modifier l\'offre' : 'تعديل العرض') : (lang === 'fr' ? 'Créer l\'offre spéciale' : 'إنشاء العرض الخاص')}
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
            </motion.div>
          )}

          {/* PROMO CODES TAB */}
          {activeTab === 'promo' && (
            <motion.div
              key="promo"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              <div>
                <h2 className="text-2xl font-black uppercase tracking-tighter text-saas-text-main flex items-center gap-3">
                  🎟️ {{fr: 'Codes Promo', ar: 'رموز الخصم'}[lang]}
                </h2>
                <p className="text-saas-text-muted text-sm mt-1">
                  {{fr: 'Générez des codes de réduction à usage unique. Le client les saisit à la dernière étape de la réservation sur le site — le code devient "Utilisé" automatiquement.',
                    ar: 'أنشئ رموز خصم للاستخدام مرة واحدة. يدخلها العميل في الخطوة الأخيرة من الحجز على الموقع — يصبح الرمز "مستخدمًا" تلقائيًا.'}[lang]}
                </p>
              </div>

              {/* Migration manquante */}
              {promoError && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-amber-800 text-sm font-medium">
                  ⚠️ {promoError}
                </div>
              )}

              {/* Créer un code */}
              <div className="bg-white rounded-2xl shadow-lg border border-saas-border p-6 space-y-4">
                <h3 className="text-xs font-black text-saas-primary-via uppercase tracking-[0.2em] flex items-center gap-2">
                  <Ticket size={16} /> {{fr: 'Nouveau code', ar: 'رمز جديد'}[lang]}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto] gap-4 items-end">
                  <div className="space-y-2">
                    <label className="label-saas">{{fr: 'Code', ar: 'الرمز'}[lang]}</label>
                    <input
                      type="text"
                      value={newPromoCode}
                      onChange={e => setNewPromoCode(e.target.value.toUpperCase())}
                      className="input-saas font-mono font-bold tracking-widest"
                      placeholder="EX: A7KP93QD"
                      maxLength={20}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setNewPromoCode(generateRandomPromoCode())}
                    className="btn-saas-secondary py-3 px-4 flex items-center gap-2 whitespace-nowrap"
                    title={lang === 'fr' ? 'Générer un code aléatoire' : 'إنشاء رمز عشوائي'}
                  >
                    <RefreshCw size={16} />
                    {{fr: 'Aléatoire', ar: 'عشوائي'}[lang]}
                  </button>
                  <div className="space-y-2">
                    <label className="label-saas">{{fr: 'Réduction (%)', ar: 'الخصم (%)'}[lang]}</label>
                    <input
                      type="number"
                      value={newPromoPct}
                      onChange={e => setNewPromoPct(e.target.value)}
                      className="input-saas"
                      min={1}
                      max={100}
                      placeholder="10"
                    />
                  </div>
                  {(can('web-mgmt','create')) && (
<button
                    type="button"
                    onClick={handleCreatePromo}
                    disabled={creatingPromo}
                    className="btn-saas-primary py-3 px-8 whitespace-nowrap disabled:opacity-50"
                  >
                    {creatingPromo
                      ? <Loader2 size={16} className="animate-spin" />
                      : <>➕ {{fr: 'Créer le code', ar: 'إنشاء الرمز'}[lang]}</>}
                  </button>
)}
                </div>
              </div>

              {/* Liste des codes */}
              {promoCodes.length === 0 ? (
                <div className="text-center py-16 bg-white rounded-3xl border-2 border-dashed border-saas-border">
                  <div className="text-5xl opacity-20 mb-3">🎟️</div>
                  <p className="text-saas-text-muted font-medium">
                    {{fr: 'Aucun code promo pour le moment.', ar: 'لا توجد رموز خصم بعد.'}[lang]}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {promoCodes.map(promo => (
                    <motion.div
                      key={promo.id}
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className={`bg-white rounded-2xl shadow-md border p-5 space-y-3 ${
                        promo.isUsed ? 'border-slate-200 opacity-70' : promo.isActive ? 'border-green-200' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-mono font-black text-lg tracking-[0.2em] text-saas-text-main">{promo.code}</p>
                        <span className={`text-xs font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${
                          promo.isUsed
                            ? 'bg-slate-100 text-slate-600'
                            : promo.isActive
                              ? 'bg-green-100 text-green-700'
                              : 'bg-amber-100 text-amber-700'
                        }`}>
                          {promo.isUsed
                            ? {fr: '✔ Utilisé', ar: '✔ مستخدم'}[lang]
                            : promo.isActive
                              ? {fr: '● Actif', ar: '● نشط'}[lang]
                              : {fr: '⏸ Désactivé', ar: '⏸ معطل'}[lang]}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <p className="font-black text-3xl text-saas-primary-via">−{promo.discountPercentage}%</p>
                        <div className="text-right text-xs text-saas-text-muted">
                          <p>{{fr: 'Créé le', ar: 'أنشئ في'}[lang]} {new Date(promo.createdAt).toLocaleDateString('fr-FR')}</p>
                          {promo.isUsed && promo.usedAt && (
                            <p className="font-bold">{{fr: 'Utilisé le', ar: 'استخدم في'}[lang]} {new Date(promo.usedAt).toLocaleDateString('fr-FR')}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex gap-2 pt-2 border-t border-saas-border">
                        <button
                          onClick={() => handleCopyPromo(promo)}
                          className="flex-1 bg-saas-bg hover:bg-slate-100 text-saas-text-main font-bold py-2 px-2 rounded-lg text-xs flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Copy size={13} /> {{fr: 'Copier', ar: 'نسخ'}[lang]}
                        </button>
                        {!promo.isUsed && (
                          ((can('web-mgmt','edit')) ? (
<button
                            onClick={() => handleTogglePromoActive(promo)}
                            className={`flex-1 font-bold py-2 px-2 rounded-lg text-xs flex items-center justify-center gap-1.5 transition-colors ${
                              promo.isActive
                                ? 'bg-amber-100 hover:bg-amber-200 text-amber-700'
                                : 'bg-green-100 hover:bg-green-200 text-green-700'
                            }`}
                          >
                            {promo.isActive ? <EyeOff size={13} /> : <Eye size={13} />}
                            {promo.isActive ? {fr: 'Désactiver', ar: 'تعطيل'}[lang] : {fr: 'Activer', ar: 'تفعيل'}[lang]}
                          </button>
) : null)
                        )}
                        {(can('web-mgmt','delete')) && (
<button
                          onClick={() => handleDeletePromo(promo)}
                          className="flex-1 bg-red-100 hover:bg-red-200 text-red-700 font-bold py-2 px-2 rounded-lg text-xs flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Trash2 size={13} /> {{fr: 'Supprimer', ar: 'حذف'}[lang]}
                        </button>
)}
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* CONTACTS TAB */}
          {activeTab === 'contacts' && (
            <motion.div
              key="contacts"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="bg-white rounded-[2rem] shadow-lg border border-saas-border overflow-hidden"
            >
              {/* En-tête aux couleurs de la marque (noir + rouge), comme « Paramètres » */}
              <div
                className="p-6 border-b border-saas-border text-white"
                style={{ background: 'linear-gradient(110deg, #08080A 0%, #1C1C22 55%, #8A0A1C 100%)' }}
              >
                <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
                  {{fr: 'Paramètres de contact', ar: 'إعدادات جهات الاتصال'}[lang]}
                </h2>
                <p className="text-xs font-bold uppercase tracking-[0.2em] mt-1" style={{ color: '#FF4D52' }}>
                  {{fr: 'Réseaux sociaux · Téléphone · Adresse', ar: 'الشبكات الاجتماعية · الهاتف · العنوان'}[lang]}
                </p>
              </div>

              {/* L'espacement est porté par le fieldset (seul enfant du formulaire) */}
              <form onSubmit={handleSaveContacts} className="p-5 sm:p-8">
                <fieldset disabled={!can('web-mgmt','edit')} className="space-y-6 min-w-0">
                {/* Facebook */}
                <div className="space-y-2">
                  <label className="label-saas">👍 Facebook</label>
                  <input
                    type="text"
                    name="facebook"
                    value={contacts.facebook || ''}
                    onChange={handleContactChange}
                    placeholder="https://facebook.com/..."
                    className="input-saas"
                  />
                </div>

                {/* Instagram */}
                <div className="space-y-2">
                  <label className="label-saas">📷 Instagram</label>
                  <input
                    type="text"
                    name="instagram"
                    value={contacts.instagram || ''}
                    onChange={handleContactChange}
                    placeholder="@username"
                    className="input-saas"
                  />
                </div>

                {/* TikTok */}
                <div className="space-y-2">
                  <label className="label-saas">🎵 TikTok</label>
                  <input
                    type="text"
                    name="tiktok"
                    value={contacts.tiktok || ''}
                    onChange={handleContactChange}
                    placeholder="@username"
                    className="input-saas"
                  />
                </div>

                {/* WhatsApp */}
                <div className="space-y-2">
                  <label className="label-saas">💬 WhatsApp</label>
                  <input
                    type="tel"
                    name="whatsapp"
                    value={contacts.whatsapp || ''}
                    onChange={handleContactChange}
                    placeholder="+213 5 1234 5678"
                    className="input-saas"
                  />
                </div>

                {/* Phone */}
                <div className="space-y-2">
                  <label className="label-saas">☎️ {{fr: 'Téléphone', ar: 'الهاتف'}[lang]}</label>
                  <input
                    type="tel"
                    name="phone"
                    value={contacts.phone || ''}
                    onChange={handleContactChange}
                    placeholder="+213 5 1234 5678"
                    className="input-saas"
                  />
                </div>

                {/* Email */}
                <div className="space-y-2">
                  <label className="label-saas">📧 {{fr: 'E-mail', ar: 'البريد الإلكتروني'}[lang]}</label>
                  <input
                    type="email"
                    name="email"
                    value={contacts.email || ''}
                    onChange={handleContactChange}
                    placeholder="contact@votre-agence.dz"
                    className="input-saas"
                  />
                </div>

                {/* Address */}
                <div className="space-y-2">
                  <label className="label-saas">📍 {{fr: 'Adresse', ar: 'العنوان'}[lang]}</label>
                  <input
                    type="text"
                    name="address"
                    value={contacts.address || ''}
                    onChange={handleContactChange}
                    placeholder="Alger, Algeria"
                    className="input-saas"
                  />
                </div>

                {/* Save Button */}
                <div className="flex gap-3 pt-6 border-t border-saas-border">
                  <button
                    type="button"
                    className="flex-1 py-3 px-4 rounded-lg font-bold text-sm bg-white border-2 border-saas-border hover:bg-saas-bg-light transition-colors"
                  >
                    {{fr: 'Annuler', ar: 'إلغاء'}[lang]}
                  </button>
                  <button
                    type="submit"
                    className="flex-1 btn-saas-primary py-3"
                  >
                    {{fr: 'Enregistrer les contacts', ar: 'حفظ جهات الاتصال'}[lang]}
                  </button>
                </div>
                </fieldset>
              </form>
            </motion.div>
          )}

          {/* SETTINGS TAB */}
          {activeTab === 'settings' && (
            <motion.div
              key="settings"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="bg-white rounded-[2rem] shadow-lg border border-saas-border overflow-hidden"
            >
              {/* En-tête aux couleurs de la marque (noir + rouge) */}
              <div
                className="p-6 border-b border-saas-border text-white"
                style={{ background: 'linear-gradient(110deg, #08080A 0%, #1C1C22 55%, #8A0A1C 100%)' }}
              >
                <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
                  {{fr: 'Paramètres du Site', ar: 'إعدادات الموقع'}[lang]}
                </h2>
                <p className="text-xs font-bold uppercase tracking-[0.2em] mt-1" style={{ color: '#FF4D52' }}>
                  {{fr: 'Identité · Logo · Image de fond', ar: 'الهوية · الشعار · صورة الخلفية'}[lang]}
                </p>
              </div>

              <form onSubmit={handleSaveSettings} className="p-5 sm:p-8">
                <fieldset disabled={!can('web-mgmt','edit')} className="space-y-6 min-w-0">
                {/* Website Name */}
                <div className="space-y-2">
                  <label className="label-saas">🌐 {{fr: 'Nom du site web', ar: 'اسم الموقع'}[lang]}</label>
                  <input
                    type="text"
                    value={settings.name}
                    onChange={e => setSettings({ ...settings, name: e.target.value })}
                    className="input-saas"
                  />
                </div>

                {/* Description */}
                <div className="space-y-2">
                  <label className="label-saas">📝 {{fr: 'Description', ar: 'الوصف'}[lang]}</label>
                  <textarea
                    value={settings.description}
                    onChange={e => setSettings({ ...settings, description: e.target.value })}
                    rows={4}
                    className="input-saas resize-none"
                  />
                </div>

                {/* ══════════════════════════════════════════════════════════
                    DEUX LOGOS, DEUX USAGES
                    ─────────────────────────────────────────────────────────
                    · logo        → barre latérale de l'admin + documents
                                    imprimés (contrats, factures). Posé sur du
                                    BLANC, format compact.
                    · navbar_logo → barre de navigation du site public. Fond
                                    NOIR, format large (wordmark).

                    Un même fichier ne peut pas bien rendre sur les deux fonds :
                    d'où deux champs distincts. navbar_logo vide → le site
                    retombe sur logo (rien ne casse pour l'existant).
                    Les deux partent dans le MÊME bucket Supabase « website ».
                    ══════════════════════════════════════════════════════════ */}

                {/* ─── 1. LOGO PRINCIPAL ─── */}
                <div className="space-y-4 pt-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="label-saas !mb-0 flex items-center gap-2">
                      <ImageIcon size={15} />
                      {{fr: 'Logo principal — admin & documents imprimés', ar: 'الشعار الرئيسي — الإدارة والمستندات'}[lang]}
                    </label>
                    <StorageBadge value={settings.logo} lang={lang} />
                  </div>

                  <div className="flex flex-wrap gap-5 items-center">
                    {/* Aperçu sur fond CLAIR : c'est là que ce logo est réellement posé */}
                    <div className="w-40 h-24 rounded-xl border-2 border-saas-border bg-white flex items-center justify-center shrink-0 p-3">
                      {settings.logo ? (
                        <img src={settings.logo} alt="Logo principal" className="max-w-full max-h-full object-contain" referrerPolicy="no-referrer" />
                      ) : (
                        <ImageIcon size={26} className="text-saas-text-muted opacity-40" />
                      )}
                    </div>
                    <div className="flex-1 min-w-[220px]">
                      <LogoDropzone
                        busy={uploadingLogo}
                        dragOver={logoDragOver}
                        hasValue={!!settings.logo}
                        onDragOver={() => setLogoDragOver(true)}
                        onDragLeave={() => setLogoDragOver(false)}
                        onDrop={handleLogoDrop('logo')}
                        onChange={handleLogoUpload('logo')}
                        hint={{fr: 'Logo lisible sur fond blanc · 5 Mo max', ar: 'شعار واضح على خلفية بيضاء · 5 ميغابايت'}[lang]}
                        lang={lang}
                      />
                      {settings.logo && (
                        <button
                          type="button"
                          onClick={() => handleRemoveLogo('logo')}
                          className="mt-3 inline-flex items-center gap-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold py-2 px-3.5 rounded-xl text-xs transition-colors"
                        >
                          <Trash2 size={13} />
                          {{fr: 'Retirer', ar: 'إزالة'}[lang]}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* ─── 2. LOGO DE LA BARRE DE NAVIGATION DU SITE ─── */}
                <div className="space-y-4 pt-6 border-t border-saas-border">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="label-saas !mb-0 flex items-center gap-2">
                      <Layout size={15} />
                      {{fr: 'Logo de la barre de navigation du site', ar: 'شعار شريط تنقل الموقع'}[lang]}
                    </label>
                    <StorageBadge value={settings.navbar_logo} lang={lang} />
                  </div>

                  {/* Aperçu FIDÈLE de la navbar publique : même composant SiteLogo,
                      même hauteur, même fond noir. Ce qu'on voit ici est
                      littéralement ce que verra le visiteur. */}
                  <div className="rounded-2xl overflow-hidden border-2 border-saas-border">
                    <div
                      className="flex items-center justify-between px-5 py-4 gap-4"
                      style={{ background: '#08080A', borderBottom: '1px solid rgba(255,255,255,0.09)' }}
                    >
                      <SiteLogo
                        logo={settings.navbar_logo || settings.logo}
                        name={settings.name}
                        lang={lang}
                        height={44}
                      />
                      <div className="hidden sm:flex items-center gap-1">
                        {['Accueil', 'Offres', 'Spéciales', 'Commander'].map((l, i) => (
                          <span
                            key={l}
                            className="px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-widest"
                            style={{
                              fontFamily: 'var(--font-display)',
                              color: i === 0 ? '#FF4D52' : '#9BA1AB',
                              background: i === 0 ? 'rgba(200,16,46,0.16)' : 'transparent',
                              border: i === 0 ? '1px solid rgba(200,16,46,0.35)' : '1px solid transparent',
                            }}
                          >
                            {l}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="px-5 py-2 bg-saas-bg flex items-center justify-between gap-3 flex-wrap">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-saas-text-muted">
                        {{fr: 'Aperçu réel de la barre de navigation', ar: 'معاينة حقيقية لشريط التنقل'}[lang]}
                      </p>
                      {!settings.navbar_logo && (
                        <p className="text-[10px] font-bold uppercase tracking-widest text-amber-700">
                          {settings.logo
                            ? {fr: 'Repli sur le logo principal', ar: 'يعود إلى الشعار الرئيسي'}[lang]
                            : {fr: 'Monogramme par défaut', ar: 'الشعار الافتراضي'}[lang]}
                        </p>
                      )}
                    </div>
                  </div>

                  <LogoDropzone
                    busy={uploadingNavbarLogo}
                    dragOver={navbarLogoDragOver}
                    hasValue={!!settings.navbar_logo}
                    onDragOver={() => setNavbarLogoDragOver(true)}
                    onDragLeave={() => setNavbarLogoDragOver(false)}
                    onDrop={handleLogoDrop('navbar_logo')}
                    onChange={handleLogoUpload('navbar_logo')}
                    hint={{
                      fr: 'Version claire/chrome, fond transparent ou noir · format large (~3:2) · 5 Mo max',
                      ar: 'نسخة فاتحة، خلفية شفافة أو سوداء · تنسيق عريض (~3:2) · 5 ميغابايت كحد أقصى',
                    }[lang]}
                    lang={lang}
                  />

                  <div className="flex flex-wrap items-center gap-3">
                    {settings.navbar_logo && (
                      <button
                        type="button"
                        onClick={() => handleRemoveLogo('navbar_logo')}
                        className="inline-flex items-center gap-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold py-2.5 px-4 rounded-xl text-sm transition-colors"
                      >
                        <Trash2 size={14} />
                        {{fr: 'Retirer le logo de navigation', ar: 'إزالة شعار التنقل'}[lang]}
                      </button>
                    )}
                    <p className="text-xs text-saas-text-muted">
                      {{
                        fr: 'Enregistré dans le bucket « website » — le même que le logo principal et l’image de fond.',
                        ar: 'يُحفظ في مساحة التخزين «website» — نفس مساحة الشعار الرئيسي وصورة الخلفية.',
                      }[lang]}
                    </p>
                  </div>
                </div>

                {/* Image de fond du landing (même bucket "website" que le logo) */}
                <div className="space-y-4">
                  <label className="label-saas flex items-center gap-2">
                    <ImageIcon size={15} /> {{fr: 'Image de fond du landing', ar: 'صورة خلفية الصفحة الرئيسية'}[lang]}
                  </label>
                  <div className="rounded-2xl overflow-hidden border-2 border-saas-border bg-saas-bg relative h-44">
                    {settings.landing_background ? (
                      <>
                        {/* Aperçu flouté = rendu réel sur le site */}
                        <img
                          src={settings.landing_background}
                          alt="Background"
                          className="w-full h-full object-cover"
                          style={{ filter: 'blur(6px)', transform: 'scale(1.08)' }}
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-0 bg-white/30" />
                        <span className="absolute bottom-2 left-3 text-[10px] font-bold uppercase tracking-widest bg-white/85 text-saas-text-main px-2 py-1 rounded-lg">
                          {{fr: 'Aperçu flouté (comme sur le site)', ar: 'معاينة مموهة (كما في الموقع)'}[lang]}
                        </span>
                      </>
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-saas-text-muted gap-2">
                        <ImageIcon size={32} className="opacity-30" />
                        <p className="text-xs font-medium">
                          {{fr: 'Aucune image de fond — le landing garde son fond par défaut', ar: 'لا توجد صورة خلفية — تحتفظ الصفحة بخلفيتها الافتراضية'}[lang]}
                        </p>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="block">
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleBackgroundUpload}
                        className="hidden"
                        disabled={uploadingBackground}
                      />
                      <span className={`btn-saas-primary px-6 py-3 inline-flex items-center gap-2 cursor-pointer ${uploadingBackground ? 'opacity-50 pointer-events-none' : ''}`}>
                        {uploadingBackground && <Loader2 size={15} className="animate-spin" />}
                        {{fr: 'Charger une image de fond', ar: 'تحميل صورة خلفية'}[lang]}
                      </span>
                    </label>
                    {settings.landing_background && (
                      <button
                        type="button"
                        onClick={handleRemoveBackground}
                        className="bg-red-100 hover:bg-red-200 text-red-700 font-bold py-3 px-5 rounded-lg text-sm transition-colors"
                      >
                        🗑️ {{fr: 'Retirer', ar: 'إزالة'}[lang]}
                      </button>
                    )}
                    <p className="text-xs text-saas-text-muted">
                      {{fr: 'Enregistrée dans le même bucket que le logo, affichée floutée derrière le hero.', ar: 'تُحفظ في نفس مساحة تخزين الشعار وتُعرض مموهة خلف الواجهة.'}[lang]}
                    </p>
                  </div>
                </div>

                {/* Save Button */}
                <div className="flex gap-3 pt-6 border-t border-saas-border">
                  <button
                    type="button"
                    className="flex-1 py-3 px-4 rounded-lg font-bold text-sm bg-white border-2 border-saas-border hover:bg-saas-bg-light transition-colors"
                  >
                    {{fr: 'Annuler', ar: 'إلغاء'}[lang]}
                  </button>
                  <button
                    type="submit"
                    className="flex-1 btn-saas-primary py-3"
                  >
                    {{fr: 'Enregistrer les paramètres', ar: 'حفظ الإعدادات'}[lang]}
                  </button>
                </div>
                </fieldset>
              </form>
            </motion.div>
          )}
        </AnimatePresence>
        </>
      )}
    </div>
  );
};
