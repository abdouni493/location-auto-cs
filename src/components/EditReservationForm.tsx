import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle, ArrowLeft, ArrowRight, CalendarDays, CarFront, CheckCircle2, Hourglass, Info, PenLine,
  RefreshCw, Save, User, X,
} from 'lucide-react';
import { Language, ProtectionAssurance, ReservationDetails, ReservationWizardData } from '../types';
import { DEFAULT_EUR_RATE, formatMoney } from '../utils/currency';
import { deliverySelectionToServices, isAgencyDeliveryService, selectionFromServices } from '../utils/agencyDelivery';
import { DELIVERY_DEFAULT_FEE_DZD } from '../utils/deliveryFee';
import { DatabaseService } from '../services/DatabaseService';
import { ReservationsService } from '../services/ReservationsService';
import {
  RESERVATION_STEPS, WizardHeader, WizardStepper, WizardNav, WizardSummary, WizardToast,
  wizardSummaryItems, validateWizardStep, rentalDays,
  Step1DatesLocations, Step2VehicleSelection, Step3DepartureInspection, Step4ClientSelection,
  Step5Options, Step6FinalPricing, deliveryPlaceServices,
} from './CreateReservationForm';
import { Badge, Button, Notice } from './ui';
import type { BadgeTone } from './ui';

interface EditReservationFormProps {
  lang: Language;
  reservation: ReservationDetails;
  onBack: () => void;
  onUpdate?: (updated: ReservationDetails) => void;
  agencies: any[];
  isLoadingAgencies: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const pad2 = (n: number) => String(n).padStart(2, '0');
const localISODate = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const localTime = (d = new Date()) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

const fmtDay = (value?: string) => {
  if (!value) return '—';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  return isNaN(d.getTime()) ? value : d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
};

const STATUS_META: Record<ReservationDetails['status'], { fr: string; ar: string; tone: BadgeTone }> = {
  pending: { fr: 'En attente', ar: 'قيد الانتظار', tone: 'warning' },
  accepted: { fr: 'Acceptée', ar: 'مقبولة', tone: 'info' },
  confirmed: { fr: 'Confirmée', ar: 'مؤكدة', tone: 'primary' },
  active: { fr: 'En cours', ar: 'جارية', tone: 'success' },
  completed: { fr: 'Terminée', ar: 'منتهية', tone: 'neutral' },
  cancelled: { fr: 'Annulée', ar: 'ملغاة', tone: 'danger' },
};

/** Montant déjà encaissé : la somme des paiements enregistrés fait foi. */
const paidSoFar = (reservation: ReservationDetails) => {
  const payments = reservation.payments || [];
  return payments.length > 0
    ? payments.reduce((sum, p: any) => sum + (Number(p.amount) || 0), 0)
    : Number(reservation.advancePayment) || 0;
};

/**
 * Ce qui compose le prix : dates, véhicule, agences, services et protection.
 * Tant que cette empreinte ne bouge pas, le total enregistré est conservé ;
 * dès qu'elle change, l'étape tarif repart du total recalculé.
 */
const pricingSignature = (fd: ReservationWizardData) => {
  const s1 = fd.step1 || ({} as ReservationWizardData['step1']);
  const services = (fd.step5?.additionalServices || [])
    .filter((sv: any) => !isAgencyDeliveryService(sv) && !(sv?.driver_id || sv?.driverId || sv?.isDriverLine))
    .map((sv: any) => `${(sv.service_name || sv.name || '').trim()}:${Number(sv.price) || 0}`)
    .sort();
  return JSON.stringify([
    s1.departureDate || '', s1.returnDate || '',
    s1.departureAgencyId || '', s1.returnAgencyId || '',
    fd.step2?.selectedCar?.id || '',
    services,
    fd.protectionAssurance?.id || '', Number(fd.protectionAssurance?.pricePerDay) || 0,
  ]);
};

/** État de l'assistant reconstruit depuis la réservation enregistrée. */
const buildFormData = (reservation: ReservationDetails): ReservationWizardData => {
  const r: any = reservation;
  const depAgencyId: string = reservation.step1?.departureAgency || '';
  const retAgencyId: string = reservation.step1?.returnAgency || depAgencyId;
  const euroRate = Number(reservation.euroRate) || DEFAULT_EUR_RATE;
  const cautionDzd = Number(reservation.cautionAmountDzd ?? reservation.deposit) || 0;
  const cautionCurrency: 'DZD' | 'EUR' = reservation.cautionCurrency === 'EUR' ? 'EUR' : 'DZD';

  // Forfait de protection : le prix/jour figé à la réservation fait foi (le
  // catalogue a pu changer depuis).
  let protection: ProtectionAssurance | undefined;
  if (reservation.protectionAssurance) {
    protection = {
      ...reservation.protectionAssurance,
      pricePerDay: reservation.protectionAssurancePrice ?? reservation.protectionAssurance.pricePerDay,
    };
  } else if (reservation.protectionAssuranceId) {
    protection = {
      id: reservation.protectionAssuranceId,
      name: reservation.protectionAssuranceName || '',
      pricePerDay: Number(reservation.protectionAssurancePrice) || 0,
      isActive: true,
      createdAt: '',
      items: [],
    };
  }

  return {
    id: reservation.id,
    clientId: reservation.clientId,
    client: reservation.client,
    carId: reservation.carId,
    car: reservation.car,
    status: reservation.status,
    step1: {
      departureDate: reservation.step1?.departureDate || '',
      departureTime: reservation.step1?.departureTime || '',
      returnDate: reservation.step1?.returnDate || '',
      returnTime: reservation.step1?.returnTime || '',
      departureAgencyId: depAgencyId,
      // Vide = retour à l'agence de départ (convention de l'étape 1).
      returnAgencyId: retAgencyId !== depAgencyId ? retAgencyId : '',
      departureLocation: reservation.step1?.departureAgencyName || '',
      returnLocation: reservation.step1?.returnAgencyName || '',
      differentReturnAgency: retAgencyId !== depAgencyId,
    },
    step2: { ...reservation.step2, selectedCar: reservation.car },
    step3: { departureInspection: (reservation.departureInspection as any) || null },
    step4: { selectedClient: reservation.client },
    step5: {
      // Les frais de livraison d'agence sont des lignes de services, mais ils
      // s'éditent à l'étape tarif (step6.agencyDelivery).
      additionalServices: (reservation.additionalServices || []).filter(sv => !isAgencyDeliveryService(sv)),
    },
    step6: {
      // Le total enregistré est repris tel quel ; l'étape tarif ne le traite en
      // « montant forcé » que s'il diffère de son propre calcul.
      totalPrice: Number(reservation.totalPrice) || 0,
      isManualTotal: true,
      manualTotal: Number(reservation.totalPrice) || 0,
      tvaApplied: !!reservation.tvaApplied,
      additionalFees: reservation.additionalFees || 0,
      deliveryFee: Number(reservation.deliveryFee) || 0,
      deliveryEnabled: (Number(reservation.deliveryFee) || 0) > 0,
      deliveryAmount: Number(reservation.deliveryFee) || DELIVERY_DEFAULT_FEE_DZD,
      // Lieu figé à la création (absent sur les anciennes réservations : l'étape
      // tarif reprend alors l'agence de départ).
      deliveryPlace: reservation.deliveryPlace,
      agencyDelivery: selectionFromServices(reservation.additionalServices),
      agencyDeliveryKey: `${depAgencyId}|${retAgencyId}`,
      paymentNotes: reservation.notes || '',
      advancePayment: paidSoFar(reservation),
      remainingPayment: Number(reservation.remainingPayment) || 0,
      // Une caution enregistrée à 0 signifie « pas de caution ».
      cautionEnabled: cautionDzd > 0,
      cautionCurrency,
      euroAmount: cautionCurrency === 'EUR' && cautionDzd > 0 ? Math.round((cautionDzd / euroRate) * 100) / 100 : '',
      euroRate,
      caution_amount_dzd: cautionDzd,
      cautionCarId: reservation.carId,
      assuranceEnabled: !!r.assuranceEnabled,
      assurancePercentage: r.assurancePercentage || '',
      paymentCurrency: reservation.paymentCurrency === 'EUR' ? 'EUR' : 'DZD',
    },
    protectionAssurance: protection,
    additionalServices: reservation.additionalServices,
    deposit: cautionDzd,
    totalDays: reservation.totalDays,
    totalPrice: reservation.totalPrice,
    discountAmount: reservation.discountAmount,
    discountType: reservation.discountType,
    advancePayment: reservation.advancePayment,
    remainingPayment: reservation.remainingPayment,
    departureInspection: reservation.departureInspection,
    returnInspection: reservation.returnInspection,
    payments: reservation.payments,
    excessMileage: reservation.excessMileage,
    missingFuel: reservation.missingFuel,
    additionalFees: reservation.additionalFees,
    tvaApplied: reservation.tvaApplied,
    notes: reservation.notes,
    createdAt: reservation.createdAt,
    activatedAt: reservation.activatedAt,
    completedAt: reservation.completedAt,
  };
};

export const EditReservationForm: React.FC<EditReservationFormProps> = ({
  lang, reservation, onBack, onUpdate, agencies, isLoadingAgencies,
}) => {
  const T = (fr: string, ar: string) => (lang === 'ar' ? ar : fr);

  // Commande du site acceptée : il ne reste que l'inspection, les options et le tarif.
  const isInspectionMode = reservation.status === 'accepted';
  const steps = useMemo(
    () => (isInspectionMode ? RESERVATION_STEPS.filter(s => [3, 5, 6].includes(s.id)) : RESERVATION_STEPS),
    [isInspectionMode],
  );
  const [currentStep, setCurrentStep] = useState(steps[0].id);
  const [formData, setFormData] = useState<ReservationWizardData>(() => buildFormData(reservation));
  const [stepError, setStepError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  /** Ancien total (DA) quand l'étape tarif a dû repartir du calcul. */
  const [recalculatedFrom, setRecalculatedFrom] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Inspection telle que chargée : on ne la réécrit que si l'étape 3 l'a modifiée.
  const initialInspection = useRef(formData.step3?.departureInspection ?? null);

  // Empreinte tarifaire pour laquelle le total de l'étape 6 est à jour.
  const signature = pricingSignature(formData);
  const [pricedSignature, setPricedSignature] = useState(signature);
  const pricingChanged = signature !== pricedSignature;
  // Sur l'étape tarif, tout changement (ex. durée) est vu en direct : il est acquis.
  useEffect(() => {
    if (currentStep === 6 && pricingChanged) setPricedSignature(signature);
  }, [currentStep, pricingChanged, signature]);

  const stepIndex = Math.max(0, steps.findIndex(s => s.id === currentStep));
  const stepDef = steps[stepIndex];
  const isLastStep = stepIndex === steps.length - 1;

  const validateStep = (step: number) => (isInspectionMode ? null : validateWizardStep(step, formData, lang));

  const scrollToTop = () => {
    requestAnimationFrame(() => rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const goToStep = (target: number) => {
    if (target === currentStep || !steps.some(s => s.id === target)) return;
    if (target > currentStep) {
      for (const s of steps.filter(st => st.id >= currentStep && st.id < target)) {
        const err = validateStep(s.id);
        if (err) {
          setStepError(err);
          if (s.id !== currentStep) setCurrentStep(s.id);
          scrollToTop();
          return;
        }
      }
    }
    if (target === 6 && pricingChanged) {
      // Dates, véhicule ou options modifiés : le total enregistré n'est plus le
      // bon. L'étape tarif repart du calcul et l'ancien montant est rappelé.
      const previous = Number(formData.step6?.totalPrice) || 0;
      if (formData.step6?.isManualTotal) setRecalculatedFrom(previous);
      setFormData(prev => ({ ...prev, step6: { ...prev.step6, isManualTotal: false, manualTotal: '' } }));
      setPricedSignature(signature);
    }
    setStepError(null);
    setCurrentStep(target);
    scrollToTop();
  };

  const stepPos = (id: number) => steps.findIndex(s => s.id === id);
  const handleNext = () => goToStep(steps[Math.min(steps.length - 1, stepIndex + 1)].id);
  const handlePrevious = () => goToStep(steps[Math.max(0, stepIndex - 1)].id);

  // Un message d'étape devient caduc dès que la saisie est corrigée.
  useEffect(() => {
    if (stepError && !validateStep(currentStep)) setStepError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData.step1, formData.step2?.selectedCar, formData.step4?.selectedClient]);

  const checklistTouched = (formData.step3?.departureInspection?.inspectionItems ?? []).some((i: any) => i?.checked);
  // Réservation pas encore confirmée : une check-list remplie la confirme (comme
  // le bouton « Inspection » du planificateur). Sinon le statut ne bouge pas.
  const nextStatus: ReservationDetails['status'] | undefined = (() => {
    if (reservation.status === 'accepted') return checklistTouched ? 'confirmed' : 'pending';
    if (reservation.status === 'pending' && checklistTouched) return 'confirmed';
    return undefined;
  })();

  const handleSave = async () => {
    if (submitting) return;
    setSubmitError(null);

    // Étapes obligatoires revérifiées : retour sur la première incomplète.
    for (const s of steps) {
      const err = validateStep(s.id);
      if (err) {
        setStepError(err);
        setCurrentStep(s.id);
        scrollToTop();
        return;
      }
    }
    // Le prix dépend de ce qui a changé : on le fait vérifier avant d'écrire.
    if (pricingChanged) {
      // L'encadré « Total recalculé » l'explique déjà quand un ancien total existait.
      const noticeWillShow = !!formData.step6?.isManualTotal;
      goToStep(6);
      if (!noticeWillShow) {
        setStepError(T(
          'Les dates, le véhicule ou les options ont changé : vérifiez le nouveau total, puis enregistrez.',
          'تغيرت التواريخ أو المركبة أو الخيارات: تحقق من المجموع الجديد ثم احفظ.',
        ));
      }
      return;
    }

    setSubmitting(true);
    try {
      const s1 = formData.step1;
      const s6: any = formData.step6 || {};
      const car = formData.step2?.selectedCar || reservation.car;
      const client = formData.step4?.selectedClient || reservation.client;
      const departureAgencyId = s1.departureAgencyId || reservation.step1?.departureAgency || '';
      const returnAgencyId = s1.returnAgencyId || departureAgencyId;
      const totalDays = Math.max(1, rentalDays(s1.departureDate, s1.returnDate));

      // Les montants DZD restent la référence ; l'encaissé vient des paiements.
      const totalPrice = Math.max(0, Math.round(Number(s6.totalPrice ?? reservation.totalPrice) || 0));
      const paid = paidSoFar(reservation);
      const remaining = Math.max(0, totalPrice - paid);
      const cautionOn = s6.cautionEnabled !== false;
      const cautionDzd = cautionOn ? Number(s6.caution_amount_dzd ?? formData.deposit ?? 0) || 0 : 0;
      const eur = s6.paymentCurrency === 'EUR';

      // Vérification de disponibilité au moment d'écrire (un autre agent a pu
      // réserver le véhicule entre-temps). La réservation modifiée est ignorée.
      const periodChanged = s1.departureDate !== reservation.step1?.departureDate
        || s1.returnDate !== reservation.step1?.returnDate
        || car?.id !== reservation.carId;
      const blocksPlanning = ['pending', 'accepted', 'confirmed', 'active'].includes(nextStatus || reservation.status);
      if (periodChanged && blocksPlanning && car?.id) {
        const free = await DatabaseService.getAvailableCars(s1.departureDate, s1.returnDate, reservation.id);
        if (!(free || []).some(c => c.id === car.id)) {
          throw new Error(T(
            'Ce véhicule est déjà réservé sur une partie de cette période. Changez les dates ou le véhicule.',
            'هذه المركبة محجوزة في جزء من هذه الفترة. غيّر التواريخ أو المركبة.',
          ));
        }
      }

      const updateData = {
        carId: car?.id || reservation.carId,
        clientId: client?.id || reservation.clientId,
        departureDate: s1.departureDate,
        returnDate: s1.returnDate,
        departureTime: s1.departureTime || '',
        returnTime: s1.returnTime || '',
        departureAgencyId,
        returnAgencyId,
        totalDays,
        totalPrice,
        advancePayment: paid,
        remainingPayment: remaining,
        notes: s6.paymentNotes ?? reservation.notes ?? '',
        tvaApplied: !!s6.tvaApplied,
        // Payeur : getFeePayer(lieu figé ci-dessous, durée) — rien à stocker.
        deliveryFee: Number(s6.deliveryFee) || 0,
        deposit: cautionDzd,
        cautionAmountDzd: cautionDzd,
        cautionCurrency: cautionOn ? (s6.cautionCurrency === 'EUR' ? 'EUR' : 'DZD') as 'DZD' | 'EUR' : 'DZD' as const,
        euroRate: Number(s6.euroRate) || Number(reservation.euroRate) || DEFAULT_EUR_RATE,
        paymentCurrency: (eur ? 'EUR' : 'DZD') as 'DZD' | 'EUR',
        totalPriceEur: eur ? (s6.totalPriceEur ?? null) : null,
        advancePaymentEur: eur ? (s6.advancePaymentEur ?? null) : null,
        remainingPaymentEur: eur ? (s6.remainingPaymentEur ?? null) : null,
        assuranceEnabled: !!s6.assuranceEnabled,
        assurancePercentage: s6.assuranceEnabled && s6.assurancePercentage !== '' ? Number(s6.assurancePercentage) || 0 : 0,
        protectionAssuranceId: formData.protectionAssurance?.id || null,
        protectionAssuranceName: formData.protectionAssurance?.name || null,
        protectionAssurancePrice: formData.protectionAssurance ? Number(formData.protectionAssurance.pricePerDay) || 0 : null,
        ...(nextStatus ? { status: nextStatus } : {}),
      };

      await ReservationsService.updateReservation(reservation.id, updateData);

      // Services choisis + frais de livraison d'agence (lignes `livraison`).
      await ReservationsService.updateReservationServices(reservation.id, [
        ...(formData.step5?.additionalServices || []).filter(sv => !isAgencyDeliveryService(sv)),
        ...deliverySelectionToServices(s6.agencyDelivery),
        ...deliveryPlaceServices(s6),
      ]);

      // Inspection de départ — seulement si l'étape 3 l'a touchée.
      const inspection: any = formData.step3?.departureInspection;
      let inspectionWarning: string | null = null;
      if (inspection && inspection !== initialInspection.current) {
        try {
          const record = {
            mileage: Number(inspection.mileage) || 0,
            fuel_level: inspection.fuelLevel || 'full',
            agency_id: inspection.agencyId || departureAgencyId || null,
            exterior_front_photo: inspection.exteriorFrontPhoto !== undefined ? inspection.exteriorFrontPhoto || null : inspection.exteriorPhotos?.[0] || null,
            exterior_rear_photo: inspection.exteriorRearPhoto !== undefined ? inspection.exteriorRearPhoto || null : inspection.exteriorPhotos?.[1] || null,
            interior_photo: inspection.interiorPhotos?.[0] || null,
            other_photos: inspection.otherPhotos || inspection.other_photos || [],
            client_signature: inspection.signature || inspection.client_signature || null,
            notes: inspection.notes || null,
            date: inspection.date || localISODate(),
            time: inspection.time || localTime(),
          };
          let inspectionId: string;
          if (inspection.id && UUID_RE.test(String(inspection.id))) {
            await DatabaseService.updateVehicleInspection(inspection.id, record);
            inspectionId = inspection.id;
          } else {
            const created = await DatabaseService.createVehicleInspection({
              reservation_id: reservation.id,
              type: 'departure',
              ...record,
            });
            inspectionId = created.id;
          }
          const responses = (inspection.inspectionItems || [])
            .filter((it: any) => UUID_RE.test(String(it.id)))
            .map((it: any) => ({
              inspection_id: inspectionId,
              checklist_item_id: it.id,
              status: !!it.checked,
              note: it.note || null,
            }));
          if (responses.length > 0) await DatabaseService.upsertInspectionResponses(responses);

          // Le compteur ne recule jamais : modifier une ancienne inspection ne
          // doit pas ramener le véhicule à un kilométrage dépassé.
          const carMileage = Number(car?.mileage) || 0;
          if (car?.id && record.mileage > carMileage) {
            await DatabaseService.updateCar(car.id, { mileage: record.mileage });
          }
        } catch (err: any) {
          console.error('Error saving departure inspection:', err);
          inspectionWarning = T(
            `Réservation enregistrée, mais l'inspection de départ n'a pas pu l'être (${err?.message || err}).`,
            `تم حفظ الحجز، لكن تعذر حفظ فحص المغادرة (${err?.message || err}).`,
          );
        }
      }

      if (onUpdate) {
        onUpdate({
          ...reservation,
          ...updateData,
          car,
          client,
          deposit: cautionDzd,
          status: nextStatus || reservation.status,
        } as unknown as ReservationDetails);
      }

      if (inspectionWarning) setSubmitError(inspectionWarning);
      setSuccessMessage(
        nextStatus === 'confirmed'
          ? T('Modifications enregistrées — réservation confirmée', 'تم حفظ التعديلات — تم تأكيد الحجز')
          : T('Modifications enregistrées', 'تم حفظ التعديلات'),
      );
      setTimeout(onBack, inspectionWarning ? 3500 : 1200);
    } catch (err: any) {
      console.error('Error updating reservation:', err);
      setSubmitError(`${T('Enregistrement impossible', 'تعذر الحفظ')} : ${err?.message || err}`);
      setSubmitting(false);
    }
  };

  /* ── Rendu ──────────────────────────────────────────────────────────────── */

  const status = STATUS_META[reservation.status] || STATUS_META.pending;
  const client = formData.step4?.selectedClient || reservation.client;
  const car = formData.step2?.selectedCar || reservation.car;
  const s1 = formData.step1;
  const shortId = String(reservation.id || '').slice(0, 8).toUpperCase();
  const checked = (formData.step3?.departureInspection?.inspectionItems || []).filter((i: any) => i?.checked).length;
  const totalChecks = (formData.step3?.departureInspection?.inspectionItems || []).length;

  return (
    <div ref={rootRef} className="space-y-5 scroll-mt-24">
      <WizardToast message={successMessage} />

      <WizardHeader
        lang={lang}
        icon={PenLine}
        title={T('Modifier la réservation', 'تعديل الحجز')}
        subtitle={`${T('Étape', 'الخطوة')} ${stepIndex + 1}/${steps.length} · ${T(stepDef.fr, stepDef.ar)}`}
        onBack={onBack}
        badges={(
          <>
            <Badge tone={status.tone}>{T(status.fr, status.ar)}</Badge>
            <Badge tone="neutral">#{shortId}</Badge>
            {isInspectionMode && client && <Badge tone="neutral" icon={User}>{client.firstName} {client.lastName}</Badge>}
            {isInspectionMode && car && <Badge tone="neutral" icon={CarFront}>{car.brand} {car.model}</Badge>}
            {isInspectionMode && s1.departureDate && (
              <Badge tone="neutral" icon={CalendarDays}>{fmtDay(s1.departureDate)} → {fmtDay(s1.returnDate)}</Badge>
            )}
          </>
        )}
      />

      <WizardStepper lang={lang} steps={steps} current={currentStep} onSelect={goToStep} />

      {!isInspectionMode && (
        <WizardSummary items={wizardSummaryItems(formData, agencies, lang, 'edit')} current={currentStep} onSelect={goToStep} />
      )}

      <AnimatePresence>
        {stepError && <Notice tone="warning" icon={AlertTriangle}>{stepError}</Notice>}
      </AnimatePresence>

      <AnimatePresence>
        {currentStep === 6 && recalculatedFrom !== null && (
          <Notice tone="info" icon={RefreshCw}>
            <span className="font-bold">{T('Total recalculé : vérifiez-le avant d’enregistrer', 'تمت إعادة حساب المجموع: تحقق منه قبل الحفظ')}</span>
            <span className="block mt-0.5 opacity-90">
              {T(
                `Les dates, le véhicule ou les options ont changé. Ancien total : ${formatMoney(recalculatedFrom, 'DZD')} — saisissez-le dans « Total de la location » pour le conserver.`,
                `تغيرت التواريخ أو المركبة أو الخيارات. المجموع السابق: ${formatMoney(recalculatedFrom, 'DZD')} — أدخله في «مجموع الكراء» للإبقاء عليه.`,
              )}
            </span>
          </Notice>
        )}
      </AnimatePresence>

      {/* Contenu de l'étape */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentStep}
          initial={{ opacity: 0, x: lang === 'ar' ? -16 : 16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: lang === 'ar' ? 16 : -16 }}
          transition={{ duration: 0.22 }}
        >
          {currentStep === 1 && <Step1DatesLocations lang={lang} formData={formData} setFormData={setFormData} agencies={agencies} isLoadingAgencies={isLoadingAgencies} />}
          {currentStep === 2 && <Step2VehicleSelection lang={lang} formData={formData} setFormData={setFormData} />}
          {currentStep === 3 && <Step3DepartureInspection lang={lang} formData={formData} setFormData={setFormData} agencies={agencies} />}
          {currentStep === 4 && <Step4ClientSelection lang={lang} formData={formData} setFormData={setFormData} />}
          {currentStep === 5 && <Step5Options lang={lang} formData={formData} setFormData={setFormData} />}
          {currentStep === 6 && <Step6FinalPricing lang={lang} formData={formData} setFormData={setFormData} agencies={agencies} />}
        </motion.div>
      </AnimatePresence>

      {/* Statut résultant, annoncé avant l'enregistrement */}
      {isLastStep && nextStatus && (
        <Notice tone={nextStatus === 'confirmed' ? 'success' : 'warning'} icon={nextStatus === 'confirmed' ? CheckCircle2 : Hourglass}>
          <span className="font-bold">
            {nextStatus === 'confirmed'
              ? T('Statut à l’enregistrement : Confirmée', 'الحالة عند الحفظ: مؤكد')
              : T('Statut à l’enregistrement : En attente', 'الحالة عند الحفظ: قيد الانتظار')}
          </span>
          <span className="block mt-0.5 opacity-90">
            {nextStatus === 'confirmed'
              ? T("La check-list d'inspection de départ est remplie : la réservation sera confirmée.", 'تم ملء قائمة فحص المغادرة: سيتم تأكيد الحجز.')
              : T("Aucun point de la check-list n'est coché : la réservation restera en attente jusqu'à l'inspection.", 'لم يتم تحديد أي عنصر من قائمة الفحص: سيبقى الحجز قيد الانتظار حتى الفحص.')}
          </span>
        </Notice>
      )}

      {pricingChanged && currentStep !== 6 && (
        <p className="flex items-center gap-1.5 text-[12px] text-saas-text-muted">
          <Info size={13} className="shrink-0" />
          {T(
            "Le tarif sera recalculé : vous le vérifierez à l'étape « Tarif & paiement » avant d'enregistrer.",
            'سيُعاد حساب السعر: ستتحقق منه في خطوة «السعر والدفع» قبل الحفظ.',
          )}
        </p>
      )}

      <AnimatePresence>
        {submitError && <Notice tone="error" icon={AlertTriangle}>{submitError}</Notice>}
      </AnimatePresence>

      <WizardNav
        left={
          stepIndex === 0 ? (
            <Button variant="secondary" icon={X} onClick={onBack} disabled={submitting}>
              <span className="hidden sm:inline">{T('Annuler', 'إلغاء')}</span>
            </Button>
          ) : (
            <Button variant="secondary" icon={ArrowLeft} onClick={handlePrevious} disabled={submitting} className="[&_svg]:rtl:rotate-180">
              <span className="hidden sm:inline">{T('Précédent', 'السابق')}</span>
            </Button>
          )
        }
        center={
          currentStep === 3 && totalChecks > 0
            ? `${checked}/${totalChecks} ${T('points contrôlés', 'نقاط مفحوصة')}`
            : `${T('Étape', 'الخطوة')} ${stepPos(currentStep) + 1}/${steps.length} · ${T(stepDef.fr, stepDef.ar)}`
        }
        right={
          <>
            {!isLastStep && (
              <Button variant="outline" icon={Save} onClick={handleSave} loading={submitting} title={T('Enregistrer sans parcourir les étapes suivantes', 'حفظ دون المرور بالخطوات التالية')}>
                <span className="hidden sm:inline">{T('Enregistrer', 'حفظ')}</span>
              </Button>
            )}
            {isLastStep ? (
              <Button variant="success" icon={CheckCircle2} onClick={handleSave} loading={submitting}>
                {T('Enregistrer les modifications', 'حفظ التعديلات')}
              </Button>
            ) : (
              <Button variant="primary" iconRight={ArrowRight} onClick={handleNext} disabled={submitting} className="[&_svg]:rtl:rotate-180">
                {T('Suivant', 'التالي')}
              </Button>
            )}
          </>
        }
      />
    </div>
  );
};
