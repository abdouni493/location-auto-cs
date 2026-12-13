import React, { useState, useEffect } from 'react';
import { Worker, Language, PaymentType } from '../types';
import { motion } from 'motion/react';
import { X, Loader2 } from 'lucide-react';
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

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const file = files[0];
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-white w-full max-w-2xl rounded-[2rem] shadow-2xl overflow-hidden flex flex-col border border-saas-border max-h-[90vh]"
      >
        <div className="p-6 border-b border-saas-border flex items-center justify-between bg-linear-to-r from-saas-primary-start via-saas-primary-via to-saas-primary-end text-white">
          <div>
            <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
              {worker ? '✏️' : '➕'} 
              {worker 
                ? (lang === 'fr' ? 'Modifier' : 'تعديل')
                : (lang === 'fr' ? 'Ajouter un membre' : 'إضافة عضو')}
            </h2>
          </div>
          <button onClick={onClose} className="p-2.5 hover:bg-white/20 rounded-xl transition-colors">
            <X size={24} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 custom-scrollbar">
          {/* Photo */}
          <div className="flex flex-col items-center">
            <div className="w-24 h-24 rounded-full overflow-hidden border-4 border-saas-primary-via shadow-lg bg-saas-bg flex items-center justify-center mb-3">
              {formData.profilePhoto ? (
                <img src={formData.profilePhoto} alt="Profile" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <span className="text-3xl">👤</span>
              )}
            </div>
            <label className={`btn-saas-primary px-4 py-2 text-sm cursor-pointer flex items-center justify-center gap-2 ${uploading ? 'opacity-50' : ''}`}>
              {uploading ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  {lang === 'fr' ? 'Téléchargement...' : 'جاري الرفع...'}
                </>
              ) : (
                <>
                  📷 {lang === 'fr' ? 'Photo (optionnel)' : 'الصورة (اختياري)'}
                </>
              )}
              <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" disabled={uploading} />
            </label>
          </div>

          {/* Full Name */}
          <div className="space-y-2">
            <label className="label-saas">👤 {{fr: 'Nom Complet *', ar: 'الاسم الكامل *'}[lang]}</label>
            <input
              type="text"
              name="fullName"
              value={formData.fullName}
              onChange={handleChange}
              placeholder="Ahmed Boudjellal"
              className="input-saas"
              required
            />
          </div>

          {/* Date of Birth */}
          <div className="space-y-2">
            <label className="label-saas">🎂 {{fr: 'Date de naissance', ar: 'تاريخ الميلاد'}[lang]}</label>
            <input
              type="date"
              name="dateOfBirth"
              value={formData.dateOfBirth || ''}
              onChange={handleChange}
              className="input-saas"
            />
          </div>

          {/* Phone */}
          <div className="space-y-2">
            <label className="label-saas">📱 {{fr: 'Téléphone *', ar: 'الهاتف *'}[lang]}</label>
            <input
              type="tel"
              name="phone"
              value={formData.phone}
              onChange={handleChange}
              placeholder="+213 5 1234 5678"
              className="input-saas"
              required
            />
          </div>

          {/* Email */}
          <div className="space-y-2">
            <label className="label-saas">📧 {{fr: 'E-mail', ar: 'البريد الإلكتروني'}[lang]}</label>
            <input
              type="email"
              name="email"
              value={formData.email}
              onChange={handleChange}
              placeholder="ahmed@email.com"
              className="input-saas"
              required
            />
          </div>

          {/* Address */}
          <div className="space-y-2">
            <label className="label-saas">📍 {{fr: 'Adresse', ar: 'العنوان'}[lang]}</label>
            <input
              type="text"
              name="address"
              value={formData.address || ''}
              onChange={handleChange}
              placeholder="Alger, Algeria"
              className="input-saas"
            />
          </div>

          {/* Worker Type */}
          <div className="space-y-2">
            <label className="label-saas">👨‍💼 {{fr: 'Type de travailleur *', ar: 'نوع العامل *'}[lang]}</label>
            <select name="type" value={formData.type || 'worker'} onChange={handleChange} className="input-saas" required>
              {(isAdmin || formData.type === 'admin') && (
                <option value="admin">{{fr: 'Admin', ar: 'مسؤول'}[lang]}</option>
              )}
              <option value="worker">{{fr: 'Travailleur', ar: 'عامل'}[lang]}</option>
              <option value="driver">{{fr: 'Chauffeur', ar: 'سائق'}[lang]}</option>
            </select>
          </div>

          {/* Payment Enabled Toggle */}
          <div className="space-y-2">
            <label className="label-saas">💰 {{fr: 'Appliquer le paiement ?', ar: 'تطبيق الدفع؟'}[lang]}</label>
            <button
              type="button"
              onClick={() => setPaymentEnabled(!paymentEnabled)}
              className={`w-full py-3 px-4 rounded-lg font-bold text-sm transition-all ${
                paymentEnabled
                  ? 'btn-saas-primary'
                  : 'btn-saas-outline'
              }`}
            >
              {paymentEnabled ? '✅ ' : '❌ '} {{fr: 'Paiement activé', ar: 'الدفع مفعل'}[lang]}
            </button>
          </div>

          {paymentEnabled && (
            <>
              {/* Payment Type Toggle */}
              <div className="space-y-2">
                <label className="label-saas">💰 {{fr: 'Type de paiement', ar: 'نوع الدفع'}[lang]}</label>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => handlePaymentTypeToggle('daily')}
                    className={`flex-1 py-2 px-3 rounded-lg font-bold text-sm transition-all ${
                      formData.paymentType === 'daily'
                        ? 'btn-saas-primary'
                        : 'btn-saas-outline'
                    }`}
                  >
                    {{fr: 'Par jour', ar: 'يومياً'}[lang]}
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePaymentTypeToggle('monthly')}
                    className={`flex-1 py-2 px-3 rounded-lg font-bold text-sm transition-all ${
                      formData.paymentType === 'monthly'
                        ? 'btn-saas-primary'
                        : 'btn-saas-outline'
                    }`}
                  >
                    {{fr: 'Par mois', ar: 'شهرياً'}[lang]}
                  </button>
                </div>
              </div>

              {/* Base Salary */}
              <div className="space-y-2">
                <label className="label-saas">💵 {{fr: 'Montant du salaire (DZ) *', ar: 'مبلغ الراتب (دينار) *'}[lang]}</label>
                <input
                  type="number"
                  name="baseSalary"
                  value={formData.baseSalary || 0}
                  onChange={handleChange}
                  placeholder="3500"
                  className="input-saas"
                  required={paymentEnabled}
                />
              </div>
            </>
          )}

          {/* Username */}
          <div className="space-y-2">
            <label className="label-saas">🔐 {{fr: 'Nom d\'utilisateur *', ar: 'اسم المستخدم *'}[lang]}</label>
            <input
              type="text"
              name="username"
              value={formData.username}
              onChange={handleChange}
              placeholder="ahmed.boudj"
              className="input-saas"
              required
            />
          </div>

          {/* Password */}
          <div className="space-y-2">
            <label className="label-saas">
              🔒 {isEdit
                ? {fr: 'Nouveau mot de passe', ar: 'كلمة مرور جديدة'}[lang]
                : {fr: 'Mot de passe *', ar: 'كلمة المرور *'}[lang]}
            </label>
            <input
              type="password"
              name="password"
              value={formData.password || ''}
              onChange={handleChange}
              placeholder={isEdit
                ? {fr: 'Laisser vide pour ne pas changer', ar: 'اتركه فارغاً للإبقاء عليه'}[lang]
                : '••••••••'}
              className="input-saas"
              autoComplete="new-password"
              required={!isEdit}
            />
            <p className="text-xs text-saas-text-muted">
              {{
                fr: "Le compte de connexion (e-mail ou nom d'utilisateur + mot de passe) est créé dans Supabase Authentication.",
                ar: 'يتم إنشاء حساب الدخول (البريد أو اسم المستخدم + كلمة المرور) في Supabase Authentication.',
              }[lang]}
            </p>
          </div>

          {/* ── Accès & permissions (admin only) ── */}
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

        {/* Actions */}
        {(validationError || uploadError) && (
          <div className="px-6 py-3 bg-red-50 border-t border-red-200">
            <p className="text-red-600 text-sm font-medium">
              ⚠️ {validationError || uploadError}
            </p>
          </div>
        )}
        <div className="p-6 border-t border-saas-border flex items-center gap-4 bg-saas-bg">
          <button 
            onClick={onClose} 
            className="flex-1 btn-saas-outline py-3"
            disabled={saving}
          >
            {{fr: 'Annuler', ar: 'إلغاء'}[lang]}
          </button>
          <button 
            onClick={handleSubmit}
            className="flex-1 btn-saas-primary py-3 flex items-center justify-center gap-2"
            disabled={saving || uploading}
          >
            {saving ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                {lang === 'fr' ? 'Enregistrement...' : 'جاري الحفظ...'}
              </>
            ) : (
              lang === 'fr' ? 'Enregistrer' : 'حفظ'
            )}
          </button>
        </div>
      </motion.div>
    </div>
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

  return (
    <div className="space-y-3 rounded-2xl border border-saas-border p-4 bg-saas-bg">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <label className="label-saas !mb-0">
          🛡️ {{ fr: 'Accès & permissions', ar: 'الصلاحيات' }[lang]}
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
          <input type="checkbox" checked={isActive} onChange={(e) => onActiveChange(e.target.checked)} />
          {{ fr: 'Compte actif (peut se connecter)', ar: 'حساب نشط (يمكنه الدخول)' }[lang]}
        </label>
      </div>

      {isAdminType ? (
        <p className="text-sm text-saas-text-muted">
          {{
            fr: 'Un compte Admin a accès à toutes les interfaces et à toutes les actions.',
            ar: 'حساب المدير لديه صلاحية الوصول إلى جميع الواجهات وجميع الإجراءات.',
          }[lang]}
        </p>
      ) : (
        <>
          <div className="flex gap-2">
            <button type="button" className="btn-saas-outline px-3 py-1.5 text-xs" onClick={() => onChange(allPermissions())}>
              {{ fr: 'Tout autoriser', ar: 'السماح بالكل' }[lang]}
            </button>
            <button type="button" className="btn-saas-outline px-3 py-1.5 text-xs" onClick={() => onChange({})}>
              {{ fr: 'Tout retirer', ar: 'إزالة الكل' }[lang]}
            </button>
          </div>
          <p className="text-xs text-saas-text-muted">
            {{
              fr: "Cochez les interfaces que l'employé peut ouvrir, puis les boutons qu'il peut utiliser dans chacune. Son profil et son mot de passe restent toujours modifiables.",
              ar: 'حدد الواجهات التي يمكن للموظف فتحها، ثم الأزرار التي يمكنه استخدامها في كل منها.',
            }[lang]}
          </p>
          <div className="space-y-2">
            {PERMISSION_INTERFACES.map((iface) => {
              const granted = value[iface.id] || [];
              const canView = granted.includes('view');
              return (
                <div key={iface.id} className={`rounded-xl border p-3 bg-white ${canView ? 'border-saas-primary-via' : 'border-saas-border'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 font-bold text-sm cursor-pointer">
                      <input type="checkbox" checked={canView} onChange={() => toggle(iface.id, 'view')} />
                      {iface.label[lang]}
                    </label>
                    {iface.actions.length > 1 && (
                      <button
                        type="button"
                        className="text-xs font-semibold text-saas-primary-via hover:underline"
                        onClick={() => toggleWholeInterface(iface.id, iface.actions)}
                      >
                        {granted.length === iface.actions.length
                          ? { fr: 'Aucun', ar: 'لا شيء' }[lang]
                          : { fr: 'Tous', ar: 'الكل' }[lang]}
                      </button>
                    )}
                  </div>
                  {iface.actions.length > 1 && (
                    <div className="mt-2 flex flex-wrap gap-2 ps-6">
                      {iface.actions.filter((a) => a !== 'view').map((action) => {
                        const on = granted.includes(action);
                        return (
                          <button
                            key={action}
                            type="button"
                            onClick={() => toggle(iface.id, action)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                              on
                                ? 'bg-saas-primary-via text-white border-saas-primary-via'
                                : 'bg-white text-saas-text-muted border-saas-border'
                            }`}
                          >
                            {on ? '✓ ' : ''}{ACTION_LABELS[action][lang]}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
