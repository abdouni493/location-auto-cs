import React, { useState } from 'react';
import {
  Loader2,
  FileText,
  Upload,
  Lock,
  CarFront,
  Handshake,
  Check,
  Truck,
  CalendarDays,
  Percent,
  Banknote,
} from 'lucide-react';
import { CarOwnerInfo, CommissionType, Language, OwnershipType } from '../types';
import { uploadOwnerContract, getOwnerContractUrl } from '../services/uploadOwnerContract';
import { DELIVERY_OWNER_THRESHOLD_DAYS, DELIVERY_DEFAULT_FEE_DZD } from '../utils/deliveryFee';
import { Badge, Field, Input, Textarea, Switch, Reveal } from './ui';

/**
 * Valeurs par défaut d'un nouveau propriétaire.
 * Commission « par jour » par convention : l'agence gagne un montant fixe pour
 * chaque jour loué. Les frais de livraison automatiques sont activés par défaut.
 */
export const emptyOwnerInfo = (carId = ''): CarOwnerInfo => ({
  carId,
  ownerName: '',
  ownerPhone: '',
  consignmentDate: new Date().toISOString().substring(0, 10),
  commissionType: 'per_day',
  commissionValue: 0,
  contractUrl: '',
  privateNotes: '',
  deliveryFeeEnabled: true,
  deliveryThresholdDays: DELIVERY_OWNER_THRESHOLD_DAYS,
  deliveryFeeAmount: DELIVERY_DEFAULT_FEE_DZD,
});

interface OwnershipSelectorProps {
  value: OwnershipType;
  onChange: (value: OwnershipType) => void;
  lang: Language;
}

/** Choix exclusif : véhicule de l'agence ou véhicule confié par un propriétaire. */
export const OwnershipSelector: React.FC<OwnershipSelectorProps> = ({ value, onChange, lang }) => {
  const fr = lang !== 'ar';
  const options: { key: OwnershipType; icon: typeof CarFront; title: string; hint: string }[] = [
    {
      key: 'personal',
      icon: CarFront,
      title: fr ? 'Personnel' : 'شخصية',
      hint: fr ? "Véhicule de l'agence" : 'مركبة الوكالة',
    },
    {
      key: 'consignment',
      icon: Handshake,
      title: fr ? 'Conciergerie' : 'بالوكالة',
      hint: fr ? "Confié par un propriétaire" : 'مملوكة لشخص آخر',
    },
  ];

  return (
    <div role="radiogroup" className="grid grid-cols-2 gap-2">
      {options.map(opt => {
        const active = value === opt.key;
        return (
          <button
            key={opt.key}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.key)}
            className={`ds-check-card ds-check-primary relative !flex-col !items-start !gap-1.5 text-start ${
              active ? 'ds-check-card-on' : ''
            }`}
          >
            <span className="flex w-full items-center justify-between">
              <opt.icon size={18} className={active ? 'text-saas-primary-via' : 'text-saas-text-muted'} />
              {active && <Check size={14} className="text-saas-primary-via" />}
            </span>
            <span className="text-[13px] font-bold text-saas-text-main leading-tight">{opt.title}</span>
            <span className="text-[11px] text-saas-text-muted leading-snug">{opt.hint}</span>
          </button>
        );
      })}
    </div>
  );
};

interface CarOwnerFieldsProps {
  value: CarOwnerInfo;
  onChange: (value: CarOwnerInfo) => void;
  lang: Language;
  /** Présent en édition : sert à nommer le contrat téléversé. */
  carId?: string;
}

const fmt = (n: number) => (n || 0).toLocaleString('fr-FR');

/**
 * Panneau des données PRIVÉES du propriétaire d'un véhicule en conciergerie.
 * Ces champs vivent dans `car_owners` et ne sont jamais exposés au site public.
 */
export const CarOwnerFields: React.FC<CarOwnerFieldsProps> = ({ value, onChange, lang, carId }) => {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const T = (frText: string, arText: string) => (lang === 'ar' ? arText : frText);

  const set = <K extends keyof CarOwnerInfo>(key: K, v: CarOwnerInfo[K]) =>
    onChange({ ...value, [key]: v });

  const handleCommissionType = (type: CommissionType) => {
    // Basculer de type conserve la saisie : seule l'unité change.
    onChange({ ...value, commissionType: type });
  };

  const handleContractUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const result = await uploadOwnerContract(file, carId);
      if (result.success && result.url) {
        set('contractUrl', result.url);
      } else {
        setUploadError(result.error || T('Échec du téléversement', 'فشل الرفع'));
      }
    } catch (err: any) {
      setUploadError(err?.message || T('Échec du téléversement', 'فشل الرفع'));
    } finally {
      setUploading(false);
    }
  };

  const handleViewContract = async () => {
    if (!value.contractUrl) return;
    const url = await getOwnerContractUrl(value.contractUrl);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else setUploadError(T('Contrat introuvable', 'العقد غير موجود'));
  };

  const isPercentage = value.commissionType === 'percentage';
  const isPerDay = value.commissionType === 'per_day';

  // Frais de livraison automatiques — valeurs par défaut si le véhicule n'en a pas.
  const deliveryEnabled = value.deliveryFeeEnabled ?? true;
  const thresholdDays = value.deliveryThresholdDays ?? DELIVERY_OWNER_THRESHOLD_DAYS;
  const deliveryAmount = value.deliveryFeeAmount ?? DELIVERY_DEFAULT_FEE_DZD;

  const commissionOptions: { key: CommissionType; title: string; hint?: string; icon: typeof Percent }[] = [
    { key: 'per_day', icon: CalendarDays, title: T('Par jour loué', 'لكل يوم كراء'), hint: T('DA / jour · recommandé', 'دج / يوم · موصى به') },
    { key: 'amount', icon: Banknote, title: T('Fixe par location', 'ثابتة لكل إيجار'), hint: 'DA' },
    { key: 'percentage', icon: Percent, title: T('Pourcentage', 'نسبة مئوية'), hint: '%' },
  ];
  const activeCommission: CommissionType = isPercentage ? 'percentage' : isPerDay ? 'per_day' : 'amount';
  const unit = isPercentage ? '%' : isPerDay ? T('DA / jour', 'دج / يوم') : 'DA';

  return (
    <section className="ds-section">
      <div className="ds-section-head">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="ds-section-icon"><Lock size={15} /></span>
          <h3 className="ds-section-title truncate">{T('Propriétaire du véhicule', 'مالك المركبة')}</h3>
        </div>
        <Badge tone="warning">{T('Privé · admin', 'خاص · المسؤول')}</Badge>
      </div>

      <div className="p-4 sm:p-5 space-y-5">
        <p className="text-[12px] text-saas-text-muted leading-relaxed">
          {T(
            'Ces informations restent internes : elles ne sont jamais transmises au site public.',
            'تبقى هذه المعلومات داخلية: لا تُرسل أبدًا إلى الموقع العام.',
          )}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label={T('Nom du propriétaire', 'اسم المالك')} required>
            <Input
              value={value.ownerName}
              onChange={e => set('ownerName', e.target.value)}
              required
              placeholder={T('ex : Mohamed B.', 'مثال: محمد ب.')}
            />
          </Field>
          <Field label={T('Téléphone', 'الهاتف')}>
            <Input
              value={value.ownerPhone || ''}
              onChange={e => set('ownerPhone', e.target.value)}
              dir="ltr"
              inputMode="tel"
              placeholder="0555 00 00 00"
            />
          </Field>
          <Field label={T('Référence interne', 'المرجع الداخلي')} hint={T('Générée automatiquement', 'تُنشأ تلقائيًا')}>
            <Input
              value={value.internalRef || ''}
              readOnly
              disabled
              dir="ltr"
              className="cursor-not-allowed opacity-70"
              placeholder="CS-001"
            />
          </Field>
          <Field label={T('Date de dépôt', 'تاريخ الإيداع')}>
            <Input
              type="date"
              value={value.consignmentDate || ''}
              onChange={e => set('consignmentDate', e.target.value)}
            />
          </Field>
        </div>

        {/* Commission — trois types exclusifs, la saisie est conservée au basculement */}
        <div className="space-y-3">
          <p className="ds-label">{T("Commission de l'agence", 'عمولة الوكالة')}</p>
          <div role="radiogroup" className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {commissionOptions.map(opt => {
              const active = activeCommission === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => handleCommissionType(opt.key)}
                  className={`ds-check-card ds-check-primary text-start ${active ? 'ds-check-card-on' : ''}`}
                >
                  <opt.icon size={16} className={active ? 'text-saas-primary-via shrink-0' : 'text-saas-text-muted shrink-0'} />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-bold text-saas-text-main leading-tight">{opt.title}</span>
                    {opt.hint && <span className="block text-[11px] text-saas-text-muted">{opt.hint}</span>}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,14rem)_1fr] gap-3 items-start">
            <div className="relative">
              <Input
                type="number"
                min={0}
                max={isPercentage ? 100 : undefined}
                step={isPercentage ? 0.5 : 100}
                value={value.commissionValue}
                onChange={e => set('commissionValue', Math.max(0, Number(e.target.value) || 0))}
                className="pe-20"
                dir="ltr"
                aria-label={T('Valeur de la commission', 'قيمة العمولة')}
              />
              <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-saas-text-muted">
                {unit}
              </span>
            </div>
            <p className="text-[12px] text-saas-text-muted leading-relaxed sm:pt-2.5">
              {isPerDay
                ? T(
                    `L'agence gagne ${fmt(value.commissionValue)} DA pour chaque jour loué ; le reste revient au propriétaire.`,
                    `تكسب الوكالة ${fmt(value.commissionValue)} دج عن كل يوم كراء؛ والباقي يعود للمالك.`,
                  )
                : isPercentage
                  ? T(
                      `L'agence retient ${fmt(value.commissionValue)} % du total de chaque location.`,
                      `تحتفظ الوكالة بـ ${fmt(value.commissionValue)} % من إجمالي كل إيجار.`,
                    )
                  : T(
                      `L'agence gagne ${fmt(value.commissionValue)} DA par location, quelle qu'en soit la durée.`,
                      `تكسب الوكالة ${fmt(value.commissionValue)} دج لكل إيجار مهما كانت مدته.`,
                    )}
            </p>
          </div>

          {isPerDay && (
            <div className="grid grid-cols-3 gap-2">
              {[1, 7, 30].map(d => (
                <div key={d} className="ds-well px-3 py-2.5 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">
                    {d} {T(d > 1 ? 'jours' : 'jour', 'يوم')}
                  </p>
                  <p className="text-sm font-bold ds-num text-saas-text-main">
                    {fmt((value.commissionValue || 0) * d)}
                    <span className="ms-1 text-[10px] font-semibold text-saas-text-muted">DA</span>
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Frais de livraison automatiques */}
        <div className="ds-well p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Truck size={16} className="text-saas-primary-via mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-[13px] font-bold text-saas-text-main">
                  {T('Frais de livraison automatiques', 'رسوم التوصيل التلقائية')}
                </p>
                <p className="text-[11px] text-saas-text-muted leading-snug">
                  {T(
                    "Ajoutés à la réservation quand la durée atteint le seuil (modifiables à la dernière étape).",
                    'تُضاف إلى الحجز عندما تبلغ المدة الحد (قابلة للتعديل في الخطوة الأخيرة).',
                  )}
                </p>
              </div>
            </div>
            <Switch
              checked={deliveryEnabled}
              onChange={v => set('deliveryFeeEnabled', v)}
              label={undefined}
            />
          </div>
          <Reveal open={deliveryEnabled}>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <Field label={T('À partir de (jours)', 'ابتداءً من (أيام)')}>
                <Input
                  type="number"
                  min={1}
                  step={1}
                  value={thresholdDays}
                  onChange={e => set('deliveryThresholdDays', Math.max(1, Math.round(Number(e.target.value) || 1)))}
                  dir="ltr"
                />
              </Field>
              <Field label={T('Montant (DA)', 'المبلغ (دج)')}>
                <Input
                  type="number"
                  min={0}
                  step={50}
                  value={deliveryAmount}
                  onChange={e => set('deliveryFeeAmount', Math.max(0, Number(e.target.value) || 0))}
                  dir="ltr"
                />
              </Field>
            </div>
          </Reveal>
        </div>

        {/* Contrat scanné */}
        <div className="space-y-2">
          <p className="ds-label">{T('Contrat de conciergerie', 'عقد الوكالة')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className={`ds-btn ds-btn-secondary h-9 px-3.5 text-xs gap-2 rounded-xl cursor-pointer ${uploading ? 'opacity-60 pointer-events-none' : ''}`}>
              {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              <span>{uploading ? T('Téléversement…', 'جارٍ الرفع…') : value.contractUrl ? T('Remplacer le contrat', 'استبدال العقد') : T('Téléverser le contrat', 'رفع العقد')}</span>
              <input
                type="file"
                accept="application/pdf,image/*"
                className="hidden"
                onChange={handleContractUpload}
                disabled={uploading}
              />
            </label>
            {value.contractUrl && (
              <button type="button" onClick={handleViewContract} className="ds-btn ds-btn-ghost h-9 px-3.5 text-xs gap-2 rounded-xl">
                <FileText size={14} />
                <span>{T('Voir le contrat', 'عرض العقد')}</span>
              </button>
            )}
          </div>
          {uploadError && <p className="ds-field-error">{uploadError}</p>}
        </div>

        <Field label={T('Notes privées', 'ملاحظات خاصة')}>
          <Textarea
            value={value.privateNotes || ''}
            onChange={e => set('privateNotes', e.target.value)}
            rows={3}
            placeholder={T('Visible uniquement par vous…', 'مرئية لك فقط…')}
          />
        </Field>
      </div>
    </section>
  );
};
