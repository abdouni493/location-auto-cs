import React, { useState, useEffect } from 'react';
import { Client, Language } from '../types';
import {
  UserPlus, UserCog, User, IdCard, CarFront, MapPin, FileImage, Plus, X, Loader2,
  AlertTriangle, Check, Ban, BookUser, FileQuestion, Contact,
} from 'lucide-react';
import { Modal, Button, Section, Field, Input, Select, Notice, PhotoPicker, ChoiceGroup } from './ui';
import { wilayaOptions } from '../utils/wilayas';
import { uploadClientProfilePhoto, uploadClientDocument } from '../services/uploadClientImage';

interface ClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (client: Partial<Client>) => Promise<void>;
  client?: Client;
  lang: Language;
}

export const ClientModal: React.FC<ClientModalProps> = ({ isOpen, onClose, onSave, client, lang }) => {
  const [formData, setFormData] = useState<Partial<Client>>({
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    dateOfBirth: '',
    placeOfBirth: '',
    licenseNumber: '',
    licenseExpirationDate: '',
    licenseDeliveryDate: '',
    licenseDeliveryPlace: '',
    documentType: 'none',
    documentNumber: '',
    documentDeliveryDate: '',
    documentExpirationDate: '',
    documentDeliveryAddress: '',
    wilaya: '16 - Alger',
    completeAddress: '',
    profilePhoto: '',
    scannedDocuments: [],
  });
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (client) {
      setFormData(client);
    } else {
      setFormData({
        firstName: '',
        lastName: '',
        phone: '',
        email: '',
        dateOfBirth: '',
        placeOfBirth: '',
        licenseNumber: '',
        licenseExpirationDate: '',
        licenseDeliveryDate: '',
        licenseDeliveryPlace: '',
        documentType: 'none',
        documentNumber: '',
        documentDeliveryDate: '',
        documentExpirationDate: '',
        documentDeliveryAddress: '',
        wilaya: '16 - Alger',
        completeAddress: '',
        profilePhoto: '',
        scannedDocuments: [],
      });
    }
  }, [client, isOpen]);

  if (!isOpen) return null;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
    // Clear validation error when user starts typing
    if (validationError) {
      setValidationError(null);
    }
  };

  const handleProfilePhotoChange = async (file: File) => {
    {
      setUploading(true);
      setUploadError(null);
      try {
        const result = await uploadClientProfilePhoto(file, client?.id);
        if (result.success && result.url) {
          setFormData(prev => ({ ...prev, profilePhoto: result.url }));
        } else {
          setUploadError(result.error || 'Upload failed');
        }
      } catch (err) {
        console.error('Upload error:', err);
        setUploadError('Erreur lors du téléchargement');
      } finally {
        setUploading(false);
      }
    }
  };

  const handleDocumentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const file = files[0];
      setUploading(true);
      setUploadError(null);
      try {
        const result = await uploadClientDocument(file, client?.id);
        if (result.success && result.url) {
          setFormData(prev => ({
            ...prev,
            scannedDocuments: [...(prev.scannedDocuments || []), result.url]
          }));
        } else {
          setUploadError(result.error || 'Upload failed');
        }
      } catch (err) {
        console.error('Upload error:', err);
        setUploadError('Erreur lors du téléchargement');
      } finally {
        setUploading(false);
      }
    }
  };

  const removeDocument = (index: number) => {
    setFormData(prev => ({
      ...prev,
      scannedDocuments: (prev.scannedDocuments || []).filter((_, i) => i !== index)
    }));
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setValidationError(null);
    
    // Validation
    const errors: string[] = [];
    
    if (!formData.firstName?.trim()) {
      errors.push(lang === 'fr' ? 'Prénom est requis' : 'الاسم الأول مطلوب');
    }
    if (!formData.lastName?.trim()) {
      errors.push(lang === 'fr' ? 'Nom de famille est requis' : 'اسم العائلة مطلوب');
    }
    if (!formData.phone?.trim()) {
      errors.push(lang === 'fr' ? 'Téléphone est requis' : 'الهاتف مطلوب');
    }
    if (!formData.licenseNumber?.trim()) {
      errors.push(lang === 'fr' ? 'N° Permis est requis' : 'رقم الرخصة مطلوب');
    }
    
    if (errors.length > 0) {
      setValidationError(errors.join(', '));
      return;
    }
    
    try {
      setSaving(true);
      await onSave(formData);
      // Success - modal will be closed by parent
    } catch (err) {
      console.error('Error saving client:', err);
      setValidationError(lang === 'fr' ? 'Erreur lors de l\'enregistrement du client' : 'خطأ في حفظ العميل');
    } finally {
      setSaving(false);
    }
  };

  const fr = lang === 'fr';
  const initials = `${formData.firstName?.[0] ?? ''}${formData.lastName?.[0] ?? ''}`.toUpperCase();
  const hasDoc = formData.documentType && formData.documentType !== 'none';

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      dismissable={!saving}
      size="lg"
      tone="primary"
      icon={client ? UserCog : UserPlus}
      title={client ? (fr ? 'Modifier le client' : 'تعديل العميل') : (fr ? 'Nouveau client' : 'عميل جديد')}
      subtitle={fr ? 'Identité, permis, pièce d’identité et adresse' : 'الهوية، الرخصة، الوثيقة والعنوان'}
      footer={
        <div className="flex gap-3 w-full">
          <Button variant="outline" block onClick={onClose} disabled={saving}>
            {fr ? 'Annuler' : 'إلغاء'}
          </Button>
          <Button variant="primary" block icon={Check} loading={saving} disabled={uploading} type="submit" form="client-form">
            {client ? (fr ? 'Enregistrer' : 'حفظ') : (fr ? 'Créer le client' : 'إنشاء العميل')}
          </Button>
        </div>
      }
    >
      <form id="client-form" onSubmit={handleSubmit} className="space-y-5" noValidate>
        {(validationError || uploadError) && (
          <Notice tone="error" icon={AlertTriangle}>{validationError || uploadError}</Notice>
        )}

        <PhotoPicker
          src={formData.profilePhoto}
          uploading={uploading}
          onFile={handleProfilePhotoChange}
          onRemove={() => setFormData(prev => ({ ...prev, profilePhoto: '' }))}
          placeholder={initials || <User size={30} />}
          title={[formData.firstName, formData.lastName].filter(Boolean).join(' ') || (fr ? 'Photo du client' : 'صورة العميل')}
          hint={fr ? 'Facultative · JPG ou PNG' : 'اختيارية · JPG أو PNG'}
          addLabel={fr ? 'Ajouter une photo' : 'إضافة صورة'}
          changeLabel={fr ? 'Changer' : 'تغيير'}
          removeLabel={fr ? 'Retirer' : 'إزالة'}
        />

        <Section padded title={fr ? 'Identité & contact' : 'الهوية والاتصال'} icon={User}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={fr ? 'Nom' : 'اسم العائلة'} required>
              <Input name="lastName" value={formData.lastName || ''} onChange={handleChange} placeholder="Boudjellal" autoFocus />
            </Field>
            <Field label={fr ? 'Prénom' : 'الاسم'} required>
              <Input name="firstName" value={formData.firstName || ''} onChange={handleChange} placeholder="Ahmed" />
            </Field>
            <Field label={fr ? 'Téléphone' : 'الهاتف'} required>
              <Input type="tel" dir="ltr" name="phone" value={formData.phone || ''} onChange={handleChange} placeholder="0555 12 34 56" />
            </Field>
            <Field label={fr ? 'E-mail' : 'البريد الإلكتروني'} hint={fr ? 'Facultatif' : 'اختياري'}>
              <Input type="email" dir="ltr" name="email" value={formData.email || ''} onChange={handleChange} placeholder="client@email.com" />
            </Field>
            <Field label={fr ? 'Date de naissance' : 'تاريخ الميلاد'}>
              <Input type="date" name="dateOfBirth" value={formData.dateOfBirth || ''} onChange={handleChange} />
            </Field>
            <Field label={fr ? 'Lieu de naissance' : 'مكان الميلاد'}>
              <Input name="placeOfBirth" value={formData.placeOfBirth || ''} onChange={handleChange} placeholder={fr ? 'Alger' : 'الجزائر'} />
            </Field>
          </div>
        </Section>

        <Section padded title={fr ? 'Permis de conduire' : 'رخصة السياقة'} icon={CarFront}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={fr ? 'Numéro de permis' : 'رقم الرخصة'} required className="sm:col-span-2">
              <Input name="licenseNumber" dir="ltr" value={formData.licenseNumber || ''} onChange={handleChange} placeholder="DZA12345678" />
            </Field>
            <Field label={fr ? 'Délivré le' : 'تاريخ الاستخراج'}>
              <Input type="date" name="licenseDeliveryDate" value={formData.licenseDeliveryDate || ''} onChange={handleChange} />
            </Field>
            <Field label={fr ? 'Expire le' : 'تاريخ الانتهاء'}>
              <Input type="date" name="licenseExpirationDate" value={formData.licenseExpirationDate || ''} onChange={handleChange} />
            </Field>
            <Field label={fr ? 'Lieu de délivrance' : 'مكان الاستخراج'} className="sm:col-span-2">
              <Input name="licenseDeliveryPlace" value={formData.licenseDeliveryPlace || ''} onChange={handleChange} placeholder={fr ? 'Daïra de…' : 'دائرة…'} />
            </Field>
          </div>
        </Section>

        <Section padded title={fr ? "Pièce d'identité" : 'وثيقة الهوية'} icon={IdCard}>
          <ChoiceGroup
            cols={4}
            ariaLabel={fr ? 'Type de pièce' : 'نوع الوثيقة'}
            value={(formData.documentType as any) || 'none'}
            onChange={(v) => setFormData(prev => ({ ...prev, documentType: v as any }))}
            options={[
              { value: 'none', label: fr ? 'Aucune' : 'لا يوجد', icon: Ban },
              { value: 'id_card', label: fr ? "Carte d'identité" : 'بطاقة هوية', icon: Contact },
              { value: 'passport', label: fr ? 'Passeport' : 'جواز السفر', icon: BookUser },
              { value: 'autre', label: fr ? 'Autre' : 'أخرى', icon: FileQuestion },
            ] as any}
          />
          {hasDoc && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
              <Field label={fr ? 'Numéro' : 'الرقم'} className="sm:col-span-2">
                <Input name="documentNumber" dir="ltr" value={formData.documentNumber || ''} onChange={handleChange} placeholder={fr ? 'Numéro de la pièce' : 'رقم الوثيقة'} />
              </Field>
              <Field label={fr ? 'Délivrée le' : 'تاريخ الاستخراج'}>
                <Input type="date" name="documentDeliveryDate" value={formData.documentDeliveryDate || ''} onChange={handleChange} />
              </Field>
              <Field label={fr ? 'Expire le' : 'تاريخ الانتهاء'}>
                <Input type="date" name="documentExpirationDate" value={formData.documentExpirationDate || ''} onChange={handleChange} />
              </Field>
              <Field label={fr ? 'Lieu de délivrance' : 'مكان الاستخراج'} className="sm:col-span-2">
                <Input name="documentDeliveryAddress" value={formData.documentDeliveryAddress || ''} onChange={handleChange} placeholder={fr ? 'Commune, daïra…' : 'البلدية، الدائرة…'} />
              </Field>
            </div>
          )}
        </Section>

        <Section padded title={fr ? 'Adresse' : 'العنوان'} icon={MapPin}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={fr ? 'Wilaya' : 'الولاية'}>
              <Select name="wilaya" value={formData.wilaya || '16 - Alger'} onChange={handleChange}>
                {wilayaOptions(formData.wilaya).map(w => <option key={w} value={w}>{w}</option>)}
              </Select>
            </Field>
            <Field label={fr ? 'Adresse complète' : 'العنوان الكامل'}>
              <Input name="completeAddress" value={formData.completeAddress || ''} onChange={handleChange} placeholder={fr ? 'Rue, cité, commune' : 'الشارع، الحي، البلدية'} />
            </Field>
          </div>
        </Section>

        <Section padded
          title={fr ? 'Documents scannés' : 'المستندات الممسوحة'}
          icon={FileImage}
          actions={
            <label className={`ds-btn ds-btn-outline h-8 px-3 text-[11px] gap-1.5 rounded-lg cursor-pointer ${uploading ? 'opacity-50 pointer-events-none' : ''}`}>
              {uploading ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
              {fr ? 'Ajouter' : 'إضافة'}
              <input type="file" accept="image/*,.pdf" className="hidden" disabled={uploading}
                onChange={e => { handleDocumentUpload(e); e.target.value = ''; }} />
            </label>
          }
        >
          {formData.scannedDocuments && formData.scannedDocuments.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {formData.scannedDocuments.map((doc, idx) => (
                <div key={idx} className="relative group rounded-xl overflow-hidden border border-saas-border bg-saas-bg">
                  <img src={doc} alt={`Document ${idx + 1}`} className="w-full h-24 object-cover" />
                  <button
                    type="button"
                    onClick={() => removeDocument(idx)}
                    aria-label={fr ? 'Retirer ce document' : 'إزالة الوثيقة'}
                    className="absolute top-1.5 end-1.5 w-7 h-7 rounded-lg bg-black/65 text-white flex items-center justify-center opacity-90 hover:bg-red-600 transition-colors"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-saas-text-muted">
              {fr ? 'Permis, pièce d’identité… (photo ou PDF). Facultatif.' : 'الرخصة، بطاقة الهوية… (صورة أو PDF). اختياري.'}
            </p>
          )}
        </Section>
      </form>
    </Modal>
  );
};
