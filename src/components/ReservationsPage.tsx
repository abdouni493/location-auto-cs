import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Eye, Edit, FileText, Calendar, Receipt, Mail, Wallet,
  TrendingUp, Users, AlertCircle, FileSignature, Globe, Building2,
  CalendarRange, CarFront, ArrowRight, Banknote,
} from 'lucide-react';
import { Language, ReservationDetails } from '../types';
import { ReservationsService } from '../services/ReservationsService';
import { DatabaseService } from '../services/DatabaseService';
import { ReservationDetailsView } from './ReservationDetailsView';
import { EditReservationForm } from './EditReservationForm';
import { PersonalizationModal } from './PlannerPage';
import { printHTMLDocument } from '../utils/printDocument';
import { SendContractModal } from './SendContractModal';
import {
  PageHeader, StatTile, StatRow, Toolbar, Card, CardGrid, GridItem,
  EmptyState, LoadingState, Badge, SegmentedTabs, SearchField, Select,
  Modal, Button, ActionIcon, ActionBar, Section,
  staggerContainer, staggerItem, springSoft,
} from './ui';
import type { BadgeTone } from './ui';

import { usePermissions } from '../permissions';
// ── helpers ─────────────────────────────────────────────────────────────────
const T = (fr: string, ar: string, lang: Language) => lang === 'fr' ? fr : ar;
const fmt = (n: number) => Math.round(n || 0).toLocaleString('fr-DZ');
const fmtDate = (d: string) => {
  try { return new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }); }
  catch { return d || '—'; }
};

const dateKey = (d: string) => (d || '').substring(0, 10);

const inRange = (dateStr: string, startDate: string, endDate: string): boolean => {
  if (!dateStr) return false;
  const d = dateKey(dateStr);
  return (!startDate || d >= startDate) && (!endDate || d <= endDate);
};

const calcPaid = (r: ReservationDetails): number => {
  const payments = (r.payments || []) as any[];
  if (payments.length > 0) {
    const total = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    if (total > 0) return total;
  }
  return Math.max(0, (Number(r.totalPrice) || 0) - (Number(r.remainingPayment) || 0));
};

// ── Statuts ──────────────────────────────────────────────────────────────────
// On ne stocke plus des classes Tailwind mais un TON du système : la pastille
// est alors juste en clair comme en carbone, sans table de correspondance.
const STATUS_TONE: Record<string, BadgeTone> = {
  completed:  'violet',
  terminated: 'violet',
  active:     'info',
  confirmed:  'success',
  accepted:   'info',
  pending:    'warning',
  cancelled:  'danger',
};
const STATUS_LABEL: Record<string, { fr: string; ar: string }> = {
  completed: { fr: 'Terminée',  ar: 'منتهية'  },
  terminated: { fr: 'Terminée',  ar: 'منتهية'  },
  active:    { fr: 'Active',    ar: 'نشطة'    },
  confirmed: { fr: 'Confirmée', ar: 'مؤكدة'   },
  accepted:  { fr: 'Acceptée',  ar: 'مقبولة'  },
  pending:   { fr: 'En attente',ar: 'معلقة'   },
  cancelled: { fr: 'Annulée',   ar: 'ملغاة'   },
};

// ── Period options ────────────────────────────────────────────────────────────
type PeriodKey = 'all' | 'today' | '7d' | '30d' | 'custom';
const PERIODS: { key: PeriodKey; fr: string; ar: string }[] = [
  { key: 'all',   fr: 'Tout',            ar: 'الكل'           },
  { key: 'today', fr: "Aujourd'hui",    ar: 'اليوم'          },
  { key: '7d',    fr: '7 derniers jours', ar: '٧ أيام أخيرة'  },
  { key: '30d',   fr: '30 derniers jours',ar: '٣٠ يوماً أخيراً'},
  { key: 'custom', fr: 'Personnalisé',   ar: 'مخصص'           },
];

const getPeriodRange = (key: PeriodKey): { startDate: string; endDate: string } => {
  // Bornes vides = aucun filtre de date (cf. inRange).
  if (key === 'all' || key === 'custom') return { startDate: '', endDate: '' };
  const now  = new Date();
  const end  = now.toISOString().substring(0, 10);
  if (key === 'today') return { startDate: end, endDate: end };
  const start = new Date(now);
  start.setDate(start.getDate() - (key === '7d' ? 6 : 29));
  return { startDate: start.toISOString().substring(0, 10), endDate: end };
};

// ─────────────────────────────────────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────────────────────────────────────
interface ReservationsPageProps {
  lang: Language;
  isAuthLoading?: boolean;
  user?: any;
}

type CurrentView = 'list' | 'details' | 'edit';

export const ReservationsPage: React.FC<ReservationsPageProps> = ({ lang, isAuthLoading = false, user = null }) => {
  const { can, isAdmin } = usePermissions();
  // ── Data
  const [reservations, setReservations] = useState<ReservationDetails[]>([]);
  const [isLoading, setIsLoading]       = useState(true);
  const [agencies, setAgencies]         = useState<any[]>([]);
  const [isLoadingAgencies, setIsLoadingAgencies] = useState(true);

  // ── Navigation
  const [currentView, setCurrentView]             = useState<CurrentView>('list');
  const [selectedReservation, setSelectedReservation] = useState<ReservationDetails | null>(null);

  // ── Print
  const [showPersonalization, setShowPersonalization] = useState<{ reservation: ReservationDetails; type: string } | null>(null);
  // ── Envoi par email
  const [showSendModal, setShowSendModal] = useState<ReservationDetails | null>(null);

  // ── Filters
  // 'all' par défaut : la page liste les locations TERMINÉES, dont presque aucune
  // ne se clôture le jour même — filtrer sur « Aujourd'hui » la laissait vide.
  const [period, setPeriod]         = useState<PeriodKey>('all');
  const todayStr = useMemo(() => new Date().toISOString().substring(0, 10), []);
  const [customStartDate, setCustomStartDate] = useState(todayStr);
  const [customEndDate, setCustomEndDate] = useState(todayStr);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  // Filtre par origine : 'all' | 'website' (site public) | 'agency' (agence)
  const [filterSource, setFilterSource] = useState<'all' | 'website' | 'agency'>('all');

  // ── Debt modal
  const [showDebtModal, setShowDebtModal] = useState(false);

  // ── Load
  useEffect(() => {
    if (isAuthLoading || !user) return;
    const load = async () => {
      try {
        setIsLoading(true);
        const data = await ReservationsService.getReservations();
        setReservations(data);
      } catch (e) {
        console.error('ReservationsPage: failed to load reservations', e);
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [user, isAuthLoading]);

  useEffect(() => {
    if (isAuthLoading || !user) return;
    DatabaseService.getAgencies().then(setAgencies).catch(console.error)
      .finally(() => setIsLoadingAgencies(false));
  }, [user, isAuthLoading]);

  // ── Computed
  const { startDate, endDate } = useMemo(() => {
    if (period === 'custom') {
      return { startDate: customStartDate, endDate: customEndDate };
    }
    return getPeriodRange(period);
  }, [period, customStartDate, customEndDate]);

  /** Contrats = only completed reservations in the selected period */
  const periodReservations = useMemo(
    () => reservations.filter(r =>
      // 'terminated' : ancien libellé encore présent sur d'anciennes lignes.
      (r.status === 'completed' || (r.status as string) === 'terminated') &&
      inRange(r.completedAt || r.step1?.returnDate || r.createdAt, startDate, endDate)
    ),
    [reservations, startDate, endDate]
  );

  /** After text search + source filter */
  const filteredReservations = useMemo(() => {
    let list = periodReservations;
    if (filterSource !== 'all') {
      list = list.filter(r => (r.source || 'agency') === filterSource);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(r => {
        const client = `${r.client?.firstName || ''} ${r.client?.lastName || ''}`.toLowerCase();
        const car    = `${r.car?.brand || ''} ${r.car?.model || ''} ${r.car?.registration || ''}`.toLowerCase();
        return client.includes(q) || car.includes(q);
      });
    }
    return list;
  }, [periodReservations, searchQuery, filterSource]);

  // ── Stats
  const totalGains = useMemo(
    () => periodReservations.reduce((s, r) => s + calcPaid(r), 0),
    [periodReservations]
  );
  const totalReste = useMemo(
    () => periodReservations.reduce((s, r) => s + (Number(r.remainingPayment) || 0), 0),
    [periodReservations]
  );

  /** Réservations impayées (pour le modal dette) */
  const debtReservations = useMemo(
    () => periodReservations.filter(r => (Number(r.remainingPayment) || 0) > 0),
    [periodReservations]
  );

  // ── Actions
  const handleViewDetails = (r: ReservationDetails) => {
    setSelectedReservation(r);
    setCurrentView('details');
  };
  const handleEdit = (r: ReservationDetails) => {
    setSelectedReservation(r);
    setCurrentView('edit');
  };
  const handleBack = () => {
    setCurrentView('list');
    setSelectedReservation(null);
  };
  const handleUpdate = async (updated: ReservationDetails) => {
    try {
      await ReservationsService.updateReservation(updated.id, updated);
      const fresh = await ReservationsService.getReservationById(updated.id);
      setReservations(prev => prev.map(r => r.id === fresh.id ? fresh : r));
      if (selectedReservation?.id === fresh.id) setSelectedReservation(fresh);
    } catch (e) { console.error('Failed to update reservation', e); }
  };

  // ─────────────────────────────────────────────────────────────────────────
  // Sub-views
  // ─────────────────────────────────────────────────────────────────────────
  if (currentView === 'details' && selectedReservation) {
    return (
      <>
        <ReservationDetailsView
          lang={lang}
          reservation={selectedReservation}
          onBack={handleBack}
          onUpdate={handleUpdate}
          onPrint={(type) => setShowPersonalization({ reservation: selectedReservation, type })}
        />
        <AnimatePresence>
          {showPersonalization && (
            <PersonalizationModal
              lang={lang}
              reservation={showPersonalization.reservation}
              type={showPersonalization.type}
              onClose={() => setShowPersonalization(null)}
              onPrint={(content) => printHTMLDocument(content)}
            />
          )}
        </AnimatePresence>
      </>
    );
  }

  if (currentView === 'edit' && selectedReservation) {
    return (
      <EditReservationForm
        lang={lang}
        reservation={selectedReservation}
        onBack={handleBack}
        onUpdate={handleUpdate}
        agencies={agencies}
        isLoadingAgencies={isLoadingAgencies}
      />
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Main list view
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-5">
      {/* ══ EN-TÊTE ════════════════════════════════════════════════════════ */}
      <PageHeader
        icon={FileSignature}
        title={T('Contrats', 'العقود', lang)}
        subtitle={T(
          'Réservations terminées · contrats clôturés',
          'الحجوزات المنتهية · العقود المغلقة',
          lang
        )}
        meta={
          <>
            <Badge tone="violet" icon={FileSignature}>
              {filteredReservations.length} {T('contrats', 'عقود', lang)}
            </Badge>
            {totalReste > 0 && (
              <Badge tone="warning" icon={AlertCircle} pulse>
                {fmt(totalReste)} DZD {T('à encaisser', 'للتحصيل', lang)}
              </Badge>
            )}
          </>
        }
      />

      {/* ══ INDICATEURS ════════════════════════════════════════════════════
          Trois chiffres, pas plus : encaissé, volume, impayé. Le troisième
          est cliquable — c'est le seul sur lequel on peut agir. */}
      <StatRow cols={3}>
        <StatTile
          index={0}
          tone="success"
          icon={TrendingUp}
          value={fmt(totalGains)}
          unit="DZD"
          label={T('Total encaissé', 'إجمالي المحصّل', lang)}
        />
        <StatTile
          index={1}
          tone="info"
          icon={Users}
          value={periodReservations.length}
          label={T('Contrats terminés · période', 'عقود منتهية · الفترة', lang)}
        />
        <StatTile
          index={2}
          tone="warning"
          icon={AlertCircle}
          value={fmt(totalReste)}
          unit="DZD"
          label={T('Total des restes', 'إجمالي الديون', lang)}
          hint={
            debtReservations.length > 0
              ? T(
                  `${debtReservations.length} contrat(s) — cliquer pour le détail`,
                  `${debtReservations.length} عقد — اضغط للتفاصيل`,
                  lang
                )
              : T('Tout est réglé', 'كل شيء مسدد', lang)
          }
          onClick={() => setShowDebtModal(true)}
        />
      </StatRow>

      {/* ══ FILTRES ════════════════════════════════════════════════════════ */}
      <Toolbar>
        <SegmentedTabs
          value={period}
          onChange={setPeriod}
          options={PERIODS.map(p => ({ value: p.key, label: p[lang] }))}
        />

        {/* Les bornes personnalisées n'apparaissent que si on les a demandées :
            elles se déplient à la place du vide, sans décaler la barre. */}
        <AnimatePresence>
          {period === 'custom' && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96, width: 0 }}
              animate={{ opacity: 1, scale: 1, width: 'auto' }}
              exit={{ opacity: 0, scale: 0.96, width: 0 }}
              transition={springSoft}
              className="flex items-center gap-2 overflow-hidden"
            >
              <div className="flex items-center gap-2 ds-well px-3 py-2">
                <Calendar size={14} className="text-saas-text-muted shrink-0" />
                <input
                  type="date"
                  value={customStartDate}
                  onChange={e => setCustomStartDate(e.target.value)}
                  className="bg-transparent border-none outline-none text-xs text-saas-text-main font-semibold"
                />
              </div>
              <ArrowRight size={13} className="text-saas-text-muted shrink-0 rtl:rotate-180" />
              <div className="flex items-center gap-2 ds-well px-3 py-2">
                <Calendar size={14} className="text-saas-text-muted shrink-0" />
                <input
                  type="date"
                  value={customEndDate}
                  onChange={e => setCustomEndDate(e.target.value)}
                  className="bg-transparent border-none outline-none text-xs text-saas-text-main font-semibold"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <SearchField
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder={T('Client, véhicule, immatriculation…', 'عميل، مركبة، رقم لوحة…', lang)}
          className="flex-1 min-w-[12rem] max-w-xs"
        />

        <Select
          value={filterSource}
          onChange={e => setFilterSource(e.target.value as 'all' | 'website' | 'agency')}
          className="w-auto min-w-[10rem]"
          title={T('Filtrer par origine', 'تصفية حسب المصدر', lang)}
        >
          <option value="all">{T('Toutes origines', 'كل المصادر', lang)}</option>
          <option value="website">{T('Site web', 'الموقع', lang)}</option>
          <option value="agency">{T('Agence', 'الوكالة', lang)}</option>
        </Select>
      </Toolbar>

      {/* ══ LISTE ══════════════════════════════════════════════════════════
          Des CARTES et non un tableau : un contrat porte sept informations
          de nature différente (personne, véhicule, dates, trois montants,
          état) que des colonnes serrées rendaient illisibles sur un
          portable, et qui tiennent ici dans un bloc hiérarchisé. */}
      {isLoading ? (
        <LoadingState message={T('Chargement des contrats…', 'جاري تحميل العقود…', lang)} />
      ) : filteredReservations.length === 0 ? (
        <EmptyState
          icon={FileSignature}
          title={T('Aucun contrat terminé', 'لا توجد عقود منتهية', lang)}
          message={T(
            'Aucun contrat ne correspond à cette période ou à cette recherche. Élargissez le filtre de dates.',
            'لا يوجد عقد يطابق هذه الفترة أو هذا البحث. وسّع تصفية التواريخ.',
            lang
          )}
        />
      ) : (
        <CardGrid cols={3}>
          {filteredReservations.map((r) => {
            const paid = calcPaid(r);
            const reste = Number(r.remainingPayment) || 0;
            const total = Number(r.totalPrice) || 0;
            // Part réglée, bornée à 100 % : un acompte supérieur au total
            // (régularisation) ne doit pas faire déborder la jauge.
            const paidRatio = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 100;
            const fromWeb = r.source === 'website';

            return (
              <GridItem key={r.id}>
                <Card className="h-full overflow-hidden">
                  {/* ── Bandeau : qui, et d'où vient le contrat ── */}
                  <div className="p-4 flex items-start gap-3 border-b border-saas-border">
                    <span className="w-10 h-10 rounded-xl bg-saas-bg border border-saas-border flex items-center justify-center shrink-0 text-saas-primary-via font-black text-sm">
                      {(r.client?.firstName?.[0] || '?').toUpperCase()}
                      {(r.client?.lastName?.[0] || '').toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-saas-text-main truncate leading-tight">
                        {r.client ? `${r.client.firstName} ${r.client.lastName}` : '—'}
                      </p>
                      <p className="text-[11px] text-saas-text-muted truncate mt-0.5" dir="ltr">
                        {r.client?.phone || '—'}
                      </p>
                    </div>
                    <Badge tone={fromWeb ? 'info' : 'neutral'} icon={fromWeb ? Globe : Building2}>
                      {fromWeb ? T('Site', 'موقع', lang) : T('Agence', 'وكالة', lang)}
                    </Badge>
                  </div>

                  {/* ── Véhicule et période ── */}
                  <div className="p-4 space-y-3">
                    <div className="flex items-center gap-2.5">
                      <CarFront size={15} className="text-saas-text-muted shrink-0" />
                      <span className="font-bold text-sm text-saas-text-main truncate">
                        {r.car?.brand} {r.car?.model}
                      </span>
                      <span className="ms-auto text-[10px] font-black uppercase tracking-wider text-saas-primary-via shrink-0" dir="ltr">
                        {r.car?.registration || '—'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 text-xs text-saas-text-muted">
                      <CalendarRange size={15} className="shrink-0" />
                      <span>{fmtDate(r.step1?.departureDate || '')}</span>
                      <ArrowRight size={11} className="shrink-0 rtl:rotate-180" />
                      <span>{fmtDate(r.step1?.returnDate || '')}</span>
                    </div>

                    {/* ── Argent : total, payé, reste ── */}
                    <div className="ds-well p-3 space-y-2.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-saas-text-muted">
                          {T('Total', 'الإجمالي', lang)}
                        </span>
                        <span className="font-display font-black text-lg text-saas-text-main ds-num">
                          {fmt(total)}{' '}
                          <span className="text-[10px] font-bold text-saas-text-muted">DZD</span>
                        </span>
                      </div>

                      {/* Jauge d'encaissement : la couleur dit l'état avant
                          même qu'on lise les chiffres. */}
                      <div className="h-1.5 rounded-full bg-saas-border overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${paidRatio}%` }}
                          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1], delay: 0.15 }}
                          className={`h-full rounded-full ${
                            reste > 0
                              ? 'bg-gradient-to-r from-amber-400 to-amber-500'
                              : 'bg-gradient-to-r from-emerald-400 to-emerald-500'
                          }`}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-emerald-600 ds-num">
                          {T('Payé', 'المدفوع', lang)} {fmt(paid)}
                        </span>
                        <span
                          className={`font-bold ds-num ${
                            reste > 0 ? 'text-amber-600' : 'text-saas-text-muted'
                          }`}
                        >
                          {T('Reste', 'المتبقي', lang)} {fmt(reste)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* ══ ACTIONS ══════════════════════════════════════════════
                      Rangées dans un rail unique, teintées par INTENTION :
                      bleu pour consulter, ambre pour modifier, indigo pour
                      imprimer, cyan pour envoyer. La couleur dit le geste,
                      l'infobulle le confirme. */}
                  <div className="mt-auto p-3 pt-0 flex items-center justify-between gap-2">
                    <span className="min-w-0">
                      <Badge tone={STATUS_TONE[r.status] || 'neutral'}>
                        {STATUS_LABEL[r.status]?.[lang] || r.status}
                      </Badge>
                    </span>

                    <ActionBar>
                      <ActionIcon
                        icon={Eye}
                        tone="view"
                        label={T('Voir le détail', 'عرض التفاصيل', lang)}
                        onClick={() => handleViewDetails(r)}
                      />
                      {(can('reservations','edit')) && (
<ActionIcon
                        icon={Edit}
                        tone="edit"
                        label={T('Modifier', 'تعديل', lang)}
                        onClick={() => handleEdit(r)}
                      />
)}
                      {(can('reservations','print')) && (
<ActionIcon
                        icon={FileText}
                        tone="contract"
                        label={T('Imprimer le contrat', 'طباعة العقد', lang)}
                        onClick={() => setShowPersonalization({ reservation: r, type: 'contract' })}
                      />
)}
                      {(can('reservations','print')) && (
<ActionIcon
                        icon={Receipt}
                        tone="invoice"
                        label={T('Imprimer la facture', 'طباعة الفاتورة', lang)}
                        onClick={() => setShowPersonalization({ reservation: r, type: 'invoice' })}
                      />
)}
                      {(can('reservations','print')) && (
<ActionIcon
                        icon={Mail}
                        tone="mail"
                        label={T('Envoyer par email', 'إرسال بالبريد', lang)}
                        onClick={() => setShowSendModal(r)}
                      />
)}
                    </ActionBar>
                  </div>
                </Card>
              </GridItem>
            );
          })}
        </CardGrid>
      )}

      {/* ══ FENÊTRE : LES IMPAYÉS ══════════════════════════════════════════ */}
      <Modal
        open={showDebtModal}
        onClose={() => setShowDebtModal(false)}
        tone="warning"
        size="lg"
        icon={Wallet}
        title={T('Restes à encaisser', 'المبالغ المتبقية', lang)}
        subtitle={`${debtReservations.length} ${T('contrat(s)', 'عقد', lang)} · ${fmt(totalReste)} DZD`}
        bodyClassName="!p-0"
        footer={
          debtReservations.length > 0 ? (
            <div className="flex items-center justify-between w-full gap-3">
              <span className="text-[10px] font-black uppercase tracking-widest text-saas-text-muted">
                {T('Total restant', 'الإجمالي المتبقي', lang)}
              </span>
              <span className="font-display font-black text-xl text-amber-600 ds-num">
                {fmt(totalReste)} DZD
              </span>
            </div>
          ) : undefined
        }
      >
        {debtReservations.length === 0 ? (
          <div className="py-12">
            <EmptyState
              icon={Banknote}
              title={T('Aucun reste à payer', 'لا توجد ديون متبقية', lang)}
              message={T(
                'Tous les contrats de la période sont intégralement réglés.',
                'جميع عقود الفترة مسددة بالكامل.',
                lang
              )}
            />
          </div>
        ) : (
          <motion.div
            variants={staggerContainer}
            initial="hidden"
            animate="visible"
            className="divide-y divide-saas-border"
          >
            {debtReservations.map(r => (
              <motion.div
                key={r.id}
                variants={staggerItem}
                className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-saas-bg transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-saas-text-main truncate text-sm">
                    {r.client ? `${r.client.firstName} ${r.client.lastName}` : '—'}
                  </p>
                  <p className="text-xs text-saas-text-muted truncate mt-0.5">
                    {r.car?.brand} {r.car?.model} · {r.car?.registration}
                  </p>
                  <p className="text-[11px] text-saas-text-muted mt-0.5">
                    {fmtDate(r.step1?.departureDate || '')} → {fmtDate(r.step1?.returnDate || '')}
                  </p>
                </div>
                <div className="text-end shrink-0">
                  <p className="text-[9px] font-black uppercase tracking-widest text-saas-text-muted">
                    {T('Reste', 'المتبقي', lang)}
                  </p>
                  <p className="font-display font-black text-amber-600 ds-num">
                    {fmt(Number(r.remainingPayment))}
                  </p>
                </div>
                <ActionIcon
                  icon={Eye}
                  tone="view"
                  label={T('Voir la réservation', 'عرض الحجز', lang)}
                  onClick={() => { setShowDebtModal(false); handleViewDetails(r); }}
                />
              </motion.div>
            ))}
          </motion.div>
        )}
      </Modal>

      {/* ══ FENÊTRE : IMPRESSION (contrat / facture) ═══════════════════════ */}
      <AnimatePresence>
        {showPersonalization && (
          <PersonalizationModal
            lang={lang}
            reservation={showPersonalization.reservation}
            type={showPersonalization.type}
            onClose={() => setShowPersonalization(null)}
            // Attend le chargement des images (logo, photo) avant d'imprimer.
            onPrint={(content) => printHTMLDocument(content)}
          />
        )}
      </AnimatePresence>

      {/* ══ FENÊTRE : ENVOI PAR EMAIL ══════════════════════════════════════ */}
      <AnimatePresence>
        {showSendModal && (
          <SendContractModal
            lang={lang}
            reservation={showSendModal}
            onClose={() => setShowSendModal(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
