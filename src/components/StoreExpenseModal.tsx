import React, { useState, useEffect } from 'react';
import { StoreExpense, Language } from '../types';
import { Store, Pencil, Check, AlertTriangle, Tags, Receipt } from 'lucide-react';
import { Modal, Button, Section, Field, Input, Textarea, Notice } from './ui';

interface StoreExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: Partial<StoreExpense>) => void;
  expense?: StoreExpense;
  lang: Language;
}

/** L'icône est enregistrée telle quelle (emoji) : chaque choix a un libellé. */
const ICONS: { icon: string; fr: string; ar: string }[] = [
  { icon: '🏪', fr: 'Local', ar: 'المحل' },
  { icon: '📋', fr: 'Administratif', ar: 'إداري' },
  { icon: '☕', fr: 'Café, repas', ar: 'مقهى' },
  { icon: '🛠️', fr: 'Outillage', ar: 'أدوات' },
  { icon: '🧹', fr: 'Ménage', ar: 'تنظيف' },
  { icon: '💡', fr: 'Électricité', ar: 'كهرباء' },
  { icon: '🔧', fr: 'Réparation', ar: 'إصلاح' },
  { icon: '📦', fr: 'Fournitures', ar: 'لوازم' },
  { icon: '🧴', fr: 'Produits', ar: 'منتجات' },
  { icon: '🪜', fr: 'Aménagement', ar: 'تهيئة' },
];

export const StoreExpenseModal: React.FC<StoreExpenseModalProps> = ({
  isOpen,
  onClose,
  onSave,
  expense,
  lang,
}) => {
  const [formData, setFormData] = useState({
    name: '',
    cost: 0,
    date: new Date().toISOString().split('T')[0],
    note: '',
    icon: '🏪',
  });

  useEffect(() => {
    if (expense) {
      setFormData({
        name: expense.name,
        cost: expense.cost,
        date: expense.date,
        note: expense.note || '',
        icon: expense.icon || '🏪',
      });
    } else {
      setFormData({
        name: '',
        cost: 0,
        date: new Date().toISOString().split('T')[0],
        note: '',
        icon: '🏪',
      });
    }
  }, [expense, isOpen]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: name === 'cost' ? parseFloat(value) || 0 : value,
    }));
  };

  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [isOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !(formData.cost > 0) || !formData.date) {
      setError(lang === 'fr' ? 'Indiquez le nom, un montant supérieur à 0 et la date.' : 'أدخل الاسم ومبلغاً أكبر من 0 والتاريخ.');
      return;
    }
    onSave(formData);
  };

  if (!isOpen) return null;

  const fr = lang === 'fr';
  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="md"
      tone="primary"
      icon={expense ? Pencil : Store}
      title={expense ? (fr ? 'Modifier la dépense' : 'تعديل النفقة') : (fr ? 'Nouvelle dépense agence' : 'نفقة جديدة للوكالة')}
      subtitle={fr ? 'Loyer, fournitures, électricité…' : 'الإيجار، اللوازم، الكهرباء…'}
      footer={
        <div className="flex gap-3 w-full">
          <Button variant="outline" block onClick={onClose}>{fr ? 'Annuler' : 'إلغاء'}</Button>
          <Button variant="primary" block icon={Check} type="submit" form="store-expense-form">
            {expense ? (fr ? 'Enregistrer' : 'حفظ') : (fr ? 'Ajouter la dépense' : 'إضافة النفقة')}
          </Button>
        </div>
      }
    >
      <form id="store-expense-form" onSubmit={handleSubmit} className="space-y-5" noValidate>
        {error && <Notice tone="error" icon={AlertTriangle}>{error}</Notice>}

        <Section padded title={fr ? 'Catégorie' : 'الفئة'} icon={Tags}>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {ICONS.map(({ icon, fr: f, ar }) => {
              const on = formData.icon === icon;
              return (
                <button
                  key={icon}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFormData(prev => ({ ...prev, icon }))}
                  className={`flex flex-col items-center gap-1 py-2.5 px-1 rounded-xl border text-[11px] font-bold transition-all ${
                    on
                      ? 'border-saas-primary-via bg-saas-primary-via/10 text-saas-text-main shadow-sm'
                      : 'border-saas-border bg-saas-bg text-saas-text-muted hover:border-saas-primary-via/50'
                  }`}
                >
                  <span className="text-xl leading-none">{icon}</span>
                  <span className="truncate max-w-full">{fr ? f : ar}</span>
                </button>
              );
            })}
          </div>
        </Section>

        <Section padded title={fr ? 'Détails' : 'التفاصيل'} icon={Receipt}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={fr ? 'Intitulé' : 'الاسم'} required className="sm:col-span-2">
              <Input name="name" value={formData.name} onChange={e => { handleChange(e); setError(null); }} placeholder={fr ? 'Ex : Fournitures de bureau' : 'مثال: لوازم مكتبية'} autoFocus />
            </Field>
            <Field label={fr ? 'Montant (DA)' : 'المبلغ (د.ج)'} required>
              <Input type="number" min={0} name="cost" value={formData.cost || ''} onChange={e => { handleChange(e); setError(null); }} placeholder="2500" />
            </Field>
            <Field label={fr ? 'Date' : 'التاريخ'} required>
              <Input type="date" name="date" value={formData.date} onChange={handleChange} />
            </Field>
            <Field label={fr ? 'Note' : 'ملاحظة'} hint={fr ? 'Facultatif' : 'اختياري'} className="sm:col-span-2">
              <Textarea name="note" value={formData.note} onChange={handleChange} rows={3} placeholder={fr ? 'Détails, fournisseur…' : 'تفاصيل، المورد…'} className="resize-none" />
            </Field>
          </div>
        </Section>
      </form>
    </Modal>
  );
};
