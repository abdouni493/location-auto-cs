import React, { useState, useEffect } from 'react';
import { Worker, Language, PaymentType } from '../types';
import {
  UserPlus, UserCog, User, Phone, KeyRound, Wallet, ShieldCheck, Briefcase, Truck,
  AlertTriangle, CalendarDays, CalendarRange, Check,
} from 'lucide-react';
import {
  Modal, Button, Section, Field, Input, Switch, Notice, PhotoPicker, ChoiceGroup,
} from './ui';
import { uploadWorkerProfilePhoto } from '../services/uploadWorkerImage';
import { authErrorMessage } from '../services/AuthService';
import {
  ACTION_LABELS,
  PERMISSION_INTERFACES,
  PermissionAction,
  Permissions,
  allPermissions,
  normalizePermissions,
  usePermissions,
} from '../permissions';

interface WorkerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (worker: Partial<Worker>) => void;
  worker?: Worker;
  lang: Language;
}

export const WorkerModal: React.FC<WorkerModalProps> = ({ isOpen, onClose, onSave, worker, lang }) => {
  // Only the admin decides what a worker can open and do.
  const { isAdmin } = usePermissions();
  const isEdit = !!worker;
  const [formData, setFormData] = useState<Partial<Worker>>({
    fullName: '',
    dateOfBirth: '',
    phone: '',
    email: '',
    address: '',
    profilePhoto: '',
    type: 'worker',
    paymentType: 'monthly',
    baseSalary: 0,
    username: '',
    password: '',
    permissions: {},
    isActive: true,
  });
  const [paymentEnabled, setPaymentEnabled] = useState(!!worker?.baseSalary);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (worker) {
      // The password is never read back: empty = keep the current one.
      setFormData({
        ...worker,
        password: '',
        permissions: normalizePermissions(worker.permissions),
        isActive: worker.isActive !== false,
      });
      setPaymentEnabled(!!worker.baseSalary);
    } else {
      setFormData({
        fullName: '',
        dateOfBirth: '',
        phone: '',
        email: '',
        address: '',
        profilePhoto: '',
        type: 'worker',
        paymentType: 'monthly',
        baseSalary: 0,
        username: '',
        password: '',
        permissions: {},
        isActive: true,
      });
      setPaymentEnabled(false);
    }
  }, [worker, isOpen]);

  if (!isOpen) return null;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: name === 'baseSalary' ? parseFloat(value) || 0 : value
    }));
    // Clear validation error when user starts typing
    if (validationError) {
      setValidationError(null);
    }
  };

  const handlePaymentTypeToggle = (type: PaymentType) => {
    setFormData(prev => ({
      ...prev,
      paymentType: prev.paymentType === type ? undefined : type
    }));
  };

  const handleFileChange = async (file: File) => {
    {
      setUploading(true);
      setUploadError(null);
      try {
        const result = await uploadWorkerProfilePhoto(file, worker?.id);
        if (result.success && result.url) {
          setFormData(prev => ({
            ...prev,
            profilePhoto: result.url
          }));
        } else {
          setUploadError(result.error || 'Upload failed');
        }
      } catch (err) {
        console.error('Upload failed:', err);
        setUploadError('Upload failed');
      } finally {
        setUploading(false);
      }
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setValidationError(null);

    // Validation
    const errors: string[] = [];

    if (!formData.fullName?.trim()) {
      errors.push(lang === 'fr' ? 'Nom complet est requis' : 'الاسم الكامل مطلوب');
    }
    if (!formData.phone?.trim()) {
      errors.push(lang === 'fr' ? 'Téléphone est requis' : 'الهاتف مطلوب');
    }
    if (!formData.email?.trim()) {
      errors.push(lang === 'fr' ? 'Email est requis' : 'البريد الإلكتروني مطلوب');
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      errors.push(lang === 'fr' ? 'Email invalide' : 'بريد إلكتروني غير صحيح');
    }
    if (!formData.username?.trim()) {
      errors.push(lang === 'fr' ? 'Nom d\'utilisateur est requis' : 'اسم المستخدم مطلوب');
    }
    if (!isEdit && !formData.password?.trim()) {
      errors.push(lang === 'fr' ? 'Mot de passe est requis' : 'كلمة المرور مطلوبة');
    } else if (formData.password && formData.password.length < 6) {
      errors.push(lang === 'fr' ? 'Mot de passe doit avoir au moins 6 caractères' : 'كلمة المرور يجب أن تكون على الأقل 6 أحرف');
    }
    if (paymentEnabled && (!formData.baseSalary || formData.baseSalary <= 0)) {
      errors.push(lang === 'fr' ? 'Salaire de base est requis' : 'الراتب الأساسي مطلوب');
    }

    if (errors.length > 0) {
      setValidationError(errors.join(', '));
      return;
    }

    try {
      setSaving(true);
      const payload: Partial<Worker> = { ...formData };
      if (!payload.password) delete payload.password;
      if (!isAdmin) {
        // Permissions / status are ignored by the database for non-admins.
        delete payload.permissions;
        delete payload.isActive;
      }
      await onSave(payload);
      // Success - modal will be closed by parent
    } catch (err: any) {
      console.error('Error saving worker:', err);
      let errorMsg = lang === 'fr' ? 'Erreur lors de l\'enregistrement du travailleur' : 'خطأ في حفظ العامل';
      
      // Handle specific Supabase Auth errors
      if (err?.message) {
        errorMsg = authErrorMessage(err.message, lang);
      }
      setValidationError(errorMsg);
    } finally {
      setSaving(false);
    }
  };

  const fr = lang === 'fr';
  const initials = (formData.fullName || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      dismissable={!saving}
      size="lg"
      tone="primary"
      icon={isEdit ? UserCog : UserPlus}
      title={isEdit ? (fr ? 'Modifier le membre' : 'تعديل العضو') : (fr ? 'Nouveau membre' : 'عضو جديد')}
      subtitle={fr ? "Profil, rémunération, compte de connexion et accès" : 'الملف، الأجر، حساب الدخول والصلاحيات'}
      footer={
        <div className="flex gap-3 w-full">
          <Button variant="outline" block onClick={onClose} disabled={saving}>
            {fr ? 'Annuler' : 'إلغاء'}
          </Button>
          <Button variant="primary" block icon={Check} loading={saving} disabled={uploading} type="submit" form="worker-form">
            {isEdit ? (fr ? 'Enregistrer' : 'حفظ') : (fr ? 'Créer le membre' : 'إنشاء العضو')}
          </Button>
        </div>
      }
    >
      <form id="worker-form" onSubmit={handleSubmit} className="space-y-5" noValidate>
        {(validationError || uploadError) && (
          <Notice tone="error" icon={AlertTriangle}>{validationError || uploadError}</Notice>
        )}

        <PhotoPicker
          src={formData.profilePhoto}
          uploading={uploading}
          onFile={handleFileChange}
          onRemove={() => setFormData(prev => ({ ...prev, profilePhoto: '' }))}
          placeholder={initials || <User size={30} />}
          title={formData.fullName || (fr ? 'Photo de profil' : 'صورة الملف')}
          hint={fr ? 'Facultative · JPG ou PNG' : 'اختيارية · JPG أو PNG'}
          addLabel={fr ? 'Ajouter une photo' : 'إضافة صورة'}
          changeLabel={fr ? 'Changer' : 'تغيير'}
          removeLabel={fr ? 'Retirer' : 'إزالة'}
        />

        <Section padded title={fr ? 'Identité & contact' : 'الهوية والاتصال'} icon={User}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={fr ? 'Nom complet' : 'الاسم الكامل'} required className="sm:col-span-2">
              <Input name="fullName" value={formData.fullName || ''} onChange={handleChange} placeholder="Ahmed Boudjellal" autoFocus />
            </Field>
            <Field label={fr ? 'Téléphone' : 'الهاتف'} required>
              <Input type="tel" dir="ltr" name="phone" value={formData.phone || ''} onChange={handleChange} placeholder="0555 12 34 56" />
            </Field>
            <Field label={fr ? 'E-mail' : 'البريد الإلكتروني'} required>
              <Input type="email" dir="ltr" name="email" value={formData.email || ''} onChange={handleChange} placeholder="ahmed@email.com" />
            </Field>
            <Field label={fr ? 'Date de naissance' : 'تاريخ الميلاد'}>
              <Input type="date" name="dateOfBirth" value={formData.dateOfBirth || ''} onChange={handleChange} />
            </Field>
            <Field label={fr ? 'Adresse' : 'العنوان'}>
              <Input name="address" value={formData.address || ''} onChange={handleChange} placeholder={fr ? 'Alger' : 'الجزائر'} />
            </Field>
          </div>
        </Section>

        <Section padded title={fr ? 'Rôle' : 'الدور'} icon={Briefcase}>
          <ChoiceGroup
            ariaLabel={fr ? 'Rôle' : 'الدور'}
            value={(formData.type as any) || 'worker'}
            onChange={(type) => setFormData(prev => ({ ...prev, type: type as any }))}
            options={[
              ...((isAdmin || formData.type === 'admin')
                ? [{ value: 'admin', label: fr ? 'Admin' : 'مسؤول', hint: fr ? 'Accès complet' : 'وصول كامل', icon: ShieldCheck }]
                : []),
              { value: 'worker', label: fr ? 'Employé' : 'عامل', hint: fr ? 'Accès choisis' : 'صلاحيات محددة', icon: User },
              { value: 'driver', label: fr ? 'Chauffeur' : 'سائق', hint: fr ? 'Livraisons, chauffeur' : 'التوصيل', icon: Truck },
            ] as any}
          />
        </Section>

        <Section padded
          title={fr ? 'Rémunération' : 'الأجر'}
          icon={Wallet}
          actions={<Switch checked={paymentEnabled} onChange={setPaymentEnabled} ariaLabel={fr ? 'Activer la rémunération' : 'تفعيل الأجر'} />}
        >
          {paymentEnabled ? (
            <div className="space-y-4">
              <ChoiceGroup
                cols={2}
                ariaLabel={fr ? 'Type de paiement' : 'نوع الدفع'}
                value={formData.paymentType}
                onChange={(t) => setFormData(prev => ({ ...prev, paymentType: t as PaymentType }))}
                options={[
                  { value: 'monthly', label: fr ? 'Mensuel' : 'شهري', hint: fr ? 'Salaire par mois' : 'راتب شهري', icon: CalendarRange },
                  { value: 'daily', label: fr ? 'Journalier' : 'يومي', hint: fr ? 'Paye par jour' : 'أجر يومي', icon: CalendarDays },
                ] as any}
              />
              <Field label={formData.paymentType === 'daily' ? (fr ? 'Montant par jour (DA)' : 'المبلغ اليومي (د.ج)') : (fr ? 'Salaire mensuel (DA)' : 'الراتب الشهري (د.ج)')} required>
                <Input type="number" min={0} name="baseSalary" value={formData.baseSalary || ''} onChange={handleChange} placeholder="45000" />
              </Field>
            </div>
          ) : (
            <p className="text-sm text-saas-text-muted">
              {fr ? 'Aucun salaire suivi pour ce membre. Activez pour enregistrer son salaire et ses paiements.' : 'لا يوجد راتب لهذا العضو. فعّل لتسجيل راتبه ومدفوعاته.'}
            </p>
          )}
        </Section>

        <Section padded title={fr ? 'Compte de connexion' : 'حساب الدخول'} icon={KeyRound}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={fr ? "Nom d'utilisateur" : 'اسم المستخدم'} required>
              <Input name="username" dir="ltr" value={formData.username || ''} onChange={handleChange} placeholder="ahmed.b" autoComplete="off" />
            </Field>
            <Field
              label={isEdit ? (fr ? 'Nouveau mot de passe' : 'كلمة مرور جديدة') : (fr ? 'Mot de passe' : 'كلمة المرور')}
              required={!isEdit}
              hint={isEdit ? (fr ? 'Laisser vide pour le conserver' : 'اتركه فارغاً للإبقاء عليه') : (fr ? '6 caractères minimum' : '6 أحرف على الأقل')}
            >
              <Input type="password" name="password" value={formData.password || ''} onChange={handleChange} placeholder="••••••••" autoComplete="new-password" />
            </Field>
          </div>
          <p className="mt-3 text-xs text-saas-text-muted">
            {fr
              ? "Le membre se connecte avec son e-mail ou son nom d'utilisateur et ce mot de passe."
              : 'يدخل العضو ببريده أو باسم المستخدم وكلمة المرور هذه.'}
          </p>
        </Section>

        {isAdmin && (
          <PermissionsEditor
            lang={lang}
            isAdminType={formData.type === 'admin'}
            value={normalizePermissions(formData.permissions)}
            onChange={(permissions) => setFormData(prev => ({ ...prev, permissions }))}
            isActive={formData.isActive !== false}
            onActiveChange={(isActive) => setFormData(prev => ({ ...prev, isActive }))}
          />
        )}
      </form>
    </Modal>
  );
};


// ─────────────────────────────────────────────────────────────────────────────
// Permissions editor: which interfaces the worker can open and which action
// buttons he can use inside each of them.
// ─────────────────────────────────────────────────────────────────────────────
interface PermissionsEditorProps {
  lang: Language;
  isAdminType: boolean;
  value: Permissions;
  onChange: (value: Permissions) => void;
  isActive: boolean;
  onActiveChange: (value: boolean) => void;
}

const PermissionsEditor: React.FC<PermissionsEditorProps> = ({
  lang, isAdminType, value, onChange, isActive, onActiveChange,
}) => {
  const toggle = (ifaceId: string, action: PermissionAction) => {
    const current = new Set(value[ifaceId] || []);
    if (current.has(action)) {
      current.delete(action);
      // No access to the interface → none of its buttons either.
      if (action === 'view') current.clear();
    } else {
      current.add(action);
      // Any button requires being able to open the interface.
      current.add('view');
    }
    const next = { ...value };
    if (current.size) next[ifaceId] = Array.from(current);
    else delete next[ifaceId];
    onChange(next);
  };

  const toggleWholeInterface = (ifaceId: string, actions: PermissionAction[]) => {
    const next = { ...value };
    const full = (value[ifaceId] || []).length === actions.length;
    if (full) delete next[ifaceId];
    else next[ifaceId] = [...actions];
    onChange(next);
  };

  const fr = lang === 'fr';
  return (
    <Section padded
      title={fr ? 'Accès & permissions' : 'الصلاحيات'}
      icon={ShieldCheck}
      actions={<Switch checked={isActive} onChange={onActiveChange} label={fr ? 'Compte actif' : 'حساب نشط'} />}
    >
      {isAdminType ? (
        <p className="text-sm text-saas-text-muted">
          {fr
            ? 'Un compte Admin a accès à toutes les interfaces et à toutes les actions.'
            : 'حساب المدير لديه صلاحية الوصول إلى جميع الواجهات وجميع الإجراءات.'}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-saas-text-muted max-w-md">
              {fr
                ? "Choisissez les interfaces que le membre peut ouvrir, puis les boutons qu'il peut utiliser dans chacune."
                : 'حدد الواجهات التي يمكن للموظف فتحها، ثم الأزرار التي يمكنه استخدامها في كل منها.'}
            </p>
            <div className="flex gap-2">
              <Button size="xs" variant="outline" onClick={() => onChange(allPermissions())}>{fr ? 'Tout autoriser' : 'السماح بالكل'}</Button>
              <Button size="xs" variant="ghost" onClick={() => onChange({})}>{fr ? 'Tout retirer' : 'إزالة الكل'}</Button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {PERMISSION_INTERFACES.map((iface) => {
              const granted = value[iface.id] || [];
              const canView = granted.includes('view');
              const extra = iface.actions.filter((a) => a !== 'view');
              return (
                <div
                  key={iface.id}
                  className={`rounded-xl border p-3 transition-colors ${
                    canView ? 'border-saas-primary-via/60 bg-saas-primary-via/5' : 'border-saas-border bg-saas-bg'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Switch checked={canView} onChange={() => toggle(iface.id, 'view')} label={iface.label[lang]} />
                    {extra.length > 0 && canView && (
                      <button
                        type="button"
                        className="text-[11px] font-bold text-saas-primary-via hover:underline"
                        onClick={() => toggleWholeInterface(iface.id, iface.actions)}
                      >
                        {granted.length === iface.actions.length ? (fr ? 'Aucun' : 'لا شيء') : (fr ? 'Tous' : 'الكل')}
                      </button>
                    )}
                  </div>
                  {extra.length > 0 && canView && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {extra.map((action) => {
                        const on = granted.includes(action);
                        return (
                          <button
                            key={action}
                            type="button"
                            aria-pressed={on}
                            onClick={() => toggle(iface.id, action)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                              on
                                ? 'bg-saas-primary-via text-white border-saas-primary-via'
                                : 'bg-saas-surface text-saas-text-muted border-saas-border hover:border-saas-primary-via/50'
                            }`}
                          >
                            {on && <Check size={11} strokeWidth={3} />}{ACTION_LABELS[action][lang]}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Section>
  );
};
