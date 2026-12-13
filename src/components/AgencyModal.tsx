import React, { useState, useEffect } from 'react';
import { Agency, Language } from '../types';
import { Building2, Pencil, Info, Truck, ArrowRight, ArrowLeft, Check, AlertTriangle, Repeat } from 'lucide-react';
import { Modal, Button, Section, Field, Input, Notice } from './ui';
import { formatAmount } from '../utils/format';

interface AgencyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (agency: Partial<Agency>) => void;
  agency?: Agency;
  lang: Language;
}

export const AgencyModal: React.FC<AgencyModalProps> = ({ isOpen, onClose, onSave, agency, lang }) => {
  const [formData, setFormData] = useState<Partial<Agency>>({
    name: '',
    address: '',
    city: '',
    deliveryPriceAller: 0,
    deliveryPriceRetour: 0,
  });

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    if (agency) {
      setFormData({
        name: agency.name,
        address: agency.address,
        city: agency.city,
        deliveryPriceAller: agency.deliveryPriceAller ?? 0,
        deliveryPriceRetour: agency.deliveryPriceRetour ?? 0,
      });
    } else {
      setFormData({
        name: '',
        address: '',
        city: '',
        deliveryPriceAller: 0,
        deliveryPriceRetour: 0,
      });
    }
  }, [agency, isOpen]);

  if (!isOpen) return null;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target as HTMLInputElement;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'number' ? (value === '' ? ('' as any) : Math.max(0, Number(value))) : value
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const missing = [
      !formData.name?.trim() && (lang === 'fr' ? 'nom' : 'الاسم'),
      !formData.address?.trim() && (lang === 'fr' ? 'adresse' : 'العنوان'),
      !formData.city?.trim() && (lang === 'fr' ? 'ville' : 'المدينة'),
    ].filter(Boolean);
    if (missing.length) {
      setError((lang === 'fr' ? 'Champs obligatoires : ' : 'حقول مطلوبة: ') + missing.join(', '));
      return;
    }
    {
      onSave({
        ...formData,
        deliveryPriceAller: Number(formData.deliveryPriceAller) || 0,
        deliveryPriceRetour: Number(formData.deliveryPriceRetour) || 0,
      });
    }
  };

  const aller = Number(formData.deliveryPriceAller) || 0;
  const retour = Number(formData.deliveryPriceRetour) || 0;
  const da = lang === 'fr' ? 'DA' : 'دج';

  const fr = lang === 'fr';
  // Le suffixe « DA » est posé sur le Field (et non autour de l'Input) : le
  // libellé reste ainsi relié au champ (clic, lecteurs d'écran).
  const priceField = (field: 'deliveryPriceAller' | 'deliveryPriceRetour', label: string) => (
    <div className="relative">
      <Field label={label}>
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          step={100}
          name={field}
          value={formData[field] as any}
          onChange={handleChange}
          placeholder="0"
          className="pe-12"
        />
      </Field>
      <span className="pointer-events-none absolute bottom-0 end-4 h-11 flex items-center text-xs font-black text-saas-text-muted">{da}</span>
    </div>
  );

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="md"
      tone="primary"
      icon={agency ? Pencil : Building2}
      title={agency ? (fr ? "Modifier l'agence" : 'تعديل الوكالة') : (fr ? 'Nouvelle agence' : 'وكالة جديدة')}
      subtitle={agency?.name || (fr ? 'Adresse et prix de livraison' : 'العنوان وسعر التوصيل')}
      footer={
        <div className="flex gap-3 w-full">
          <Button variant="outline" block onClick={onClose}>{fr ? 'Annuler' : 'إلغاء'}</Button>
          <Button variant="primary" block icon={Check} type="submit" form="agency-form">
            {agency ? (fr ? 'Enregistrer' : 'حفظ') : (fr ? "Créer l'agence" : 'إنشاء الوكالة')}
          </Button>
        </div>
      }
    >
      <form id="agency-form" onSubmit={handleSubmit} className="space-y-5" noValidate>
        {error && <Notice tone="error" icon={AlertTriangle}>{error}</Notice>}

        <Section padded title={fr ? 'Informations' : 'المعلومات'} icon={Info}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={fr ? "Nom de l'agence" : 'اسم الوكالة'} required className="sm:col-span-2">
              <Input name="name" value={formData.name || ''} onChange={e => { handleChange(e); setError(null); }} placeholder={fr ? 'Ex : Agence Centre-ville' : 'مثال: وكالة وسط المدينة'} autoFocus />
            </Field>
            <Field label={fr ? 'Adresse' : 'العنوان'} required>
              <Input name="address" value={formData.address || ''} onChange={e => { handleChange(e); setError(null); }} placeholder={fr ? 'Ex : 12 rue Didouche Mourad' : 'مثال: 12 شارع ديدوش مراد'} />
            </Field>
            <Field label={fr ? 'Ville' : 'المدينة'} required>
              <Input name="city" value={formData.city || ''} onChange={e => { handleChange(e); setError(null); }} placeholder={fr ? 'Ex : Alger' : 'مثال: الجزائر'} />
            </Field>
          </div>
        </Section>

        <Section padded title={fr ? 'Prix de livraison' : 'سعر التوصيل'} icon={Truck}>
          <p className="text-xs text-saas-text-muted leading-relaxed mb-4">
            {fr
              ? "Facturés quand le client part de cette agence (aller) ou y rend le véhicule (retour). 0 = gratuit."
              : 'يُحتسب عند انطلاق العميل من هذه الوكالة (ذهاب) أو إرجاع المركبة إليها (إياب). 0 = مجاني.'}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {priceField('deliveryPriceAller', fr ? 'Aller' : 'ذهاب')}
            {priceField('deliveryPriceRetour', fr ? 'Retour' : 'إياب')}
          </div>
          <div className="mt-4 res-well flex items-center justify-between gap-3 px-4 py-3">
            <span className="inline-flex items-center gap-2 text-xs font-bold text-saas-text-muted">
              <Repeat size={14} className="text-saas-primary-via" />
              {fr ? 'Aller + retour dans cette agence' : 'ذهاب وإياب في هذه الوكالة'}
            </span>
            <span className="text-sm font-black text-saas-text-main whitespace-nowrap">{formatAmount(aller + retour)} {da}</span>
          </div>
        </Section>
      </form>
    </Modal>
  );
};
