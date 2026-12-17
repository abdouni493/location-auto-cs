import React, { useState, useRef, useEffect } from 'react';
import { Language, ReservationDetails, ReservationWizardData, Client, Car, VehicleInspection, ProtectionAssurance } from '../types';
import {
  getFeePayer, resolvePlaceKind, placeKindLabel, deliveryPlaceToService,
  DELIVERY_OWNER_THRESHOLD_DAYS, DELIVERY_DEFAULT_FEE_DZD, DeliveryPlace, PlaceKind, PLACE_KINDS,
} from '../utils/deliveryFee';
import {
  Currency, DEFAULT_EUR_RATE, carUnitPrices, formatMoney, fromDzd, toDzd,
  roundIn, safeRate, currencySymbol, impliedEurRate,
} from '../utils/currency';
import { computeRentalBasePrice } from '../utils/rentalPricing';
import {
  AgencyDeliverySelection,
  defaultDeliveryForAgencies,
  deliverySelectionTotal,
  deliverySelectionToServices,
  isAgencyDeliveryService,
} from '../utils/agencyDelivery';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft, ArrowRight, CalendarDays, CalendarPlus, Clock, MapPin, CarFront, User, UserPlus, Users,
  CheckCircle2, Check, Plus, X, Camera, Fuel, AlertTriangle, ClipboardCheck, ClipboardList, Sparkles,
  Calculator, ShieldCheck, ShieldOff, Wrench, Trash2, Gauge, Settings2, Phone, IdCard, Lock, KeyRound,
  Flag, Hourglass, PenLine, Wallet, Plane, Truck, Info, RotateCcw, StickyNote, Ban, Receipt, Package,
  ImagePlus, Building2, Palette, Loader2,
} from 'lucide-react';
import { AGENCIES } from '../constants';
import { DatabaseService } from '../services/DatabaseService';
import { ReservationsService } from '../services/ReservationsService';
import { uploadInspectionImage } from '../services/uploadInspectionImage';
import { ClientModal } from './ClientModal';
import { SignaturePad } from './SignaturePad';
import { supabase, SUPABASE_URL } from '../supabase';
import { agencyLabel } from '../utils/branding';
import { checklistGroup, inspectionCategory } from '../utils/inspectionCategory';
import { FuelPicker } from './ReservationDetailsView';
import {
  Button, Badge, Section, Field, Input, Select, Textarea, Notice, Switch, Reveal,
  SearchField, SegmentedTabs, EmptyState, LoadingState, Modal, ConfirmDialog, linkableControl,
  CarPicture,
} from './ui';

/* ══════════════════════════════════════════════════════════════════════════
   OUTILS PARTAGÉS PAR LES ÉTAPES
   ══════════════════════════════════════════════════════════════════════════ */

type Tr = (fr: string, ar: string) => string;
const useT = (lang: Language): Tr => (fr, ar) => (lang === 'ar' ? ar : fr);

const pad2 = (n: number) => String(n).padStart(2, '0');
/** Date locale AAAA-MM-JJ (toISOString renvoyait la veille après minuit en Algérie). */
const localISODate = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** Heure locale HH:MM:SS. */
const localTime = (d = new Date()) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Jours facturés entre deux dates AAAA-MM-JJ. Une location rendue le jour
 * même compte pour 1 jour (l'ancien calcul donnait 0 jour, donc un tarif nul).
 * 0 quand une date manque ou que le retour précède le départ.
 */
export const rentalDays = (departure?: string, ret?: string): number => {
  if (!departure || !ret) return 0;
  const diff = Math.ceil((new Date(ret).getTime() - new Date(departure).getTime()) / 86_400_000);
  if (!Number.isFinite(diff) || diff < 0) return 0;
  return Math.max(1, diff);
};

const fmtDay = (value?: string) => {
  if (!value) return '—';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  return isNaN(d.getTime())
    ? value
    : d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
};
const fmtHour = (value?: string) => (value ? value.slice(0, 5) : '');

const agencyById = (agencies: any[], id?: string) => (id ? (agencies || []).find(a => a.id === id) : undefined);

/** Libellé d'une agence servant de lieu de livraison (nom + adresse, pour la reconnaissance). */
const agencyPlaceLabel = (agency: any): string =>
  agency ? [agency.name, agency.address].filter(Boolean).join(' — ') : '';

/**
 * Lieu de livraison de l'assistant : la saisie manuelle si elle existe, sinon
 * l'agence de départ (avec l'éventuel forçage de nature).
 */
export const wizardDeliveryPlace = (formData: ReservationWizardData, agencies: any[]): DeliveryPlace => {
  const saved = formData.step6?.deliveryPlace;
  if (saved?.source === 'manual') return saved;
  const dep = agencyById(agencies, formData.step1?.departureAgencyId);
  return {
    label: dep ? agencyPlaceLabel(dep) : (saved?.label || formData.step1?.departureLocation || ''),
    kind: saved?.kind,
    source: 'agency',
  };
};

/**
 * Ligne `reservation_services` (0 DA) qui fige le lieu de livraison, à écrire
 * dès qu'une livraison est facturée ou offerte (création ET modification).
 */
export const deliveryPlaceServices = (s6: any) => {
  const hasDelivery = (Number(s6?.deliveryFee) || 0) > 0 || deliverySelectionTotal(s6?.agencyDelivery) > 0;
  const row = hasDelivery ? deliveryPlaceToService(s6?.deliveryPlace) : null;
  return row ? [row] : [];
};

/** Titre d'étape : pictogramme, intitulé et une phrase qui dit quoi faire. */
const StepHeader: React.FC<{
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ icon: Icon, title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
    <div className="flex items-center gap-3 min-w-0">
      <span className="ds-section-icon !h-10 !w-10 !rounded-xl shrink-0"><Icon size={19} /></span>
      <div className="min-w-0">
        <h3 className="font-display text-lg sm:text-xl font-bold leading-tight text-saas-text-main">{title}</h3>
        {subtitle && <p className="text-[13px] text-saas-text-muted mt-0.5">{subtitle}</p>}
      </div>
    </div>
    {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

/* ══════════════════════════════════════════════════════════════════════════
   ÉLÉMENTS DE L'ASSISTANT (réutilisés par le formulaire de modification)
   ══════════════════════════════════════════════════════════════════════════ */

export interface WizardStepDef {
  id: number;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  fr: string;
  ar: string;
}

export const RESERVATION_STEPS: WizardStepDef[] = [
  { id: 1, icon: CalendarDays, fr: 'Dates & agences', ar: 'التواريخ والوكالات' },
  { id: 2, icon: CarFront, fr: 'Véhicule', ar: 'المركبة' },
  { id: 3, icon: ClipboardCheck, fr: 'Inspection', ar: 'الفحص' },
  { id: 4, icon: User, fr: 'Client', ar: 'العميل' },
  { id: 5, icon: Sparkles, fr: 'Options', ar: 'الخيارات' },
  { id: 6, icon: Calculator, fr: 'Tarif & paiement', ar: 'السعر والدفع' },
];

/** En-tête de page de l'assistant. */
export const WizardHeader: React.FC<{
  lang: Language;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  subtitle: string;
  onBack: () => void;
  badges?: React.ReactNode;
}> = ({ lang, icon: Icon, title, subtitle, onBack, badges }) => (
  <motion.header
    initial={{ opacity: 0, y: -12 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.34 }}
    className="ds-pagehead"
  >
    <span aria-hidden className="ds-pagehead-glow" />
    <div className="relative flex items-start gap-4 min-w-0">
      <span className="ds-pagehead-icon shrink-0"><Icon size={24} /></span>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onBack}
          className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-saas-text-muted hover:text-saas-primary-via transition-colors"
        >
          <ArrowLeft size={13} className="rtl:rotate-180" /> {lang === 'ar' ? 'العودة' : 'Retour'}
        </button>
        <h1 className="ds-pagehead-title">{title}</h1>
        <p className="ds-pagehead-sub">{subtitle}</p>
        {badges && <div className="flex flex-wrap items-center gap-2 mt-3">{badges}</div>}
      </div>
    </div>
  </motion.header>
);

/**
 * Barre d'étapes. Une étape déjà franchie se rouvre d'un clic ; une étape à
 * venir passe d'abord par la validation des précédentes (cf. `onSelect`).
 */
export const WizardStepper: React.FC<{
  lang: Language;
  steps: WizardStepDef[];
  current: number;
  onSelect?: (id: number) => void;
}> = ({ lang, steps, current, onSelect }) => {
  const T = useT(lang);
  const currentIndex = Math.max(0, steps.findIndex(s => s.id === current));
  const currentStep = steps[currentIndex];
  return (
    <nav aria-label={T('Étapes', 'الخطوات')} className="ds-card p-2.5 sm:p-3">
      <ol className="flex items-center gap-1 sm:gap-2">
        {steps.map((s, i) => {
          const state = i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'todo';
          return (
            <li key={s.id} className="flex flex-1 items-center gap-1 sm:gap-2 min-w-0 last:flex-none lg:last:flex-1">
              <button
                type="button"
                onClick={() => onSelect?.(s.id)}
                disabled={!onSelect}
                aria-current={state === 'current' ? 'step' : undefined}
                title={T(s.fr, s.ar)}
                className={`flex items-center gap-2.5 min-w-0 rounded-xl p-1 sm:p-1.5 transition-colors ${
                  onSelect ? 'hover:bg-saas-bg' : 'cursor-default'
                }`}
              >
                <motion.span
                  layout
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                    state === 'done'
                      ? 'border-saas-success-start/40 bg-saas-success-start/15 text-saas-success-start'
                      : state === 'current'
                        ? 'border-transparent bg-linear-to-br from-saas-primary-start to-saas-primary-end text-white shadow-lg'
                        : 'border-saas-border bg-saas-bg text-saas-text-muted'
                  }`}
                >
                  {state === 'done' ? <Check size={16} strokeWidth={3} /> : <s.icon size={17} />}
                </motion.span>
                <span className="hidden xl:block min-w-0 text-start">
                  <span className="block text-[10px] font-bold uppercase tracking-widest text-saas-text-muted">
                    {T('Étape', 'الخطوة')} {i + 1}
                  </span>
                  <span className={`block truncate text-[13px] font-bold ${state === 'todo' ? 'text-saas-text-muted' : 'text-saas-text-main'}`}>
                    {T(s.fr, s.ar)}
                  </span>
                </span>
              </button>
              {i < steps.length - 1 && (
                <span className="relative h-0.5 flex-1 min-w-2 overflow-hidden rounded-full bg-saas-border">
                  <motion.span
                    initial={false}
                    animate={{ scaleX: i < currentIndex ? 1 : 0 }}
                    transition={{ duration: 0.35 }}
                    style={{ transformOrigin: lang === 'ar' ? 'right' : 'left' }}
                    className="absolute inset-0 bg-saas-success-start/60"
                  />
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {currentStep && (
        <p className="xl:hidden mt-2 text-center text-[12px] font-bold text-saas-text-main">
          <span className="text-saas-text-muted">{T('Étape', 'الخطوة')} {currentIndex + 1}/{steps.length} · </span>
          {T(currentStep.fr, currentStep.ar)}
        </p>
      )}
    </nav>
  );
};

export interface WizardChip {
  step: number;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  label: string;
  value: string;
  ok: boolean;
}

/** Pastilles de synthèse : dates, véhicule, client, total. */
export const wizardChips = (formData: ReservationWizardData, lang: Language): WizardChip[] => {
  const T: Tr = (fr, ar) => (lang === 'ar' ? ar : fr);
  const s1 = formData.step1 || ({} as ReservationWizardData['step1']);
  const days = rentalDays(s1.departureDate, s1.returnDate);
  const car = formData.step2?.selectedCar;
  const client = formData.step4?.selectedClient;
  const total = Number(formData.step6?.totalPrice) || 0;
  const cur: Currency = formData.step6?.paymentCurrency === 'EUR' ? 'EUR' : 'DZD';
  const totalShown = cur === 'EUR' && formData.step6?.totalPriceEur != null
    ? formatMoney(Number(formData.step6.totalPriceEur), 'EUR')
    : formatMoney(total, 'DZD');
  return [
    {
      step: 1, icon: CalendarDays, label: T('Dates', 'التواريخ'), ok: days > 0,
      value: days > 0 ? `${fmtDay(s1.departureDate)} → ${fmtDay(s1.returnDate)} · ${days} ${T('j', 'ي')}` : T('À définir', 'غير محدد'),
    },
    { step: 2, icon: CarFront, label: T('Véhicule', 'المركبة'), ok: !!car, value: car ? `${car.brand} ${car.model}` : T('À choisir', 'غير محدد') },
    { step: 4, icon: User, label: T('Client', 'العميل'), ok: !!client, value: client ? `${client.firstName} ${client.lastName}` : T('À choisir', 'غير محدد') },
    { step: 6, icon: Wallet, label: T('Total', 'المجموع'), ok: total > 0, value: total > 0 ? totalShown : '—' },
  ];
};

/** En-tête de progression : titre de l'étape, pourcentage, pastilles cliquables. */
export const WizardProgressHeader: React.FC<{
  lang: Language;
  steps: WizardStepDef[];
  current: number;
  chips: WizardChip[];
  onSelect: (step: number) => void;
}> = ({ lang, steps, current, chips, onSelect }) => {
  const T = useT(lang);
  const index = Math.max(0, steps.findIndex(s => s.id === current));
  const step = steps[index];
  const percent = Math.round(((index + 1) / steps.length) * 100);
  const StepIcon = step?.icon || CalendarDays;
  return (
    <section className="ds-card p-4 sm:p-5 space-y-4">
      <div className="flex items-center gap-3 min-w-0">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-saas-primary-start to-saas-primary-end text-white shadow-lg">
          <StepIcon size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-saas-text-muted">
            {T('Étape', 'الخطوة')} {index + 1}/{steps.length}
          </p>
          <h2 className="truncate font-display text-lg sm:text-xl font-bold leading-tight text-saas-text-main">
            {step ? T(step.fr, step.ar) : ''}
          </h2>
        </div>
        <span className="shrink-0 font-display text-2xl font-bold text-saas-primary-via ds-num">{percent}%</span>
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-saas-bg"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <motion.div
          initial={false}
          animate={{ width: `${percent}%` }}
          transition={{ duration: 0.35 }}
          className="h-full rounded-full bg-linear-to-r from-saas-primary-start to-saas-primary-end"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {chips.map(chip => (
          <button
            key={chip.label}
            type="button"
            onClick={() => onSelect(chip.step)}
            className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors ${
              chip.ok
                ? 'border-saas-primary-via/30 bg-saas-primary-via/10 text-saas-text-main hover:bg-saas-primary-via/15'
                : 'border-dashed border-saas-border bg-saas-bg text-saas-text-muted hover:text-saas-text-main'
            }`}
          >
            <chip.icon size={13} className={chip.ok ? 'text-saas-primary-via' : ''} />
            <span className="text-saas-text-muted">{chip.label} :</span>
            <span className="truncate ds-num">{chip.value}</span>
          </button>
        ))}
      </div>
    </section>
  );
};

/** Barre de navigation collée en bas de l'écran : on n'a jamais à défiler pour avancer. */
export const WizardNav: React.FC<{
  left?: React.ReactNode;
  center?: React.ReactNode;
  right?: React.ReactNode;
}> = ({ left, center, right }) => (
  <div className="sticky bottom-3 z-30">
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-saas-border bg-saas-surface/95 p-2.5 sm:p-3 shadow-2xl backdrop-blur">
      <div className="flex items-center gap-2 min-w-0">{left}</div>
      {center && <div className="hidden md:block min-w-0 truncate text-center text-[12px] font-semibold text-saas-text-muted">{center}</div>}
      <div className="flex items-center gap-2 min-w-0">{right}</div>
    </div>
  </div>
);

/** Ce qui manque pour quitter une étape ; `null` quand elle est complète. */
export const validateWizardStep = (step: number, formData: ReservationWizardData, lang: Language): string | null => {
  const T: Tr = (fr, ar) => (lang === 'ar' ? ar : fr);
  const s1 = formData.step1 || ({} as ReservationWizardData['step1']);
  if (step === 1) {
    if (!s1.departureDate || !s1.returnDate) {
      return T('Renseignez la date de départ et la date de retour.', 'يرجى إدخال تاريخ المغادرة وتاريخ العودة.');
    }
    if (new Date(s1.returnDate) < new Date(s1.departureDate)) {
      return T('La date de retour doit être postérieure ou égale à la date de départ.', 'يجب أن يكون تاريخ العودة بعد تاريخ المغادرة أو مساويًا له.');
    }
    if (!s1.departureAgencyId) {
      return T("Choisissez l'agence de départ.", 'يرجى اختيار وكالة المغادرة.');
    }
  }
  if (step === 2 && !formData.step2?.selectedCar) {
    return T('Sélectionnez un véhicule disponible pour cette période.', 'يرجى اختيار مركبة متاحة لهذه الفترة.');
  }
  if (step === 4 && !formData.step4?.selectedClient) {
    return T('Sélectionnez un client ou créez-en un nouveau.', 'يرجى اختيار عميل أو إنشاء عميل جديد.');
  }
  return null;
};

export interface WizardSummaryItem {
  step: number;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  label: string;
  value: string;
  sub?: string;
  ok: boolean;
}

/** Tuiles du récapitulatif : ce qui est déjà choisi à chaque étape. */
export const wizardSummaryItems = (
  formData: ReservationWizardData,
  agencies: any[],
  lang: Language,
  mode: 'create' | 'edit' = 'create',
): WizardSummaryItem[] => {
  const T: Tr = (fr, ar) => (lang === 'ar' ? ar : fr);
  const s1 = formData.step1 || ({} as ReservationWizardData['step1']);
  const days = rentalDays(s1.departureDate, s1.returnDate);
  const car = formData.step2?.selectedCar;
  const client = formData.step4?.selectedClient;
  const departureAgencyName = agencyById(agencies, s1.departureAgencyId)?.name || s1.departureLocation;
  const items = formData.step3?.departureInspection?.inspectionItems || [];
  const checked = items.filter((i: any) => i?.checked).length;
  return [
    {
      step: 1, icon: CalendarDays, label: T('Période', 'الفترة'),
      value: days > 0 ? `${days} ${T(days > 1 ? 'jours' : 'jour', 'يوم')}` : T('À définir', 'غير محدد'),
      sub: s1.departureDate ? `${fmtDay(s1.departureDate)}${s1.returnDate ? ` → ${fmtDay(s1.returnDate)}` : ''}` : departureAgencyName,
      ok: !validateWizardStep(1, formData, lang),
    },
    {
      step: 2, icon: CarFront, label: T('Véhicule', 'المركبة'),
      value: car ? `${car.brand} ${car.model}` : T('À choisir', 'غير محدد'),
      sub: car?.registration, ok: !!car,
    },
    {
      step: 3, icon: ClipboardCheck, label: T('Inspection', 'الفحص'),
      value: checked > 0 ? `${checked}/${items.length} ${T('points', 'نقاط')}` : T('Non faite', 'لم يتم'),
      sub: mode === 'edit'
        ? (checked > 0 ? T('Check-list remplie', 'قائمة الفحص مملوءة') : T('Aucun point coché', 'لا عنصر محدد'))
        : (checked > 0 ? T('Sera confirmée', 'سيتم التأكيد') : T('Restera en attente', 'سيبقى قيد الانتظار')),
      ok: checked > 0,
    },
    {
      step: 4, icon: User, label: T('Client', 'العميل'),
      value: client ? `${client.firstName} ${client.lastName}` : T('À choisir', 'غير محدد'),
      sub: client?.phone, ok: !!client,
    },
  ];
};

/** Récapitulatif vivant : chaque tuile ramène à son étape. */
export const WizardSummary: React.FC<{
  items: WizardSummaryItem[];
  current: number;
  onSelect: (step: number) => void;
}> = ({ items, current, onSelect }) => (
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
    {items.map(item => (
      <button
        key={item.step}
        type="button"
        onClick={() => onSelect(item.step)}
        className={`ds-well p-3 text-start flex items-start gap-2.5 min-w-0 transition-shadow hover:ring-1 hover:ring-saas-primary-via/30 ${
          item.step === current ? 'ring-1 ring-saas-primary-via/60' : ''
        }`}
      >
        <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
          item.ok ? 'bg-saas-success-start/15 text-saas-success-start' : 'bg-saas-surface text-saas-text-muted'
        }`}>
          {item.ok ? <Check size={14} strokeWidth={3} /> : <item.icon size={14} />}
        </span>
        <span className="min-w-0">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{item.label}</span>
          <span className={`block truncate text-[13px] font-bold ${item.ok ? 'text-saas-text-main' : 'text-saas-text-muted'}`}>{item.value}</span>
          {item.sub && <span className="block truncate text-[11px] text-saas-text-muted">{item.sub}</span>}
        </span>
      </button>
    ))}
  </div>
);

/** Confirmation flottante affichée juste avant de rendre la main à la liste. */
export const WizardToast: React.FC<{ message: string | null }> = ({ message }) => (
  <AnimatePresence>
    {message && (
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -20 }}
        role="status"
        className="fixed top-5 inset-x-0 z-[100] flex justify-center px-4 pointer-events-none"
      >
        <div className="ds-notice ds-notice-success shadow-2xl !w-auto max-w-lg">
          <CheckCircle2 size={18} className="shrink-0" />
          <span className="font-bold">{message}</span>
        </div>
      </motion.div>
    )}
  </AnimatePresence>
);

/* ══════════════════════════════════════════════════════════════════════════
   ASSISTANT DE CRÉATION
   ══════════════════════════════════════════════════════════════════════════ */

interface CreateReservationFormProps {
  lang: Language;
  onBack: () => void;
  inspectionMode?: boolean;
  initialData?: Partial<ReservationDetails>;
  user?: any;
}

export const CreateReservationForm: React.FC<CreateReservationFormProps> = ({ lang, onBack, inspectionMode = false, initialData, user }) => {
  const T = useT(lang);
  const [currentStep, setCurrentStep] = useState(inspectionMode ? 3 : 1);
  const [agencies, setAgencies] = useState<any[]>([]);
  const [isLoadingAgencies, setIsLoadingAgencies] = useState(true);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Load agencies from database on component mount
  useEffect(() => {
    const loadAgencies = async () => {
      try {
        setIsLoadingAgencies(true);
        const data = await DatabaseService.getAgencies();
        setAgencies(data || []);
      } catch (err) {
        console.error('Error loading agencies:', err);
        // Fallback to constants if database fails
        setAgencies(AGENCIES);
      } finally {
        setIsLoadingAgencies(false);
      }
    };

    loadAgencies();
  }, []);

  const [formData, setFormData] = useState<ReservationWizardData>(() => ({
    step1: {
      departureDate: '',
      departureTime: '',
      returnDate: '',
      returnTime: '',
      departureAgencyId: '',
      returnAgencyId: '',
      departureLocation: '',
      returnLocation: ''
    },
    step2: { selectedCar: null },
    step3: { departureInspection: null },
    step4: { selectedClient: null },
    step5: { additionalServices: [] },
    step6: {
      basePrice: 0,
      additionalFees: 0,
      // Livraison désactivée par défaut, mais le montant par défaut (3 000 DA)
      // est conservé : l'activer propose directement ce montant.
      deliveryFee: 0,
      deliveryEnabled: false,
      deliveryAmount: DELIVERY_DEFAULT_FEE_DZD,
      totalPrice: 0,
      advancePayment: 0,
      remainingPayment: 0,
      deposit: 0
    },
    ...(initialData as unknown as Partial<ReservationWizardData> | undefined),
  }));

  // When in inspection mode with initialData, map additionalServices and other data to step5
  useEffect(() => {
    if (inspectionMode && initialData) {
      const seed = initialData as any;
      const updates: any = {};
      // Auto-select services
      if (seed.additionalServices?.length > 0 && !formData.step5?.additionalServices?.length) {
        updates.step5 = { additionalServices: seed.additionalServices };
      }
      // Auto-select locations from step1
      if (!formData.step1?.departureAgencyId && !formData.step1?.departureLocation) {
        const departureLocation = seed.step1?.departureLocation || seed.departureLocation || '';
        const departureAgencyId = seed.departure_agency_id || seed.departureAgencyId
          || seed.step1?.departureAgencyId || seed.step1?.departureAgency || '';
        const returnAgencyId = seed.return_agency_id || seed.returnAgencyId
          || seed.step1?.returnAgencyId || seed.step1?.returnAgency || departureAgencyId;

        updates.step1 = {
          ...(formData.step1 || {}),
          departureLocation,
          returnLocation: seed.step1?.returnLocation || seed.returnLocation || departureLocation,
          departureDate: seed.step1?.departureDate || seed.departureDate || formData.step1?.departureDate,
          returnDate: seed.step1?.returnDate || seed.returnDate || formData.step1?.returnDate,
          departureTime: seed.step1?.departureTime || seed.departureTime || '',
          returnTime: seed.step1?.returnTime || seed.returnTime || '',
          departureAgencyId,
          returnAgencyId,
          departureAgency: seed.step1?.departureAgency,
          returnAgency: seed.step1?.returnAgency
        };
      }
      // Auto-select car
      if (!formData.step2?.selectedCar && seed.car) {
        updates.step2 = { selectedCar: seed.car };
      }
      // Auto-select client
      if (!formData.step4?.selectedClient && seed.client) {
        updates.step4 = { selectedClient: seed.client };
      }
      if (Object.keys(updates).length > 0) {
        setFormData(prev => ({ ...prev, ...updates }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspectionMode, initialData]);

  /**
   * L'inspection de départ décide du statut de la réservation.
   *
   * La check-list est pré-remplie avec TOUS les points de contrôle décochés dès
   * que la liste maître est chargée : sa simple présence ne prouve donc rien.
   * Le seul signal fiable qu'une inspection a réellement eu lieu est qu'au moins
   * un point ait été coché — d'où `some(checked)` plutôt que `length > 0`.
   *
   *   check-list touchée  -> 'confirmed' (véhicule inspecté, prêt à être activé)
   *   check-list vierge   -> 'pending'   (réservation posée, inspection à faire)
   */
  const isDepartureChecklistTouched = (formData.step3?.departureInspection?.inspectionItems ?? [])
    .some((item: any) => item?.checked);
  const resolvedStatus: 'pending' | 'confirmed' = isDepartureChecklistTouched ? 'confirmed' : 'pending';

  const totalSteps = RESERVATION_STEPS.length;
  const stepDef = RESERVATION_STEPS.find(s => s.id === currentStep) || RESERVATION_STEPS[0];
  const nextStepDef = RESERVATION_STEPS.find(s => s.id === currentStep + 1);

  /** Ce qui manque pour quitter une étape ; `null` quand elle est complète. */
  const validateStep = (step: number): string | null => validateWizardStep(step, formData, lang);

  const scrollToTop = () => {
    requestAnimationFrame(() => rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const goToStep = (target: number) => {
    if (inspectionMode || target === currentStep) return;
    if (target > currentStep) {
      // Avancer exige que chaque étape intermédiaire soit complète : on
      // s'arrête sur la première qui ne l'est pas, avec son message.
      for (let s = currentStep; s < target; s++) {
        const err = validateStep(s);
        if (err) {
          setStepError(err);
          if (s !== currentStep) setCurrentStep(s);
          scrollToTop();
          return;
        }
      }
    }
    setStepError(null);
    setCurrentStep(target);
    scrollToTop();
  };

  /**
   * Le mode inspection n'est pas un assistant : c'est un écran unique.
   *
   * La réservation existe déjà (dates, véhicule, client, tarif ont été fixés à
   * la création) ; seule la check-list de départ reste à saisir. Rejouer les
   * étapes services/tarification n'apporterait rien et laisserait l'utilisateur
   * réécrire des montants déjà encaissés. `goToStep` verrouille la navigation.
   */
  const handleNext = () => goToStep(Math.min(totalSteps, currentStep + 1));
  const handlePrevious = () => goToStep(Math.max(1, currentStep - 1));

  // Un message d'étape devient caduc dès que l'utilisateur corrige la saisie.
  useEffect(() => {
    if (stepError && !validateStep(currentStep)) setStepError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData.step1, formData.step2?.selectedCar, formData.step4?.selectedClient]);

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitError(null);

    // Les étapes obligatoires sont revérifiées : on renvoie sur la première incomplète.
    if (!(inspectionMode && initialData)) {
      for (const s of [1, 2, 4]) {
        const err = validateStep(s);
        if (err) {
          setStepError(err);
          setCurrentStep(s);
          scrollToTop();
          return;
        }
      }
    }

    setSubmitting(true);
    let inspectionWarning: string | null = null;
    try {
      // Les agences sont résolues par ID — le libellé affiché n'est qu'un texte.
      const departureAgency = agencies.find(a => a.id === formData.step1?.departureAgencyId);
      const returnAgency = agencies.find(a => a.id === formData.step1?.returnAgencyId) || departureAgency;

      // Une location commencée et rendue le même jour compte pour 1 jour, jamais 0.
      const totalDays = Math.max(1, rentalDays(formData.step1?.departureDate, formData.step1?.returnDate));

      const step6: any = formData.step6 || {};
      const totalPrice = step6.totalPrice || 0;
      const advancePayment = step6.advancePayment || 0;
      const deliveryFee = step6.deliveryFee || 0;
      const remainingPayment = Math.max(0, totalPrice - advancePayment);
      // Caution désactivée ⇒ rien n'est demandé au client (0 plutôt que la caution du véhicule).
      const cautionOn = step6.cautionEnabled !== false;
      const cautionDzd = cautionOn
        ? Number(step6.caution_amount_dzd ?? formData.step2?.selectedCar?.deposit ?? 0) || 0
        : 0;

      let clientId = formData.step4?.selectedClient?.id || '';
      let carId = formData.step2?.selectedCar?.id || '';
      let departureAgencyId = departureAgency?.id || '';
      let returnAgencyId = returnAgency?.id || '';
      if (inspectionMode && initialData) {
        const seed = initialData as any;
        clientId = seed?.client?.id || '';
        carId = seed?.car?.id || '';
        departureAgencyId = seed?.departure_agency_id || seed?.departureAgencyId || seed?.step1?.departureAgency || '';
        returnAgencyId = seed?.return_agency_id || seed?.returnAgencyId || seed?.step1?.returnAgency || departureAgencyId;
        if (!clientId || !carId || !departureAgencyId) {
          throw new Error(T(
            'Données manquantes sur la réservation (client, véhicule ou agence).',
            'بيانات مفقودة في الحجز (العميل أو المركبة أو الوكالة).',
          ));
        }
      } else if (!clientId || !carId || !departureAgencyId || !returnAgencyId) {
        throw new Error(T(
          'Veuillez sélectionner un client, un véhicule et des agences valides.',
          'يرجى اختيار عميل ومركبة ووكالات صحيحة.',
        ));
      }

      let reservationId: string;
      if (inspectionMode && initialData) {
        // Écran d'inspection : la réservation est déjà tarifée. Comme les étapes
        // services/tarification ne sont plus affichées, `formData.step6` garde ses
        // valeurs par défaut (des zéros) — les persister remettrait à plat le prix,
        // l'avance et la devise de règlement. On n'écrit donc que le statut, qui
        // passe à 'confirmed' dès que la check-list de départ est remplie.
        reservationId = (initialData as any).id;
        await ReservationsService.updateReservation(reservationId, { status: resolvedStatus });
      } else {
        // Nom complet de l'employé connecté, affiché comme « créé par ».
        let workerFullName: string | null = null;
        if (user?.email) {
          try {
            const { data: workerData } = await supabase
              .from('workers')
              .select('full_name')
              .eq('email', user.email)
              .maybeSingle();
            workerFullName = workerData?.full_name || null;
          } catch (err) {
            console.warn('Could not resolve worker name:', err);
          }
        }

        const result = await ReservationsService.createReservation({
          clientId,
          carId,
          departureDate: formData.step1?.departureDate || '',
          departureTime: formData.step1?.departureTime || '',
          departureAgencyId,
          returnDate: formData.step1?.returnDate || '',
          returnTime: formData.step1?.returnTime || '',
          returnAgencyId,
          pricePerDay: formData.step2?.selectedCar?.priceDay || 0,
          priceWeek: formData.step2?.selectedCar?.priceWeek || 0,
          priceMonth: formData.step2?.selectedCar?.priceMonth || 0,
          totalDays,
          totalPrice,
          deposit: cautionDzd,
          advancePayment,
          remainingPayment,
          // 'confirmed' si la check-list d'inspection a été remplie, sinon 'pending'.
          status: resolvedStatus,
          // Les notes saisies à l'étape tarif (« Notes de paiement ») étaient perdues.
          notes: step6.notes || step6.paymentNotes || '',
          tvaApplied: !!step6.tvaApplied,
          cautionAmountDzd: cautionDzd,
          cautionCurrency: cautionOn ? (step6.cautionCurrency || 'DZD') : 'DZD',
          euroRate: step6.euroRate || DEFAULT_EUR_RATE,
          // Devise de règlement + montants dans cette devise (les colonnes DZD restent la référence).
          paymentCurrency: step6.paymentCurrency || 'DZD',
          totalPriceEur: step6.totalPriceEur ?? null,
          advancePaymentEur: step6.advancePaymentEur ?? null,
          remainingPaymentEur: step6.remainingPaymentEur ?? null,
          assuranceEnabled: step6.assuranceEnabled || false,
          assurancePercentage: step6.assuranceEnabled && step6.assurancePercentage !== ''
            ? Number(step6.assurancePercentage) || 0
            : 0,
          // Assurance de protection sélectionnée (snapshot nom + prix/jour)
          protectionAssuranceId: formData.protectionAssurance?.id || null,
          protectionAssuranceName: formData.protectionAssurance?.name || null,
          protectionAssurancePrice: formData.protectionAssurance?.pricePerDay ?? null,
          // Frais de livraison — payeur : getFeePayer(lieu figé ci-dessous, durée).
          deliveryFee,
          createdBy: undefined,
          createdByName: workerFullName || undefined,
        });
        reservationId = result.id;

        // L'avance doit exister comme paiement : sinon l'encaissé calculé par les
        // vues (calcPaid) diverge du champ `advance_payment` de la réservation.
        if (advancePayment > 0) {
          try {
            await ReservationsService.addPayment({
              reservationId,
              amount: advancePayment,
              paymentMethod: 'cash',
              date: localISODate(),
              note: T('Avance à la création', 'دفعة أولى عند الإنشاء'),
            });
          } catch (paymentError) {
            console.error('Error recording advance payment:', paymentError);
          }
        }

        // Services choisis + frais de livraison d'agence (lignes de catégorie
        // `livraison`, cf. utils/agencyDelivery). En mode inspection, `step5` n'est
        // qu'une recopie des services déjà rattachés : on ne les réécrit pas.
        const selectedServices = [
          ...(formData.step5?.additionalServices || []).filter(sv => !isAgencyDeliveryService(sv)),
          ...deliverySelectionToServices(formData.step6?.agencyDelivery),
          // Lieu de livraison figé (0 DA) : un renommage d'agence ne change rien.
          ...deliveryPlaceServices(formData.step6),
        ];
        if (selectedServices.length > 0) {
          await ReservationsService.updateReservationServices(reservationId, selectedServices);
        }
      }

      // Inspection de départ
      const inspection: any = formData.step3?.departureInspection;
      if (inspection) {
        try {
          const agencyId = inspection.agencyId || formData.step1?.departureAgencyId
            || formData.step1?.departureAgency || departureAgencyId || agencies[0]?.id || null;
          const record = {
            mileage: inspection.mileage || 0,
            fuel_level: inspection.fuelLevel || 'full',
            agency_id: agencyId,
            exterior_front_photo: inspection.exteriorFrontPhoto || inspection.exteriorPhotos?.[0] || null,
            exterior_rear_photo: inspection.exteriorRearPhoto || inspection.exteriorPhotos?.[1] || null,
            interior_photo: inspection.interiorPhotos?.[0] || null,
            other_photos: inspection.otherPhotos || inspection.other_photos || [],
            client_signature: inspection.signature || inspection.client_signature || null,
            notes: inspection.notes || null,
            date: inspection.date || localISODate(),
            time: inspection.time || localTime(),
          };

          const existingDeparture = (formData as any).departureInspection;
          let inspectionId: string;
          if (existingDeparture?.id && UUID_RE.test(existingDeparture.id)) {
            await DatabaseService.updateVehicleInspection(existingDeparture.id, record);
            inspectionId = existingDeparture.id;
          } else {
            const created = await DatabaseService.createVehicleInspection({
              reservation_id: reservationId,
              type: 'departure',
              ...record,
            });
            inspectionId = created.id;
          }

          // Réponses de la check-list (cochées ET décochées) — seuls les points
          // de la liste maître (UUID) existent en base.
          const responses = (inspection.inspectionItems || [])
            .filter((it: any) => UUID_RE.test(String(it.id)))
            .map((it: any) => ({
              inspection_id: inspectionId,
              checklist_item_id: it.id,
              status: !!it.checked,
              note: it.note || null,
            }));
          if (responses.length > 0) {
            await DatabaseService.upsertInspectionResponses(responses);
          }

          // Le compteur relevé au départ devient le kilométrage du véhicule — sans
          // jamais le faire reculer (une faute de frappe ou une inspection saisie
          // à l'avance ne doit pas effacer les kilomètres déjà enregistrés).
          const knownMileage = Number((formData.step2?.selectedCar || (formData as any).car)?.mileage) || 0;
          if (carId && Number(inspection.mileage) > knownMileage) {
            await DatabaseService.updateCar(carId, { mileage: Number(inspection.mileage) });
          }
        } catch (err: any) {
          console.error('Error saving inspection:', err);
          inspectionWarning = T(
            `L'inspection de départ n'a pas pu être enregistrée (${err?.message || err}). Refaites-la depuis le planificateur.`,
            `تعذر حفظ فحص المغادرة (${err?.message || err}). أعد الفحص من المخطط.`,
          );
        }
      }

      if (inspectionWarning) {
        // La réservation existe : on prévient, sans bloquer le retour au planificateur.
        setSubmitError(inspectionWarning);
      }

      // Confirmation visible avant de rendre la main au planificateur (qui recharge
      // la liste). Le message annonce le statut réellement enregistré.
      const savedAsConfirmed = resolvedStatus === 'confirmed';
      setSuccessMessage(
        inspectionMode && initialData
          ? savedAsConfirmed
            ? T('Réservation confirmée avec succès', 'تم تأكيد الحجز بنجاح')
            : T('Réservation enregistrée en attente (inspection non remplie)', 'تم حفظ الحجز قيد الانتظار (لم يتم ملء الفحص)')
          : savedAsConfirmed
            ? T('Réservation créée et confirmée', 'تم إنشاء الحجز وتأكيده')
            : T('Réservation créée — en attente d’inspection', 'تم إنشاء الحجز — في انتظار الفحص')
      );
      setTimeout(onBack, inspectionWarning ? 3500 : 1200);
    } catch (err: any) {
      console.error('Error ' + (inspectionMode && initialData ? 'updating' : 'creating') + ' reservation:', err);
      setSubmitError(`${T('Enregistrement impossible', 'تعذر الحفظ')} : ${err?.message || err}`);
      setSubmitting(false);
    }
  };

  /* ── Rendu ──────────────────────────────────────────────────────────────── */

  const s1 = formData.step1 || ({} as ReservationWizardData['step1']);
  const car = formData.step2?.selectedCar || (formData as any).car;
  const client = formData.step4?.selectedClient || (formData as any).client;
  const checked = (formData.step3?.departureInspection?.inspectionItems || []).filter((i: any) => i?.checked).length;
  const totalChecks = (formData.step3?.departureInspection?.inspectionItems || []).length;
  const isLastStep = currentStep === totalSteps;

  return (
    <div ref={rootRef} className="space-y-5 scroll-mt-24">
      {/* Confirmation — affichée juste avant le retour au planificateur */}
      <WizardToast message={successMessage} />

      <WizardHeader
        lang={lang}
        icon={inspectionMode ? ClipboardCheck : CalendarPlus}
        title={inspectionMode ? T('Inspection de départ', 'فحص المغادرة') : T('Nouvelle réservation', 'حجز جديد')}
        subtitle={inspectionMode
          ? T('Remplissez la check-list puis enregistrez pour confirmer', 'املأ قائمة الفحص ثم احفظ للتأكيد')
          : `${T('Étape', 'الخطوة')} ${currentStep}/${totalSteps} · ${T(stepDef.fr, stepDef.ar)}`}
        onBack={onBack}
        badges={inspectionMode && initialData ? (
          <>
            {client && <Badge tone="neutral" icon={User}>{client.firstName} {client.lastName}</Badge>}
            {car && <Badge tone="neutral" icon={CarFront}>{car.brand} {car.model}</Badge>}
            {s1.departureDate && <Badge tone="neutral" icon={CalendarDays}>{fmtDay(s1.departureDate)} → {fmtDay(s1.returnDate)}</Badge>}
          </>
        ) : undefined}
      />

      {!inspectionMode && (
        <>
          {/* Titre de l'étape, progression et pastilles (dates, véhicule, client, total). */}
          <WizardProgressHeader
            lang={lang}
            steps={RESERVATION_STEPS}
            current={currentStep}
            chips={wizardChips(formData, lang)}
            onSelect={goToStep}
          />
          {/* Barre d'étapes cliquable. */}
          <WizardStepper lang={lang} steps={RESERVATION_STEPS} current={currentStep} onSelect={goToStep} />
        </>
      )}

      <AnimatePresence>
        {stepError && (
          <Notice tone="warning" icon={AlertTriangle}>{stepError}</Notice>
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
          {currentStep === 1 && <Step1DatesLocations lang={lang} formData={formData} setFormData={setFormData} agencies={agencies} isLoadingAgencies={isLoadingAgencies} inspectionMode={inspectionMode} initialData={initialData} />}
          {currentStep === 2 && <Step2VehicleSelection lang={lang} formData={formData} setFormData={setFormData} />}
          {currentStep === 3 && <Step3DepartureInspection lang={lang} formData={formData} setFormData={setFormData} agencies={agencies} />}
          {currentStep === 4 && <Step4ClientSelection lang={lang} formData={formData} setFormData={setFormData} />}
          {currentStep === 5 && <Step5Options lang={lang} formData={formData} setFormData={setFormData} />}
          {currentStep === 6 && <Step6FinalPricing lang={lang} formData={formData} setFormData={setFormData} inspectionMode={inspectionMode} initialData={initialData} agencies={agencies} />}
        </motion.div>
      </AnimatePresence>

      {/* Statut résultant — annoncé avant la soumission pour éviter la surprise. */}
      {(inspectionMode || isLastStep) && (
        <Notice tone={resolvedStatus === 'confirmed' ? 'success' : 'warning'} icon={resolvedStatus === 'confirmed' ? CheckCircle2 : Hourglass}>
          <span className="font-bold">
            {resolvedStatus === 'confirmed'
              ? T('Statut à l’enregistrement : Confirmée', 'الحالة عند الحفظ: مؤكد')
              : T('Statut à l’enregistrement : En attente', 'الحالة عند الحفظ: قيد الانتظار')}
          </span>
          <span className="block mt-0.5 opacity-90">
            {resolvedStatus === 'confirmed'
              ? T("La check-list d'inspection de départ est remplie : la réservation sera confirmée.", 'تم ملء قائمة فحص المغادرة: سيتم تأكيد الحجز.')
              : inspectionMode
                ? T("Cochez au moins un point de la check-list pour enregistrer l'inspection et confirmer la réservation.", 'حدد عنصرًا واحدًا على الأقل من قائمة الفحص لحفظ الفحص وتأكيد الحجز.')
                : T("Aucun point de la check-list n'est coché : la réservation restera en attente jusqu'à l'inspection (étape 3, ou plus tard depuis le planificateur).", 'لم يتم تحديد أي عنصر من قائمة الفحص: سيبقى الحجز قيد الانتظار حتى الفحص (الخطوة 3 أو لاحقًا من المخطط).')}
          </span>
        </Notice>
      )}

      <AnimatePresence>
        {submitError && <Notice tone="error" icon={AlertTriangle}>{submitError}</Notice>}
      </AnimatePresence>

      {/* Navigation */}
      {inspectionMode ? (
        // Écran unique : pas de « Suivant ». Enregistrer fait passer la réservation
        // en 'confirmed', d'où le verrou tant qu'aucun point n'est coché.
        <WizardNav
          left={<Button variant="secondary" icon={X} onClick={onBack} disabled={submitting}>{T('Annuler', 'إلغاء')}</Button>}
          center={totalChecks > 0 ? `${checked}/${totalChecks} ${T('points contrôlés', 'نقاط مفحوصة')}` : undefined}
          right={
            <Button
              variant="success"
              icon={CheckCircle2}
              onClick={handleSubmit}
              loading={submitting}
              disabled={!isDepartureChecklistTouched}
              title={isDepartureChecklistTouched ? undefined : T("Cochez au moins un point de la check-list pour enregistrer l'inspection.", 'حدد عنصرًا واحدًا على الأقل من قائمة الفحص لحفظ الفحص.')}
            >
              {T('Enregistrer et confirmer', 'حفظ وتأكيد')}
            </Button>
          }
        />
      ) : (
        <WizardNav
          left={
            <Button variant="secondary" icon={ArrowLeft} onClick={handlePrevious} disabled={currentStep === 1 || submitting} className="[&_svg]:rtl:rotate-180">
              <span className="hidden sm:inline">{T('Précédent', 'السابق')}</span>
            </Button>
          }
          center={`${T('Étape', 'الخطوة')} ${currentStep}/${totalSteps} · ${T(stepDef.fr, stepDef.ar)}`}
          right={isLastStep ? (
            <Button variant="success" icon={CheckCircle2} onClick={handleSubmit} loading={submitting}>
              {T('Créer la réservation', 'إنشاء الحجز')}
            </Button>
          ) : (
            <Button variant="primary" iconRight={ArrowRight} onClick={handleNext} className="[&_svg]:rtl:rotate-180">
              <span className="hidden sm:inline">{T('Suivant', 'التالي')} : </span>
              {nextStepDef ? T(nextStepDef.fr, nextStepDef.ar) : T('Suivant', 'التالي')}
            </Button>
          )}
        />
      )}
    </div>
  );
};

/* ══════════════════════════════════════════════════════════════════════════
   ÉTAPE 1 — DATES ET AGENCES
   ══════════════════════════════════════════════════════════════════════════ */

export const Step1DatesLocations: React.FC<{
  lang: Language;
  formData: ReservationWizardData;
  setFormData: React.Dispatch<React.SetStateAction<ReservationWizardData>>;
  agencies: any[];
  isLoadingAgencies: boolean;
  inspectionMode?: boolean;
  initialData?: Partial<ReservationDetails>;
}> = ({ lang, formData, setFormData, agencies, isLoadingAgencies }) => {
  const T = useT(lang);
  const s1 = formData.step1 || ({} as ReservationWizardData['step1']);
  const [differentReturn, setDifferentReturn] = useState(
    !!s1.returnAgencyId && s1.returnAgencyId !== s1.departureAgencyId,
  );
  const set = (patch: Partial<ReservationWizardData['step1']>) =>
    setFormData(prev => ({ ...prev, step1: { ...prev.step1, ...patch } }));

  const days = rentalDays(s1.departureDate, s1.returnDate);
  const invalidRange = !!s1.departureDate && !!s1.returnDate && new Date(s1.returnDate) < new Date(s1.departureDate);

  const pickAgency = (field: 'departure' | 'return', id: string) => {
    // On stocke l'ID (source de vérité) ; le libellé ne sert qu'à l'affichage.
    const agency = agencyById(agencies, id);
    const label = agency ? (agency.name || agency.address || '') : '';
    set(field === 'departure'
      ? { departureAgencyId: id, departureLocation: label }
      : { returnAgencyId: id, returnLocation: label });
  };

  const agencyOptions = (
    <>
      <option value="">
        {isLoadingAgencies ? T('Chargement…', 'جاري التحميل…') : T('Sélectionner une agence…', 'اختر وكالة…')}
      </option>
      {agencies.map(agency => (
        <option key={agency.id} value={agency.id}>
          {agency.name}{agency.city ? ` — ${agency.city}` : agency.address ? ` — ${agency.address}` : ''}
        </option>
      ))}
    </>
  );

  const weeks = Math.floor(days / 7);
  const extraDays = days % 7;

  // Aperçu en direct : qui paierait une livraison (règle unique getFeePayer).
  const previewPlace = wizardDeliveryPlace(formData, agencies);
  const previewKind = resolvePlaceKind(previewPlace);
  const previewPayer = getFeePayer(previewPlace, days);

  return (
    <div className="space-y-5">
      <StepHeader
        icon={CalendarDays}
        title={T('Dates et agences', 'التواريخ والوكالات')}
        subtitle={T('Quand et où le client prend puis rend le véhicule.', 'متى وأين يستلم العميل المركبة ويعيدها.')}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Section title={T('Départ', 'المغادرة')} icon={KeyRound}>
          <div className="p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={T('Date de départ', 'تاريخ المغادرة')} required>
                <Input
                  type="date"
                  value={s1.departureDate || ''}
                  onChange={e => set({ departureDate: e.target.value })}
                />
              </Field>
              <Field label={T('Heure', 'الوقت')}>
                <Input type="time" value={s1.departureTime || ''} onChange={e => set({ departureTime: e.target.value })} />
              </Field>
            </div>
            <Field label={T('Agence de départ', 'وكالة المغادرة')} required>
              <Select
                value={s1.departureAgencyId || ''}
                onChange={e => pickAgency('departure', e.target.value)}
                disabled={isLoadingAgencies}
              >
                {agencyOptions}
              </Select>
            </Field>
          </div>
        </Section>

        <Section title={T('Retour', 'العودة')} icon={Flag}>
          <div className="p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field
                label={T('Date de retour', 'تاريخ العودة')}
                required
                error={invalidRange ? T('Le retour précède le départ.', 'العودة قبل المغادرة.') : undefined}
              >
                <Input
                  type="date"
                  value={s1.returnDate || ''}
                  min={s1.departureDate || undefined}
                  onChange={e => set({ returnDate: e.target.value })}
                />
              </Field>
              <Field label={T('Heure', 'الوقت')}>
                <Input type="time" value={s1.returnTime || ''} onChange={e => set({ returnTime: e.target.value })} />
              </Field>
            </div>
            <Switch
              checked={differentReturn}
              onChange={v => {
                setDifferentReturn(v);
                // Sans agence distincte, le retour se fait à l'agence de départ.
                if (!v) set({ returnAgencyId: '', returnLocation: '' });
              }}
              label={T('Restitution dans une autre agence', 'الإرجاع في وكالة أخرى')}
            />
            <Reveal open={differentReturn}>
              <div className="pt-1">
                <Field label={T('Agence de retour', 'وكالة العودة')}>
                  <Select
                    value={s1.returnAgencyId || ''}
                    onChange={e => pickAgency('return', e.target.value)}
                    disabled={isLoadingAgencies}
                  >
                    {agencyOptions}
                  </Select>
                </Field>
              </div>
            </Reveal>
            {!differentReturn && (
              <p className="flex items-center gap-1.5 text-[12px] text-saas-text-muted">
                <Info size={13} className="shrink-0" />
                {T("Le véhicule sera rendu à l'agence de départ.", 'ستُعاد المركبة إلى وكالة المغادرة.')}
              </p>
            )}
          </div>
        </Section>
      </div>

      <AnimatePresence>
        {days > 0 && !invalidRange && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="ds-panel ds-panel-primary"
          >
            <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr_1fr] gap-4 sm:items-center">
              <div className="flex items-center gap-3">
                <span className="ds-panel-icon"><Hourglass size={17} /></span>
                <div>
                  <p className="font-display text-2xl font-bold leading-none text-saas-text-main ds-num">
                    {days} <span className="text-sm font-semibold text-saas-text-muted">{T(days > 1 ? 'jours' : 'jour', 'يوم')}</span>
                  </p>
                  {(weeks > 0) && (
                    <p className="text-[11px] text-saas-text-muted mt-1">
                      {weeks} {T(weeks > 1 ? 'semaines' : 'semaine', 'أسبوع')}{extraDays > 0 ? ` + ${extraDays} ${T(extraDays > 1 ? 'jours' : 'jour', 'يوم')}` : ''}
                    </p>
                  )}
                </div>
              </div>
              <div className="ds-well px-3 py-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Départ', 'المغادرة')}</p>
                <p className="text-[13px] font-semibold text-saas-text-main">
                  {fmtDay(s1.departureDate)}{s1.departureTime ? ` · ${fmtHour(s1.departureTime)}` : ''}
                </p>
              </div>
              <div className="ds-well px-3 py-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Retour', 'العودة')}</p>
                <p className="text-[13px] font-semibold text-saas-text-main">
                  {fmtDay(s1.returnDate)}{s1.returnTime ? ` · ${fmtHour(s1.returnTime)}` : ''}
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {s1.departureAgencyId && (
        <div className={`ds-panel ${previewPayer === 'owner' ? 'ds-panel-success' : 'ds-panel-info'}`} role="status" aria-live="polite">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <p className="ds-panel-title">
                <Truck size={15} />
                {previewPayer === 'owner'
                  ? T('Livraison : payée par le propriétaire', 'التوصيل: على حساب المالك')
                  : T('Livraison : payée par le client', 'التوصيل: على حساب العميل')}
              </p>
              <p className="ds-panel-text">
                {previewPayer === 'owner'
                  ? T(
                    `Aéroport d’Alger et ${days} jours (${DELIVERY_OWNER_THRESHOLD_DAYS} ou plus) : non facturée au client, retirée de la part du propriétaire.`,
                    `مطار الجزائر و${days} يوم (${DELIVERY_OWNER_THRESHOLD_DAYS} أو أكثر): لا تُفوتر على العميل، تُخصم من حصة المالك.`,
                  )
                  : previewKind === 'main_airport'
                    ? T(
                      `Aéroport d’Alger, moins de ${DELIVERY_OWNER_THRESHOLD_DAYS} jours : ajoutée au total du client.`,
                      `مطار الجزائر، أقل من ${DELIVERY_OWNER_THRESHOLD_DAYS} أيام: تُضاف إلى مجموع العميل.`,
                    )
                    : T(
                      `${placeKindLabel(previewKind, 'fr')} : ajoutée au total du client, quelle que soit la durée.`,
                      `${placeKindLabel(previewKind, 'ar')}: تُضاف إلى مجموع العميل مهما كانت المدة.`,
                    )}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5 sm:justify-end">
              <Badge tone="neutral" icon={MapPin}>{previewPlace.label || '—'}</Badge>
              <Badge tone="neutral">{placeKindLabel(previewKind, lang)}</Badge>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-saas-text-muted">
            {T("Le lieu peut être modifié à l'étape « Tarif & paiement ».", 'يمكن تغيير المكان في خطوة « السعر والدفع ».')}
          </p>
        </div>
      )}
    </div>
  );
};

/* ══════════════════════════════════════════════════════════════════════════
   ÉTAPE 2 — VÉHICULE
   ══════════════════════════════════════════════════════════════════════════ */

export const Step2VehicleSelection: React.FC<{
  lang: Language;
  formData: ReservationWizardData;
  setFormData: React.Dispatch<React.SetStateAction<ReservationWizardData>>;
}> = ({ lang, formData, setFormData }) => {
  const T = useT(lang);
  const [searchQuery, setSearchQuery] = useState('');
  const [availableCars, setAvailableCars] = useState<Car[]>([]);
  const [reservedCars, setReservedCars] = useState<any[]>([]);
  const [isLoadingCars, setIsLoadingCars] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deselectAlert, setDeselectAlert] = useState(false);

  const departureDate = formData.step1?.departureDate;
  const returnDate = formData.step1?.returnDate;
  const hasDates = !!departureDate && !!returnDate;
  const selectedId = formData.step2?.selectedCar?.id;
  // Réservation en cours de modification : elle ne bloque pas son propre véhicule.
  const editedReservationId: string | undefined = (formData as any).id || undefined;

  // Recharge à chaque changement de période (les deux dates sont des dépendances).
  useEffect(() => {
    if (!hasDates) {
      setAvailableCars([]);
      setReservedCars([]);
      return;
    }
    let cancelled = false;
    const loadCars = async () => {
      try {
        setIsLoadingCars(true);
        setLoadError(null);
        const [avail, reserved] = await Promise.all([
          DatabaseService.getAvailableCars(departureDate, returnDate, editedReservationId),
          DatabaseService.getReservedCarsForPeriod(departureDate!, returnDate!, editedReservationId),
        ]);
        if (cancelled) return;
        setAvailableCars(avail || []);
        setReservedCars(reserved || []);

        // Désélectionne la voiture choisie si elle n'est plus libre sur les nouvelles dates.
        const current = formData.step2?.selectedCar?.id;
        if (current && !(avail || []).some(c => c.id === current)) {
          setFormData(prev => ({ ...prev, step2: { ...(prev.step2 || {}), selectedCar: null } }));
          setDeselectAlert(true);
        }
      } catch (err: any) {
        console.error('Error loading cars:', err);
        if (!cancelled) {
          setAvailableCars([]);
          setReservedCars([]);
          setLoadError(err?.message || String(err));
        }
      } finally {
        if (!cancelled) setIsLoadingCars(false);
      }
    };
    loadCars();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [departureDate, returnDate]);

  const q = searchQuery.trim().toLowerCase();
  const filteredAvailable = availableCars.filter(car =>
    !q
    || (car.brand || '').toLowerCase().includes(q)
    || (car.model || '').toLowerCase().includes(q)
    || (car.registration || '').toLowerCase().includes(q)
  );

  const select = (car: Car) => {
    setDeselectAlert(false);
    setFormData(prev => ({ ...prev, step2: { ...(prev.step2 || {}), selectedCar: car } }));
  };

  return (
    <div className="space-y-5">
      <StepHeader
        icon={CarFront}
        title={T('Choix du véhicule', 'اختيار المركبة')}
        subtitle={hasDates
          ? T(`Véhicules libres du ${fmtDay(departureDate)} au ${fmtDay(returnDate)}.`, `المركبات المتاحة من ${fmtDay(departureDate)} إلى ${fmtDay(returnDate)}.`)
          : T("Choisissez d'abord la période à l'étape 1.", 'اختر الفترة أولاً في الخطوة 1.')}
        actions={hasDates && !isLoadingCars ? (
          <Badge tone="success">{availableCars.length} {T(availableCars.length > 1 ? 'disponibles' : 'disponible', 'متاحة')}</Badge>
        ) : undefined}
      />

      <AnimatePresence>
        {deselectAlert && (
          <Notice tone="warning" icon={AlertTriangle}>
            {T("Le véhicule sélectionné n'est plus disponible pour ces dates : choisissez-en un autre.", 'المركبة المختارة لم تعد متاحة لهذه التواريخ: اختر مركبة أخرى.')}
          </Notice>
        )}
      </AnimatePresence>

      {!hasDates ? (
        <EmptyState
          icon={CalendarDays}
          title={T("Choisissez d'abord les dates", 'اختر التواريخ أولاً')}
          message={T("Revenez à l'étape 1 pour indiquer la période de location.", 'ارجع إلى الخطوة 1 لتحديد فترة الكراء.')}
        />
      ) : (
        <>
          <SearchField
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder={T('Rechercher : marque, modèle, immatriculation…', 'ابحث: العلامة، الطراز، الترقيم…')}
          />

          {loadError && (
            <Notice tone="error" icon={AlertTriangle}>
              {T('Impossible de charger les véhicules', 'تعذر تحميل المركبات')} : {loadError}
            </Notice>
          )}

          {isLoadingCars ? (
            <LoadingState message={T('Recherche des véhicules disponibles…', 'جارٍ البحث عن المركبات المتاحة…')} />
          ) : filteredAvailable.length === 0 ? (
            <EmptyState
              icon={CarFront}
              title={q ? T('Aucun véhicule ne correspond', 'لا توجد مركبة مطابقة') : T('Aucun véhicule disponible', 'لا توجد مركبة متاحة')}
              message={q
                ? T('Modifiez la recherche.', 'عدّل البحث.')
                : T('Tous les véhicules sont réservés sur cette période : essayez d’autres dates.', 'كل المركبات محجوزة في هذه الفترة: جرّب تواريخ أخرى.')}
            />
          ) : (
            <div role="radiogroup" aria-label={T('Véhicules disponibles', 'المركبات المتاحة')} className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-4">
              {filteredAvailable.map((car, index) => {
                const selected = selectedId === car.id;
                // Tarifs euros du véhicule ; à défaut, conversion au taux qu'il
                // implique, sinon au taux de repli. `≈` signale une conversion.
                const carRate = impliedEurRate(car) ?? DEFAULT_EUR_RATE;
                const eur = carUnitPrices(car, 'EUR', carRate);
                return (
                  <motion.div
                    key={car.id}
                    role="radio"
                    aria-checked={selected}
                    tabIndex={0}
                    onClick={() => select(car)}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(car); } }}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(index, 8) * 0.03 }}
                    whileHover={{ y: -3 }}
                    className={`ds-card ds-card-interactive overflow-hidden focus-visible:outline-2 focus-visible:outline-saas-primary-via ${
                      selected ? '!border-saas-primary-via outline-2 outline-saas-primary-via' : 'outline-none'
                    }`}
                  >
                    <div className="relative aspect-[16/9] overflow-hidden bg-saas-bg">
                      <CarPicture src={car.images?.[0]} alt={`${car.brand} ${car.model}`} className="h-full w-full" />
                      <div className="absolute inset-0 bg-linear-to-t from-black/75 via-black/10 to-transparent" />
                      <Badge tone="success" className="absolute top-3 start-3">{T('Disponible', 'متاح')}</Badge>
                      <AnimatePresence>
                        {selected && (
                          <motion.span
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            exit={{ scale: 0 }}
                            className="absolute top-3 end-3 flex h-8 w-8 items-center justify-center rounded-full bg-saas-primary-via text-white shadow-lg"
                          >
                            <Check size={17} strokeWidth={3} />
                          </motion.span>
                        )}
                      </AnimatePresence>
                      <div className="absolute bottom-3 start-3 end-3">
                        <p className="font-display text-lg font-bold leading-tight text-white truncate">
                          {car.brand} <span className="text-white/80">{car.model}</span>
                        </p>
                        <p className="text-[12px] text-white/75 truncate" dir="auto">
                          {[car.year, car.color, car.registration].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                    </div>

                    <div className="p-4 space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {car.energy && <Badge tone="neutral" icon={Fuel}>{car.energy}</Badge>}
                        {car.transmission && <Badge tone="neutral" icon={Settings2}>{car.transmission}</Badge>}
                        {(car as any).seats ? <Badge tone="neutral" icon={Users}>{(car as any).seats} {T('places', 'مقاعد')}</Badge> : null}
                        {car.mileage != null && <Badge tone="neutral" icon={Gauge}>{Number(car.mileage).toLocaleString('fr-FR')} km</Badge>}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {([
                          { label: T('Jour', 'يوم'), dzd: car.priceDay, eur: eur.day, explicit: car.priceDayEur !== undefined },
                          { label: T('Semaine', 'أسبوع'), dzd: car.priceWeek, eur: eur.week, explicit: car.priceWeekEur !== undefined },
                          { label: T('Mois', 'شهر'), dzd: car.priceMonth, eur: eur.month, explicit: car.priceMonthEur !== undefined },
                        ]).map(row => (
                          <div key={row.label} className="ds-well px-2 py-2 text-center min-w-0">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{row.label}</p>
                            <p className="text-[13px] font-bold text-saas-text-main ds-num truncate">{formatMoney(row.dzd || 0, 'DZD')}</p>
                            <p
                              className="text-[11px] font-semibold text-amber-400 ds-num truncate"
                              title={row.explicit
                                ? T('Tarif en euros défini pour ce véhicule', 'سعر باليورو محدد لهذه المركبة')
                                : T(`Converti au taux de ${carRate} DA/€`, `محول بسعر ${carRate} د.ج/€`)}
                            >
                              {!row.explicit && '≈ '}{formatMoney(row.eur || 0, 'EUR')}
                            </p>
                          </div>
                        ))}
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-saas-border pt-2.5 text-[12px]">
                        <span className="inline-flex items-center gap-1.5 text-saas-text-muted"><Lock size={12} /> {T('Caution', 'الضمان')}</span>
                        <span className="font-bold text-saas-text-main ds-num">
                          {formatMoney(car.deposit || 0, 'DZD')}
                          <span className="ms-1.5 font-semibold text-amber-400">
                            {car.depositEur === undefined && '≈ '}{formatMoney(eur.deposit || 0, 'EUR')}
                          </span>
                        </span>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}

          {reservedCars.length > 0 && !isLoadingCars && (
            <Section title={`${T('Indisponibles sur la période', 'غير متاحة في هذه الفترة')} (${reservedCars.length})`} icon={Ban}>
              <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                {reservedCars.map(reservation => (
                  <div key={reservation.id} className="ds-well p-3 flex items-center gap-3 min-w-0 opacity-80">
                    <CarPicture
                      src={reservation.image}
                      alt={`${reservation.brand} ${reservation.model}`}
                      grayscale
                      className="h-12 w-16 shrink-0 rounded-lg"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-bold text-saas-text-main">{reservation.brand} {reservation.model}</p>
                      <p className="truncate text-[11px] text-saas-text-muted">{T('Client', 'العميل')} : {reservation.clientName || '—'}</p>
                      <p className="text-[11px] text-saas-text-muted ds-num">
                        {fmtDay(reservation.departureDate)} → {fmtDay(reservation.returnDate)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          )}
        </>
      )}
    </div>
  );
};

/* ══════════════════════════════════════════════════════════════════════════
   ÉTAPE 3 — INSPECTION DE DÉPART
   ══════════════════════════════════════════════════════════════════════════ */

type FuelLevel = 'full' | 'half' | 'quarter' | 'eighth' | 'empty';
type PhotoSlot = 'exterior_front' | 'exterior_rear' | 'interior' | 'other';
interface InspectionPhoto { url: string; type: PhotoSlot }

const PHOTO_SLOTS: { type: PhotoSlot; fr: string; ar: string }[] = [
  { type: 'exterior_front', fr: 'Extérieur avant', ar: 'الخارج الأمامي' },
  { type: 'exterior_rear', fr: 'Extérieur arrière', ar: 'الخارج الخلفي' },
  { type: 'interior', fr: 'Intérieur', ar: 'الداخل' },
  { type: 'other', fr: 'Autres', ar: 'أخرى' },
];

type CheckGroupKey = 'securite' | 'equipements' | 'confort';
const CHECK_GROUPS: { key: CheckGroupKey; fr: string; ar: string; icon: typeof ShieldCheck }[] = [
  { key: 'securite', fr: 'Sécurité', ar: 'الأمان', icon: ShieldCheck },
  { key: 'equipements', fr: 'Équipements', ar: 'المعدات', icon: Wrench },
  { key: 'confort', fr: 'Confort & propreté', ar: 'الراحة والنظافة', icon: Sparkles },
];

/** Un chemin de stockage enregistré en base devient une URL affichable. */
const resolveStorageUrl = (u?: string) => {
  if (!u) return u;
  if (/^(https?:|data:|blob:)/.test(u)) return u;
  const base = SUPABASE_URL;
  if (!base) return u;
  if (u.startsWith('/')) return `${base}${u}`;
  if (u.includes('/storage/v1')) return `${base}${u}`;
  if (u.includes('inspection')) return `${base}/storage/v1/object/public/${u.replace(/^\/+/, '')}`;
  return `${base}/storage/v1/object/public/inspection/${u}`;
};

/** Photos d'une inspection déjà saisie, rangées par emplacement. */
const photosFromInspection = (inspection: any): InspectionPhoto[] => {
  if (!inspection) return [];
  const out: InspectionPhoto[] = [];
  // Emplacements connus (inspection enregistrée ou déjà saisie) : ils font foi,
  // même vides. Sinon (ancien format), `exteriorPhotos` = [avant, arrière].
  const hasSlots = inspection.exteriorFrontPhoto !== undefined || inspection.exteriorRearPhoto !== undefined;
  const front = hasSlots ? inspection.exteriorFrontPhoto : inspection.exteriorPhotos?.[0];
  const rear = hasSlots ? inspection.exteriorRearPhoto : inspection.exteriorPhotos?.[1];
  if (front) out.push({ url: front, type: 'exterior_front' });
  if (rear) out.push({ url: rear, type: 'exterior_rear' });
  (inspection.interiorPhotos || []).slice(0, 1).forEach((url: string) => url && out.push({ url, type: 'interior' }));
  (inspection.otherPhotos || inspection.other_photos || []).forEach((url: string) => url && out.push({ url, type: 'other' }));
  return out;
};

export const Step3DepartureInspection: React.FC<{
  lang: Language;
  formData: ReservationWizardData;
  setFormData: React.Dispatch<React.SetStateAction<ReservationWizardData>>;
  /** Agences déjà chargées par l'assistant ; à défaut, l'étape les charge elle-même. */
  agencies?: any[];
}> = ({ lang, formData, setFormData, agencies: agenciesProp }) => {
  const T = useT(lang);
  // Inspection déjà saisie (retour sur l'étape) ou déjà enregistrée (mode
  // inspection / modification) : figée à l'ouverture de l'étape.
  const [seed] = useState<any>(() => formData.step3?.departureInspection || (formData as any).departureInspection || null);
  const car = formData.step2?.selectedCar || (formData as any).car;
  const carMileage: number | undefined = car?.mileage != null ? Number(car.mileage) : undefined;

  const [fuelLevel, setFuelLevel] = useState<FuelLevel>(seed?.fuelLevel || 'full');
  const [mileage, setMileage] = useState<string>(() => (
    seed?.mileage > 0 ? String(seed.mileage) : carMileage ? String(carMileage) : ''
  ));
  const [agencyId, setAgencyId] = useState<string>(
    seed?.agencyId || formData.step1?.departureAgencyId || formData.step1?.departureAgency || '',
  );
  const [notes, setNotes] = useState<string>(seed?.notes || '');
  const [signature, setSignature] = useState<string>(seed?.signature || seed?.client_signature || '');
  const [photos, setPhotos] = useState<InspectionPhoto[]>(() => photosFromInspection(seed));
  const [agencies, setAgencies] = useState<any[]>(agenciesProp || []);
  const [checklistItems, setChecklistItems] = useState<any[]>([]);
  const [isLoadingChecklist, setIsLoadingChecklist] = useState(true);
  const [checklistError, setChecklistError] = useState<string | null>(null);
  const [responses, setResponses] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    (seed?.inspectionItems || []).forEach((it: any) => { if (it?.id) initial[it.id] = !!it.checked; });
    return initial;
  });
  const [newItem, setNewItem] = useState<Partial<Record<CheckGroupKey, string>>>({});
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [uploading, setUploading] = useState<PhotoSlot | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Agences : celles de l'assistant, sinon chargement local (formulaire de modification).
  useEffect(() => {
    if (agenciesProp && agenciesProp.length > 0) { setAgencies(agenciesProp); return; }
    if (agenciesProp !== undefined) return;
    let cancelled = false;
    DatabaseService.getAgencies()
      .then(data => { if (!cancelled) setAgencies(data || []); })
      .catch(err => { console.error('Error loading agencies:', err); if (!cancelled) setAgencies(AGENCIES); });
    return () => { cancelled = true; };
  }, [agenciesProp]);

  const loadChecklist = async () => {
    setIsLoadingChecklist(true);
    setChecklistError(null);
    try {
      const data = await DatabaseService.getInspectionChecklistItems();
      setChecklistItems(data || []);
    } catch (err: any) {
      console.error('Error loading checklist items:', err);
      setChecklistItems([]);
      setChecklistError(err?.message || String(err));
    } finally {
      setIsLoadingChecklist(false);
    }
  };
  useEffect(() => { loadChecklist(); }, []);

  // Réponses d'une inspection existante : rapprochées par identifiant, puis par
  // libellé (les anciennes inspections stockaient l'id de réponse).
  useEffect(() => {
    if (checklistItems.length === 0) return;
    const saved: any[] = seed?.inspectionItems || [];
    setResponses(prev => {
      const next = { ...prev };
      let changed = false;
      checklistItems.forEach(item => {
        if (next[item.id] === undefined) {
          const match = saved.find(si => si.id === item.id || si.responseId === item.id || (si.name && si.name === item.item_name));
          next[item.id] = !!match?.checked;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checklistItems]);

  const checkedCount = checklistItems.filter(i => responses[i.id]).length;

  /**
   * Une seule écriture vers `formData` (l'ancien code en avait deux qui se
   * marchaient dessus : la seconde écrasait la signature et les photos
   * « autres » dès qu'un lieu d'inspection était choisi).
   */
  useEffect(() => {
    // Pas d'écriture avant la liste maître : un aller-retour sur l'étape effacerait les réponses.
    if (isLoadingChecklist) return;
    const meaningful = checkedCount > 0 || !!signature || photos.length > 0 || !!notes.trim()
      || fuelLevel !== 'full' || (!!mileage && carMileage !== undefined && Number(mileage) !== carMileage);
    if (!seed && !meaningful) {
      // Rien de saisi : aucune inspection n'est créée (la réservation restera en attente).
      setFormData(prev => (prev.step3?.departureInspection ? { ...prev, step3: { ...prev.step3, departureInspection: null } } : prev));
      return;
    }
    const front = photos.find(p => p.type === 'exterior_front')?.url;
    const rear = photos.find(p => p.type === 'exterior_rear')?.url;
    const others = photos.filter(p => p.type === 'other').map(p => p.url);
    const agency = agencyById(agencies, agencyId);
    setFormData(prev => {
      const previous: any = prev.step3?.departureInspection || {};
      return {
        ...prev,
        step3: {
          ...prev.step3,
          departureInspection: {
            ...previous,
            id: previous.id || seed?.id || `inspection_${Date.now()}`,
            reservationId: prev.id || '',
            type: 'departure',
            mileage: parseInt(mileage, 10) || 0,
            fuelLevel,
            location: agency?.name || seed?.location || prev.step1?.departureLocation || '',
            agencyId: agencyId || undefined,
            date: previous.date || seed?.date || localISODate(),
            time: previous.time || seed?.time || localTime(),
            interiorPhotos: photos.filter(p => p.type === 'interior').map(p => p.url),
            // [0] = avant, [1] = arrière : la position fait sens pour l'enregistrement.
            exteriorPhotos: rear ? [front || '', rear] : front ? [front] : [],
            exteriorFrontPhoto: front || null,
            exteriorRearPhoto: rear || null,
            otherPhotos: others,
            other_photos: others,
            inspectionItems: checklistItems.map(item => ({
              id: item.id,
              name: item.item_name,
              checked: !!responses[item.id],
              category: inspectionCategory(item.category),
            })),
            notes,
            signature,
            createdAt: previous.createdAt || new Date().toISOString(),
          } as any,
        },
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mileage, fuelLevel, agencyId, agencies, notes, signature, photos, checklistItems, responses, isLoadingChecklist]);

  const grouped = checklistItems.reduce((acc, item) => {
    const group = checklistGroup(item.category) as CheckGroupKey;
    (acc[group] = acc[group] || []).push(item);
    return acc;
  }, {} as Record<CheckGroupKey, any[]>);

  const toggle = (id: string) => setResponses(prev => ({ ...prev, [id]: !prev[id] }));
  const setAll = (value: boolean) =>
    setResponses(prev => {
      const next = { ...prev };
      checklistItems.forEach(item => { next[item.id] = value; });
      return next;
    });

  const describeDbError = (error: any, fallbackFr: string, fallbackAr: string) =>
    error?.code === '42501'
      ? T("Vous n'avez pas les droits pour modifier la check-list.", 'ليس لديك صلاحية تعديل قائمة الفحص.')
      : `${T(fallbackFr, fallbackAr)}${error?.message ? ` (${error.message})` : ''}`;

  const addItem = async (group: CheckGroupKey) => {
    const name = (newItem[group] || '').trim();
    if (!name) return;
    setActionError(null);
    try {
      const created = await DatabaseService.createInspectionChecklistItem({
        category: group,
        item_name: name,
        display_order: (grouped[group]?.length || 0) + 1,
      });
      setChecklistItems(prev => [...prev, created]);
      setResponses(prev => ({ ...prev, [created.id]: false }));
      setNewItem(prev => ({ ...prev, [group]: '' }));
    } catch (error: any) {
      console.error('Error adding checklist item:', error);
      setActionError(describeDbError(error, "Impossible d'ajouter le point de contrôle", 'تعذر إضافة عنصر الفحص'));
    }
  };

  const confirmDeleteItem = async () => {
    if (!toDelete) return;
    setDeleting(true);
    setActionError(null);
    try {
      await DatabaseService.deleteInspectionChecklistItem(toDelete.id);
      setChecklistItems(prev => prev.filter(item => item.id !== toDelete.id));
      setResponses(prev => {
        const next = { ...prev };
        delete next[toDelete.id];
        return next;
      });
      setToDelete(null);
    } catch (error: any) {
      console.error('Error deleting checklist item:', error);
      setActionError(describeDbError(error, 'Impossible de supprimer le point de contrôle', 'تعذر حذف عنصر الفحص'));
      setToDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const handlePhotoUpload = async (event: React.ChangeEvent<HTMLInputElement>, type: PhotoSlot) => {
    const file = event.target.files?.[0];
    // Réinitialisé pour pouvoir reprendre la même photo après une suppression.
    event.target.value = '';
    if (!file) return;
    setUploading(type);
    setActionError(null);
    try {
      const result = await uploadInspectionImage(file, undefined, type);
      if (result.success && result.url) {
        const url = result.url;
        // Un seul cliché par emplacement fixe ; « Autres » en accepte plusieurs.
        setPhotos(prev => (type === 'other'
          ? [...prev, { url, type }]
          : [...prev.filter(p => p.type !== type), { url, type }]));
      } else {
        setActionError(result.error || T('Échec du téléversement de la photo.', 'فشل رفع الصورة.'));
      }
    } catch (error: any) {
      console.error('Error uploading photo:', error);
      setActionError(`${T('Échec du téléversement de la photo.', 'فشل رفع الصورة.')} ${error?.message || ''}`);
    } finally {
      setUploading(null);
    }
  };

  const removePhoto = (index: number) => setPhotos(prev => prev.filter((_, i) => i !== index));

  const mileageBelowCar = !!mileage && carMileage !== undefined && Number(mileage) < carMileage;

  return (
    <div className="space-y-5">
      <StepHeader
        icon={ClipboardCheck}
        title={T('Inspection de départ', 'فحص المغادرة')}
        subtitle={T(
          'État du véhicule à la remise des clés. Sans point coché, la réservation est enregistrée « en attente ».',
          'حالة المركبة عند تسليم المفاتيح. بدون أي عنصر محدد، يُحفظ الحجز «قيد الانتظار».',
        )}
        actions={checklistItems.length > 0 ? (
          <Badge tone={checkedCount === 0 ? 'warning' : checkedCount === checklistItems.length ? 'success' : 'info'}>
            <span className="ds-num">{checkedCount}/{checklistItems.length}</span> {T('contrôlés', 'مفحوصة')}
          </Badge>
        ) : undefined}
      />

      <AnimatePresence>
        {actionError && <Notice tone="error" icon={AlertTriangle}>{actionError}</Notice>}
      </AnimatePresence>

      {car && (
        <div className="ds-well p-3 sm:p-4 flex items-center gap-3 sm:gap-4 min-w-0">
          <CarPicture src={car.images?.[0]} alt={`${car.brand} ${car.model}`} className="h-14 w-20 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-[15px] font-bold text-saas-text-main">
              {car.brand} <span className="text-saas-primary-via">{car.model}</span>
            </p>
            <p className="truncate text-[12px] text-saas-text-muted" dir="auto">
              {[car.registration, car.color, car.year].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="hidden sm:grid grid-cols-2 gap-5 text-end shrink-0">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Énergie', 'الطاقة')}</p>
              <p className="text-[13px] font-semibold text-saas-text-main">{car.energy || '—'}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Compteur', 'العداد')}</p>
              <p className="text-[13px] font-semibold text-saas-text-main ds-num">
                {carMileage !== undefined ? `${carMileage.toLocaleString('fr-FR')} km` : '—'}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Section title={T('Relevés', 'القراءات')} icon={Gauge}>
          <div className="p-4 sm:p-5 space-y-4">
            <Field
              label={T('Kilométrage au départ (km)', 'عداد المغادرة (كم)')}
              hint={carMileage ? T(`Compteur actuel du véhicule : ${carMileage.toLocaleString('fr-FR')} km`, `العداد الحالي للمركبة: ${carMileage.toLocaleString('fr-FR')} كم`) : undefined}
              error={mileageBelowCar ? T('Inférieur au compteur actuel du véhicule.', 'أقل من العداد الحالي للمركبة.') : undefined}
            >
              <Input
                type="number"
                min={0}
                inputMode="numeric"
                value={mileage}
                onChange={e => setMileage(e.target.value)}
                placeholder="0"
              />
            </Field>
            <div className="space-y-1.5">
              <p className="ds-label">{T('Niveau de carburant', 'مستوى الوقود')}</p>
              <FuelPicker value={fuelLevel} onChange={setFuelLevel} T={T} />
            </div>
            <Field label={T("Lieu d'inspection", 'مكان الفحص')}>
              <Select value={agencyId} onChange={e => setAgencyId(e.target.value)}>
                <option value="">{T('Sélectionner une agence…', 'اختر وكالة…')}</option>
                {agencies.map(agency => (
                  <option key={agency.id} value={agency.id}>
                    {agency.name}{agency.city ? ` — ${agency.city}` : ''}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Section>

        <Section title={T("Notes d'inspection", 'ملاحظات الفحص')} icon={StickyNote}>
          <div className="p-4 sm:p-5">
            <Textarea
              rows={9}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder={T('État général, rayures, chocs, observations particulières…', 'الحالة العامة، الخدوش، الصدمات، ملاحظات خاصة…')}
            />
          </div>
        </Section>
      </div>

      <Section
        title={T('Points de contrôle', 'نقاط الفحص')}
        icon={ClipboardCheck}
        actions={checklistItems.length > 0 ? (
          <div className="flex items-center gap-1.5">
            <Button size="xs" variant="outline" icon={Check} onClick={() => setAll(true)}>{T('Tout conforme', 'الكل مطابق')}</Button>
            <Button size="xs" variant="ghost" icon={RotateCcw} onClick={() => setAll(false)}>
              <span className="hidden sm:inline">{T('Réinitialiser', 'إعادة')}</span>
            </Button>
          </div>
        ) : undefined}
      >
        <div className="p-4 sm:p-5 space-y-6">
          {isLoadingChecklist ? (
            <LoadingState message={T('Chargement de la check-list…', 'جارٍ تحميل قائمة الفحص…')} />
          ) : checklistError ? (
            <Notice tone="error" icon={AlertTriangle}>
              {T('Impossible de charger la check-list', 'تعذر تحميل قائمة الفحص')} : {checklistError}
              <span className="block mt-2">
                <Button size="xs" variant="outline" icon={RotateCcw} onClick={loadChecklist}>{T('Réessayer', 'إعادة المحاولة')}</Button>
              </span>
            </Notice>
          ) : (
            CHECK_GROUPS.map(group => {
              const list = grouped[group.key] || [];
              const ok = list.filter(i => responses[i.id]).length;
              return (
                <div key={group.key} className="space-y-2.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-saas-text-muted">
                    <group.icon size={13} className="text-saas-primary-via" /> {T(group.fr, group.ar)}
                    <span className="ms-auto ds-num">{ok}/{list.length}</span>
                  </p>
                  {list.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
                      {list.map(item => {
                        const on = !!responses[item.id];
                        return (
                          <div
                            key={item.id}
                            className={`ds-check-card ${on ? 'ds-check-card-on ds-check-success' : ''} !gap-1 !py-1.5 !ps-3 !pe-1.5`}
                          >
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={on}
                              onClick={() => toggle(item.id)}
                              className="flex flex-1 items-center gap-2.5 min-w-0 py-1 text-start"
                            >
                              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                                on ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-saas-border text-transparent'
                              }`}>
                                <Check size={12} strokeWidth={3} />
                              </span>
                              <span className={`truncate text-[13px] font-semibold ${on ? 'text-saas-text-main' : 'text-saas-text-muted'}`}>
                                {item.item_name}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setToDelete({ id: item.id, name: item.item_name })}
                              title={T('Retirer de la check-list', 'حذف من قائمة الفحص')}
                              aria-label={T('Retirer de la check-list', 'حذف من قائمة الفحص')}
                              className="shrink-0 rounded-lg p-1.5 text-saas-text-muted opacity-60 transition hover:bg-red-500/10 hover:text-red-400 hover:opacity-100"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <form
                    onSubmit={e => { e.preventDefault(); addItem(group.key); }}
                    className="flex gap-2"
                  >
                    <Input
                      value={newItem[group.key] || ''}
                      onChange={e => setNewItem(prev => ({ ...prev, [group.key]: e.target.value }))}
                      placeholder={T(`Ajouter un point « ${group.fr} »…`, `إضافة عنصر «${group.ar}»…`)}
                      className="!h-9 !text-[13px]"
                    />
                    <Button type="submit" size="sm" variant="outline" icon={Plus} disabled={!newItem[group.key]?.trim()}>
                      <span className="hidden sm:inline">{T('Ajouter', 'إضافة')}</span>
                    </Button>
                  </form>
                </div>
              );
            })
          )}
        </div>
      </Section>

      <Section title={T("Photos de l'état initial", 'صور الحالة الأولية')} icon={Camera}>
        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {PHOTO_SLOTS.map(slot => {
              const current = slot.type !== 'other' ? photos.find(p => p.type === slot.type) : undefined;
              const busy = uploading === slot.type;
              return (
                <label
                  key={slot.type}
                  className={`group relative aspect-[4/3] overflow-hidden rounded-xl border border-dashed border-saas-border bg-saas-bg transition-colors ${
                    uploading ? 'cursor-wait' : 'cursor-pointer hover:border-saas-primary-via/60'
                  }`}
                >
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    disabled={uploading !== null}
                    onChange={e => handlePhotoUpload(e, slot.type)}
                  />
                  {current ? (
                    <>
                      <img src={resolveStorageUrl(current.url)} alt={T(slot.fr, slot.ar)} className="h-full w-full object-cover" />
                      <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 to-transparent px-2.5 pb-2 pt-6 text-[11px] font-bold text-white">
                        {T(slot.fr, slot.ar)} · {T('remplacer', 'استبدال')}
                      </span>
                    </>
                  ) : (
                    <span className="flex h-full flex-col items-center justify-center gap-2 px-2 text-center text-saas-text-muted group-hover:text-saas-text-main">
                      {busy ? <Loader2 size={22} className="animate-spin" /> : <ImagePlus size={22} />}
                      <span className="text-[12px] font-semibold">{T(slot.fr, slot.ar)}</span>
                      {slot.type === 'other' && <span className="text-[10px] opacity-70">{T('plusieurs possibles', 'يمكن عدة صور')}</span>}
                    </span>
                  )}
                </label>
              );
            })}
          </div>

          {photos.length > 0 && (
            <div className="flex flex-wrap gap-2.5">
              {photos.map((photo, index) => {
                const slot = PHOTO_SLOTS.find(s => s.type === photo.type);
                return (
                  <div key={`${photo.url}-${index}`} className="relative">
                    <img
                      src={resolveStorageUrl(photo.url)}
                      alt={slot ? T(slot.fr, slot.ar) : `Photo ${index + 1}`}
                      className="h-16 w-20 rounded-lg border border-saas-border object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removePhoto(index)}
                      aria-label={T('Retirer la photo', 'إزالة الصورة')}
                      className="absolute -top-1.5 -end-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-white shadow"
                    >
                      <X size={13} />
                    </button>
                    <span className="mt-1 block max-w-20 truncate text-[10px] text-saas-text-muted">{slot ? T(slot.fr, slot.ar) : ''}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Section>

      <Section title={T('Signature du client', 'توقيع العميل')} icon={PenLine}>
        <div className="p-4 sm:p-5">
          <div className="mx-auto max-w-2xl">
            <SignaturePad
              lang={lang}
              accent="purple"
              heightClass="h-48 sm:h-64"
              initialSignature={signature}
              onSignatureChange={setSignature}
            />
          </div>
          <p className="mt-3 text-center text-[12px] text-saas-text-muted">
            {T('En signant, le client reconnaît avoir inspecté le véhicule et accepte son état actuel.', 'بالتوقيع، يقر العميل بأنه فحص المركبة ويقبل حالتها الحالية.')}
          </p>
        </div>
      </Section>

      <ConfirmDialog
        open={!!toDelete}
        onClose={() => !deleting && setToDelete(null)}
        onConfirm={confirmDeleteItem}
        loading={deleting}
        tone="danger"
        icon={Trash2}
        title={T('Retirer ce point de contrôle ?', 'حذف عنصر الفحص هذا؟')}
        message={T(
          `« ${toDelete?.name || ''} » sera retiré de la check-list de toutes les prochaines inspections.`,
          `سيتم حذف «${toDelete?.name || ''}» من قائمة الفحص لكل عمليات الفحص القادمة.`,
        )}
        confirmLabel={T('Retirer', 'حذف')}
        cancelLabel={T('Annuler', 'إلغاء')}
      />
    </div>
  );
};

/* ══════════════════════════════════════════════════════════════════════════
   ÉTAPE 4 — CLIENT
   ══════════════════════════════════════════════════════════════════════════ */

export const Step4ClientSelection: React.FC<{
  lang: Language;
  formData: ReservationWizardData;
  setFormData: React.Dispatch<React.SetStateAction<ReservationWizardData>>;
}> = ({ lang, formData, setFormData }) => {
  const T = useT(lang);
  const [searchQuery, setSearchQuery] = useState('');
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);
  // Sans recherche : seulement les 6 derniers clients créés.
  // Avec recherche : interrogation serveur sur TOUTE la base clients.
  const [recentClients, setRecentClients] = useState<Client[]>([]);
  const [searchResults, setSearchResults] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadClients = async () => {
      setLoading(true);
      try {
        setRecentClients(await DatabaseService.getRecentClients(6));
        setError(null);
      } catch (err: any) {
        console.error('Failed to load clients:', err);
        setError(`${T('Impossible de charger les clients', 'تعذر تحميل العملاء')} : ${err?.message || err}`);
      } finally {
        setLoading(false);
      }
    };
    loadClients();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recherche serveur avec temporisation (couvre les clients hors des 6 récents).
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        setSearchResults(await DatabaseService.searchClients(q));
      } catch (err) {
        console.error('Client search failed:', err);
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const isSearchMode = searchQuery.trim().length > 0;
  const clients = isSearchMode ? searchResults : recentClients;
  const selected = formData.step4?.selectedClient;

  const select = (client: Client) => setFormData(prev => ({ ...prev, step4: { selectedClient: client } }));

  const handleSaveClient = async (clientData: Partial<Client>): Promise<void> => {
    try {
      const created = await DatabaseService.createClient(clientData as Omit<Client, 'id' | 'createdAt'>);
      setRecentClients(prev => [created, ...prev].slice(0, 6));
      select(created);
      setIsClientModalOpen(false);
    } catch (err: any) {
      console.error('Error saving client:', err);
      throw new Error(`${T("Erreur lors de l'enregistrement du client", 'خطأ في حفظ العميل')}${err?.message ? ` : ${err.message}` : ''}`);
    }
  };

  const initials = (c: Client) => `${(c.firstName || '?')[0] || ''}${(c.lastName || '')[0] || ''}`.toUpperCase();

  // Le client choisi reste visible même s'il n'apparaît pas dans la liste courante.
  const list = selected && !clients.some(c => c.id === selected.id) && !isSearchMode ? [selected, ...clients] : clients;

  return (
    <div className="space-y-5">
      <StepHeader
        icon={User}
        title={T('Client', 'العميل')}
        subtitle={T('Recherchez un client existant ou créez sa fiche.', 'ابحث عن عميل موجود أو أنشئ ملفه.')}
        actions={<Button icon={UserPlus} onClick={() => setIsClientModalOpen(true)}>{T('Nouveau client', 'عميل جديد')}</Button>}
      />

      <SearchField
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder={T('Rechercher : nom, téléphone, permis…', 'ابحث: الاسم، الهاتف، الرخصة…')}
      />

      <AnimatePresence>
        {error && <Notice tone="error" icon={AlertTriangle}>{error}</Notice>}
      </AnimatePresence>

      {!loading && (
        <p className="text-[11px] font-bold uppercase tracking-wider text-saas-text-muted">
          {isSearchMode
            ? `${T('Résultats de recherche', 'نتائج البحث')} (${clients.length})`
            : T('Derniers clients — utilisez la recherche pour trouver les autres', 'آخر العملاء — استخدم البحث للعثور على الآخرين')}
        </p>
      )}

      {loading || searching ? (
        <LoadingState message={searching ? T('Recherche…', 'جارٍ البحث…') : T('Chargement des clients…', 'جارٍ تحميل العملاء…')} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={Users}
          title={T('Aucun client trouvé', 'لم يتم العثور على عملاء')}
          message={isSearchMode ? T('Vérifiez l’orthographe ou créez une nouvelle fiche.', 'تحقق من الكتابة أو أنشئ ملفًا جديدًا.') : undefined}
          action={<Button icon={UserPlus} onClick={() => setIsClientModalOpen(true)}>{T('Créer le client', 'إنشاء العميل')}</Button>}
        />
      ) : (
        <div role="radiogroup" aria-label={T('Clients', 'العملاء')} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {list.map((client, index) => {
            const on = selected?.id === client.id;
            return (
              <motion.button
                key={client.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => select(client)}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(index, 8) * 0.03 }}
                className={`ds-check-card ${on ? 'ds-check-card-on ds-check-primary' : ''} !items-center text-start`}
              >
                {client.profilePhoto ? (
                  <img src={client.profilePhoto} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
                ) : (
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-saas-primary-via/15 font-display text-[14px] font-bold text-saas-primary-via">
                    {initials(client)}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-bold text-saas-text-main">{client.firstName} {client.lastName}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-saas-text-muted">
                    {client.phone && <span className="inline-flex items-center gap-1" dir="ltr"><Phone size={11} /> {client.phone}</span>}
                    {client.licenseNumber && <span className="inline-flex items-center gap-1"><IdCard size={11} /> {client.licenseNumber}</span>}
                  </span>
                </span>
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                  on ? 'border-transparent bg-saas-primary-via text-white' : 'border-saas-border text-transparent'
                }`}>
                  <Check size={13} strokeWidth={3} />
                </span>
              </motion.button>
            );
          })}
        </div>
      )}

      <ClientModal
        isOpen={isClientModalOpen}
        onClose={() => setIsClientModalOpen(false)}
        onSave={handleSaveClient}
        lang={lang}
      />
    </div>
  );
};

/* ══════════════════════════════════════════════════════════════════════════
   ÉTAPE 5 — ASSURANCE DE PROTECTION
   (n'était plus affichée : le forfait ne pouvait pas être choisi à la création)
   ══════════════════════════════════════════════════════════════════════════ */

export const Step5ProtectionAssurance: React.FC<{
  lang: Language;
  formData: ReservationWizardData;
  setFormData: React.Dispatch<React.SetStateAction<ReservationWizardData>>;
}> = ({ lang, formData, setFormData }) => {
  const T = useT(lang);
  const [assurances, setAssurances] = useState<ProtectionAssurance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const list = await DatabaseService.getProtectionAssurances();
        if (!cancelled) setAssurances(list || []);
      } catch (err: any) {
        console.error('Error loading protection assurances:', err);
        if (!cancelled) { setAssurances([]); setError(err?.message || String(err)); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const selected = formData.protectionAssurance || null;
  const days = rentalDays(formData.step1?.departureDate, formData.step1?.returnDate);
  const selectAssurance = (a: ProtectionAssurance | null) =>
    setFormData(prev => ({ ...prev, protectionAssurance: a || undefined }));

  return (
    <Section
      title={T('Assurance de protection', 'تأمين الحماية')}
      icon={ShieldCheck}
      actions={<Badge tone={selected ? 'success' : 'neutral'}>{selected ? selected.name : T('Aucune', 'بدون')}</Badge>}
    >
      <div className="p-4 sm:p-5 space-y-3">
        <p className="text-[13px] text-saas-text-muted">
          {T('Forfait facultatif, facturé par jour de location.', 'باقة اختيارية تُحتسب عن كل يوم كراء.')}
        </p>
        {error && <Notice tone="error" icon={AlertTriangle}>{T('Impossible de charger les forfaits', 'تعذر تحميل الباقات')} : {error}</Notice>}
        {loading ? (
          <LoadingState message={T('Chargement des forfaits…', 'جارٍ تحميل الباقات…')} />
        ) : (
          <div role="radiogroup" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            <button
              type="button"
              role="radio"
              aria-checked={!selected}
              onClick={() => selectAssurance(null)}
              className={`ds-check-card ${!selected ? 'ds-check-card-on ds-check-neutral' : ''} !items-start text-start`}
            >
              <span className="ds-panel-icon !h-9 !w-9 shrink-0"><ShieldOff size={16} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold text-saas-text-main">{T('Sans assurance', 'بدون تأمين')}</span>
                <span className="block text-[12px] text-saas-text-muted">{T('Aucun forfait de protection', 'لا باقة حماية')}</span>
              </span>
              <RadioDot on={!selected} />
            </button>

            {assurances.map(a => {
              const on = selected?.id === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => selectAssurance(a)}
                  className={`ds-check-card ${on ? 'ds-check-card-on ds-check-primary' : ''} !flex-col !items-stretch !gap-3 text-start`}
                >
                  <span className="flex items-start gap-3">
                    <span className="ds-panel-icon !h-9 !w-9 shrink-0"><ShieldCheck size={16} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-bold text-saas-text-main">{a.name}</span>
                      <span className="block text-[12px] font-bold text-saas-primary-via ds-num">
                        {formatMoney(a.pricePerDay || 0, 'DZD')} / {T('jour', 'يوم')}
                      </span>
                    </span>
                    <RadioDot on={on} />
                  </span>
                  {a.items?.length > 0 && (
                    <span className="block space-y-1">
                      {a.items.map(item => (
                        <span key={item.linkId || item.itemId} className="flex items-center gap-2 text-[12px]">
                          <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                            item.status ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'
                          }`}>
                            {item.status ? <Check size={10} strokeWidth={3} /> : <X size={10} strokeWidth={3} />}
                          </span>
                          <span className={item.status ? 'text-saas-text-main' : 'text-saas-text-muted line-through'}>{item.name}</span>
                        </span>
                      ))}
                    </span>
                  )}
                  {days > 0 && (
                    <span className="flex items-center justify-between border-t border-saas-border pt-2 text-[12px]">
                      <span className="text-saas-text-muted">{days} {T(days > 1 ? 'jours' : 'jour', 'يوم')}</span>
                      <span className="font-bold text-saas-text-main ds-num">{formatMoney((a.pricePerDay || 0) * days, 'DZD')}</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        {!loading && !error && assurances.length === 0 && (
          <p className="flex items-center gap-1.5 text-[12px] text-saas-text-muted">
            <Info size={13} /> {T('Aucun forfait : créez-en dans « Protection & services ».', 'لا توجد باقات: أنشئها في «الحماية والخدمات».')}
          </p>
        )}
      </div>
    </Section>
  );
};

const RadioDot: React.FC<{ on: boolean }> = ({ on }) => (
  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
    on ? 'border-transparent bg-saas-primary-via text-white' : 'border-saas-border text-transparent'
  }`}>
    <Check size={11} strokeWidth={3} />
  </span>
);

/* ══════════════════════════════════════════════════════════════════════════
   ÉTAPE 5 — SERVICES ET CHAUFFEUR
   ══════════════════════════════════════════════════════════════════════════ */

/** Ligne d'affectation du chauffeur : une ligne de service à 0 DA portant `driver_id`. */
const isDriverLine = (s: any) => !!(s?.driver_id || s?.driverId || s?.isDriverLine);

export const Step5AdditionalServices: React.FC<{
  lang: Language;
  formData: ReservationWizardData;
  setFormData: React.Dispatch<React.SetStateAction<ReservationWizardData>>;
  /** L'assistant de création affiche son propre titre au-dessus de la protection. */
  showHeader?: boolean;
}> = ({ lang, formData, setFormData, showHeader = true }) => {
  const T = useT(lang);
  const [services, setServices] = useState<any[]>([]);
  const [loadingServices, setLoadingServices] = useState(true);
  const [servicesError, setServicesError] = useState<string | null>(null);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loadingDrivers, setLoadingDrivers] = useState(false);
  const [newService, setNewService] = useState({ name: '', price: 0, description: '', category: 'service' });
  const [showNewServiceForm, setShowNewServiceForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ serviceId: string; serviceName: string } | null>(null);
  const [deletingService, setDeletingService] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const selectedServices: any[] = formData.step5?.additionalServices || [];
  const driverLine = selectedServices.find(isDriverLine);
  const [driverOn, setDriverOn] = useState(!!driverLine);
  const [driverCaution, setDriverCaution] = useState<number | ''>(
    driverLine ? Number(driverLine.driver_caution ?? driverLine.driverCaution ?? 0) || '' : '',
  );
  const assignedDriverId: string | null = driverLine ? (driverLine.driver_id || driverLine.driverId || null) : null;

  useEffect(() => {
    const loadServices = async () => {
      try {
        setLoadingServices(true);
        setServices(await DatabaseService.getServices());
      } catch (err: any) {
        console.error('Error loading services:', err);
        setServices([]);
        setServicesError(err?.message || String(err));
      } finally {
        setLoadingServices(false);
      }
    };
    loadServices();
  }, []);

  // Rapproche les services déjà choisis (lignes `reservation_services` en
  // modification) de la liste maître, sans perdre leurs champs propres.
  useEffect(() => {
    if (services.length === 0 || !formData.step5?.additionalServices) return;
    const current = formData.step5.additionalServices;
    const validServices = current.map((selectedService: any) => {
      if (isDriverLine(selectedService)) return selectedService;
      const match = services.find(masterService => {
        const masterName = masterService.name || masterService.service_name;
        const selectedName = selectedService.name || selectedService.service_name;
        const idsMatch = masterService.id && (masterService.id === selectedService.id || masterService.id === selectedService.originalServiceId || masterService.id === selectedService.service_id);
        const namesMatch = masterName && selectedName && masterName === selectedName;
        const categoriesMatch = !selectedService.category || masterService.category === selectedService.category;
        return categoriesMatch && (idsMatch || namesMatch);
      });
      return match ? { ...match, ...selectedService, originalServiceId: match.id } : selectedService;
    });
    const changed = validServices.some((service: any, index: number) => {
      const original: any = current[index];
      return (service?.name || service?.service_name) !== (original?.name || original?.service_name)
        || service.category !== original.category
        || service.originalServiceId !== original.originalServiceId;
    });
    if (changed) {
      setFormData(prev => ({ ...prev, step5: { ...prev.step5, additionalServices: validServices } }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services]);

  const loadDrivers = async () => {
    if (drivers.length > 0 || loadingDrivers) return;
    try {
      setLoadingDrivers(true);
      setDrivers(await DatabaseService.getDrivers());
    } catch (err: any) {
      console.error('Error loading drivers:', err);
      setDrivers([]);
      setActionError(`${T('Impossible de charger les chauffeurs', 'تعذر تحميل السائقين')} : ${err?.message || err}`);
    } finally {
      setLoadingDrivers(false);
    }
  };
  useEffect(() => { if (driverOn) loadDrivers(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [driverOn]);

  /** Remplace la ligne d'affectation du chauffeur (ou la retire quand `driver` est nul). */
  const applyDriver = (driver: any | null, caution: number) => {
    setFormData(prev => {
      const rest = (prev.step5?.additionalServices || []).filter((s: any) => !isDriverLine(s));
      const next = driver
        ? [...rest, {
            id: `driver-${driver.id}`,
            category: 'service' as const,
            name: `${T('Chauffeur', 'سائق')} — ${driver.fullName}`,
            description: driver.phone || '',
            price: 0,
            selected: true,
            isDriverLine: true,
            driver_id: driver.id,
            driver_caution: caution || 0,
          }]
        : rest;
      return { ...prev, step5: { ...prev.step5, additionalServices: next } };
    });
  };

  const servicesEqual = (master: any, selected: any) => {
    if (!master || !selected || isDriverLine(selected)) return false;
    const selId = selected.id || selected.originalServiceId || selected.service_id;
    const masterName = master.name || master.service_name;
    const selName = selected.name || selected.service_name;
    if (master.id && selId && master.id === selId) return true;
    if (master.id && selected.originalServiceId && master.id === selected.originalServiceId) return true;
    return !!(masterName && selName && masterName === selName);
  };

  const isSelected = (service: any) => selectedServices.some(s => servicesEqual(service, s));

  const toggleService = (service: any) => {
    setFormData(prev => {
      const current: any[] = prev.step5?.additionalServices || [];
      const on = current.some(s => servicesEqual(service, s));
      return {
        ...prev,
        step5: {
          ...prev.step5,
          additionalServices: on
            ? current.filter(s => !servicesEqual(service, s))
            : [...current, { ...service, originalServiceId: service.id }],
        },
      };
    });
  };

  const createNewService = async () => {
    if (!newService.name.trim() || newService.price <= 0) return;
    setCreating(true);
    setActionError(null);
    try {
      const created = await DatabaseService.createService({
        category: newService.category,
        name: newService.name.trim(),
        description: newService.description,
        price: newService.price,
      });
      setServices(prev => [...prev, created]);
      toggleService(created);
      setNewService({ name: '', price: 0, description: '', category: 'service' });
      setShowNewServiceForm(false);
    } catch (err: any) {
      console.error('Error creating service:', err);
      setActionError(`${T('Erreur lors de la création du service', 'خطأ في إنشاء الخدمة')} : ${err?.message || err}`);
    } finally {
      setCreating(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteConfirmation) return;
    setDeletingService(true);
    try {
      await DatabaseService.deleteService(deleteConfirmation.serviceId);
      const removed = services.find(s => s.id === deleteConfirmation.serviceId);
      setServices(prev => prev.filter(s => s.id !== deleteConfirmation.serviceId));
      if (removed) {
        setFormData(prev => ({
          ...prev,
          step5: { ...prev.step5, additionalServices: (prev.step5?.additionalServices || []).filter((s: any) => !servicesEqual(removed, s)) },
        }));
      }
      setDeleteConfirmation(null);
    } catch (err: any) {
      console.error('Error deleting service:', err);
      setActionError(`${T('Erreur lors de la suppression du service', 'خطأ في حذف الخدمة')} : ${err?.message || err}`);
      setDeleteConfirmation(null);
    } finally {
      setDeletingService(false);
    }
  };

  const extras = selectedServices.filter((s: any) => !isAgencyDeliveryService(s));
  const extrasTotal = extras.reduce((sum: number, s: any) => sum + (Number(s.price) || 0), 0);

  const CATEGORIES: { value: string; fr: string; ar: string }[] = [
    { value: 'service', fr: 'Service', ar: 'خدمة' },
    { value: 'equipment', fr: 'Équipement', ar: 'معدات' },
    { value: 'insurance', fr: 'Assurance', ar: 'تأمين' },
    { value: 'decoration', fr: 'Décoration', ar: 'ديكور' },
  ];

  return (
    <div className="space-y-5">
      {showHeader && (
        <StepHeader
          icon={Sparkles}
          title={T('Services et chauffeur', 'الخدمات والسائق')}
          subtitle={T('Tout est facultatif.', 'كلها اختيارية.')}
        />
      )}

      <AnimatePresence>
        {actionError && <Notice tone="error" icon={AlertTriangle}>{actionError}</Notice>}
      </AnimatePresence>

      <Section
        title={T('Services supplémentaires', 'الخدمات الإضافية')}
        icon={Package}
        actions={<Button size="xs" variant="outline" icon={Plus} onClick={() => setShowNewServiceForm(true)}>{T('Nouveau service', 'خدمة جديدة')}</Button>}
      >
        <div className="p-4 sm:p-5">
          {loadingServices ? (
            <LoadingState message={T('Chargement des services…', 'جارٍ تحميل الخدمات…')} />
          ) : servicesError ? (
            <Notice tone="error" icon={AlertTriangle}>{T('Impossible de charger les services', 'تعذر تحميل الخدمات')} : {servicesError}</Notice>
          ) : services.length === 0 ? (
            <p className="flex items-center gap-1.5 text-[13px] text-saas-text-muted">
              <Info size={14} /> {T('Aucun service pour le moment : créez-en un avec « Nouveau service ».', 'لا توجد خدمات حاليًا: أنشئ واحدة عبر «خدمة جديدة».')}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {services.map(service => {
                const on = isSelected(service);
                return (
                  <div
                    key={service.id}
                    className={`ds-check-card ${on ? 'ds-check-card-on ds-check-success' : ''} !items-start !gap-1 !pe-1.5`}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => toggleService(service)}
                      className="flex flex-1 items-start gap-3 min-w-0 text-start"
                    >
                      <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        on ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-saas-border text-transparent'
                      }`}>
                        <Check size={12} strokeWidth={3} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[14px] font-bold text-saas-text-main">{service.name}</span>
                        {service.description && (
                          <span className="block text-[12px] text-saas-text-muted line-clamp-2">{service.description}</span>
                        )}
                        <span className="mt-1 block text-[13px] font-bold text-emerald-400 ds-num">{formatMoney(Number(service.price) || 0, 'DZD')}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteConfirmation({ serviceId: service.id, serviceName: service.name })}
                      title={T('Supprimer ce service', 'حذف هذه الخدمة')}
                      aria-label={T('Supprimer ce service', 'حذف هذه الخدمة')}
                      className="shrink-0 rounded-lg p-1.5 text-saas-text-muted opacity-60 transition hover:bg-red-500/10 hover:text-red-400 hover:opacity-100"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Section>

      <Section
        title={T('Chauffeur', 'السائق')}
        icon={User}
        actions={
          <Switch
            checked={driverOn}
            onChange={v => {
              setDriverOn(v);
              if (!v) applyDriver(null, 0);
            }}
            label={driverOn ? T('Avec chauffeur', 'مع سائق') : T('Sans chauffeur', 'بدون سائق')}
          />
        }
      >
        <Reveal open={driverOn}>
          <div className="p-4 sm:p-5 space-y-4">
            {loadingDrivers ? (
              <LoadingState message={T('Chargement des chauffeurs…', 'جارٍ تحميل السائقين…')} />
            ) : drivers.length === 0 ? (
              <Notice tone="info" icon={Info}>
                {T('Aucun chauffeur enregistré : ajoutez un membre de type « Chauffeur » dans Équipe.', 'لا يوجد سائق مسجل: أضف عضوًا من نوع «سائق» في الفريق.')}
              </Notice>
            ) : (
              <div role="radiogroup" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {drivers.map(driver => {
                  const on = assignedDriverId === driver.id;
                  return (
                    <button
                      key={driver.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => applyDriver(driver, Number(driverCaution) || 0)}
                      className={`ds-check-card ${on ? 'ds-check-card-on ds-check-primary' : ''} text-start`}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-saas-primary-via/15 font-bold text-saas-primary-via">
                        {(driver.fullName || '?').charAt(0).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-bold text-saas-text-main">{driver.fullName}</span>
                        {driver.phone && <span className="block text-[12px] text-saas-text-muted" dir="ltr">{driver.phone}</span>}
                      </span>
                      <RadioDot on={on} />
                    </button>
                  );
                })}
              </div>
            )}
            <Field
              label={T('Caution chauffeur (DA)', 'ضمان السائق (دج)')}
              hint={T(
                "Remboursable : elle n'entre pas dans le total. Pour facturer le chauffeur, cochez aussi le service correspondant ci-dessus.",
                'قابلة للاسترداد: لا تدخل في المجموع. لفوترة السائق، اختر أيضًا الخدمة المناسبة أعلاه.',
              )}
            >
              <Input
                type="number"
                min={0}
                inputMode="numeric"
                value={driverCaution}
                onChange={e => {
                  const v = e.target.value === '' ? '' : Math.max(0, Number(e.target.value) || 0);
                  setDriverCaution(v);
                  const current = drivers.find(d => d.id === assignedDriverId);
                  if (current) applyDriver(current, Number(v) || 0);
                }}
                placeholder="0"
                className="sm:max-w-xs"
              />
            </Field>
          </div>
        </Reveal>
        {!driverOn && (
          <p className="px-4 sm:px-5 py-4 text-[13px] text-saas-text-muted">
            {T('Le client conduit lui-même le véhicule.', 'العميل يقود المركبة بنفسه.')}
          </p>
        )}
      </Section>

      <AnimatePresence>
        {extras.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="ds-panel ds-panel-success"
          >
            <p className="ds-panel-title"><Receipt size={15} /> {T('Options retenues', 'الخيارات المختارة')}</p>
            <div className="mt-2 divide-y divide-saas-border">
              {extras.map((service: any, i: number) => (
                <div key={service.id || i} className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
                  <span className="truncate text-saas-text-main">{service.name || service.service_name}</span>
                  <span className="font-semibold text-saas-text-main ds-num">{formatMoney(Number(service.price) || 0, 'DZD')}</span>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-saas-border pt-2 text-[14px] font-bold text-saas-text-main">
              <span>{T('Total des options', 'مجموع الخيارات')}</span>
              <span className="ds-num">{formatMoney(extrasTotal, 'DZD')}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Modal
        open={showNewServiceForm}
        onClose={() => !creating && setShowNewServiceForm(false)}
        title={T('Nouveau service', 'خدمة جديدة')}
        subtitle={T('Ajouté au catalogue et sélectionné pour cette réservation.', 'تُضاف إلى الكتالوج وتُختار لهذا الحجز.')}
        icon={Plus}
        size="md"
        dismissable={!creating}
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowNewServiceForm(false)} disabled={creating}>{T('Annuler', 'إلغاء')}</Button>
            <Button
              icon={Check}
              onClick={createNewService}
              loading={creating}
              disabled={!newService.name.trim() || newService.price <= 0}
            >
              {T('Créer le service', 'إنشاء الخدمة')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={T('Catégorie', 'الفئة')}>
            <Select value={newService.category} onChange={e => setNewService(prev => ({ ...prev, category: e.target.value }))}>
              {CATEGORIES.map(c => <option key={c.value} value={c.value}>{T(c.fr, c.ar)}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={T('Nom du service', 'اسم الخدمة')} required>
              <Input value={newService.name} onChange={e => setNewService(prev => ({ ...prev, name: e.target.value }))} />
            </Field>
            <Field label={T('Prix (DA)', 'السعر (دج)')} required>
              <Input
                type="number"
                min={0}
                inputMode="numeric"
                value={newService.price || ''}
                onChange={e => setNewService(prev => ({ ...prev, price: Math.max(0, Number(e.target.value) || 0) }))}
              />
            </Field>
          </div>
          <Field label={T('Description (facultatif)', 'الوصف (اختياري)')}>
            <Textarea rows={3} value={newService.description} onChange={e => setNewService(prev => ({ ...prev, description: e.target.value }))} />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteConfirmation}
        onClose={() => !deletingService && setDeleteConfirmation(null)}
        onConfirm={confirmDelete}
        loading={deletingService}
        tone="danger"
        icon={Trash2}
        title={T('Supprimer ce service ?', 'حذف هذه الخدمة؟')}
        message={T(
          `« ${deleteConfirmation?.serviceName || ''} » sera retiré du catalogue des services.`,
          `سيتم حذف «${deleteConfirmation?.serviceName || ''}» من كتالوج الخدمات.`,
        )}
        confirmLabel={T('Supprimer', 'حذف')}
        cancelLabel={T('Annuler', 'إلغاء')}
      />
    </div>
  );
};

/* ══════════════════════════════════════════════════════════════════════════
   ÉTAPE 6 — TARIF ET PAIEMENT
   ══════════════════════════════════════════════════════════════════════════ */

/** Ajoute `n` jours à une date AAAA-MM-JJ, sans dépendre du fuseau horaire. */
const addDaysISO = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Ligne d'une décomposition de prix. */
const PriceLine: React.FC<{
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  strike?: boolean;
  tone?: 'success' | 'muted';
  strong?: boolean;
}> = ({ label, value, hint, strike, tone, strong }) => (
  <div className="flex items-start justify-between gap-3 py-2">
    <div className="min-w-0">
      <p className={`text-[13px] text-saas-text-main ${strong ? 'font-bold' : ''}`}>{label}</p>
      {hint && <p className="mt-0.5 text-[11px] text-saas-text-muted">{hint}</p>}
    </div>
    <span className={`shrink-0 text-[13px] ds-num ${strong ? 'font-bold' : 'font-semibold'} ${
      tone === 'success' ? 'text-saas-success-start' : tone === 'muted' ? 'text-saas-text-muted' : 'text-saas-text-main'
    } ${strike ? 'line-through' : ''}`}>
      {value}
    </span>
  </div>
);

/** Champ de montant, symbole monétaire en fin de champ. */
const MoneyInput = linkableControl<React.FC<React.InputHTMLAttributes<HTMLInputElement> & { symbol: string }>>(({
  symbol, className = '', ...rest
}) => (
  <div className="relative">
    <Input type="number" inputMode="decimal" min={0} {...rest} className={`!pe-11 text-end font-bold ds-num ${className}`} />
    <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[12px] font-bold text-saas-text-muted">
      {symbol}
    </span>
  </div>
));

/** Petit pictogramme de ligne d'option. */
const OptionIcon: React.FC<{ icon: React.ComponentType<{ size?: number; className?: string }> }> = ({ icon: Icon }) => (
  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-saas-primary-via/15 text-saas-primary-via">
    <Icon size={15} />
  </span>
);

/** Étape 5 complète : protection puis services et chauffeur (création et modification). */
export const Step5Options: React.FC<{
  lang: Language;
  formData: ReservationWizardData;
  setFormData: React.Dispatch<React.SetStateAction<ReservationWizardData>>;
}> = ({ lang, formData, setFormData }) => {
  const T = useT(lang);
  return (
    <div className="space-y-5">
      <StepHeader
        icon={Sparkles}
        title={T('Options de la location', 'خيارات الكراء')}
        subtitle={T('Protection, services et chauffeur : tout est facultatif.', 'الحماية والخدمات والسائق: كلها اختيارية.')}
      />
      <Step5ProtectionAssurance lang={lang} formData={formData} setFormData={setFormData} />
      <Step5AdditionalServices lang={lang} formData={formData} setFormData={setFormData} showHeader={false} />
    </div>
  );
};

export const Step6FinalPricing: React.FC<{
  lang: Language;
  formData: ReservationWizardData;
  setFormData: React.Dispatch<React.SetStateAction<ReservationWizardData>>;
  inspectionMode?: boolean;
  initialData?: Partial<ReservationDetails>;
  agencies: any[];
  // When true, hide the client information section (used when this step is shown
  // before the client has been selected in the alternative flow).
  hideClientInfo?: boolean;
}> = ({ lang, formData, setFormData, inspectionMode, initialData, agencies, hideClientInfo = false }) => {
  const T = useT(lang);
  // Véhicule de l'étape 2 (création) ou de la réservation (modification / inspection).
  const selectedCar = formData.step2?.selectedCar || (formData as any).car;

  const [tvaEnabled, setTvaEnabled] = useState(false);
  const [tvaRate, setTvaRate] = useState(19);
  const [paymentNotes, setPaymentNotes] = useState('');
  // Total forcé par l'agence. '' ⇒ on suit le total calculé.
  const [manualTotal, setManualTotal] = useState<number | ''>('');
  const [cautionEnabled, setCautionEnabled] = useState(true);
  const [editedDeposit, setEditedDeposit] = useState<number | ''>('');

  // Devise dans laquelle le client règle la location.
  const [paymentCurrency, setPaymentCurrency] = useState<Currency>('DZD');
  // Acompte saisi, exprimé dans `paymentCurrency`. '' ⇒ il suit le total.
  const [advanceInput, setAdvanceInput] = useState<number | ''>('');

  // Caution multi-devise
  const [cautionCurrency, setCautionCurrency] = useState<'DZD' | 'EUR'>('DZD');
  const [euroAmount, setEuroAmount] = useState<number | ''>('');
  // Peut être vidé pendant la saisie, d'où le '' — renormalisé à l'enregistrement.
  // Ce taux sert à la fois à la caution et à la conversion du total.
  const [euroRate, setEuroRate] = useState<number | ''>(() => Number((formData.step6 as any)?.euroRate) || DEFAULT_EUR_RATE);
  // Tant que l'agence n'a pas fixé son taux, on suit celui déduit du véhicule.
  // Initialisé dès le premier rendu : sinon l'effet de suggestion, exécuté dans
  // la même passe que la reprise des valeurs, écrasait le taux enregistré.
  const [rateTouched, setRateTouched] = useState(() => !!(formData.step6 as any)?.euroRate);

  // ── Livraison : interrupteur, montant (3 000 DA par défaut) et lieu ────────
  // L'état est LOCAL puis remonté par l'effet de synchronisation : le montant
  // saisi n'est jamais écrasé par 0 (on ne relit `deliveryFee`, qui vaut 0 quand
  // la livraison est coupée, qu'en repli pour les anciennes réservations).
  const s6Seed: any = formData.step6 || {};
  const [deliveryOn, setDeliveryOn] = useState<boolean>(
    () => s6Seed.deliveryEnabled ?? (Number(s6Seed.deliveryFee) || 0) > 0,
  );
  const [deliveryAmount, setDeliveryAmount] = useState<number | ''>(() => {
    const saved = s6Seed.deliveryAmount ?? (Number(s6Seed.deliveryFee) || undefined);
    return saved === undefined || saved === null || saved === '' ? DELIVERY_DEFAULT_FEE_DZD : Math.max(0, Number(saved) || 0);
  });
  const deliveryFee: number = deliveryOn ? Math.max(0, Number(deliveryAmount) || 0) : 0;
  const [placeMode, setPlaceMode] = useState<'agency' | 'manual'>(
    () => (s6Seed.deliveryPlace?.source === 'manual' ? 'manual' : 'agency'),
  );
  const [manualPlace, setManualPlace] = useState<string>(
    () => (s6Seed.deliveryPlace?.source === 'manual' ? s6Seed.deliveryPlace.label || '' : ''),
  );
  const [placeKindOverride, setPlaceKindOverride] = useState<PlaceKind | ''>(() => s6Seed.deliveryPlace?.kind || '');
  // Lieu « agence » déjà figé (réservation modifiée) : conservé tant que l'agence
  // de départ ne change pas, même si elle a été renommée depuis.
  const [frozenAgencyPlace] = useState(() => (
    s6Seed.deliveryPlace && s6Seed.deliveryPlace.source !== 'manual' && s6Seed.deliveryPlace.label
      ? { label: s6Seed.deliveryPlace.label as string, depId: formData.step1?.departureAgencyId || formData.step1?.departureAgency || '' }
      : null
  ));

  // ── Livraison d'agence (aller / retour) ─────────────────────────────────────
  // Calculée depuis les tarifs des agences de départ et de retour, puis librement
  // activable / ajustable ici. Recalculée si l'utilisateur change d'agence.
  const depAgencyId = formData.step1?.departureAgencyId || formData.step1?.departureAgency || '';
  const retAgencyId = formData.step1?.returnAgencyId || formData.step1?.returnAgency || depAgencyId;
  const agencyKey = `${depAgencyId}|${retAgencyId}`;
  const [agencyDelivery, setAgencyDelivery] = useState<AgencyDeliverySelection | null>(
    formData.step6?.agencyDelivery ?? null,
  );
  useEffect(() => {
    if (!agencies || agencies.length === 0 || !depAgencyId) return;
    const savedKey = formData.step6?.agencyDeliveryKey;
    if (formData.step6?.agencyDelivery && (savedKey === agencyKey || savedKey === undefined)) {
      // Sélection déjà faite (retour sur cette étape, ou réservation en édition).
      if (savedKey === undefined) {
        setFormData(prev => ({ ...prev, step6: { ...prev.step6, agencyDeliveryKey: agencyKey } }));
      }
      return;
    }
    setAgencyDelivery(defaultDeliveryForAgencies(agencies, depAgencyId, retAgencyId));
    setFormData(prev => ({ ...prev, step6: { ...prev.step6, agencyDeliveryKey: agencyKey } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agencies, agencyKey]);
  const updateDeliveryLeg = (leg: 'aller' | 'retour', patch: Partial<AgencyDeliverySelection['aller']>) =>
    setAgencyDelivery(prev => (prev ? { ...prev, [leg]: { ...prev[leg], ...patch } } : prev));

  // Assurance Serenity : l'éditeur a été retiré, mais la valeur enregistrée est
  // conservée telle quelle pour les réservations existantes.
  const [assuranceEnabled, setAssuranceEnabled] = useState(false);
  const [assurancePercentage, setAssurancePercentage] = useState<number | ''>('');

  const hasInitialized = useRef(false);
  const [checkSavedTotal, setCheckSavedTotal] = useState(false);
  const tvaRates = [0, 9, 19, 21];

  // Reprise des valeurs déjà saisies (retour sur l'étape) ou enregistrées (modification).
  useEffect(() => {
    if ((formData as any).id && hasInitialized.current) hasInitialized.current = false;
    if (hasInitialized.current || !formData.step6) return;
    hasInitialized.current = true;
    const s6: any = formData.step6;

    setTvaEnabled(!!s6.tvaApplied);
    setTvaRate(Number(s6.tvaRate) || 19);
    setPaymentNotes(s6.paymentNotes || '');
    if (s6.cautionEnabled === false) setCautionEnabled(false);

    const savedPaymentCurrency: Currency = s6.paymentCurrency === 'EUR' ? 'EUR' : 'DZD';
    setPaymentCurrency(savedPaymentCurrency);
    const savedRate = s6.euroRate || DEFAULT_EUR_RATE;
    setManualTotal(s6.isManualTotal && s6.totalPrice ? fromDzd(Number(s6.totalPrice), savedPaymentCurrency, savedRate) : '');

    // L'acompte est stocké en DZD ; on le réaffiche dans la devise de règlement.
    // Un acompte explicitement fixé (même à 0) est conservé tel quel.
    const savedAdvance = s6.advancePayment;
    const explicitAdvance = s6.advanceIsAuto === false;
    setAdvanceInput(
      savedAdvance === undefined || savedAdvance === null || (savedAdvance === 0 && !explicitAdvance)
        ? ''
        : fromDzd(Number(savedAdvance), savedPaymentCurrency, savedRate),
    );

    setCautionCurrency(s6.cautionCurrency === 'EUR' ? 'EUR' : 'DZD');
    setEuroAmount(s6.euroAmount === undefined || s6.euroAmount === null ? '' : s6.euroAmount);
    setEuroRate(savedRate);
    // Un taux déjà négocié fait foi : il ne doit pas être écrasé par celui du véhicule.
    if (s6.euroRate) setRateTouched(true);

    setAssuranceEnabled(!!s6.assuranceEnabled);
    setAssurancePercentage(s6.assurancePercentage || '');
    // Réservation existante : son total n'est « forcé » que s'il diffère du calcul
    // (vérifié au rendu suivant, une fois toutes les valeurs reprises).
    if ((formData as any).id && s6.isManualTotal) setCheckSavedTotal(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [(formData as any).id]);

  // Caution : celle déjà saisie pour CE véhicule, sinon celle de sa fiche.
  useEffect(() => {
    const s6: any = formData.step6 || {};
    const saved = s6.caution_amount_dzd ?? formData.deposit;
    const sameCar = !s6.cautionCarId || s6.cautionCarId === selectedCar?.id;
    if (saved !== undefined && saved !== null && saved !== '' && sameCar) {
      setEditedDeposit(Number(saved) || 0);
    } else if (selectedCar) {
      setEditedDeposit(Number(selectedCar.deposit) || 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCar?.id]);

  // Caution saisie en euros : sa contre-valeur en dinars suit le montant et le taux.
  useEffect(() => {
    if (cautionCurrency === 'EUR' && euroAmount !== '' && euroRate) {
      setEditedDeposit(Math.round(Number(euroAmount) * Number(euroRate)));
    }
  }, [cautionCurrency, euroAmount, euroRate]);

  // Une location rendue le jour même compte pour 1 jour (l'ancien calcul donnait 0 ⇒ prix nul).
  const days = rentalDays(formData.step1?.departureDate, formData.step1?.returnDate);

  // Lieu de livraison et payeur — règle unique getFeePayer(lieu, jours).
  const agencyPlace = frozenAgencyPlace && frozenAgencyPlace.depId === depAgencyId
    ? frozenAgencyPlace.label
    : agencyPlaceLabel(agencyById(agencies, depAgencyId)) || formData.step1?.departureLocation || '';
  const deliveryPlace: DeliveryPlace = placeMode === 'manual'
    ? { label: manualPlace.trim(), kind: placeKindOverride || undefined, source: 'manual' }
    : { label: agencyPlace, kind: placeKindOverride || undefined, source: 'agency' };
  const detectedPlaceKind = resolvePlaceKind({ label: deliveryPlace.label });
  const placeKind = resolvePlaceKind(deliveryPlace);
  const deliveryPayer = getFeePayer(deliveryPlace, days);
  const isOwnerPayingDelivery = days > 0 && deliveryPayer === 'owner';

  // ── Taux de change déduit du véhicule ───────────────────────────────────────
  const suggestedRate = impliedEurRate(selectedCar);
  useEffect(() => {
    if (rateTouched || suggestedRate === null) return;
    setEuroRate(suggestedRate);
  }, [suggestedRate, rateTouched]);

  // ── Tarifs unitaires dans la devise de règlement ────────────────────────────
  const rate = safeRate(euroRate);
  const dzdUnit = carUnitPrices(selectedCar, 'DZD', rate);
  const eurUnit = carUnitPrices(selectedCar, 'EUR', rate);
  const unit = paymentCurrency === 'EUR' ? eurUnit : dzdUnit;
  /** Formate un montant déjà exprimé dans la devise de règlement. */
  const fmt = (amount: number) => formatMoney(amount, paymentCurrency);
  /** Formate un montant stocké en DZD, converti vers la devise de règlement. */
  const fmtDzd = (dzd: number) => fmt(fromDzd(dzd, paymentCurrency, rate));

  // Prix de base : mois → semaines → jours, avec remontée au forfait supérieur
  // dès qu'un reliquat coûterait plus cher (cf. rentalPricing).
  const priceBreakdown = computeRentalBasePrice(days, unit);
  const months = priceBreakdown.months;
  const weeks = priceBreakdown.weeks;
  const remainingDays = priceBreakdown.days;
  const monthlyPrice = priceBreakdown.monthsPrice;
  const weeklyPrice = priceBreakdown.weeksPrice;
  const remainingPrice = priceBreakdown.daysPrice;
  const calculatedBasePrice = roundIn(priceBreakdown.total, paymentCurrency);

  // Décomposition BRUTE de la durée (semaines + jours), éditable plus bas.
  const durationWeeks = Math.floor(days / 7);
  const durationRemainingDays = days % 7;

  // Les extras sont saisis en dinars : convertis vers la devise de règlement.
  const regularServices = (formData.step5?.additionalServices || []).filter(sv => !isAgencyDeliveryService(sv));
  const priceServices = regularServices.filter(sv => !isDriverLine(sv));
  const driverLine: any = regularServices.find(isDriverLine);
  const servicesTotalDzd = regularServices.reduce((sum, s) => sum + (Number(s.price) || 0), 0);
  const agencyDeliveryDzd = deliverySelectionTotal(agencyDelivery);
  const agencyDeliveryAmount = fromDzd(agencyDeliveryDzd, paymentCurrency, rate);
  const servicesTotal = fromDzd(servicesTotalDzd, paymentCurrency, rate);
  // Assurance de protection : prix/jour × nombre de jours
  const protectionAssuranceCostDzd = formData.protectionAssurance
    ? Math.round((formData.protectionAssurance.pricePerDay || 0) * days)
    : 0;
  const protectionAssuranceCost = fromDzd(protectionAssuranceCostDzd, paymentCurrency, rate);

  const subtotal = calculatedBasePrice + servicesTotal + protectionAssuranceCost;
  const tvaAmount = roundIn(tvaEnabled ? (subtotal * tvaRate) / 100 : 0, paymentCurrency);
  const deliveryFeeAmountDzd = deliveryFee;
  const deliveryFeeAmount = fromDzd(deliveryFeeAmountDzd, paymentCurrency, rate);
  // Livraison / restitution facturées au client sous le seuil uniquement ; au-delà,
  // prises en charge par le propriétaire. Dans les deux cas, acquises à l'agence.
  const clientDeliveryFee = isOwnerPayingDelivery ? 0 : deliveryFeeAmount;
  const clientAgencyDeliveryAmount = isOwnerPayingDelivery ? 0 : agencyDeliveryAmount;
  const deliveryFeesTotalAmount = deliveryFeeAmount + agencyDeliveryAmount;

  /** Total calculé, dans la devise de règlement. */
  const computedPrice = Math.max(
    0,
    roundIn(subtotal + tvaAmount + clientDeliveryFee + clientAgencyDeliveryAmount, paymentCurrency),
  );
  useEffect(() => {
    if (!checkSavedTotal) return;
    setCheckSavedTotal(false);
    const tolerance = paymentCurrency === 'EUR' ? 0.01 : 1;
    if (manualTotal !== '' && Math.abs(Number(manualTotal) - computedPrice) < tolerance) setManualTotal('');
  }, [checkSavedTotal, manualTotal, computedPrice, paymentCurrency]);
  const isManualTotal = manualTotal !== '';
  /** Total retenu, dans la devise de règlement. */
  const totalPrice = isManualTotal ? Math.max(0, Number(manualTotal)) : computedPrice;
  /** Le DZD reste la devise de référence en base. */
  const totalPriceDzd = toDzd(totalPrice, paymentCurrency, rate);

  const deposit = editedDeposit !== '' ? Number(editedDeposit) : (Number(selectedCar?.deposit) || 0);

  // ── Acompte / reste à payer, dans la devise de règlement ────────────────────
  // Réservation existante : l'encaissé vient des paiements enregistrés (gérés
  // depuis la fiche, onglet Paiements). Le ressaisir ici ferait diverger
  // `advance_payment` de la somme des paiements.
  const existingReservation = !!(formData as any).id;
  const recordedPayments: any[] = (formData as any).payments || [];
  const paidSoFarDzd = recordedPayments.length > 0
    ? recordedPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    : Number((formData as any).advancePayment) || 0;
  const advancePayment = existingReservation
    ? fromDzd(paidSoFarDzd, paymentCurrency, rate)
    : advanceInput === '' ? totalPrice : Math.min(totalPrice, Math.max(0, Number(advanceInput)));
  const remainingPayment = Math.max(0, roundIn(totalPrice - advancePayment, paymentCurrency));
  const advancePaymentDzd = existingReservation ? paidSoFarDzd : toDzd(advancePayment, paymentCurrency, rate);
  const remainingPaymentDzd = Math.max(0, totalPriceDzd - advancePaymentDzd);

  // Assurance Serenity : conservée pour les réservations déjà enregistrées.
  const assuranceAmount = assuranceEnabled && assurancePercentage !== ''
    ? Math.round(totalPriceDzd * (Number(assurancePercentage) / 100))
    : 0;
  const finalTotal = totalPriceDzd + assuranceAmount;

  /** Bascule de devise : les montants déjà saisis sont convertis, pas réinterprétés. */
  const switchPaymentCurrency = (next: Currency) => {
    if (next === paymentCurrency) return;
    const convert = (v: number) => roundIn(next === 'EUR' ? Number(v) / rate : Number(v) * rate, next);
    if (manualTotal !== '') setManualTotal(convert(Number(manualTotal)));
    if (advanceInput !== '') setAdvanceInput(convert(Number(advanceInput)));
    setPaymentCurrency(next);
  };

  const cautionDzd = cautionCurrency === 'EUR' && euroAmount !== '' && euroRate
    ? Math.round(Number(euroAmount) * Number(euroRate))
    : (editedDeposit !== '' ? Number(editedDeposit) : deposit);

  // Valeurs remontées vers l'assistant (le DZD est la référence en base).
  useEffect(() => {
    setFormData(prev => ({
      ...prev,
      step6: {
        ...prev.step6,
        totalPrice: totalPriceDzd,
        isManualTotal,
        manualTotal,
        tvaApplied: tvaEnabled,
        tvaRate,
        tvaAmount: toDzd(tvaAmount, paymentCurrency, rate),
        deliveryFee: deliveryFeeAmountDzd,
        deliveryEnabled: deliveryOn,
        deliveryAmount: Math.max(0, Number(deliveryAmount) || 0),
        deliveryPlace,
        agencyDelivery: agencyDelivery ?? undefined,
        additionalFees: prev.step6?.additionalFees ?? prev.additionalFees,
        advancePayment: advancePaymentDzd,
        advanceIsAuto: advanceInput === '',
        remainingPayment: remainingPaymentDzd,
        paymentNotes,
        cautionEnabled,
        paymentCurrency,
        totalPriceEur: paymentCurrency === 'EUR' ? totalPrice : undefined,
        advancePaymentEur: paymentCurrency === 'EUR' ? advancePayment : undefined,
        remainingPaymentEur: paymentCurrency === 'EUR' ? remainingPayment : undefined,
        cautionCurrency,
        euroAmount,
        // Un champ vidé pendant la saisie ne doit pas écraser le taux enregistré.
        euroRate: euroRate === '' ? undefined : euroRate,
        assuranceEnabled,
        assurancePercentage,
        assuranceAmount,
        finalTotal,
        caution_amount_dzd: cautionDzd,
        cautionCarId: selectedCar?.id,
      },
      deposit,
      totalPrice: totalPriceDzd,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalPriceDzd, isManualTotal, manualTotal, tvaEnabled, tvaRate, tvaAmount, deliveryFeeAmountDzd, agencyDelivery,
    deliveryOn, deliveryAmount, deliveryPlace.label, deliveryPlace.kind, deliveryPlace.source,
    cautionEnabled, cautionCurrency, euroAmount, euroRate, assuranceEnabled, assurancePercentage, assuranceAmount,
    finalTotal, deposit, cautionDzd, paymentCurrency, advancePaymentDzd, remainingPaymentDzd, advanceInput, paymentNotes, selectedCar?.id]);

  // ── Disponibilité sur la période (la durée est modifiable ici) ──────────────
  const s1: any = formData.step1 || {};
  // Création ou modification : la réservation modifiée ne compte pas contre elle-même.
  const checkConflicts = !inspectionMode;
  const editedReservationId: string | undefined = (formData as any).id || undefined;
  const [periodConflict, setPeriodConflict] = useState(false);
  useEffect(() => {
    if (!checkConflicts || !selectedCar?.id || !s1.departureDate || !s1.returnDate) {
      setPeriodConflict(false);
      return;
    }
    let cancelled = false;
    DatabaseService.getAvailableCars(s1.departureDate, s1.returnDate, editedReservationId)
      .then(cars => { if (!cancelled) setPeriodConflict(!(cars || []).some((c: Car) => c.id === selectedCar.id)); })
      .catch(() => { if (!cancelled) setPeriodConflict(false); });
    return () => { cancelled = true; };
  }, [checkConflicts, editedReservationId, selectedCar?.id, s1.departureDate, s1.returnDate]);

  /** Change la durée : la date de retour est recalculée depuis le départ. */
  const setDuration = (weeksValue: number, daysValue: number) => {
    const total = Math.max(0, weeksValue) * 7 + Math.min(6, Math.max(0, daysValue));
    if (total <= 0 || !s1.departureDate) return;
    setFormData(prev => ({
      ...prev,
      step1: { ...prev.step1, returnDate: addDaysISO(prev.step1.departureDate, total) },
    }));
  };

  // ── Libellés du récapitulatif ───────────────────────────────────────────────
  const client = formData.step4?.selectedClient || (formData as any).client;
  const acceptedWebOrder = !!(inspectionMode && initialData && (initialData as any).status === 'accepted');
  const depAgency = agencyById(agencies, acceptedWebOrder ? (initialData as any).departure_agency_id : s1.departureAgencyId);
  const retAgency = agencyById(
    agencies,
    acceptedWebOrder ? (initialData as any).return_agency_id : (s1.returnAgencyId || s1.departureAgencyId),
  );
  const unknown = T('Non spécifié', 'غير محدد');
  const depLabel = depAgency?.name || s1.departureLocation || unknown;
  const retLabel = retAgency?.name || s1.returnLocation || s1.departureLocation || unknown;
  const billing = [
    months > 0 ? `${months} ${T('mois', 'شهر')}` : null,
    weeks > 0 ? `${weeks} ${T(weeks > 1 ? 'semaines' : 'semaine', 'أسبوع')}` : null,
    remainingDays > 0 ? `${remainingDays} ${T(remainingDays > 1 ? 'jours' : 'jour', 'يوم')}` : null,
  ].filter(Boolean).join(' + ') || '—';
  const payerNote = isOwnerPayingDelivery
    ? T(
      `Aéroport d’Alger et ${days} jours (${DELIVERY_OWNER_THRESHOLD_DAYS} ou plus) : le propriétaire paie. Non facturée au client, retirée de la part du propriétaire et conservée par ${agencyLabel('fr')}.`,
      `مطار الجزائر و${days} يوم (${DELIVERY_OWNER_THRESHOLD_DAYS} أو أكثر): المالك يدفع. لا تُفوتر على العميل، تُخصم من حصة المالك وتبقى لـ ${agencyLabel('ar')}.`,
    )
    : placeKind === 'main_airport'
      ? T(
        `Aéroport d’Alger, moins de ${DELIVERY_OWNER_THRESHOLD_DAYS} jours : le client paie, ajoutée au total.`,
        `مطار الجزائر، أقل من ${DELIVERY_OWNER_THRESHOLD_DAYS} أيام: العميل يدفع، تُضاف إلى المجموع.`,
      )
      : T(
        `${placeKindLabel(placeKind, 'fr')} : le client paie quelle que soit la durée, ajoutée au total.`,
        `${placeKindLabel(placeKind, 'ar')}: العميل يدفع مهما كانت المدة، تُضاف إلى المجموع.`,
      );
  const showAgencyDelivery = !!agencyDelivery && (
    agencyDelivery.aller.amount > 0 || agencyDelivery.retour.amount > 0 || agencyDelivery.aller.enabled || agencyDelivery.retour.enabled
  );
  const paidPct = totalPrice > 0 ? Math.min(100, (advancePayment / totalPrice) * 100) : 0;
  const currencyOptions = [
    { value: 'DZD' as Currency, label: 'DZD · DA' },
    { value: 'EUR' as Currency, label: 'EUR · €' },
  ];
  const optionsTotal = servicesTotal + protectionAssuranceCost;
  const adjustment = roundIn(totalPrice - computedPrice, paymentCurrency);

  const handleRateInput = (raw: string) => {
    setRateTouched(true);
    const v = raw.trim();
    if (v === '') { setEuroRate(''); return; }
    const n = parseFloat(v);
    if (!isNaN(n) && n > 0) setEuroRate(n);
  };

  const deliveryFeesTotalDzd = deliveryFeeAmountDzd + agencyDeliveryDzd;
  const nights = `${days} ${T(days > 1 ? 'jours' : 'jour', 'يوم')}`;
  const payerTone = isOwnerPayingDelivery ? 'success' : 'info';

  return (
    <div className="space-y-5">
      {!selectedCar && (
        <Notice tone="warning" icon={AlertTriangle}>
          <span className="font-bold">{T('Aucun véhicule sélectionné', 'لم يتم اختيار مركبة')}</span>
          <span className="block mt-0.5">
            {T("Revenez à l'étape 2 : sans véhicule, les tarifs et le total restent à zéro.", 'ارجع إلى الخطوة 2: بدون مركبة، تبقى الأسعار والمجموع صفرًا.')}
          </span>
        </Notice>
      )}

      {/* ── Bandeau : véhicule, durée, payeur de la livraison, total, devise ── */}
      <section className="relative overflow-hidden rounded-3xl bg-linear-to-br from-saas-primary-start via-saas-primary-via to-saas-primary-end p-4 sm:p-6 text-white shadow-xl">
        <span aria-hidden className="pointer-events-none absolute -end-16 -top-20 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <div className="relative grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-5 lg:items-center">
          <div className="flex items-center gap-4 min-w-0">
            {selectedCar && (
              <CarPicture
                src={selectedCar.images?.[0]}
                alt={`${selectedCar.brand} ${selectedCar.model}`}
                className="h-16 w-24 sm:h-20 sm:w-28 shrink-0 rounded-2xl ring-2 ring-white/25"
              />
            )}
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/70">{T('Tarif et paiement', 'السعر والدفع')}</p>
              <h3 className="truncate font-display text-xl sm:text-2xl font-bold leading-tight">
                {selectedCar ? `${selectedCar.brand} ${selectedCar.model}` : T('Véhicule à choisir', 'مركبة غير محددة')}
              </h3>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px] font-semibold">
                <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1"><Hourglass size={12} /> {nights}</span>
                {deliveryFeesTotalDzd > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1">
                    <Truck size={12} />
                    {isOwnerPayingDelivery
                      ? T('Livraison payée par le propriétaire', 'التوصيل على حساب المالك')
                      : T('Livraison payée par le client', 'التوصيل على حساب العميل')}
                  </span>
                )}
                {isManualTotal && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1"><PenLine size={12} /> {T('Montant forcé', 'مبلغ يدوي')}</span>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-col items-start lg:items-end gap-2">
            <motion.p
              key={totalPrice}
              initial={{ opacity: 0.4, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              className="font-display text-3xl sm:text-4xl font-bold leading-none ds-num"
            >
              {fmt(totalPrice)}
            </motion.p>
            {paymentCurrency === 'EUR' && <p className="text-[12px] text-white/80 ds-num">≈ {formatMoney(totalPriceDzd, 'DZD')}</p>}
            <div className="rounded-xl bg-white/95 p-0.5 text-saas-text-main">
              <SegmentedTabs size="sm" options={currencyOptions} value={paymentCurrency} onChange={switchPaymentCurrency} />
            </div>
          </div>
        </div>
        <Reveal open={paymentCurrency === 'EUR'}>
          <div className="relative mt-4 flex flex-wrap items-end gap-3 rounded-2xl bg-white/95 p-3 text-saas-text-main">
            <Field label={T('Taux de change (DA / €)', 'سعر الصرف (دج / €)')} className="w-44">
              <Input
                type="number"
                inputMode="decimal"
                min={1}
                step="0.01"
                value={euroRate}
                placeholder={String(DEFAULT_EUR_RATE)}
                onChange={e => handleRateInput(e.target.value)}
                className="text-end font-bold ds-num"
              />
            </Field>
            {suggestedRate !== null && (
              rateTouched && euroRate !== suggestedRate ? (
                <Button size="xs" variant="ghost" icon={RotateCcw} onClick={() => { setRateTouched(false); setEuroRate(suggestedRate); }}>
                  {T(`Taux du véhicule (${suggestedRate})`, `سعر المركبة (${suggestedRate})`)}
                </Button>
              ) : (
                <Badge tone="success">{T('Déduit des tarifs du véhicule', 'مستنتج من أسعار المركبة')}</Badge>
              )
            )}
          </div>
        </Reveal>
      </section>

      {/* ── Client, véhicule, trajet ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {!hideClientInfo && (
          <div className="ds-card p-4 min-w-0"><div className="flex items-center gap-3 min-w-0">
            {client?.profilePhoto ? (
              <img src={client.profilePhoto} alt="" referrerPolicy="no-referrer" className="h-11 w-11 shrink-0 rounded-full object-cover" />
            ) : (
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-saas-primary-via/15 font-display text-[14px] font-bold text-saas-primary-via">
                {client ? `${(client.firstName || '?')[0] || ''}${(client.lastName || '')[0] || ''}`.toUpperCase() : <User size={16} />}
              </span>
            )}
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Client', 'العميل')}</p>
              <p className="truncate text-[14px] font-bold text-saas-text-main">{client ? `${client.firstName} ${client.lastName}` : '—'}</p>
              <p className="truncate text-[12px] text-saas-text-muted" dir="auto">{[client?.phone, client?.email].filter(Boolean).join(' · ') || '—'}</p>
            </div>
          </div></div>
        )}
        <div className="ds-card p-4 min-w-0"><div className="flex items-center gap-3 min-w-0">
          <OptionIcon icon={CarFront} />
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Véhicule', 'المركبة')}</p>
            <p className="truncate text-[14px] font-bold text-saas-text-main">{selectedCar ? `${selectedCar.brand} ${selectedCar.model}` : '—'}</p>
            <p className="truncate text-[12px] text-saas-text-muted" dir="auto">
              {[selectedCar?.registration, selectedCar?.energy, selectedCar?.transmission].filter(Boolean).join(' · ') || '—'}
            </p>
          </div>
        </div></div>
        <div className={`ds-card p-4 min-w-0 ${hideClientInfo ? 'md:col-span-2' : ''}`}><div className="flex items-center gap-3 min-w-0">
          <OptionIcon icon={MapPin} />
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Trajet', 'الرحلة')}</p>
            <p className="truncate text-[13px] font-bold text-saas-text-main">{depLabel} → {retLabel}</p>
            <p className="truncate text-[12px] text-saas-text-muted">
              {fmtDay(s1.departureDate)}{s1.departureTime ? ` · ${fmtHour(s1.departureTime)}` : ''} → {fmtDay(s1.returnDate)}{s1.returnTime ? ` · ${fmtHour(s1.returnTime)}` : ''}
            </p>
          </div>
        </div></div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
        {/* ── Colonne gauche : prix, services, livraison, TVA, caution ── */}
        <div className="space-y-5 min-w-0">
          <Section
            title={T('Prix de location', 'سعر الكراء')}
            icon={CarFront}
            actions={<Badge tone="primary"><span className="ds-num">{days}</span> {T(days > 1 ? 'jours' : 'jour', 'يوم')}</Badge>}
          >
            <div className="p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Field label={T('Semaines', 'أسابيع')}>
                  <Input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={durationWeeks}
                    disabled={!s1.departureDate}
                    onChange={e => setDuration(Number(e.target.value) || 0, durationRemainingDays)}
                    className="text-center font-bold ds-num"
                  />
                </Field>
                <Field label={T('Jours', 'أيام')}>
                  <Input
                    type="number"
                    min={0}
                    max={6}
                    inputMode="numeric"
                    value={durationRemainingDays}
                    disabled={!s1.departureDate}
                    onChange={e => setDuration(durationWeeks, Number(e.target.value) || 0)}
                    className="text-center font-bold ds-num"
                  />
                </Field>
                <div className="ds-well col-span-2 px-3 py-2.5 min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Facturation', 'الفوترة')}</p>
                  <p className="truncate text-[14px] font-bold text-saas-text-main">{billing}</p>
                  <p className="truncate text-[11px] text-saas-text-muted">{T('Modifier la durée déplace la date de retour.', 'تعديل المدة يغيّر تاريخ العودة.')}</p>
                </div>
              </div>
              <AnimatePresence>
                {periodConflict && (
                  <Notice tone="error" icon={AlertTriangle}>
                    {T(
                      "Ce véhicule est déjà réservé sur une partie de la nouvelle période : raccourcissez la durée ou choisissez un autre véhicule à l'étape 2.",
                      'هذه المركبة محجوزة في جزء من الفترة الجديدة: قلّص المدة أو اختر مركبة أخرى في الخطوة 2.',
                    )}
                  </Notice>
                )}
              </AnimatePresence>
              {selectedCar && (
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { label: T('Jour', 'يوم'), dzd: dzdUnit.day, eur: eurUnit.day, explicit: selectedCar.priceDayEur !== undefined },
                    { label: T('Semaine', 'أسبوع'), dzd: dzdUnit.week, eur: eurUnit.week, explicit: selectedCar.priceWeekEur !== undefined },
                    { label: T('Mois', 'شهر'), dzd: dzdUnit.month, eur: eurUnit.month, explicit: selectedCar.priceMonthEur !== undefined },
                  ]).map(row => (
                    <div key={row.label} className="ds-well px-2 py-2.5 text-center min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{row.label}</p>
                      <p className={`truncate text-[14px] font-bold ds-num ${paymentCurrency === 'DZD' ? 'text-saas-text-main' : 'text-saas-text-muted'}`}>
                        {formatMoney(row.dzd || 0, 'DZD')}
                      </p>
                      <p
                        className={`truncate text-[12px] font-semibold ds-num ${paymentCurrency === 'EUR' ? 'text-saas-warning-start' : 'text-saas-text-muted'}`}
                        title={row.explicit
                          ? T('Tarif en euros défini pour ce véhicule', 'سعر باليورو محدد لهذه المركبة')
                          : T(`Converti au taux de ${rate} DA/€`, `محول بسعر ${rate} د.ج/€`)}
                      >
                        {!row.explicit && '≈ '}{formatMoney(row.eur || 0, 'EUR')}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              <div className="divide-y divide-saas-border">
                {months > 0 && (
                  <PriceLine label={`${months} ${T('mois', 'شهر')} × ${fmt(unit.month)}`} value={fmt(monthlyPrice)} />
                )}
                {weeks > 0 && (
                  <PriceLine label={`${weeks} ${T(weeks > 1 ? 'semaines' : 'semaine', 'أسبوع')} × ${fmt(unit.week)}`} value={fmt(weeklyPrice)} />
                )}
                {remainingDays > 0 && (
                  <PriceLine
                    label={`${remainingDays} ${T(remainingDays > 1 ? 'jours' : 'jour', 'يوم')} × ${fmt(priceBreakdown.dayRate)}`}
                    hint={priceBreakdown.extraDaysAtMonthRate ? T('Jours supplémentaires au tarif mensuel ÷ 30', 'أيام إضافية بالسعر الشهري ÷ 30') : undefined}
                    value={fmt(remainingPrice)}
                  />
                )}
                <PriceLine strong label={T('Sous-total véhicule', 'المجموع الفرعي للمركبة')} value={fmt(calculatedBasePrice)} />
              </div>
            </div>
          </Section>

          <Section title={T('Services', 'الخدمات')} icon={Sparkles}>
            <div className="p-4 sm:p-5">
              {priceServices.length > 0 || formData.protectionAssurance || driverLine ? (
                <div className="divide-y divide-saas-border">
                  {priceServices.map((service: any, i: number) => (
                    <PriceLine key={service.id || i} label={service.name || service.service_name} value={fmtDzd(Number(service.price) || 0)} />
                  ))}
                  {driverLine && (
                    <PriceLine
                      label={<span className="inline-flex items-center gap-1.5"><User size={13} className="text-saas-primary-via" /> {driverLine.name || driverLine.service_name}</span>}
                      hint={Number(driverLine.driver_caution) > 0 ? `${T('Caution chauffeur', 'ضمان السائق')} : ${formatMoney(Number(driverLine.driver_caution), 'DZD')}` : undefined}
                      value={fmtDzd(Number(driverLine.price) || 0)}
                    />
                  )}
                  {formData.protectionAssurance && (
                    <PriceLine
                      label={<span className="inline-flex items-center gap-1.5"><ShieldCheck size={13} className="text-saas-primary-via" /> {formData.protectionAssurance.name}</span>}
                      hint={`${fmtDzd(formData.protectionAssurance.pricePerDay || 0)} / ${T('jour', 'يوم')} × ${days}`}
                      value={fmt(protectionAssuranceCost)}
                    />
                  )}
                  <PriceLine strong label={T('Total des services', 'مجموع الخدمات')} value={fmt(optionsTotal)} />
                </div>
              ) : (
                <p className="flex items-center gap-1.5 text-[13px] text-saas-text-muted">
                  <Info size={14} className="shrink-0" />
                  {T("Aucun service choisi à l'étape 5.", 'لم يتم اختيار أي خدمة في الخطوة 5.')}
                </p>
              )}
            </div>
          </Section>

          <Section
            title={T('Livraison', 'التوصيل')}
            icon={Truck}
            actions={
              <Switch
                checked={deliveryOn}
                onChange={setDeliveryOn}
                label={deliveryOn ? T('Activée', 'مفعّلة') : T('Désactivée', 'معطّلة')}
              />
            }
          >
            <div className="p-4 sm:p-5 space-y-4">
              <Reveal open={deliveryOn}>
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_200px] gap-3">
                    <Field
                      label={T('Lieu de livraison', 'مكان التوصيل')}
                      hint={placeMode === 'agency'
                        ? T('Repris de l’agence de départ.', 'مأخوذ من وكالة المغادرة.')
                        : T('Saisi à la main (ex. « Aéroport Houari Boumediene, Alger »).', 'مُدخل يدويًا (مثال: « مطار هواري بومدين، الجزائر »).')}
                    >
                      <div className="space-y-2">
                        <SegmentedTabs
                          size="sm"
                          options={[
                            { value: 'agency' as const, label: T('Agence de départ', 'وكالة المغادرة') },
                            { value: 'manual' as const, label: T('Autre lieu', 'مكان آخر') },
                          ]}
                          value={placeMode}
                          onChange={setPlaceMode}
                        />
                        {placeMode === 'agency' ? (
                          <div className="ds-well flex min-h-[42px] items-center gap-2 px-3 text-[13px] font-semibold text-saas-text-main">
                            <Building2 size={14} className="shrink-0 text-saas-text-muted" />
                            <span className="truncate">{deliveryPlace.label || T('Aucune agence de départ', 'لا توجد وكالة مغادرة')}</span>
                          </div>
                        ) : (
                          <Input
                            value={manualPlace}
                            onChange={e => setManualPlace(e.target.value)}
                            placeholder={T('Aéroport, agence, adresse…', 'مطار، وكالة، عنوان…')}
                          />
                        )}
                      </div>
                    </Field>
                    <Field label={T('Montant (DA)', 'المبلغ (دج)')} hint={T(`Défaut : ${formatMoney(DELIVERY_DEFAULT_FEE_DZD, 'DZD')}`, `الافتراضي: ${formatMoney(DELIVERY_DEFAULT_FEE_DZD, 'DZD')}`)}>
                      <MoneyInput
                        symbol="DA"
                        step={100}
                        value={deliveryAmount}
                        onChange={e => {
                          const raw = e.target.value.trim();
                          if (raw === '') { setDeliveryAmount(''); return; }
                          setDeliveryAmount(Math.max(0, Number(raw) || 0));
                        }}
                        aria-label={T('Montant de la livraison (DA)', 'مبلغ التوصيل (دج)')}
                      />
                    </Field>
                  </div>
                  <Field
                    label={T('Type de lieu', 'نوع المكان')}
                    hint={T(`Détecté : ${placeKindLabel(detectedPlaceKind, 'fr')}. Forcez-le si le nom est ambigu.`, `المكتشف: ${placeKindLabel(detectedPlaceKind, 'ar')}. غيّره إذا كان الاسم غامضًا.`)}
                    className="sm:max-w-sm"
                  >
                    <Select value={placeKindOverride} onChange={e => setPlaceKindOverride(e.target.value as PlaceKind | '')}>
                      <option value="">{T('Automatique', 'تلقائي')} — {placeKindLabel(detectedPlaceKind, lang)}</option>
                      {PLACE_KINDS.map(k => <option key={k} value={k}>{placeKindLabel(k, lang)}</option>)}
                    </Select>
                  </Field>
                </div>
              </Reveal>

              {(deliveryOn || showAgencyDelivery) && days > 0 && (
                <div className={`ds-panel ${isOwnerPayingDelivery ? 'ds-panel-success' : 'ds-panel-info'}`} role="note">
                  <p className="ds-panel-title">
                    <Wallet size={15} />
                    {isOwnerPayingDelivery
                      ? T('Qui paie ? Le propriétaire du véhicule', 'من يدفع؟ مالك المركبة')
                      : T('Qui paie ? Le client', 'من يدفع؟ العميل')}
                  </p>
                  <p className="ds-panel-text">{payerNote}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge tone="neutral" icon={MapPin}>{placeKindLabel(placeKind, lang)}</Badge>
                    <Badge tone="neutral" icon={Hourglass}>{nights}</Badge>
                    <Badge tone={payerTone}>
                      {isOwnerPayingDelivery
                        ? T(`Offerte au client — ${formatMoney(deliveryFeesTotalDzd, 'DZD')} non facturés`, `مجانية للعميل — ${formatMoney(deliveryFeesTotalDzd, 'DZD')} غير مفوترة`)
                        : T(`+${formatMoney(deliveryFeesTotalDzd, 'DZD')} au total`, `+${formatMoney(deliveryFeesTotalDzd, 'DZD')} إلى المجموع`)}
                    </Badge>
                  </div>
                </div>
              )}

              {showAgencyDelivery && agencyDelivery && (
                <div className="ds-well p-3 sm:p-4 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <OptionIcon icon={Building2} />
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold text-saas-text-main">{T("Frais d'agence (aller / retour)", 'رسوم الوكالة (ذهاب / إياب)')}</p>
                      <p className="text-[11px] text-saas-text-muted">
                        {T(
                          "Proposés d'après les agences de départ et de retour ; même payeur que la livraison.",
                          'مقترحة حسب وكالتي الانطلاق والإرجاع؛ نفس دافع التوصيل.',
                        )}
                      </p>
                    </div>
                  </div>
                  {(['aller', 'retour'] as const).map(leg => {
                    const l = agencyDelivery[leg];
                    const legLabel = `${leg === 'aller' ? T('Aller', 'ذهاب') : T('Retour', 'إياب')}${l.agencyName ? ` · ${l.agencyName}` : ''}`;
                    return (
                      <div
                        key={leg}
                        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-saas-border px-3 py-2 transition-opacity ${
                          l.enabled ? 'bg-saas-surface' : 'opacity-60'
                        }`}
                      >
                        <Switch checked={l.enabled} onChange={v => updateDeliveryLeg(leg, { enabled: v })} label={legLabel} />
                        <div className="w-36">
                          <MoneyInput
                            symbol="DA"
                            step={100}
                            value={l.amount}
                            disabled={!l.enabled}
                            onChange={e => updateDeliveryLeg(leg, { amount: Math.max(0, Number(e.target.value) || 0) })}
                            aria-label={legLabel}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {!deliveryOn && !showAgencyDelivery && (
                <p className="flex items-center gap-1.5 text-[13px] text-saas-text-muted">
                  <Info size={14} className="shrink-0" />
                  {T(
                    `Pas de livraison. Activez-la pour proposer ${formatMoney(Number(deliveryAmount) || DELIVERY_DEFAULT_FEE_DZD, 'DZD')}.`,
                    `بدون توصيل. فعّله لاقتراح ${formatMoney(Number(deliveryAmount) || DELIVERY_DEFAULT_FEE_DZD, 'DZD')}.`,
                  )}
                </p>
              )}
            </div>
          </Section>

          <Section
            title={T('TVA', 'الضريبة على القيمة المضافة')}
            icon={Receipt}
            actions={<Switch checked={tvaEnabled} onChange={setTvaEnabled} ariaLabel={T('Appliquer la TVA', 'تطبيق الضريبة')} />}
          >
            <div className="p-4 sm:p-5">
              <p className="text-[12px] text-saas-text-muted">
                {T('Calculée sur le véhicule et les services, hors livraison.', 'تُحسب على المركبة والخدمات، دون التوصيل.')}
              </p>
              <Reveal open={tvaEnabled}>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
                  <div className="w-32">
                    <Select value={tvaRate} onChange={e => setTvaRate(Number(e.target.value))} aria-label={T('Taux de TVA', 'معدل الضريبة')}>
                      {tvaRates.map(r => <option key={r} value={r}>{r} %</option>)}
                    </Select>
                  </div>
                  <span className="text-[14px] font-bold text-saas-text-main ds-num">{fmt(tvaAmount)}</span>
                </div>
              </Reveal>
            </div>
          </Section>

          <Section
            title={T('Caution', 'الضمان')}
            icon={Lock}
            actions={
              <Switch
                checked={cautionEnabled}
                onChange={setCautionEnabled}
                label={cautionEnabled ? T('Demandée', 'مطلوبة') : T('Aucune', 'بدون')}
              />
            }
          >
            {cautionEnabled ? (
              <div className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[13px] text-saas-text-muted">
                    {T('Remboursable à la restitution du véhicule.', 'قابلة للاسترداد عند إرجاع المركبة.')}
                  </p>
                  <SegmentedTabs
                    size="sm"
                    options={currencyOptions}
                    value={cautionCurrency}
                    onChange={v => {
                      setCautionCurrency(v);
                      if (v === 'DZD') setEuroAmount('');
                      else setEditedDeposit('');
                    }}
                  />
                </div>
                {cautionCurrency === 'DZD' ? (
                  <Field
                    label={T('Montant de la caution (DA)', 'مبلغ الضمان (دج)')}
                    hint={Number(selectedCar?.deposit) > 0 ? T(
                      `Caution du véhicule : ${formatMoney(Number(selectedCar.deposit), 'DZD')}`,
                      `ضمان المركبة: ${formatMoney(Number(selectedCar.deposit), 'DZD')}`,
                    ) : undefined}
                    className="sm:max-w-xs"
                  >
                    <MoneyInput
                      symbol="DA"
                      value={editedDeposit}
                      placeholder="0"
                      onChange={e => {
                        const value = e.target.value.trim();
                        if (value === '') { setEditedDeposit(''); return; }
                        const n = parseInt(value, 10);
                        if (!isNaN(n) && n >= 0) setEditedDeposit(n);
                      }}
                    />
                  </Field>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label={T('Montant en euros', 'المبلغ باليورو')}>
                      <MoneyInput
                        symbol="€"
                        step="0.01"
                        value={euroAmount}
                        placeholder="0"
                        onChange={e => {
                          const value = e.target.value.trim();
                          if (value === '') { setEuroAmount(''); return; }
                          const n = parseFloat(value);
                          if (!isNaN(n) && n >= 0) setEuroAmount(n);
                        }}
                      />
                    </Field>
                    <Field label={T('Taux de change (DA / €)', 'سعر الصرف (دج / €)')}>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min={1}
                        step="0.01"
                        value={euroRate}
                        placeholder={String(DEFAULT_EUR_RATE)}
                        onChange={e => handleRateInput(e.target.value)}
                        className="text-end font-bold ds-num"
                      />
                    </Field>
                    {euroAmount !== '' && euroRate !== '' && (
                      <p className="sm:col-span-2 text-[13px] text-saas-text-muted">
                        = <span className="font-bold text-saas-text-main ds-num">{formatMoney(Math.round(Number(euroAmount) * Number(euroRate)), 'DZD')}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="px-4 sm:px-5 py-4 text-[13px] text-saas-text-muted">
                {T('Aucune caution ne sera demandée au client.', 'لن يُطلب من العميل أي ضمان.')}
              </p>
            )}
          </Section>
        </div>

        {/* ── Colonne droite (collante) : reçu client puis paiement ── */}
        <aside className="order-first xl:order-last xl:sticky xl:top-24 min-w-0 space-y-4">
          <div className="ds-card overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-dashed border-saas-border px-4 sm:px-5 py-3">
              <p className="inline-flex items-center gap-2 text-[12px] font-bold uppercase tracking-wider text-saas-text-muted">
                <Receipt size={14} /> {T('Récapitulatif client', 'ملخص العميل')}
              </p>
              <span className="text-[11px] font-semibold text-saas-text-muted">{nights}</span>
            </div>
            <div className="px-4 sm:px-5 py-2 divide-y divide-dashed divide-saas-border">
              <PriceLine label={T('Location du véhicule', 'كراء المركبة')} hint={billing} value={fmt(calculatedBasePrice)} />
              {optionsTotal > 0 && <PriceLine label={T('Services', 'الخدمات')} value={fmt(optionsTotal)} />}
              {deliveryFeesTotalAmount > 0 && (
                <PriceLine
                  label={T('Frais de livraison', 'رسوم التوصيل')}
                  hint={isOwnerPayingDelivery
                    ? T('Offerte au client — payée par le propriétaire', 'مجانية للعميل — على حساب المالك')
                    : deliveryPlace.label || undefined}
                  value={fmt(deliveryFeesTotalAmount)}
                  strike={isOwnerPayingDelivery}
                  tone={isOwnerPayingDelivery ? 'success' : undefined}
                />
              )}
              {tvaEnabled && <PriceLine label={`${T('TVA', 'الضريبة')} (${tvaRate} %)`} value={fmt(tvaAmount)} />}
              {isManualTotal && adjustment !== 0 && (
                <PriceLine
                  tone="muted"
                  label={T('Ajustement manuel', 'تعديل يدوي')}
                  value={`${adjustment > 0 ? '+' : '−'} ${fmt(Math.abs(adjustment))}`}
                />
              )}
            </div>
            <div className="border-t-2 border-dashed border-saas-border bg-saas-bg px-4 sm:px-5 py-4 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[12px] font-bold uppercase tracking-[0.16em] text-saas-text-muted">{T('Total client', 'مجموع العميل')}</span>
                {isManualTotal && (
                  <Button size="xs" variant="ghost" icon={RotateCcw} onClick={() => setManualTotal('')} title={T('Revenir au total calculé', 'العودة إلى المجموع المحسوب')}>
                    {T('Recalculer', 'إعادة الحساب')}
                  </Button>
                )}
              </div>
              <MoneyInput
                symbol={currencySymbol(paymentCurrency)}
                step={paymentCurrency === 'EUR' ? '0.01' : '1'}
                value={manualTotal === '' ? computedPrice : manualTotal}
                onChange={e => {
                  const value = e.target.value.trim();
                  if (value === '') { setManualTotal(''); return; }
                  const n = parseFloat(value);
                  if (!isNaN(n) && n >= 0) setManualTotal(roundIn(n, paymentCurrency));
                }}
                aria-label={T('Total de la location', 'مجموع الكراء')}
                className={`!text-[18px] ${isManualTotal ? '!border-saas-warning-start' : ''}`}
              />
              <p className="text-[11px] text-saas-text-muted">
                {isManualTotal
                  ? T(`Montant forcé — calculé : ${fmt(computedPrice)}`, `مبلغ محدد يدويًا — المحسوب: ${fmt(computedPrice)}`)
                  : T('Calculé automatiquement, modifiable directement.', 'محسوب تلقائيًا، قابل للتعديل مباشرة.')}
              </p>
            </div>
          </div>

          <div className="ds-card p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="inline-flex items-center gap-2 text-[12px] font-bold uppercase tracking-wider text-saas-text-muted">
                <Wallet size={14} /> {T('Paiement', 'الدفع')}
              </p>
              <Badge tone={remainingPayment > 0 ? 'warning' : 'success'}>
                {remainingPayment > 0 ? T('Solde à régler', 'رصيد مستحق') : T('Réglée en totalité', 'مدفوعة بالكامل')}
              </Badge>
            </div>
            <div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-saas-bg">
                <motion.div
                  initial={false}
                  animate={{ width: `${paidPct}%` }}
                  transition={{ duration: 0.35 }}
                  className="h-full rounded-full bg-saas-success-start"
                />
              </div>
            </div>
            {existingReservation ? (
              <div className="grid grid-cols-2 gap-2">
                <div className="ds-well px-3 py-2.5 min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Déjà encaissé', 'المحصّل')}</p>
                  <p className="truncate text-[14px] font-bold text-saas-success-start ds-num">{fmt(advancePayment)}</p>
                </div>
                <div className="ds-well px-3 py-2.5 min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Reste', 'المتبقي')}</p>
                  <p className={`truncate text-[14px] font-bold ds-num ${remainingPayment > 0 ? 'text-saas-warning-start' : 'text-saas-text-muted'}`}>{fmt(remainingPayment)}</p>
                </div>
                <p className="col-span-2 flex items-start gap-1.5 text-[12px] text-saas-text-muted">
                  <Info size={13} className="mt-0.5 shrink-0" />
                  {T(
                    'Les encaissements se gèrent depuis la fiche de la réservation (onglet Paiements) ; le reste à payer suit le nouveau total.',
                    'تُدار الدفعات من بطاقة الحجز (تبويب الدفعات)؛ والمتبقي يتبع المجموع الجديد.',
                  )}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Field
                  label={T('Acompte', 'الدفعة')}
                  hint={advanceInput === ''
                    ? T('Par défaut : la totalité.', 'افتراضيًا: المبلغ كاملًا.')
                    : T('Montant personnalisé.', 'مبلغ مخصص.')}
                >
                  <MoneyInput
                    symbol={currencySymbol(paymentCurrency)}
                    step={paymentCurrency === 'EUR' ? '0.01' : '1'}
                    max={totalPrice}
                    value={advanceInput === '' ? totalPrice : advanceInput}
                    onChange={e => {
                      const value = e.target.value.trim();
                      if (value === '') { setAdvanceInput(''); return; }
                      const n = parseFloat(value);
                      if (!isNaN(n) && n >= 0) setAdvanceInput(roundIn(Math.min(n, totalPrice), paymentCurrency));
                    }}
                  />
                </Field>
                <div className="space-y-1.5 min-w-0">
                  <p className="ds-label">{T('Reste à payer', 'المتبقي')}</p>
                  <div className={`ds-well flex min-h-[42px] items-center justify-end px-3 text-[15px] font-bold ds-num ${
                    remainingPayment > 0 ? 'text-saas-warning-start' : 'text-saas-text-muted'
                  }`}>
                    {fmt(remainingPayment)}
                  </div>
                </div>
                {advanceInput !== '' && (
                  <Button size="xs" variant="ghost" icon={RotateCcw} onClick={() => setAdvanceInput('')} className="col-span-2 justify-self-start">
                    {T('Le client règle la totalité', 'العميل يدفع المبلغ كاملًا')}
                  </Button>
                )}
              </div>
            )}
            <div className="ds-well flex items-center justify-between gap-3 px-3 py-2.5">
              <span className="inline-flex items-center gap-1.5 text-[12px] text-saas-text-muted"><Lock size={12} /> {T('Caution', 'الضمان')}</span>
              <span className="truncate text-[13px] font-bold text-saas-text-main ds-num">
                {!cautionEnabled
                  ? T('Aucune', 'بدون')
                  : cautionCurrency === 'EUR' && euroAmount !== ''
                    ? `${formatMoney(Number(euroAmount), 'EUR')} · ${formatMoney(cautionDzd, 'DZD')}`
                    : formatMoney(cautionDzd, 'DZD')}
              </span>
            </div>
            <Field label={T('Notes', 'ملاحظات')}>
              <Textarea
                rows={3}
                value={paymentNotes}
                onChange={e => setPaymentNotes(e.target.value)}
                placeholder={T('Conditions particulières, mode de règlement…', 'شروط خاصة، طريقة الدفع…')}
              />
            </Field>
          </div>
        </aside>
      </div>
    </div>
  );
};
