import React, { useState, useEffect } from 'react';
import { VehicleExpense, Language, Car } from '../types';
import { motion } from 'motion/react';
import {
  CarFront, Pencil, Check, AlertTriangle, Droplets, Link2, ShieldCheck, ClipboardCheck,
  Wrench, Receipt, Gauge, Filter, Flag, Wind, Fuel, Snowflake,
} from 'lucide-react';
import { Modal, Button, Section, Field, Input, Select, Textarea, Notice, Checkbox, springSnappy } from './ui';

interface VehicleExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: Partial<VehicleExpense>) => void;
  expense?: VehicleExpense;
  cars: Car[];
  lang: Language;
}

export const VehicleExpenseModal: React.FC<VehicleExpenseModalProps> = ({
  isOpen,
  onClose,
  onSave,
  expense,
  cars,
  lang,
}) => {
  const [formData, setFormData] = useState({
    carId: '',
    type: 'vidange' as VehicleExpense['type'],
    cost: 0,
    date: new Date().toISOString().split('T')[0],
    note: '',
    currentMileage: 0,
    nextVidangeKm: 0,
    prochainKm: 0,
    expenseName: '',
    expirationDate: '',
    oilFilterChanged: false,
    airFilterChanged: false,
    fuelFilterChanged: false,
    acFilterChanged: false,
  });

  useEffect(() => {
    if (expense) {
      setFormData({
        carId: expense.carId,
        type: expense.type,
        cost: expense.cost,
        date: expense.date,
        note: expense.note || '',
        currentMileage: expense.currentMileage || 0,
        nextVidangeKm: expense.nextVidangeKm || 0,
        prochainKm: (expense.currentMileage || 0) + (expense.nextVidangeKm || 0),
        expenseName: expense.expenseName || '',
        expirationDate: expense.expirationDate || '',
        oilFilterChanged: (expense as any).oilFilterChanged || false,
        airFilterChanged: (expense as any).airFilterChanged || false,
        fuelFilterChanged: (expense as any).fuelFilterChanged || false,
        acFilterChanged: (expense as any).acFilterChanged || false,
      });
    } else {
      const selectedCar = cars.length > 0 ? cars[0] : null;
      const currentMileage = selectedCar?.mileage || 0;
      const nextVidangeKm = 10000;
      setFormData({
        carId: selectedCar?.id || '',
        type: 'vidange',
        cost: 0,
        date: new Date().toISOString().split('T')[0],
        note: '',
        currentMileage,
        nextVidangeKm,
        prochainKm: currentMileage + nextVidangeKm,
        expenseName: '',
        expirationDate: '',
        oilFilterChanged: false,
        airFilterChanged: false,
        fuelFilterChanged: false,
        acFilterChanged: false,
      });
    }
  }, [expense, isOpen, cars]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type: inputType } = e.target;
    
    // Handle checkbox changes
    if (inputType === 'checkbox') {
      const target = e.target as HTMLInputElement;
      setFormData(prev => ({
        ...prev,
        [name]: target.checked,
      }));
    } else {
      const isNum = ['cost', 'currentMileage', 'nextVidangeKm', 'prochainKm'].includes(name);
      const numValue: any = isNum ? parseInt(value) || 0 : value;

      setFormData(prev => {
        const updated = {
          ...prev,
          [name]: numValue,
        };

        // Bidirectional calculation for vidange and chaine
        if ((formData.type === 'vidange' || formData.type === 'chaine') && 
            ['currentMileage', 'nextVidangeKm', 'prochainKm'].includes(name)) {
          
          if (name === 'nextVidangeKm') {
            // If user edits "Km pour Prochaine Vidange", calculate Prochain
            // Prochain = currentMileage + nextVidangeKm
            updated.prochainKm = (updated.currentMileage || prev.currentMileage) + numValue;
          } else if (name === 'prochainKm') {
            // If user edits "Prochain", calculate "Km pour Prochaine Vidange"
            // nextVidangeKm = Prochain - currentMileage
            updated.nextVidangeKm = numValue - (updated.currentMileage || prev.currentMileage);
          } else if (name === 'currentMileage') {
            // If user edits currentMileage, recalculate Prochain
            // Prochain = currentMileage + nextVidangeKm
            updated.prochainKm = numValue + (updated.nextVidangeKm || prev.nextVidangeKm);
          }
        }

        return updated;
      });
    }
  };

  const handleCarChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const carId = e.target.value;
    const selectedCar = cars.find(c => c.id === carId);
    const currentMileage = selectedCar?.mileage || 0;
    const nextVidangeKm = 10000;
    setFormData(prev => ({
      ...prev,
      carId,
      currentMileage,
      nextVidangeKm,
      prochainKm: currentMileage + nextVidangeKm,
    }));
  };

  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [isOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const fr = lang === 'fr';
    if (!formData.carId) { setError(fr ? 'Choisissez le véhicule.' : 'اختر المركبة.'); return; }
    if (formData.type === 'autre' && !formData.expenseName.trim()) { setError(fr ? 'Indiquez le nom de la dépense.' : 'أدخل اسم النفقة.'); return; }
    if (!formData.date) { setError(fr ? 'Indiquez la date.' : 'أدخل التاريخ.'); return; }
    const submitData: Partial<VehicleExpense> = {
      carId: formData.carId,
      type: formData.type,
      cost: formData.cost,
      date: formData.date,
      note: formData.note || undefined,
    };

    if (formData.type === 'vidange' || formData.type === 'chaine') {
      submitData.currentMileage = formData.currentMileage;
      submitData.nextVidangeKm = formData.nextVidangeKm;
    } else if (formData.type === 'autre') {
      submitData.expenseName = formData.expenseName;
    }
    
    // Always include expirationDate for assurance and controle types
    if (formData.type === 'assurance' || formData.type === 'controle') {
      submitData.expirationDate = formData.expirationDate || undefined;
    }

    // Include filter tracking for vidange type
    if (formData.type === 'vidange') {
      (submitData as any).oilFilterChanged = formData.oilFilterChanged;
      (submitData as any).airFilterChanged = formData.airFilterChanged;
      (submitData as any).fuelFilterChanged = formData.fuelFilterChanged;
      (submitData as any).acFilterChanged = formData.acFilterChanged;
    }

    onSave(submitData);
    onClose();
  };

  if (!isOpen) return null;

  const fr = lang === 'fr';
  const isKm = formData.type === 'vidange' || formData.type === 'chaine';
  const hasExpiry = formData.type === 'assurance' || formData.type === 'controle';
  const TYPES = [
    { value: 'vidange', icon: Droplets, fr: 'Vidange', ar: 'تغيير الزيت' },
    { value: 'chaine', icon: Link2, fr: 'Chaîne', ar: 'السلسلة' },
    { value: 'assurance', icon: ShieldCheck, fr: 'Assurance', ar: 'التأمين' },
    { value: 'controle', icon: ClipboardCheck, fr: 'Contrôle', ar: 'الفحص' },
    { value: 'autre', icon: Wrench, fr: 'Autre', ar: 'أخرى' },
  ] as const;
  const FILTERS = [
    { name: 'oilFilterChanged', icon: Droplets, fr: 'Filtre à huile', ar: 'فلتر الزيت' },
    { name: 'airFilterChanged', icon: Wind, fr: 'Filtre à air', ar: 'فلتر الهواء' },
    { name: 'fuelFilterChanged', icon: Fuel, fr: 'Filtre à carburant', ar: 'فلتر الوقود' },
    { name: 'acFilterChanged', icon: Snowflake, fr: 'Filtre climatisation', ar: 'فلتر التكييف' },
  ] as const;
  const selectedCar = cars.find(c => c.id === formData.carId);
  const onField = (e: React.ChangeEvent<any>) => { handleChange(e); if (error) setError(null); };

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="lg"
      tone="primary"
      icon={expense?.id ? Pencil : CarFront}
      title={expense?.id ? (fr ? 'Modifier la dépense' : 'تعديل النفقة') : (fr ? 'Nouvelle dépense véhicule' : 'نفقة مركبة جديدة')}
      subtitle={selectedCar ? `${selectedCar.brand} ${selectedCar.model} · ${selectedCar.registration}` : (fr ? 'Entretien, assurance, contrôle…' : 'صيانة، تأمين، فحص…')}
      footer={
        <div className="flex gap-3 w-full">
          <Button variant="outline" block onClick={onClose}>{fr ? 'Annuler' : 'إلغاء'}</Button>
          {/* Une dépense pré-remplie depuis la maintenance n'a pas d'id : c'est un
              AJOUT à l'historique. Seule une dépense existante affiche « Enregistrer ». */}
          <Button variant="primary" block icon={Check} type="submit" form="vehicle-expense-form">
            {expense?.id ? (fr ? 'Enregistrer' : 'حفظ') : (fr ? 'Ajouter la dépense' : 'إضافة النفقة')}
          </Button>
        </div>
      }
    >
      <form id="vehicle-expense-form" onSubmit={handleSubmit} className="space-y-5" noValidate>
        {error && <Notice tone="error" icon={AlertTriangle}>{error}</Notice>}

        <Section padded title={fr ? 'Véhicule & type' : 'المركبة والنوع'} icon={CarFront}>
          <div className="space-y-4">
            <Field label={fr ? 'Véhicule' : 'المركبة'} required>
              <Select name="carId" value={formData.carId} onChange={(e) => { handleCarChange(e); setError(null); }}>
                <option value="">{fr ? 'Sélectionner un véhicule' : 'اختر مركبة'}</option>
                {cars.map(car => (
                  <option key={car.id} value={car.id}>{car.brand} {car.model} ({car.registration})</option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2" role="radiogroup" aria-label={fr ? 'Type de dépense' : 'نوع النفقة'}>
              {TYPES.map(t => {
                const Icon = t.icon;
                const on = formData.type === t.value;
                return (
                  <motion.button
                    key={t.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    whileTap={{ scale: 0.96 }}
                    transition={springSnappy}
                    onClick={() => { setFormData(prev => ({ ...prev, type: t.value as any })); setError(null); }}
                    className={`flex flex-col items-center gap-1.5 py-3 rounded-xl border text-xs font-bold transition-all ${
                      on
                        ? 'border-saas-primary-via bg-saas-primary-via/10 text-saas-text-main shadow-sm'
                        : 'border-saas-border bg-saas-bg text-saas-text-muted hover:border-saas-primary-via/50'
                    }`}
                  >
                    <span className={`w-9 h-9 rounded-lg flex items-center justify-center ${on ? 'bg-saas-primary-via text-white' : 'bg-saas-surface border border-saas-border'}`}>
                      <Icon size={17} />
                    </span>
                    {fr ? t.fr : t.ar}
                  </motion.button>
                );
              })}
            </div>
          </div>
        </Section>

        <Section padded title={fr ? 'Détails' : 'التفاصيل'} icon={Receipt}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {formData.type === 'autre' && (
              <Field label={fr ? 'Nom de la dépense' : 'اسم النفقة'} required className="sm:col-span-2">
                <Input name="expenseName" value={formData.expenseName} onChange={onField} placeholder={fr ? 'Ex : Réparation pneu' : 'مثال: إصلاح الإطار'} />
              </Field>
            )}
            <Field label={fr ? 'Montant (DA)' : 'المبلغ (د.ج)'}>
              <Input type="number" min={0} name="cost" value={formData.cost || ''} onChange={onField} placeholder="0" />
            </Field>
            <Field label={fr ? 'Date' : 'التاريخ'} required>
              <Input type="date" name="date" value={formData.date} onChange={onField} />
            </Field>
            {hasExpiry && (
              <Field label={fr ? "Date d'expiration" : 'تاريخ الانتهاء'} hint={fr ? 'Sert aux alertes de la maintenance' : 'تُستعمل في تنبيهات الصيانة'} className="sm:col-span-2">
                <Input type="date" name="expirationDate" value={formData.expirationDate} onChange={onField} />
              </Field>
            )}
          </div>
        </Section>

        {isKm && (
          <Section padded title={fr ? 'Kilométrage' : 'العداد'} icon={Gauge}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label={fr ? 'Relevé actuel (km)' : 'العداد الحالي (كم)'}>
                <Input type="number" min={0} name="currentMileage" value={formData.currentMileage || ''} onChange={onField} placeholder="0" />
              </Field>
              <Field label={fr ? 'Intervalle (km)' : 'المسافة (كم)'} hint={fr ? 'Ex : 10 000' : 'مثال: 10000'}>
                <Input type="number" min={0} name="nextVidangeKm" value={formData.nextVidangeKm || ''} onChange={onField} placeholder="10000" />
              </Field>
              <Field label={formData.type === 'vidange' ? (fr ? 'Prochaine vidange à' : 'التغيير القادم عند') : (fr ? 'Prochaine chaîne à' : 'السلسلة القادمة عند')}>
                <Input type="number" min={0} name="prochainKm" value={formData.prochainKm || ''} onChange={onField} placeholder="0" className="!font-black !text-emerald-500" />
              </Field>
            </div>
            <p className="mt-3 inline-flex items-center gap-2 text-xs text-saas-text-muted">
              <Flag size={13} className="text-saas-primary-via" />
              {fr
                ? `Alerte quand le compteur approchera ${(formData.prochainKm || 0).toLocaleString('fr-FR')} km.`
                : `تنبيه عند اقتراب العداد من ${(formData.prochainKm || 0).toLocaleString('fr-FR')} كم.`}
            </p>
          </Section>
        )}

        {formData.type === 'vidange' && (
          <Section padded title={fr ? 'Filtres changés' : 'الفلاتر المتغيرة'} icon={Filter}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {FILTERS.map(f => (
                <Checkbox
                  key={f.name}
                  card
                  icon={f.icon}
                  checked={(formData as any)[f.name]}
                  onChange={(v) => setFormData(prev => ({ ...prev, [f.name]: v }))}
                  label={fr ? f.fr : f.ar}
                />
              ))}
            </div>
          </Section>
        )}

        <Field label={fr ? 'Note' : 'ملاحظة'} hint={fr ? 'Facultatif' : 'اختياري'}>
          <Textarea name="note" value={formData.note} onChange={handleChange} rows={3} placeholder={fr ? 'Garage, pièces, remarques…' : 'الورشة، القطع، ملاحظات…'} className="resize-none" />
        </Field>
      </form>
    </Modal>
  );
};
