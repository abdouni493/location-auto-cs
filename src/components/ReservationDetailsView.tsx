import React, { useState, useEffect } from 'react';
import { Language, ReservationDetails, Payment, VehicleInspection, InspectionItem, Agency } from '../types';
import { motion } from 'motion/react';
import {
  ArrowLeft, CalendarDays, MapPin, Fuel, Gauge, Camera, Wallet, Printer, Check, X as XIcon,
  CheckCircle2, Plus, Trash2, Car as CarIcon, User, Phone, Mail, IdCard, Cake, ShieldCheck,
  Wrench, Sparkles, FileText, FileSignature, Receipt, ClipboardList, ClipboardCheck,
  LayoutDashboard, Calculator, KeyRound, Flag, Truck, PenLine, StickyNote, Banknote, Coins,
  Route, Lock, Clock, Info, Hourglass, Ban, Globe,
} from 'lucide-react';
import { ReservationsService } from '../services/ReservationsService';
import { DatabaseService } from '../services/DatabaseService';
import { formatAmount } from '../utils/format';
import { DEFAULT_EUR_RATE, dzdToEur, formatMoney } from '../utils/currency';
import { SignaturePad } from './SignaturePad';
import { getReservationDeliveryLines, deliveryLegLabel, isAgencyDeliveryService } from '../utils/agencyDelivery';
import { clientBillingSplit } from '../utils/consignmentMath';
import { inspectionCategory } from '../utils/inspectionCategory';
import { usePermissions } from '../permissions';
import {
  Modal, ConfirmDialog, Button, ActionIcon, Badge, BadgeTone, Section, SegmentedTabs,
  Field, Input, Select, Textarea, Notice, StatTile, StatRow,
} from './ui';

/** Documents imprimables depuis la fiche (mêmes types que le planificateur). */
export type ReservationDocType = 'quote' | 'contract' | 'invoice' | 'versement';

interface ReservationDetailsViewProps {
  lang: Language;
  reservation: ReservationDetails;
  onBack: () => void;
  onUpdate?: (reservation: ReservationDetails) => void | Promise<void>;
  /**
   * Ouvre l'aperçu d'impression d'un document. Sans ce rappel, les boutons
   * d'impression ne sont pas affichés (ils ne faisaient rien auparavant).
   */
  onPrint?: (type: ReservationDocType) => void;
}

type Tr = (fr: string, ar: string) => string;
const useT = (lang: Language): Tr => (fr, ar) => (lang === 'ar' ? ar : fr);

/* ── Référentiels d'affichage ───────────────────────────────────────────── */

const STATUS: Record<string, { tone: BadgeTone; fr: string; ar: string; pulse?: boolean }> = {
  pending: { tone: 'warning', fr: 'En attente', ar: 'قيد الانتظار' },
  accepted: { tone: 'info', fr: 'Acceptée', ar: 'مقبول' },
  confirmed: { tone: 'success', fr: 'Confirmée', ar: 'مؤكد' },
  active: { tone: 'primary', fr: 'En cours', ar: 'جارٍ', pulse: true },
  completed: { tone: 'violet', fr: 'Terminée', ar: 'منتهٍ' },
  cancelled: { tone: 'danger', fr: 'Annulée', ar: 'ملغى' },
};

type FuelLevel = 'full' | 'half' | 'quarter' | 'eighth' | 'empty';
const FUEL_LEVELS: { value: FuelLevel; fr: string; ar: string; pct: number }[] = [
  { value: 'full', fr: 'Plein', ar: 'ممتلئ', pct: 100 },
  { value: 'half', fr: '1/2', ar: '1/2', pct: 50 },
  { value: 'quarter', fr: '1/4', ar: '1/4', pct: 25 },
  { value: 'eighth', fr: '1/8', ar: '1/8', pct: 12.5 },
  { value: 'empty', fr: 'Vide', ar: 'فارغ', pct: 0 },
];
const fuelLabel = (level: string | undefined, T: Tr) => {
  const f = FUEL_LEVELS.find(l => l.value === level);
  return f ? T(f.fr, f.ar) : '—';
};

const METHODS: Record<string, { fr: string; ar: string }> = {
  cash: { fr: 'Espèces', ar: 'نقدي' },
  card: { fr: 'Carte', ar: 'بطاقة' },
  transfer: { fr: 'Virement', ar: 'تحويل' },
  check: { fr: 'Chèque', ar: 'شيك' },
};

const CHECK_GROUPS: { key: 'security' | 'equipment' | 'comfort'; fr: string; ar: string; icon: typeof ShieldCheck }[] = [
  { key: 'security', fr: 'Sécurité', ar: 'الأمان', icon: ShieldCheck },
  { key: 'equipment', fr: 'Équipements', ar: 'المعدات', icon: Wrench },
  { key: 'comfort', fr: 'Confort & propreté', ar: 'الراحة والنظافة', icon: Sparkles },
];
const groupOf = (item: InspectionItem) => (item.category === 'cleanliness' ? 'comfort' : item.category);

const pad = (n: number) => String(n).padStart(2, '0');
/** Date locale AAAA-MM-JJ (toISOString passait la veille après minuit en Algérie). */
const localISODate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const fmtDate = (value?: string) => {
  if (!value) return '—';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  return isNaN(d.getTime()) ? value : d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
};
const fmtTime = (value?: string) => (value ? value.slice(0, 5) : '—');
const shortRef = (id: string) => `#${(id || '').replace(/-/g, '').slice(0, 8).toUpperCase()}`;

/** Points de contrôle de la liste maître, tous décochés (réservation sans inspection). */
const loadMasterChecklist = async (): Promise<InspectionItem[]> => {
  const master = await DatabaseService.getInspectionChecklistItems();
  return (master || []).map((item: any) => ({
    id: item.id,
    name: item.item_name,
    checked: false,
    category: inspectionCategory(item.category),
  }));
};

/* ══════════════════════════════════════════════════════════════════════════
   VUE PRINCIPALE
   ══════════════════════════════════════════════════════════════════════════ */

export const ReservationDetailsView: React.FC<ReservationDetailsViewProps> = ({ lang, reservation, onBack, onUpdate, onPrint }) => {
  const T = useT(lang);
  const { can } = usePermissions();
  // Affichée depuis Contrats et depuis le Planificateur : l'une ou l'autre permission suffit.
  const allow = (a: 'activate' | 'complete' | 'payments') => can('reservations', a) || can('planner', a);
  const [activeTab, setActiveTab] = useState<'overview' | 'inspections' | 'payments' | 'financial'>('overview');
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showActivationModal, setShowActivationModal] = useState(false);
  const [showCompletionModal, setShowCompletionModal] = useState(false);

  const status = STATUS[reservation.status] || STATUS.pending;
  const inEur = reservation.paymentCurrency === 'EUR';
  const rate = reservation.euroRate || DEFAULT_EUR_RATE;
  const show = (dzd: number, eur?: number | null) =>
    inEur ? formatMoney(eur ?? dzdToEur(dzd, rate), 'EUR') : formatMoney(dzd, 'DZD');
  const remaining = Number(reservation.remainingPayment) || 0;
  const clientName = `${reservation.client?.firstName || ''} ${reservation.client?.lastName || ''}`.trim() || T('Client', 'العميل');

  /** Montants euros suivis seulement s'ils existent déjà (règlement en euros). */
  const shiftEur = (delta: number) => {
    if (!inEur) return {};
    const d = dzdToEur(delta, rate);
    return {
      advancePaymentEur: reservation.advancePaymentEur != null ? Math.max(0, reservation.advancePaymentEur + d) : reservation.advancePaymentEur,
      remainingPaymentEur: reservation.remainingPaymentEur != null ? Math.max(0, reservation.remainingPaymentEur - d) : reservation.remainingPaymentEur,
    };
  };

  // Le paiement est d'abord écrit dans `payments`, puis les totaux de la
  // réservation sont mis à jour par le parent (auparavant seul l'état local
  // changeait : le paiement disparaissait au rechargement).
  const handleSavePayment = async (draft: { amount: number; method: Payment['method']; note?: string; date: string }) => {
    const { id } = await ReservationsService.addPayment({
      reservationId: reservation.id,
      amount: draft.amount,
      paymentMethod: draft.method,
      date: draft.date,
      note: draft.note,
    });
    const payment: Payment = {
      id,
      reservationId: reservation.id,
      amount: draft.amount,
      method: draft.method,
      date: draft.date,
      note: draft.note,
      createdAt: new Date().toISOString(),
    };
    await onUpdate?.({
      ...reservation,
      payments: [...(reservation.payments || []), payment],
      advancePayment: (Number(reservation.advancePayment) || 0) + draft.amount,
      remainingPayment: Math.max(0, remaining - draft.amount),
      ...shiftEur(draft.amount),
    });
  };

  const handleDeletePayment = async (payment: Payment) => {
    if (payment.id === 'initial') return;
    await ReservationsService.deletePayment(payment.id);
    await onUpdate?.({
      ...reservation,
      payments: (reservation.payments || []).filter(p => p.id !== payment.id),
      advancePayment: Math.max(0, (Number(reservation.advancePayment) || 0) - payment.amount),
      remainingPayment: remaining + payment.amount,
      ...shiftEur(-payment.amount),
    });
  };

  const canActivate = (reservation.status === 'confirmed' || reservation.status === 'accepted') && allow('activate');
  const canComplete = reservation.status === 'active' && allow('complete');
  const canPay = allow('payments') && reservation.status !== 'cancelled';

  const nextStep = (() => {
    switch (reservation.status) {
      case 'pending':
        return { icon: Hourglass, text: T(
          "Inspection de départ à compléter depuis le planificateur avant la remise des clés.",
          'يجب إكمال فحص المغادرة من المخطط قبل تسليم المفاتيح.') };
      case 'accepted':
      case 'confirmed':
        return { icon: KeyRound, text: T(
          `Départ prévu le ${fmtDate(reservation.step1?.departureDate)} à ${fmtTime(reservation.step1?.departureTime)} — activez la location à la remise des clés.`,
          `المغادرة مقررة يوم ${fmtDate(reservation.step1?.departureDate)} على ${fmtTime(reservation.step1?.departureTime)} — فعّل الكراء عند تسليم المفاتيح.`) };
      case 'active':
        return { icon: Clock, text: T(
          `Location en cours — retour prévu le ${fmtDate(reservation.step1?.returnDate)} à ${fmtTime(reservation.step1?.returnTime)}.`,
          `الكراء جارٍ — العودة مقررة يوم ${fmtDate(reservation.step1?.returnDate)} على ${fmtTime(reservation.step1?.returnTime)}.`) };
      case 'completed':
        return { icon: Flag, text: T(
          `Location clôturée${reservation.completedAt ? ` le ${fmtDate(reservation.completedAt)}` : ''}.`,
          `تم إنهاء الكراء${reservation.completedAt ? ` يوم ${fmtDate(reservation.completedAt)}` : ''}.`) };
      case 'cancelled':
        return { icon: Ban, text: T('Réservation annulée.', 'الحجز ملغى.') };
      default:
        return { icon: Info, text: '' };
    }
  })();

  const printButtons: { type: ReservationDocType; label: string; icon: typeof FileText }[] = [
    { type: 'quote', label: T('Devis', 'عرض أسعار'), icon: FileText },
    { type: 'contract', label: T('Contrat', 'العقد'), icon: FileSignature },
    { type: 'invoice', label: T('Facture', 'الفاتورة'), icon: Receipt },
    { type: 'versement', label: T('Versement', 'إيصال'), icon: Banknote },
  ];

  return (
    <div className="space-y-6">
      {/* ── En-tête ── */}
      <motion.header
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34 }}
        className="ds-pagehead"
      >
        <span aria-hidden className="ds-pagehead-glow" />
        <div className="relative flex flex-col xl:flex-row xl:items-center gap-5">
          <div className="flex items-start gap-4 min-w-0 flex-1">
            <span className="ds-pagehead-icon shrink-0"><ClipboardList size={24} /></span>
            <div className="min-w-0">
              <button
                type="button"
                onClick={onBack}
                className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-saas-text-muted hover:text-saas-primary-via transition-colors"
              >
                <ArrowLeft size={13} className="rtl:rotate-180" /> {T('Retour', 'العودة')}
              </button>
              <h1 className="ds-pagehead-title truncate">{clientName}</h1>
              <p className="ds-pagehead-sub">
                {T('Réservation', 'حجز')} <span className="ds-num" dir="ltr">{shortRef(reservation.id)}</span>
                {reservation.createdAt ? ` · ${T('créée le', 'أنشئ في')} ${fmtDate(reservation.createdAt)}` : ''}
                {reservation.createdByName ? ` · ${reservation.createdByName}` : ''}
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <Badge tone={status.tone} pulse={status.pulse}>{T(status.fr, status.ar)}</Badge>
                {reservation.source === 'website' && <Badge tone="info" icon={Globe}>{T('Site web', 'الموقع')}</Badge>}
                <Badge tone="neutral" icon={CarIcon}>{reservation.car?.brand} {reservation.car?.model}</Badge>
                <Badge tone="neutral" icon={CalendarDays}>
                  {fmtDate(reservation.step1?.departureDate)} → {fmtDate(reservation.step1?.returnDate)}
                </Badge>
              </div>
            </div>
          </div>

          {onPrint && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {printButtons.map(b => (
                <Button key={b.type} variant="print" size="sm" icon={b.icon} onClick={() => onPrint(b.type)}>
                  {b.label}
                </Button>
              ))}
            </div>
          )}
        </div>
      </motion.header>

      {/* ── Chiffres clés ── */}
      <StatRow cols={4}>
        <StatTile index={0} tone="primary" icon={Wallet} label={T('Total', 'المجموع')}
          value={show(reservation.totalPrice, reservation.totalPriceEur)} />
        <StatTile index={1} tone="success" icon={CheckCircle2} label={T('Encaissé', 'المدفوع')}
          value={show(reservation.advancePayment, reservation.advancePaymentEur)} />
        <StatTile index={2} tone={remaining > 0 ? 'warning' : 'success'} icon={Coins} label={T('Reste à payer', 'المتبقي')}
          value={show(reservation.remainingPayment, reservation.remainingPaymentEur)} />
        <StatTile index={3} tone="info" icon={CalendarDays} label={T('Durée', 'المدة')}
          value={reservation.totalDays || 0} unit={T('jours', 'أيام')} />
      </StatRow>

      {/* ── Étape suivante + actions ── */}
      <div className="ds-card p-4 sm:p-5 flex flex-col md:flex-row md:items-center gap-4">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <span className="ds-section-icon shrink-0 mt-0.5"><nextStep.icon size={15} /></span>
          <p className="text-[13px] leading-relaxed text-saas-text-main">{nextStep.text}</p>
        </div>
        {(canActivate || canComplete || canPay) && (
          <div className="flex flex-wrap gap-2 shrink-0">
            {canActivate && (
              <Button variant="success" icon={KeyRound} onClick={() => setShowActivationModal(true)}>
                {T('Activer la location', 'تفعيل الكراء')}
              </Button>
            )}
            {canComplete && (
              <Button variant="secondary" icon={Flag} onClick={() => setShowCompletionModal(true)}>
                {T('Terminer la location', 'إنهاء الكراء')}
              </Button>
            )}
            {canPay && remaining > 0 && (
              <Button variant="primary" icon={Banknote} onClick={() => setShowPaymentModal(true)}>
                {T('Encaisser', 'تحصيل')}
              </Button>
            )}
          </div>
        )}
      </div>

      {/* ── Onglets ── */}
      <div className="overflow-x-auto -mx-1 px-1 pb-1">
        <SegmentedTabs
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'overview' as const, label: T('Aperçu', 'نظرة عامة'), icon: LayoutDashboard },
            { value: 'inspections' as const, label: T('Inspections', 'الفحوصات'), icon: ClipboardCheck },
            { value: 'payments' as const, label: T('Paiements', 'المدفوعات'), icon: Wallet, count: (reservation.payments || []).length },
            { value: 'financial' as const, label: T('Détail du prix', 'تفصيل السعر'), icon: Calculator },
          ]}
        />
      </div>

      <motion.div key={activeTab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
        {activeTab === 'overview' && <OverviewTab lang={lang} reservation={reservation} />}
        {activeTab === 'inspections' && <InspectionsTab lang={lang} reservation={reservation} />}
        {activeTab === 'payments' && (
          <PaymentsTab
            lang={lang}
            reservation={reservation}
            canManage={canPay}
            onAddPayment={() => setShowPaymentModal(true)}
            onDeletePayment={handleDeletePayment}
            onPrintPayment={onPrint ? () => onPrint('versement') : undefined}
          />
        )}
        {activeTab === 'financial' && <FinancialTab lang={lang} reservation={reservation} />}
      </motion.div>

      {showPaymentModal && (
        <PaymentModal lang={lang} reservation={reservation} onClose={() => setShowPaymentModal(false)} onSave={handleSavePayment} />
      )}
      {showActivationModal && (
        <ActivationModal lang={lang} reservation={reservation} onClose={() => setShowActivationModal(false)} onActivate={onUpdate} />
      )}
      {showCompletionModal && (
        <CompletionModal lang={lang} reservation={reservation} onClose={() => setShowCompletionModal(false)} onComplete={onUpdate} />
      )}
    </div>
  );
};

/* ── Petits blocs réutilisés ─────────────────────────────────────────────── */

const Fact: React.FC<{ icon: typeof User; label: string; value?: React.ReactNode; ltr?: boolean }> = ({ icon: Icon, label, value, ltr }) => (
  <div className="min-w-0">
    <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">
      <Icon size={11} /> {label}
    </p>
    <p className="mt-0.5 truncate text-[13px] font-semibold text-saas-text-main" dir={ltr ? 'ltr' : undefined}>
      {value || '—'}
    </p>
  </div>
);

const Line: React.FC<{ label: React.ReactNode; value: React.ReactNode; tone?: 'muted' | 'danger' | 'success'; strike?: boolean }> = ({
  label, value, tone, strike,
}) => (
  <div className="flex items-center justify-between gap-4 py-2.5 border-b border-saas-border last:border-b-0">
    <span className={`text-[13px] ${tone === 'danger' ? 'text-red-400' : tone === 'success' ? 'text-emerald-400' : 'text-saas-text-muted'}`}>{label}</span>
    <span className={`text-[13px] font-semibold ds-num text-saas-text-main ${strike ? 'line-through opacity-60' : ''}`}>{value}</span>
  </div>
);

/* ══════════════════════════════════════════════════════════════════════════
   ONGLET APERÇU
   ══════════════════════════════════════════════════════════════════════════ */

const OverviewTab: React.FC<{ lang: Language; reservation: ReservationDetails }> = ({ lang, reservation }) => {
  const T = useT(lang);
  const c = reservation.client || ({} as ReservationDetails['client']);
  const car = reservation.car || ({} as ReservationDetails['car']);
  const [carImgFailed, setCarImgFailed] = useState(false);
  const initials = `${(c.firstName || '?')[0] || ''}${(c.lastName || '')[0] || ''}`.toUpperCase();
  const deliveryLines = getReservationDeliveryLines(reservation.additionalServices);
  const s1 = reservation.step1 || ({} as ReservationDetails['step1']);

  const point = (kind: 'departure' | 'return') => {
    const isDep = kind === 'departure';
    return (
      <div className="ds-well p-4 flex items-start gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
          isDep ? 'bg-emerald-500/15 text-emerald-400' : 'bg-saas-primary-via/15 text-saas-primary-via'
        }`}>
          {isDep ? <KeyRound size={18} /> : <Flag size={18} />}
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-saas-text-muted">{isDep ? T('Départ', 'المغادرة') : T('Retour', 'العودة')}</p>
          <p className="font-display text-lg font-bold leading-tight text-saas-text-main">{fmtDate(isDep ? s1.departureDate : s1.returnDate)}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-saas-text-muted">
            <span className="inline-flex items-center gap-1"><Clock size={11} /> {fmtTime(isDep ? s1.departureTime : s1.returnTime)}</span>
            {(isDep ? s1.departureAgencyName : s1.returnAgencyName || s1.departureAgencyName) && (
              <span className="inline-flex items-center gap-1 min-w-0"><MapPin size={11} />
                <span className="truncate">{isDep ? s1.departureAgencyName : (s1.returnAgencyName || s1.departureAgencyName)}</span>
              </span>
            )}
          </p>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <Section title={T('Période de location', 'فترة الكراء')} icon={CalendarDays}>
        <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-3 md:gap-4">
          {point('departure')}
          <div className="flex md:flex-col items-center justify-center gap-2 text-saas-text-muted">
            <span className="h-px w-8 md:h-6 md:w-px bg-saas-border" />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-saas-border bg-saas-bg px-3 py-1 text-[12px] font-bold text-saas-text-main ds-num">
              <Route size={12} className="text-saas-primary-via" />
              {reservation.totalDays || 0} {T('jours', 'أيام')}
            </span>
            <span className="h-px w-8 md:h-6 md:w-px bg-saas-border" />
          </div>
          {point('return')}
        </div>
      </Section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Section title={T('Locataire', 'المستأجر')} icon={User}>
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-3">
              {c.profilePhoto ? (
                <img src={c.profilePhoto} alt="" className="h-12 w-12 rounded-2xl object-cover border border-saas-border" />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-saas-primary-via/15 font-display text-base font-bold text-saas-primary-via">
                  {initials}
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate font-display text-base font-bold text-saas-text-main">{c.firstName} {c.lastName}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-saas-text-muted">
                  {c.phone && <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1 hover:text-saas-primary-via" dir="ltr"><Phone size={11} /> {c.phone}</a>}
                  {c.email && <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 truncate hover:text-saas-primary-via"><Mail size={11} /> {c.email}</a>}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Fact icon={IdCard} label={T('Permis', 'الرخصة')} value={c.licenseNumber} ltr />
              <Fact icon={Cake} label={T('Naissance', 'الميلاد')} value={c.dateOfBirth ? fmtDate(c.dateOfBirth) : undefined} />
              <Fact icon={MapPin} label={T('Wilaya', 'الولاية')} value={c.wilaya} />
              <Fact icon={IdCard} label={T("Pièce d'identité", 'بطاقة الهوية')} value={c.idCardNumber || c.documentNumber} ltr />
            </div>
          </div>
        </Section>

        <Section title={T('Véhicule', 'المركبة')} icon={CarIcon}>
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="h-12 w-20 shrink-0 overflow-hidden rounded-xl border border-saas-border bg-saas-bg flex items-center justify-center">
                {car.images?.[0] && !carImgFailed ? (
                  <img src={car.images[0]} alt="" onError={() => setCarImgFailed(true)} className="h-full w-full object-cover" />
                ) : (
                  <CarIcon size={20} className="text-saas-text-muted" />
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate font-display text-base font-bold text-saas-text-main">
                  {car.brand} <span className="text-saas-primary-via">{car.model}</span>
                </p>
                <p className="text-[12px] text-saas-text-muted ds-num" dir="ltr">{car.registration || '—'}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Fact icon={CalendarDays} label={T('Année', 'السنة')} value={car.year} />
              <Fact icon={Sparkles} label={T('Couleur', 'اللون')} value={car.color} />
              <Fact icon={Fuel} label={T('Énergie', 'الطاقة')} value={car.energy} />
              <Fact icon={Gauge} label={T('Kilométrage', 'الكيلومترات')} value={car.mileage != null ? `${formatAmount(car.mileage)} km` : undefined} />
            </div>
          </div>
        </Section>
      </div>

      {(deliveryLines.length > 0 || reservation.notes) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {deliveryLines.length > 0 && (
            <Section title={T('Frais de livraison', 'رسوم التوصيل')} icon={Truck}>
              <div className="px-4 sm:px-5 py-2">
                {deliveryLines.map(line => (
                  <Line
                    key={line.leg}
                    label={<>{deliveryLegLabel(line.leg, lang)}{line.label.includes(' — ') && <span className="ms-1 opacity-70">({line.label.split(' — ')[1]})</span>}</>}
                    value={`${formatAmount(line.amount)} DA`}
                  />
                ))}
              </div>
            </Section>
          )}
          {reservation.notes && (
            <Section title={T('Notes', 'ملاحظات')} icon={StickyNote}>
              <p className="p-4 sm:p-5 text-[13px] leading-relaxed text-saas-text-main whitespace-pre-line">{reservation.notes}</p>
            </Section>
          )}
        </div>
      )}
    </div>
  );
};

/* ══════════════════════════════════════════════════════════════════════════
   ONGLET INSPECTIONS
   ══════════════════════════════════════════════════════════════════════════ */

const ChecklistReadOnly: React.FC<{ items: InspectionItem[]; T: Tr }> = ({ items, T }) => {
  if (items.length === 0) {
    return <p className="text-[12px] text-saas-text-muted">{T('Aucun point de contrôle enregistré.', 'لا توجد عناصر فحص مسجلة.')}</p>;
  }
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {CHECK_GROUPS.map(g => {
        const list = items.filter(i => groupOf(i) === g.key);
        if (list.length === 0) return null;
        const ok = list.filter(i => i.checked).length;
        return (
          <div key={g.key} className="ds-well p-3 space-y-2">
            <p className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-saas-text-muted">
              <span className="flex items-center gap-1.5"><g.icon size={12} className="text-saas-primary-via" /> {T(g.fr, g.ar)}</span>
              <span className="ds-num">{ok}/{list.length}</span>
            </p>
            <ul className="space-y-1">
              {list.map(item => (
                <li key={item.id} className="flex items-center gap-2 text-[12px]">
                  <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${item.checked ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}`}>
                    {item.checked ? <Check size={10} /> : <XIcon size={10} />}
                  </span>
                  <span className={item.checked ? 'text-saas-text-main' : 'text-saas-text-muted'}>{item.name}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
};

const InspectionPanel: React.FC<{
  lang: Language;
  kind: 'departure' | 'return';
  inspection?: VehicleInspection;
  /** Liste affichée si l'inspection n'a pas de points propres (retour). */
  fallbackItems?: InspectionItem[];
  departureMileage?: number;
}> = ({ lang, kind, inspection, fallbackItems, departureMileage }) => {
  const T = useT(lang);
  const isDep = kind === 'departure';
  const photos = [...(inspection?.exteriorPhotos || []), ...(inspection?.interiorPhotos || [])].filter(Boolean);
  const items = inspection?.inspectionItems?.length ? inspection.inspectionItems : (fallbackItems || []);
  const distance = !isDep && inspection && departureMileage != null ? inspection.mileage - departureMileage : null;

  return (
    <Section
      title={isDep ? T('Départ — remise du véhicule', 'المغادرة — تسليم المركبة') : T('Retour — restitution', 'العودة — الإرجاع')}
      icon={isDep ? KeyRound : Flag}
      actions={inspection
        ? <Badge tone="success" icon={Check}>{T('Effectuée', 'منجز')}</Badge>
        : <Badge tone="neutral">{T('Non effectuée', 'غير منجز')}</Badge>}
    >
      <div className="p-4 sm:p-5 space-y-5">
        {!inspection ? (
          <p className="text-[13px] text-saas-text-muted">
            {isDep
              ? T('Aucune inspection de départ enregistrée.', 'لم يتم تسجيل فحص المغادرة.')
              : T('Aucune inspection de retour enregistrée.', 'لم يتم تسجيل فحص العودة.')}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="ds-well p-3">
                <Fact icon={Gauge} label={T('Kilométrage', 'العداد')} value={`${formatAmount(inspection.mileage)} km`} />
                {distance != null && (
                  <p className="mt-1 text-[11px] text-saas-text-muted ds-num">+{formatAmount(distance)} km {T('parcourus', 'مقطوعة')}</p>
                )}
              </div>
              <div className="ds-well p-3">
                <Fact icon={Fuel} label={T('Carburant', 'الوقود')} value={fuelLabel(inspection.fuelLevel, T)} />
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-saas-border">
                  <div className="h-full rounded-full bg-saas-primary-via" style={{ width: `${FUEL_LEVELS.find(f => f.value === inspection.fuelLevel)?.pct ?? 0}%` }} />
                </div>
              </div>
              <div className="ds-well p-3"><Fact icon={MapPin} label={T('Lieu', 'المكان')} value={inspection.location} /></div>
              <div className="ds-well p-3"><Fact icon={CalendarDays} label={T('Date & heure', 'التاريخ والوقت')} value={`${fmtDate(inspection.date)} · ${fmtTime(inspection.time)}`} /></div>
            </div>

            {photos.length > 0 && (
              <div className="space-y-2">
                <p className="ds-label flex items-center gap-1.5"><Camera size={12} /> {T('Photos', 'الصور')}</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {photos.map((url, i) => (
                    <a key={url + i} href={url} target="_blank" rel="noopener noreferrer" className="aspect-[4/3] overflow-hidden rounded-xl border border-saas-border bg-saas-bg">
                      <img src={url} alt="" className="h-full w-full object-cover transition-transform duration-300 hover:scale-105" />
                    </a>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <p className="ds-label flex items-center gap-1.5"><ClipboardCheck size={12} /> {T('Points de contrôle', 'نقاط الفحص')}</p>
              <ChecklistReadOnly items={items} T={T} />
            </div>

            {(inspection.notes || inspection.signature) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {inspection.notes && (
                  <div className="ds-well p-3">
                    <p className="ds-label flex items-center gap-1.5"><StickyNote size={12} /> {T('Notes', 'ملاحظات')}</p>
                    <p className="mt-1 text-[13px] text-saas-text-main whitespace-pre-line">{inspection.notes}</p>
                  </div>
                )}
                {inspection.signature && (
                  <div className="ds-well p-3">
                    <p className="ds-label flex items-center gap-1.5"><PenLine size={12} /> {T('Signature du client', 'توقيع العميل')}</p>
                    <img src={inspection.signature} alt="" className="mt-2 h-20 w-full rounded-lg bg-white object-contain" />
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Section>
  );
};

const InspectionsTab: React.FC<{ lang: Language; reservation: ReservationDetails }> = ({ lang, reservation }) => (
  <div className="space-y-5">
    <InspectionPanel lang={lang} kind="departure" inspection={reservation.departureInspection} />
    <InspectionPanel
      lang={lang}
      kind="return"
      inspection={reservation.returnInspection}
      fallbackItems={reservation.departureInspection?.inspectionItems}
      departureMileage={reservation.departureInspection?.mileage}
    />
  </div>
);

/* ══════════════════════════════════════════════════════════════════════════
   ONGLET PAIEMENTS
   ══════════════════════════════════════════════════════════════════════════ */

const PaymentsTab: React.FC<{
  lang: Language;
  reservation: ReservationDetails;
  canManage?: boolean;
  onAddPayment: () => void;
  onDeletePayment: (payment: Payment) => Promise<void>;
  onPrintPayment?: (payment: Payment) => void;
}> = ({ lang, reservation, canManage = true, onAddPayment, onDeletePayment, onPrintPayment }) => {
  const T = useT(lang);
  const [toDelete, setToDelete] = useState<Payment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const payments = reservation.payments || [];
  const recorded = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  // Avance saisie avant que chaque paiement soit enregistré : la part non
  // détaillée apparaît comme une ligne « avance initiale ».
  const untracked = Math.max(0, (Number(reservation.advancePayment) || 0) - recorded);
  const allPayments: Payment[] = [
    ...(untracked > 0 ? [{
      id: 'initial',
      reservationId: reservation.id,
      amount: untracked,
      method: 'cash' as const,
      date: reservation.createdAt?.split('T')[0] || '',
      note: T('Avance initiale', 'الدفعة الأولية'),
      createdAt: reservation.createdAt,
    }] : []),
    ...payments,
  ];

  // Devise réglée par le client. Le dinar reste la référence : chaque montant est
  // affiché dans la devise de règlement, avec sa contre-valeur dans l'autre.
  const payInEur = reservation.paymentCurrency === 'EUR';
  const rate = reservation.euroRate || DEFAULT_EUR_RATE;
  const totalEur = reservation.totalPriceEur ?? dzdToEur(reservation.totalPrice, rate);
  const paidEur = reservation.advancePaymentEur ?? dzdToEur(reservation.advancePayment, rate);
  const remainingEur = reservation.remainingPaymentEur ?? dzdToEur(reservation.remainingPayment, rate);
  const cautionDzd = Number(reservation.cautionAmountDzd || reservation.deposit) || 0;
  // Une caution nulle (désactivée à la création) n'est pas affichée.
  const cautionOn = (typeof reservation.cautionEnabled === 'undefined' || reservation.cautionEnabled) && cautionDzd > 0;
  const assuranceOn = !!(reservation as any).assuranceEnabled;
  const assurancePct = Number((reservation as any).assurancePercentage) || 0;

  const pair = (dzd: number, eur: number) => ({
    main: payInEur ? formatMoney(eur, 'EUR') : formatMoney(dzd, 'DZD'),
    alt: payInEur ? formatMoney(dzd, 'DZD') : formatMoney(eur, 'EUR'),
  });

  const tiles: { label: string; main: string; alt: string; tone: string }[] = [
    { label: T('Montant total', 'المبلغ الإجمالي'), ...pair(reservation.totalPrice, totalEur), tone: 'text-saas-text-main' },
    { label: T('Encaissé', 'المدفوع'), ...pair(reservation.advancePayment, paidEur), tone: 'text-emerald-400' },
    { label: T('Reste à payer', 'المتبقي'), ...pair(reservation.remainingPayment, remainingEur), tone: (Number(reservation.remainingPayment) || 0) > 0 ? 'text-amber-400' : 'text-emerald-400' },
  ];
  if (cautionOn) {
    tiles.push({
      label: T('Caution', 'الضمان'),
      // La caution a sa propre devise, indépendante de celle du règlement.
      main: reservation.cautionCurrency === 'EUR' ? formatMoney(dzdToEur(cautionDzd, rate), 'EUR') : formatMoney(cautionDzd, 'DZD'),
      alt: reservation.cautionCurrency === 'EUR' ? formatMoney(cautionDzd, 'DZD') : formatMoney(dzdToEur(cautionDzd, rate), 'EUR'),
      tone: 'text-sky-400',
    });
  }

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    setError(null);
    try {
      await onDeletePayment(toDelete);
      setToDelete(null);
    } catch (e: any) {
      setError(e?.message || T('Suppression impossible.', 'تعذر الحذف.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <Section
        title={T('Situation financière', 'الوضعية المالية')}
        icon={Wallet}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={payInEur ? 'info' : 'success'}>{payInEur ? T('Règlement en euros', 'الدفع باليورو') : T('Règlement en dinars', 'الدفع بالدينار')}</Badge>
            <Badge tone="neutral"><span className="ds-num" dir="ltr">{rate.toLocaleString('fr-FR')} DA/€</span></Badge>
          </div>
        }
      >
        <div className="p-4 sm:p-5 grid grid-cols-2 lg:grid-cols-4 gap-3">
          {tiles.map(t => (
            <div key={t.label} className="ds-well p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{t.label}</p>
              <p className={`mt-1 font-display text-lg sm:text-xl font-bold ds-num ${t.tone}`}>{t.main}</p>
              <p className="text-[11px] text-saas-text-muted ds-num">≈ {t.alt}</p>
            </div>
          ))}
          {assuranceOn && (
            <div className="ds-well p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Assurance', 'التأمين')} ({assurancePct}%)</p>
              <p className="mt-1 font-display text-lg sm:text-xl font-bold ds-num text-violet-400">
                {formatAmount(Math.round(reservation.totalPrice * assurancePct / 100))} DA
              </p>
            </div>
          )}
        </div>
      </Section>

      <Section
        title={T('Historique des paiements', 'سجل المدفوعات')}
        icon={Receipt}
        actions={canManage ? (
          <Button size="sm" variant="primary" icon={Plus} onClick={onAddPayment}>
            {T('Ajouter', 'إضافة')}
          </Button>
        ) : undefined}
      >
        <div className="p-2 sm:p-3">
          {error && <div className="p-2"><Notice tone="error">{error}</Notice></div>}
          {allPayments.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-saas-text-muted">{T('Aucun paiement enregistré.', 'لم يتم تسجيل أي دفعة.')}</p>
          ) : (
            <ul className="divide-y divide-saas-border">
              {allPayments.map(p => {
                const m = METHODS[p.method] || METHODS.cash;
                return (
                  <li key={p.id} className="flex items-center gap-3 px-2 sm:px-3 py-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                      <Banknote size={16} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-[15px] font-bold text-saas-text-main ds-num">
                        {payInEur ? formatMoney(dzdToEur(p.amount, rate), 'EUR') : formatMoney(p.amount, 'DZD')}
                        <span className="ms-2 text-[11px] font-normal text-saas-text-muted">
                          ≈ {payInEur ? formatMoney(p.amount, 'DZD') : formatMoney(dzdToEur(p.amount, rate), 'EUR')}
                        </span>
                      </p>
                      <p className="truncate text-[12px] text-saas-text-muted">
                        {p.date ? fmtDate(p.date) : '—'} · {T(m.fr, m.ar)}{p.note ? ` · ${p.note}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onPrintPayment && (
                        <ActionIcon icon={Printer} tone="print" label={T('Imprimer le reçu', 'طباعة الإيصال')} onClick={() => onPrintPayment(p)} />
                      )}
                      {canManage && p.id !== 'initial' && (
                        <ActionIcon icon={Trash2} tone="delete" label={T('Supprimer', 'حذف')} onClick={() => setToDelete(p)} />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Section>

      <ConfirmDialog
        open={!!toDelete}
        onClose={() => !deleting && setToDelete(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        title={T('Supprimer ce paiement ?', 'حذف هذه الدفعة؟')}
        message={T(
          'Le montant sera retiré de l’encaissé et ajouté au reste à payer.',
          'سيُخصم المبلغ من المدفوع ويُضاف إلى المتبقي.',
        )}
        confirmLabel={T('Supprimer', 'حذف')}
        cancelLabel={T('Annuler', 'إلغاء')}
      />
    </div>
  );
};

/* ══════════════════════════════════════════════════════════════════════════
   ONGLET DÉTAIL DU PRIX
   ══════════════════════════════════════════════════════════════════════════ */

const FinancialTab: React.FC<{ lang: Language; reservation: ReservationDetails }> = ({ lang, reservation }) => {
  const T = useT(lang);
  const services = (reservation.additionalServices || []).filter((s: any) => !isAgencyDeliveryService(s));
  const deliveryLines = getReservationDeliveryLines(reservation.additionalServices);
  const protectionName = reservation.protectionAssurance?.name || reservation.protectionAssuranceName;
  const cautionDzd = Number((reservation as any).cautionAmountDzd || reservation.deposit) || 0;
  const cautionOn = (typeof reservation.cautionEnabled === 'undefined' || reservation.cautionEnabled) && cautionDzd > 0;
  const euroRate = (reservation as any).euroRate;
  const assuranceOn = !!(reservation as any).assuranceEnabled;
  const assurancePct = Number((reservation as any).assurancePercentage) || 0;

  // Le total enregistré inclut déjà services, livraison facturée au client et
  // assurance de protection : la location de base est ce qui reste une fois ces
  // lignes retirées, pour que la décomposition retombe exactement sur le total.
  // Payeur : getFeePayer(lieu figé, durée) — cf. utils/deliveryFee.
  const billing = clientBillingSplit(reservation);
  const ownerPaysDelivery = billing.payer === 'owner';
  const protectionCost = protectionName
    ? Math.round((reservation.protectionAssurancePrice || 0) * (reservation.totalDays || 0))
    : 0;
  const extrasTotal =
    services.reduce((sum: number, s: any) => sum + (Number(s.price) || 0), 0)
    + (ownerPaysDelivery ? 0 : deliveryLines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0))
    + protectionCost
    + (ownerPaysDelivery ? 0 : Number(reservation.deliveryFee) || 0);
  const basePrice = Math.max(0, (Number(reservation.totalPrice) || 0) - extrasTotal);
  const closureFees = Number(reservation.additionalFees) || 0;

  return (
    <div className="space-y-5">
      <Section title={T('Décomposition du tarif', 'تفصيل السعر')} icon={Calculator}>
        <div className="px-4 sm:px-5 py-2">
          <Line
            label={<>{T('Location de base', 'الكراء الأساسي')}{reservation.tvaApplied && <span className="ms-1 opacity-70">({T('TVA incluse', 'شامل الضريبة')})</span>}</>}
            value={`${formatAmount(basePrice)} DA`}
          />
          {services.map((s: any) => (
            <Line
              key={s.id}
              label={<>{s.name || s.service_name}{s.driver_id && Number(s.driver_caution) > 0 && (
                <span className="ms-1 opacity-70">({T('caution chauffeur', 'ضمان السائق')} : {formatAmount(Number(s.driver_caution))} DA)</span>
              )}</>}
              value={`${formatAmount(Number(s.price) || 0)} DA`}
            />
          ))}
          {deliveryLines.map(line => (
            <Line
              key={line.leg}
              tone={ownerPaysDelivery ? 'success' : undefined}
              strike={ownerPaysDelivery}
              label={<>{deliveryLegLabel(line.leg, lang)}{line.label.includes(' — ') && <span className="ms-1 opacity-70">({line.label.split(' — ')[1]})</span>}</>}
              value={`${formatAmount(line.amount)} DA`}
            />
          ))}
          {protectionName && (
            <Line
              label={<>{protectionName}{reservation.protectionAssurancePrice != null && reservation.totalDays > 0 && (
                <span className="ms-1 opacity-70">({formatAmount(reservation.protectionAssurancePrice)} DA/{T('j', 'ي')} × {reservation.totalDays})</span>
              )}</>}
              value={`${formatAmount(protectionCost)} DA`}
            />
          )}
          {(reservation.deliveryFee || 0) > 0 && (
            <Line
              tone={ownerPaysDelivery ? 'success' : undefined}
              strike={ownerPaysDelivery}
              label={<>{T('Frais de livraison', 'رسوم التوصيل')} <span className="opacity-70">
                {ownerPaysDelivery
                  ? T('(offerte au client — payée par le propriétaire)', '(مجانية للعميل — على عاتق المالك)')
                  : T('(à la charge du client)', '(على عاتق العميل)')}
                {billing.place.label ? ` · ${billing.place.label}` : ''}
              </span></>}
              value={`${formatAmount(reservation.deliveryFee || 0)} DA`}
            />
          )}
          {(reservation.excessMileage || 0) > 0 && (
            <Line tone="danger" label={T('Kilométrage excédentaire', 'الكيلومترات الزائدة')} value={`${formatAmount(reservation.excessMileage || 0)} DA`} />
          )}
          {(reservation.missingFuel || 0) > 0 && (
            <Line tone="danger" label={T('Carburant manquant', 'الوقود الناقص')} value={`${formatAmount(reservation.missingFuel || 0)} DA`} />
          )}
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-saas-border bg-saas-bg px-4 sm:px-5 py-3.5">
          <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-saas-text-muted">{T('Total général', 'المجموع الكلي')}</span>
          <span className="font-display text-xl font-bold text-saas-text-main ds-num">{formatAmount((Number(reservation.totalPrice) || 0) + closureFees)} DA</span>
        </div>
      </Section>

      {(cautionOn || assuranceOn) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {cautionOn && (
            <Section title={T('Caution', 'الضمان')} icon={Lock}>
              <div className="px-4 sm:px-5 py-2">
                <Line label={T('Montant (DA)', 'المبلغ (دج)')} value={`${formatAmount(cautionDzd)} DA`} />
                {(reservation as any).cautionCurrency === 'EUR' && euroRate && (
                  <>
                    <Line label={T('Montant (EUR)', 'المبلغ (يورو)')} value={`${(Math.round(cautionDzd / euroRate * 100) / 100).toFixed(2)} €`} />
                    <Line label={T('Taux de change', 'سعر الصرف')} value={`${euroRate} DA/€`} />
                  </>
                )}
              </div>
            </Section>
          )}
          {assuranceOn && (
            <Section title={T('Assurance', 'التأمين')} icon={ShieldCheck}>
              <div className="px-4 sm:px-5 py-2">
                <Line label={T('Pourcentage', 'النسبة')} value={`${assurancePct}%`} />
                <Line label={T('Montant', 'المبلغ')} value={`${formatAmount(Math.round(reservation.totalPrice * assurancePct / 100))} DA`} />
              </div>
            </Section>
          )}
        </div>
      )}

      {protectionName && (
        <Section
          title={T('Assurance de protection', 'تأمين الحماية')}
          icon={ShieldCheck}
          actions={<Badge tone="primary">
            {formatAmount(reservation.protectionAssurancePrice || reservation.protectionAssurance?.pricePerDay || 0)} DA/{T('jour', 'يوم')}
          </Badge>}
        >
          <div className="p-4 sm:p-5 space-y-3">
            <p className="font-display text-base font-bold text-saas-text-main">{protectionName}</p>
            {reservation.protectionAssurance && reservation.protectionAssurance.items.length > 0 ? (
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {reservation.protectionAssurance.items.map(item => (
                  <li key={item.linkId || item.itemId} className="flex items-center gap-2 text-[13px]">
                    <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${item.status ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}`}>
                      {item.status ? <Check size={10} /> : <XIcon size={10} />}
                    </span>
                    <span className={item.status ? 'text-saas-text-main' : 'text-saas-text-muted line-through'}>{item.name}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-saas-text-muted">{T('Détail des éléments indisponible.', 'تفاصيل العناصر غير متوفرة.')}</p>
            )}
          </div>
        </Section>
      )}
    </div>
  );
};

/* ══════════════════════════════════════════════════════════════════════════
   FENÊTRE : ENCAISSER UN PAIEMENT
   ══════════════════════════════════════════════════════════════════════════ */

const PaymentModal: React.FC<{
  lang: Language;
  reservation: ReservationDetails;
  onClose: () => void;
  onSave: (draft: { amount: number; method: Payment['method']; note?: string; date: string }) => Promise<void>;
}> = ({ lang, reservation, onClose, onSave }) => {
  const T = useT(lang);
  const remaining = Number(reservation.remainingPayment) || 0;
  const [amount, setAmount] = useState(remaining > 0 ? String(remaining) : '');
  const [method, setMethod] = useState<Payment['method']>('cash');
  const [date, setDate] = useState(localISODate());
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = parseFloat(amount) || 0;
  const after = Math.max(0, remaining - value);
  const tooMuch = remaining > 0 && value > remaining;

  const submit = async () => {
    if (value <= 0) {
      setError(T('Saisissez un montant supérieur à 0.', 'أدخل مبلغًا أكبر من 0.'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({ amount: value, method, note: note.trim() || undefined, date });
      onClose();
    } catch (e: any) {
      setError(`${T("Le paiement n'a pas pu être enregistré", 'تعذر تسجيل الدفعة')} : ${e?.message || e}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!saving}
      size="md"
      icon={Banknote}
      tone="success"
      title={T('Encaisser un paiement', 'تحصيل دفعة')}
      subtitle={`${reservation.client?.firstName || ''} ${reservation.client?.lastName || ''}`.trim()}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>{T('Annuler', 'إلغاء')}</Button>
          <Button variant="success" icon={Check} loading={saving} onClick={submit} disabled={value <= 0}>
            {T('Enregistrer', 'حفظ')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="ds-well grid grid-cols-2 divide-x divide-saas-border rtl:divide-x-reverse">
          <div className="p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Reste à payer', 'المتبقي')}</p>
            <p className="font-display text-lg font-bold text-saas-text-main ds-num">{formatAmount(remaining)} DA</p>
          </div>
          <div className="p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Après paiement', 'بعد الدفع')}</p>
            <p className={`font-display text-lg font-bold ds-num ${after === 0 ? 'text-emerald-400' : 'text-amber-400'}`}>{formatAmount(after)} DA</p>
          </div>
        </div>

        <Field
          label={T('Montant (DA)', 'المبلغ (دج)')}
          required
          hint={tooMuch ? T('Supérieur au reste à payer.', 'أكبر من المبلغ المتبقي.') : undefined}
        >
          <Input type="number" min={0} step={100} value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" dir="ltr" />
        </Field>
        {remaining > 0 && (
          <div className="flex flex-wrap gap-2 -mt-2">
            {[remaining, Math.round(remaining / 2)].filter((v, i, a) => v > 0 && a.indexOf(v) === i).map(v => (
              <button
                key={v}
                type="button"
                onClick={() => setAmount(String(v))}
                className="rounded-lg border border-saas-border bg-saas-bg px-2.5 py-1 text-[11px] font-semibold text-saas-text-muted hover:text-saas-text-main hover:border-saas-primary-via/50 ds-num"
              >
                {v === remaining ? T('Tout régler', 'تسوية الكل') : T('La moitié', 'النصف')} · {formatAmount(v)} DA
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label={T('Méthode', 'الطريقة')}>
            <Select value={method} onChange={e => setMethod(e.target.value as Payment['method'])}>
              {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{T(v.fr, v.ar)}</option>)}
            </Select>
          </Field>
          <Field label={T('Date', 'التاريخ')}>
            <Input type="date" value={date} onChange={e => setDate(e.target.value)} />
          </Field>
        </div>

        <Field label={T('Note', 'ملاحظة')}>
          <Textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder={T('Optionnel', 'اختياري')} />
        </Field>

        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Modal>
  );
};

/* ══════════════════════════════════════════════════════════════════════════
   BLOCS PARTAGÉS : CARBURANT ET CHECK-LIST
   ══════════════════════════════════════════════════════════════════════════ */

export const FuelPicker: React.FC<{ value: FuelLevel; onChange: (v: FuelLevel) => void; T: Tr }> = ({ value, onChange, T }) => (
  <div role="radiogroup" className="grid grid-cols-5 gap-1.5">
    {FUEL_LEVELS.map(level => {
      const active = value === level.value;
      return (
        <button
          key={level.value}
          type="button"
          role="radio"
          aria-checked={active}
          onClick={() => onChange(level.value)}
          className={`ds-check-card ds-check-primary !flex-col !gap-1 !px-1 !py-2.5 text-center ${active ? 'ds-check-card-on' : ''}`}
        >
          <span className="relative block h-1.5 w-full overflow-hidden rounded-full bg-saas-border">
            <span className="absolute inset-y-0 start-0 rounded-full bg-saas-primary-via" style={{ width: `${level.pct}%` }} />
          </span>
          <span className={`text-[12px] font-bold ${active ? 'text-saas-text-main' : 'text-saas-text-muted'}`}>{T(level.fr, level.ar)}</span>
        </button>
      );
    })}
  </div>
);

const ChecklistEditor: React.FC<{
  items: InspectionItem[];
  onChange: (items: InspectionItem[]) => void;
  T: Tr;
  loading?: boolean;
}> = ({ items, onChange, T, loading }) => {
  const toggle = (id: string) => onChange(items.map(i => (i.id === id ? { ...i, checked: !i.checked } : i)));
  const setAll = (checked: boolean) => onChange(items.map(i => ({ ...i, checked })));
  const ok = items.filter(i => i.checked).length;

  return (
    <Section
      title={T('Points de contrôle', 'نقاط الفحص')}
      icon={ClipboardCheck}
      actions={items.length > 0 ? (
        <div className="flex items-center gap-1.5">
          <Badge tone={ok === items.length ? 'success' : 'warning'}><span className="ds-num">{ok}/{items.length}</span></Badge>
          <Button size="xs" variant="outline" icon={Check} onClick={() => setAll(true)}>{T('Tout conforme', 'الكل مطابق')}</Button>
          <Button size="xs" variant="ghost" onClick={() => setAll(false)}>{T('Réinitialiser', 'إعادة')}</Button>
        </div>
      ) : undefined}
    >
      <div className="p-4 sm:p-5">
        {loading ? (
          <p className="text-[13px] text-saas-text-muted">{T('Chargement de la check-list…', 'جارٍ تحميل قائمة الفحص…')}</p>
        ) : items.length === 0 ? (
          <p className="text-[13px] text-saas-text-muted">{T('Aucun point de contrôle disponible.', 'لا توجد عناصر فحص متاحة.')}</p>
        ) : (
          <div className="space-y-4">
            {CHECK_GROUPS.map(g => {
              const list = items.filter(i => groupOf(i) === g.key);
              if (list.length === 0) return null;
              return (
                <div key={g.key} className="space-y-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-saas-text-muted">
                    <g.icon size={12} className="text-saas-primary-via" /> {T(g.fr, g.ar)}
                    <span className="ms-auto ds-num">{list.filter(i => i.checked).length}/{list.length}</span>
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {list.map(item => (
                      <button
                        key={item.id}
                        type="button"
                        role="checkbox"
                        aria-checked={item.checked}
                        onClick={() => toggle(item.id)}
                        className={`ds-check-card ${item.checked ? 'ds-check-card-on ds-check-success' : ''} !py-2.5 text-start`}
                      >
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                          item.checked ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-saas-border text-transparent'
                        }`}>
                          <Check size={12} />
                        </span>
                        <span className={`text-[13px] font-semibold ${item.checked ? 'text-saas-text-main' : 'text-saas-text-muted'}`}>{item.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Section>
  );
};

/** Charge la liste maître quand la réservation n'a encore aucun point de contrôle. */
const useChecklist = (initial: InspectionItem[]) => {
  const [items, setItems] = useState<InspectionItem[]>(initial);
  const [loading, setLoading] = useState(initial.length === 0);
  useEffect(() => {
    if (initial.length > 0) return;
    let cancelled = false;
    loadMasterChecklist()
      .then(list => { if (!cancelled) setItems(list); })
      .catch(err => console.error('Error loading checklist items:', err))
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { items, setItems, loading };
};

const CarSummary: React.FC<{ reservation: ReservationDetails; T: Tr }> = ({ reservation, T }) => (
  <div className="ds-well p-4 grid grid-cols-2 md:grid-cols-4 gap-3">
    <div className="col-span-2 md:col-span-1 min-w-0">
      <p className="truncate font-display text-[15px] font-bold text-saas-text-main">
        {reservation.car?.brand} <span className="text-saas-primary-via">{reservation.car?.model}</span>
      </p>
      <p className="text-[12px] text-saas-text-muted ds-num" dir="ltr">{reservation.car?.registration || '—'}</p>
    </div>
    <Fact icon={User} label={T('Client', 'العميل')} value={`${reservation.client?.firstName || ''} ${reservation.client?.lastName || ''}`.trim()} />
    <Fact icon={Fuel} label={T('Énergie', 'الطاقة')} value={reservation.car?.energy} />
    <Fact icon={Gauge} label={T('Kilométrage actuel', 'العداد الحالي')} value={reservation.car?.mileage != null ? `${formatAmount(reservation.car.mileage)} km` : undefined} />
  </div>
);

/* ══════════════════════════════════════════════════════════════════════════
   FENÊTRE : ACTIVER LA LOCATION (remise des clés)
   ══════════════════════════════════════════════════════════════════════════ */

export const ActivationModal: React.FC<{
  lang: Language;
  reservation: ReservationDetails;
  onClose: () => void;
  onActivate?: (reservation: ReservationDetails) => void | Promise<void>;
}> = ({ lang, reservation, onClose, onActivate }) => {
  const T = useT(lang);
  const dep = reservation.departureInspection;
  const [mileage, setMileage] = useState(
    dep?.mileage != null ? String(dep.mileage) : reservation.car?.mileage != null ? String(reservation.car.mileage) : '',
  );
  const [location, setLocation] = useState(dep?.location || reservation.step1?.departureAgencyName || '');
  const [fuelLevel, setFuelLevel] = useState<FuelLevel>((dep?.fuelLevel as FuelLevel) || 'full');
  const [notes, setNotes] = useState(dep?.notes || '');
  const { items, setItems, loading: loadingItems } = useChecklist(dep?.inspectionItems || []);
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [loadingAgencies, setLoadingAgencies] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    DatabaseService.getAgencies()
      .then(data => { if (!cancelled) setAgencies(data || []); })
      .catch(err => console.error('Error loading agencies:', err))
      .finally(() => { if (!cancelled) setLoadingAgencies(false); });
    return () => { cancelled = true; };
  }, []);

  const km = parseInt(mileage, 10);
  const carKm = Number(reservation.car?.mileage) || 0;

  const submit = async () => {
    if (!Number.isFinite(km) || km < 0) {
      setError(T('Le kilométrage au départ est obligatoire.', 'عداد المغادرة مطلوب.'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await ReservationsService.activateReservationWithInspection({
        reservationId: reservation.id,
        carId: reservation.car?.id || reservation.carId,
        mileage: km,
        fuelLevel,
        location,
        notes,
        inspectionItems: items,
        departureAgencyId: reservation.step1?.departureAgency,
      });
      const now = new Date();
      await onActivate?.({
        ...reservation,
        status: 'active',
        activatedAt: now.toISOString(),
        departureInspection: {
          id: dep?.id || `departure-${reservation.id}`,
          reservationId: reservation.id,
          type: 'departure',
          mileage: km,
          fuelLevel,
          location,
          date: localISODate(now),
          time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
          interiorPhotos: dep?.interiorPhotos || [],
          exteriorPhotos: dep?.exteriorPhotos || [],
          inspectionItems: items,
          notes,
          signature: dep?.signature,
          createdAt: now.toISOString(),
        },
      });
      onClose();
    } catch (e: any) {
      console.error('Error activating reservation:', e);
      setError(`${T("L'activation a échoué", 'فشل التفعيل')} : ${e?.message || e}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!saving}
      size="xl"
      icon={KeyRound}
      tone="success"
      title={T('Activer la location', 'تفعيل الكراء')}
      subtitle={T('Remise des clés et état du véhicule au départ', 'تسليم المفاتيح وحالة المركبة عند المغادرة')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>{T('Annuler', 'إلغاء')}</Button>
          <Button variant="success" icon={KeyRound} loading={saving} onClick={submit}>{T('Confirmer et activer', 'تأكيد وتفعيل')}</Button>
        </>
      }
    >
      <div className="space-y-5">
        <CarSummary reservation={reservation} T={T} />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field
            label={T('Kilométrage au départ', 'عداد المغادرة')}
            required
            hint={Number.isFinite(km) && km < carKm
              ? T(`Inférieur au dernier relevé (${formatAmount(carKm)} km).`, `أقل من آخر قراءة (${formatAmount(carKm)} كم).`)
              : undefined}
          >
            <Input type="number" min={0} value={mileage} onChange={e => setMileage(e.target.value)} placeholder="0" dir="ltr" />
          </Field>
          <Field label={T('Lieu de remise', 'مكان التسليم')}>
            <Select value={location} onChange={e => setLocation(e.target.value)} disabled={loadingAgencies}>
              <option value="">{loadingAgencies ? T('Chargement…', 'جارٍ التحميل…') : T('Sélectionner une agence…', 'اختر وكالة…')}</option>
              {location && !agencies.some(a => a.name === location) && <option value={location}>{location}</option>}
              {agencies.map(a => (
                <option key={a.id} value={a.name}>{a.name}{a.city ? ` (${a.city})` : ''}</option>
              ))}
            </Select>
          </Field>
        </div>

        <Field label={T('Niveau de carburant', 'مستوى الوقود')}>
          <FuelPicker value={fuelLevel} onChange={setFuelLevel} T={T} />
        </Field>

        <ChecklistEditor items={items} onChange={setItems} T={T} loading={loadingItems} />

        <Field label={T('Notes rapides', 'ملاحظات سريعة')}>
          <Textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder={T('Ex : petite rayure sur la portière droite', 'مثال: خدش صغير على الباب الأيمن')} />
        </Field>

        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Modal>
  );
};

/* ══════════════════════════════════════════════════════════════════════════
   FENÊTRE : TERMINER LA LOCATION (restitution)
   ══════════════════════════════════════════════════════════════════════════ */

export const CompletionModal: React.FC<{
  lang: Language;
  reservation: ReservationDetails;
  onClose: () => void;
  onComplete?: (reservation: ReservationDetails) => void | Promise<void>;
}> = ({ lang, reservation, onClose, onComplete }) => {
  const T = useT(lang);
  const depKm = reservation.departureInspection?.mileage;
  const [returnMileage, setReturnMileage] = useState('');
  const [returnFuelLevel, setReturnFuelLevel] = useState<FuelLevel>('full');
  // La restitution se fait au moment de la clôture : date et heure du jour par
  // défaut (modifiables si la location est clôturée après coup).
  const [returnDate, setReturnDate] = useState(() => localISODate());
  const [returnTime, setReturnTime] = useState(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  });
  const [excessMileage, setExcessMileage] = useState('');
  const [missingFuel, setMissingFuel] = useState('');
  // Une réservation créée sans inspection de départ n'a aucun point de contrôle
  // à recopier : on charge alors la liste maître, tous points décochés.
  const { items, setItems, loading: loadingItems } = useChecklist(
    reservation.departureInspection?.inspectionItems.map(item => ({ ...item })) || [],
  );
  const [signature, setSignature] = useState('');
  const [notes, setNotes] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const km = parseInt(returnMileage, 10);
  const distance = Number.isFinite(km) && depKm != null ? km - depKm : null;
  const totalFees = (parseFloat(excessMileage) || 0) + (parseFloat(missingFuel) || 0);

  const handleComplete = async () => {
    if (!Number.isFinite(km) || km < 0) {
      setErrorMessage(T('Le kilométrage de retour est obligatoire.', 'عداد العودة مطلوب.'));
      return;
    }
    if (depKm != null && km < depKm) {
      setErrorMessage(T(
        `Le kilométrage de retour (${formatAmount(km)} km) est inférieur à celui du départ (${formatAmount(depKm)} km).`,
        `عداد العودة (${formatAmount(km)} كم) أقل من عداد المغادرة (${formatAmount(depKm)} كم).`,
      ));
      return;
    }
    setErrorMessage(null);
    setIsLoading(true);
    try {
      await ReservationsService.completeReservationWithInspection({
        reservationId: reservation.id,
        carId: reservation.car?.id || reservation.carId,
        returnMileage: km,
        returnFuelLevel,
        returnLocation: reservation.step1.returnAgency || reservation.step1.departureAgency,
        returnAgencyId: reservation.step1.returnAgency || reservation.step1.departureAgency,
        excessMileage: parseFloat(excessMileage) || 0,
        missingFuel: parseFloat(missingFuel) || 0,
        signatureDataUrl: signature,
        notes,
        inspectionItems: items,
        returnDate,
        returnTime,
      });

      await onComplete?.({
        ...reservation,
        status: 'completed',
        completedAt: new Date().toISOString(),
        returnInspection: {
          id: `return-${reservation.id}`,
          reservationId: reservation.id,
          type: 'return',
          mileage: km,
          fuelLevel: returnFuelLevel,
          location: reservation.step1.returnAgencyName || reservation.step1.departureAgencyName || '',
          date: returnDate,
          time: returnTime,
          interiorPhotos: [],
          exteriorPhotos: [],
          inspectionItems: items,
          notes,
          signature,
          createdAt: new Date().toISOString(),
        },
        excessMileage: parseFloat(excessMileage) || 0,
        missingFuel: parseFloat(missingFuel) || 0,
        additionalFees: totalFees,
        notes,
      });
      onClose();
    } catch (error: any) {
      const msg = error?.message || String(error);
      console.error('Error completing reservation:', error);
      let userMessage = T('Erreur lors de la clôture de la location', 'خطأ في إنهاء الكراء');
      if (/permission|policy/i.test(msg)) {
        userMessage = T("Vous n'avez pas la permission d'effectuer cette action.", 'ليس لديك صلاحية لإجراء هذا الإجراء.');
      } else if (/not found|does not exist/i.test(msg)) {
        userMessage = T("La réservation n'existe pas ou a été supprimée.", 'الحجز غير موجود أو تم حذفه.');
      }
      setErrorMessage(`${userMessage} : ${msg}`);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!isLoading}
      size="2xl"
      icon={Flag}
      title={T('Terminer la location', 'إنهاء الكراء')}
      subtitle={T('Restitution du véhicule et état au retour', 'إرجاع المركبة وحالتها عند العودة')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isLoading}>{T('Annuler', 'إلغاء')}</Button>
          <Button variant="primary" icon={Flag} loading={isLoading} onClick={handleComplete}>{T('Terminer la location', 'إنهاء الكراء')}</Button>
        </>
      }
    >
      <div className="space-y-5">
        <CarSummary reservation={reservation} T={T} />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Section title={T('Kilométrage', 'العداد')} icon={Gauge}>
            <div className="p-4 sm:p-5 grid grid-cols-2 gap-3">
              <Field label={T('Au départ', 'عند المغادرة')}>
                <Input value={depKm != null ? formatAmount(depKm) : '—'} readOnly disabled dir="ltr" />
              </Field>
              <Field label={T('Au retour', 'عند العودة')} required>
                <Input type="number" min={0} value={returnMileage} onChange={e => setReturnMileage(e.target.value)} placeholder="0" dir="ltr" />
              </Field>
              <div className="col-span-2 ds-well flex items-center justify-between px-3 py-2.5">
                <span className="flex items-center gap-1.5 text-[12px] text-saas-text-muted"><Route size={13} /> {T('Distance parcourue', 'المسافة المقطوعة')}</span>
                <span className={`font-display text-base font-bold ds-num ${distance != null && distance < 0 ? 'text-red-400' : 'text-saas-text-main'}`}>
                  {distance != null ? `${formatAmount(distance)} km` : '—'}
                </span>
              </div>
            </div>
          </Section>

          <Section title={T('Carburant', 'الوقود')} icon={Fuel}>
            <div className="p-4 sm:p-5 space-y-3">
              <p className="text-[12px] text-saas-text-muted">
                {T('Au départ', 'عند المغادرة')} : <span className="font-semibold text-saas-text-main">{fuelLabel(reservation.departureInspection?.fuelLevel, T)}</span>
              </p>
              <FuelPicker value={returnFuelLevel} onChange={setReturnFuelLevel} T={T} />
            </div>
          </Section>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Section title={T('Date de retour', 'تاريخ العودة')} icon={CalendarDays}>
            <div className="p-4 sm:p-5 space-y-3">
              <p className="text-[12px] text-saas-text-muted">
                {T('Départ', 'المغادرة')} : <span className="font-semibold text-saas-text-main">{fmtDate(reservation.step1?.departureDate)} · {fmtTime(reservation.step1?.departureTime)}</span>
              </p>
              <div className="grid grid-cols-2 gap-3">
                <Field label={T('Date', 'التاريخ')}><Input type="date" value={returnDate} onChange={e => setReturnDate(e.target.value)} /></Field>
                <Field label={T('Heure', 'الوقت')}><Input type="time" value={returnTime} onChange={e => setReturnTime(e.target.value)} /></Field>
              </div>
            </div>
          </Section>

          <Section title={T('Frais de clôture', 'رسوم الإغلاق')} icon={Coins}>
            <div className="p-4 sm:p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label={T('Km excédentaires (DA)', 'كم زائدة (دج)')}>
                  <Input type="number" min={0} value={excessMileage} onChange={e => setExcessMileage(e.target.value)} placeholder="0" dir="ltr" />
                </Field>
                <Field label={T('Carburant manquant (DA)', 'وقود ناقص (دج)')}>
                  <Input type="number" min={0} value={missingFuel} onChange={e => setMissingFuel(e.target.value)} placeholder="0" dir="ltr" />
                </Field>
              </div>
              <div className="ds-well flex items-center justify-between px-3 py-2.5">
                <span className="text-[12px] text-saas-text-muted">{T('Total des frais', 'إجمالي الرسوم')}</span>
                <span className="font-display text-base font-bold text-saas-text-main ds-num">{formatAmount(totalFees)} DA</span>
              </div>
            </div>
          </Section>
        </div>

        <ChecklistEditor items={items} onChange={setItems} T={T} loading={loadingItems} />

        <Section title={T('Signature du client', 'توقيع العميل')} icon={PenLine}>
          <div className="p-4 sm:p-5">
            <div className="mx-auto w-full max-w-2xl">
              <SignaturePad lang={lang} accent="indigo" heightClass="h-48 sm:h-60" onSignatureChange={setSignature} />
            </div>
          </div>
        </Section>

        <Field label={T('Notes', 'ملاحظات')}>
          <Textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} placeholder={T('Observations au retour…', 'ملاحظات عند العودة…')} />
        </Field>

        {errorMessage && <Notice tone="error">{errorMessage}</Notice>}
      </div>
    </Modal>
  );
};
