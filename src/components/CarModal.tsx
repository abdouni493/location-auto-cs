import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Car, CarOwnerInfo, Language, OwnershipType } from '../types';
import {
  Car as CarIcon, ImagePlus, Loader2, Trash2, Fuel, Settings2, Users, Gauge,
  Tag, Wallet, Euro, FileText, Info, RefreshCw, Save, Pencil,
} from 'lucide-react';
import { uploadCarImage } from '../services/uploadCarImage';
import { CarOwnerFields, OwnershipSelector, emptyOwnerInfo } from './CarOwnerFields';
import { Modal, Button, Field, Input, Select, Textarea, Section, Notice } from './ui';

interface CarModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (car: Partial<Car>) => void;
  onDelete?: (id: string) => void;
  car?: Car;
  lang: Language;
}

const blankCar = (): Partial<Car> => ({
  brand: '',
  model: '',
  registration: '',
  year: new Date().getFullYear(),
  color: '',
  vin: '',
  energy: 'Essence',
  transmission: 'Manuelle',
  seats: 5,
  doors: 5,
  priceDay: 0,
  priceWeek: 0,
  priceMonth: 0,
  deposit: 0,
  images: [],
  mileage: 0,
  ownershipType: 'personal',
  description: '',
});

const NUMERIC_FIELDS = new Set(['year', 'seats', 'doors', 'priceDay', 'priceWeek', 'priceMonth', 'deposit', 'mileage']);

const ENERGIES: { value: string; fr: string; ar: string }[] = [
  { value: 'Essence', fr: 'Essence', ar: 'بنزين' },
  { value: 'Diesel', fr: 'Diesel', ar: 'ديزل' },
  { value: 'Hybride', fr: 'Hybride', ar: 'هجين' },
  { value: 'Électrique', fr: 'Électrique', ar: 'كهربائي' },
  { value: 'GPL', fr: 'GPL', ar: 'غاز البترول المسال' },
];

const TRANSMISSIONS: { value: string; fr: string; ar: string }[] = [
  { value: 'Manuelle', fr: 'Manuelle', ar: 'يدوي' },
  { value: 'Automatique', fr: 'Automatique', ar: 'أوتوماتيكي' },
];

const fmtDA = (n?: number) => (n && n > 0 ? `${Math.round(n).toLocaleString('fr-FR')} DA` : '—');

/**
 * Création / modification d'un véhicule.
 *
 * Organisation : à gauche l'aperçu (photo principale, type de propriété,
 * récapitulatif tel qu'il apparaîtra dans la flotte) ; à droite la fiche,
 * découpée en sections courtes — identité, caractéristiques, tarifs,
 * description publique — puis le bloc propriétaire pour la conciergerie.
 */
export const CarModal: React.FC<CarModalProps> = ({ isOpen, onClose, onSave, onDelete, car, lang }) => {
  const [formData, setFormData] = useState<Partial<Car>>(blankCar());
  const [ownerInfo, setOwnerInfo] = useState<CarOwnerInfo>(emptyOwnerInfo());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const T = (fr: string, ar: string) => (lang === 'ar' ? ar : fr);

  useEffect(() => {
    setErrors({});
    setFormError(null);
    if (car) {
      setFormData({ ...car, ownershipType: car.ownershipType || 'personal' });
      setOwnerInfo(car.ownerInfo || emptyOwnerInfo(car.id));
    } else {
      setFormData(blankCar());
      setOwnerInfo(emptyOwnerInfo());
    }
  }, [car, isOpen]);

  const isConsignment = formData.ownershipType === 'consignment';
  const cover = formData.images?.[0] || '';

  const set = (patch: Partial<Car>) => setFormData(prev => ({ ...prev, ...patch }));

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setErrors(prev => ({ ...prev, [name]: '' }));
    set({ [name]: NUMERIC_FIELDS.has(name) ? (value === '' ? 0 : Number(value)) : value } as Partial<Car>);
  };

  /**
   * Tarifs euros : un champ vidé vaut `undefined` (tarif non défini ⇒ conversion
   * automatique), et surtout pas 0 — qui serait enregistré comme « gratuit ».
   */
  const handleEurChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const trimmed = value.trim();
    const parsed = Number(trimmed);
    set({ [name]: trimmed === '' || !Number.isFinite(parsed) || parsed < 0 ? undefined : parsed } as Partial<Car>);
  };

  const uploadFile = async (file?: File | null) => {
    if (!file) return;
    setUploading(true);
    setFormError(null);
    try {
      const result = await uploadCarImage(file, car?.id);
      if (result.success && result.url) {
        // Une seule photo est enregistrée (colonne `image_url`) : la nouvelle
        // remplace l'ancienne, au lieu de s'empiler sans être sauvegardée.
        set({ images: [result.url] });
      } else {
        setFormError(T(
          `Échec de l'envoi de la photo : ${result.error || 'erreur inconnue'}`,
          `فشل رفع الصورة: ${result.error || 'خطأ غير معروف'}`,
        ));
      }
    } catch (err: any) {
      setFormError(T(`Échec de l'envoi de la photo : ${err?.message || err}`, `فشل رفع الصورة: ${err?.message || err}`));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    const required = T('Champ obligatoire', 'حقل إلزامي');
    if (!formData.brand?.trim()) next.brand = required;
    if (!formData.model?.trim()) next.model = required;
    if (!isConsignment && !formData.registration?.trim()) next.registration = required;
    if (!formData.priceDay || formData.priceDay <= 0) next.priceDay = T('Indiquez le prix par jour', 'أدخل السعر اليومي');
    const year = Number(formData.year);
    if (!year || year < 1980 || year > new Date().getFullYear() + 1) next.year = T('Année invalide', 'سنة غير صالحة');
    setErrors(next);
    if (isConsignment && !ownerInfo.ownerName.trim()) {
      setFormError(T(
        'Le nom du propriétaire est requis pour un véhicule en conciergerie.',
        'اسم المالك مطلوب للمركبة بالوكالة.',
      ));
      return false;
    }
    if (Object.keys(next).length) {
      setFormError(T('Complétez les champs signalés en rouge.', 'أكمل الحقول المشار إليها باللون الأحمر.'));
      return false;
    }
    setFormError(null);
    return true;
  };

  const handleSave = async () => {
    if (!validate()) return;
    setIsSubmitting(true);
    try {
      await onSave({
        ...formData,
        brand: formData.brand?.trim(),
        model: formData.model?.trim(),
        registration: formData.registration?.trim(),
        // `null` demande explicitement la suppression de la ligne `car_owners`.
        ownerInfo: isConsignment ? ownerInfo : null,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const footer = (
    <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 w-full">
      <div>
        {car && onDelete && (
          <Button variant="danger" icon={Trash2} onClick={() => onDelete(car.id)} disabled={isSubmitting}>
            {T('Supprimer', 'حذف')}
          </Button>
        )}
      </div>
      <div className="flex flex-col-reverse sm:flex-row gap-2.5">
        <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
          {T('Annuler', 'إلغاء')}
        </Button>
        <Button
          variant="primary"
          icon={Save}
          loading={isSubmitting}
          disabled={uploading}
          onClick={handleSave}
        >
          {isSubmitting ? T('Enregistrement…', 'جاري الحفظ…') : T('Enregistrer le véhicule', 'حفظ المركبة')}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      icon={car ? Pencil : CarIcon}
      title={car ? T('Modifier le véhicule', 'تعديل المركبة') : T('Nouveau véhicule', 'مركبة جديدة')}
      subtitle={car
        ? `${car.brand} ${car.model}${car.registration ? ` · ${car.registration}` : ''}`
        : T('Ajoutez une voiture à votre flotte', 'أضف سيارة إلى أسطولك')}
      size="2xl"
      footer={footer}
      dismissable={!isSubmitting}
    >
      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-5">
        {/* ── Colonne aperçu ── */}
        <aside className="space-y-4 lg:sticky lg:top-0 self-start">
          {/* Photo principale */}
          <div
            className={`relative aspect-[4/3] rounded-2xl overflow-hidden border-2 border-dashed transition-colors ${
              dragOver ? 'border-saas-primary-via bg-saas-primary-via/10' : 'border-saas-border bg-saas-bg'
            }`}
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => { e.preventDefault(); setDragOver(false); uploadFile(e.dataTransfer.files?.[0]); }}
          >
            <AnimatePresence mode="wait">
              {cover ? (
                <motion.img
                  key={cover}
                  src={cover}
                  alt={`${formData.brand || ''} ${formData.model || ''}`}
                  initial={{ opacity: 0, scale: 1.04 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <motion.button
                  key="empty"
                  type="button"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  onClick={() => fileRef.current?.click()}
                  className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-saas-text-muted hover:text-saas-text-main transition-colors"
                >
                  <span className="w-12 h-12 rounded-2xl flex items-center justify-center bg-saas-surface border border-saas-border">
                    {uploading ? <Loader2 size={22} className="animate-spin" /> : <ImagePlus size={22} />}
                  </span>
                  <span className="text-xs font-bold">
                    {uploading ? T('Envoi en cours…', 'جاري الرفع…') : T('Ajouter la photo', 'إضافة صورة')}
                  </span>
                  <span className="text-[10px] opacity-70">{T('Glissez-déposez ou cliquez · 5 Mo max', 'اسحب وأفلت أو انقر · 5 ميغابايت كحد أقصى')}</span>
                </motion.button>
              )}
            </AnimatePresence>
            {cover && (
              <div className="absolute inset-x-2 bottom-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-xl text-xs font-bold text-white bg-black/60 backdrop-blur hover:bg-black/75 transition-colors"
                >
                  {uploading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                  {T('Remplacer', 'تغيير')}
                </button>
                <button
                  type="button"
                  onClick={() => set({ images: [] })}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-xl text-white bg-black/60 backdrop-blur hover:bg-red-600 transition-colors"
                  aria-label={T('Retirer la photo', 'إزالة الصورة')}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={e => uploadFile(e.target.files?.[0])}
              disabled={uploading}
            />
          </div>

          {/* Type de propriété */}
          <div className="space-y-2">
            <p className="ds-label">{T('Type de véhicule', 'نوع المركبة')}</p>
            <OwnershipSelector
              value={formData.ownershipType || 'personal'}
              onChange={(v: OwnershipType) => { setFormError(null); set({ ownershipType: v }); }}
              lang={lang}
            />
          </div>

          {/* Récapitulatif */}
          <div className="ds-well p-4 space-y-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-saas-text-muted">{T('Aperçu', 'معاينة')}</p>
              <p className="font-display font-bold text-lg text-saas-text-main leading-tight truncate">
                {(formData.brand || T('Marque', 'العلامة'))}{' '}
                <span className="text-saas-primary-via">{formData.model || T('Modèle', 'الطراز')}</span>
              </p>
              <p className="text-xs text-saas-text-muted truncate">
                {[formData.year, formData.color, formData.registration].filter(Boolean).join(' · ') || '—'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              {[
                { icon: Fuel, v: formData.energy },
                { icon: Settings2, v: formData.transmission },
                { icon: Users, v: `${formData.seats || 0} ${T('places', 'مقاعد')}` },
                { icon: Gauge, v: `${(formData.mileage || 0).toLocaleString('fr-FR')} km` },
              ].map((s, i) => (
                <span key={i} className="flex items-center gap-1.5 text-saas-text-muted truncate">
                  <s.icon size={12} className="text-saas-primary-via shrink-0" /> {s.v}
                </span>
              ))}
            </div>
            <div className="flex items-end justify-between pt-2 border-t border-saas-border">
              <span className="text-[11px] text-saas-text-muted">{T('Prix / jour', 'السعر / يوم')}</span>
              <span className="font-display font-bold text-saas-primary-via ds-num">{fmtDA(formData.priceDay)}</span>
            </div>
          </div>
        </aside>

        {/* ── Colonne fiche ── */}
        <div className="space-y-4 min-w-0">
          {formError && <Notice tone="error">{formError}</Notice>}

          <Section title={T('Identité du véhicule', 'هوية المركبة')} icon={Tag}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 sm:p-5">
              <Field label={T('Marque', 'العلامة')} required error={errors.brand}>
                <Input name="brand" value={formData.brand || ''} onChange={handleChange} placeholder={T('ex : Peugeot', 'مثال: بيجو')} />
              </Field>
              <Field label={T('Modèle', 'الطراز')} required error={errors.model}>
                <Input name="model" value={formData.model || ''} onChange={handleChange} placeholder={T('ex : 208', 'مثال: 208')} />
              </Field>
              <Field
                label={T('Immatriculation', 'رقم التسجيل')}
                required={!isConsignment}
                hint={isConsignment ? T('Optionnelle — visible uniquement par vous', 'اختياري — مرئي لك فقط') : undefined}
                error={errors.registration}
              >
                <Input name="registration" value={formData.registration || ''} onChange={handleChange} placeholder="12345-123-16" />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label={T('Année', 'السنة')} required error={errors.year}>
                  <Input name="year" type="number" min={1980} max={new Date().getFullYear() + 1} value={formData.year || ''} onChange={handleChange} />
                </Field>
                <Field label={T('Couleur', 'اللون')}>
                  <Input name="color" value={formData.color || ''} onChange={handleChange} placeholder={T('ex : Noir', 'مثال: أسود')} />
                </Field>
              </div>
              <Field label={T('N° de châssis (VIN)', 'رقم الهيكل (VIN)')} className="sm:col-span-2">
                <Input name="vin" value={formData.vin || ''} onChange={handleChange} placeholder="VF3XXXXXXXXXXXXXX" />
              </Field>
            </div>
          </Section>

          <Section title={T('Caractéristiques', 'المواصفات')} icon={Settings2}>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4 p-4 sm:p-5">
              <Field label={T('Énergie', 'الطاقة')}>
                <Select name="energy" value={formData.energy || 'Essence'} onChange={handleChange}>
                  {ENERGIES.map(o => <option key={o.value} value={o.value}>{lang === 'ar' ? o.ar : o.fr}</option>)}
                </Select>
              </Field>
              <Field label={T('Boîte', 'ناقل الحركة')}>
                <Select name="transmission" value={formData.transmission || 'Manuelle'} onChange={handleChange}>
                  {TRANSMISSIONS.map(o => <option key={o.value} value={o.value}>{lang === 'ar' ? o.ar : o.fr}</option>)}
                </Select>
              </Field>
              <Field label={T('Places', 'المقاعد')}>
                <Input name="seats" type="number" min={1} max={9} value={formData.seats || ''} onChange={handleChange} />
              </Field>
              <Field label={T('Portes', 'الأبواب')}>
                <Input name="doors" type="number" min={2} max={5} value={formData.doors || ''} onChange={handleChange} />
              </Field>
              <Field label={T('Kilométrage', 'عدد الكيلومترات')} className="col-span-2 md:col-span-1">
                <Input name="mileage" type="number" min={0} value={formData.mileage ?? 0} onChange={handleChange} />
              </Field>
            </div>
          </Section>

          <Section title={T('Tarifs & caution', 'الأسعار والكفالة')} icon={Wallet}>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 p-4 sm:p-5">
              <div className="ds-well p-4 space-y-3">
                <p className="text-[11px] font-bold uppercase tracking-widest text-saas-text-muted flex items-center gap-1.5">
                  <Wallet size={12} /> {T('Dinar algérien · DA', 'دينار جزائري · دج')}
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <Field label={T('Prix / jour', 'السعر / يوم')} required error={errors.priceDay}>
                    <Input name="priceDay" type="number" min={0} value={formData.priceDay || ''} onChange={handleChange} />
                  </Field>
                  <Field label={T('Prix / semaine', 'السعر / أسبوع')}>
                    <Input name="priceWeek" type="number" min={0} value={formData.priceWeek || ''} onChange={handleChange} />
                  </Field>
                  <Field label={T('Prix / mois', 'السعر / شهر')}>
                    <Input name="priceMonth" type="number" min={0} value={formData.priceMonth || ''} onChange={handleChange} />
                  </Field>
                  <Field label={T('Caution', 'الكفالة')}>
                    <Input name="deposit" type="number" min={0} value={formData.deposit || ''} onChange={handleChange} />
                  </Field>
                </div>
              </div>
              <div className="ds-well p-4 space-y-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-widest text-saas-text-muted flex items-center gap-1.5">
                    <Euro size={12} /> {T('Euro · € (facultatif)', 'يورو · € (اختياري)')}
                  </p>
                  <p className="text-[11px] text-saas-text-muted mt-1 leading-snug">
                    {T('Vide = conversion automatique au taux de change.', 'فارغ = تحويل تلقائي بسعر الصرف.')}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label={T('Jour (€)', 'يوم (€)')}>
                    <Input name="priceDayEur" type="number" min={0} step="0.01" value={formData.priceDayEur ?? ''} onChange={handleEurChange} placeholder="Auto" />
                  </Field>
                  <Field label={T('Semaine (€)', 'أسبوع (€)')}>
                    <Input name="priceWeekEur" type="number" min={0} step="0.01" value={formData.priceWeekEur ?? ''} onChange={handleEurChange} placeholder="Auto" />
                  </Field>
                  <Field label={T('Mois (€)', 'شهر (€)')}>
                    <Input name="priceMonthEur" type="number" min={0} step="0.01" value={formData.priceMonthEur ?? ''} onChange={handleEurChange} placeholder="Auto" />
                  </Field>
                  <Field label={T('Caution (€)', 'الكفالة (€)')}>
                    <Input name="depositEur" type="number" min={0} step="0.01" value={formData.depositEur ?? ''} onChange={handleEurChange} placeholder="Auto" />
                  </Field>
                </div>
              </div>
            </div>
          </Section>

          <Section title={T('Description publique', 'الوصف العام')} icon={FileText}>
            <div className="p-4 sm:p-5">
            <Field label={T('Affichée sur le site web', 'تُعرض على الموقع')} hint={T('Jamais de données propriétaire ici.', 'لا تضع بيانات المالك هنا.')}>
              <Textarea
                name="description"
                rows={3}
                value={formData.description || ''}
                onChange={handleChange}
                placeholder={T(
                  'ex : Citadine économique, climatisation, idéale pour la ville.',
                  'مثال: سيارة اقتصادية، مكيف هواء، مثالية للمدينة.',
                )}
              />
            </Field>
            </div>
          </Section>

          {isConsignment && (
            <CarOwnerFields value={ownerInfo} onChange={setOwnerInfo} lang={lang} carId={car?.id} />
          )}

          <p className="text-[11px] text-saas-text-muted flex items-center gap-1.5">
            <Info size={12} /> {T('Les champs marqués * sont obligatoires.', 'الحقول المعلّمة بـ * إلزامية.')}
          </p>
        </div>
      </div>
    </Modal>
  );
};
