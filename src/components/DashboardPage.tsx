import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { DashboardStats, MaintenanceAlert, Language, Car, ReservationDetails, VehicleExpense, User } from '../types';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle, Bell, Calendar, CarFront, ChevronRight, Gauge, RefreshCw,
  TrendingUp, Users, LayoutDashboard, Handshake, CheckCircle2, Wrench,
  CalendarClock, ListFilter, Droplet, ShieldCheck, SearchCheck, Link2,
  Plus, BarChart3, ArrowRight, ChevronDown, ChevronUp, Coins,
} from 'lucide-react';
import { DatabaseService } from '../services/DatabaseService';
import { normalizeCommissionType } from '../utils/consignmentMath';
import { getCarsWithOwners } from '../services/carService';
import { getMonthlyAgencyCommission } from '../services/consignmentService';
import { getVehicleExpenses } from '../services/expenseService';
import { getVidangeAlert, getAssuranceAlert, getControleAlert, getChaineAlert } from '../utils/vidangeAlerts';
import { ReservationsService } from '../services/ReservationsService';
import { getReservationAlerts, ReservationAlert } from '../utils/reservationAlerts';
import { scheduleNotification, checkAndTriggerScheduledNotifications, requestNotificationPermission } from '../services/notificationService';
import { eurOrUndefined } from '../utils/currency';
import {
  PageHeader, Section, StatRow, StatTile, Button, Badge, Notice,
  SegmentedTabs, LoadingState, EmptyState,
  staggerContainer, staggerItem, springSoft, easeEnter,
} from './ui';

interface DashboardPageProps {
  lang: Language;
  isAuthLoading?: boolean;
  user?: User | null;
}

/** Palette d'une ligne d'alerte selon la sévérité. */
/**
 * Gravité → ton du système. Les classes Tailwind écrites en dur
 * (`bg-red-100 text-red-700`…) sont remplacées par une seule classe de ton :
 * la ligne d'alerte dérive ensuite ses surfaces et son texte de `--ds-tone`,
 * donc elle est juste en thème clair comme en carbone sans second jeu de
 * règles. Et l'ordre critique > élevé > moyen > faible est lisible ici d'un
 * seul coup d'œil, ce que quatre quadruplets de classes ne permettaient pas.
 */
type SeverityTone = 'danger' | 'warning' | 'info' | 'success';

const SEVERITY_TONE: Record<string, SeverityTone> = {
  critical: 'danger',
  high: 'warning',
  medium: 'info',
};
const severityTone = (severity: string): SeverityTone => SEVERITY_TONE[severity] ?? 'success';

/** Type d'échéance → icône. Les émojis ne se teintent pas et bavent en petit. */
const MAINTENANCE_ICON: Record<string, typeof Droplet> = {
  vidange: Droplet,
  assurance: ShieldCheck,
  controle: SearchCheck,
  chaine: Link2,
};
const maintenanceIcon = (type: string) => MAINTENANCE_ICON[type] ?? AlertTriangle;

export const DashboardPage: React.FC<DashboardPageProps> = ({ lang, isAuthLoading = false, user = null }) => {
  const navigate = useNavigate();
  const [stats, setStats] = useState<DashboardStats>({
    totalRevenue: 0,
    monthlyRevenue: 0,
    totalReservations: 0,
    activeReservations: 0,
    totalClients: 0,
    totalCars: 0,
    availableCars: 0,
    personalCars: 0,
    consignmentCars: 0,
    maintenanceAlerts: 0,
    overduePayments: 0,
    recentReservations: [],
    revenueByMonth: [],
    carUtilization: []
  });
  const [cars, setCars] = useState<Car[]>([]);
  /** Commissions encaissées sur les locations de conciergerie clôturées ce mois-ci. */
  const [monthlyCommission, setMonthlyCommission] = useState(0);
  const [vehicleExpenses, setVehicleExpenses] = useState<VehicleExpense[]>([]);
  const [reservations, setReservations] = useState<ReservationDetails[]>([]);
  const [alertFilter, setAlertFilter] = useState<'all' | 'maintenance' | 'reservations'>('all');
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDashboardData = async (isManualRefresh = false) => {
    try {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      // Fetch real data from database in parallel
      // Page admin : getCarsWithOwners joint car_owners (réf interne, propriétaire, commission).
      const [dbStats, , carsResult, expensesResult, reservationsResult, commissionThisMonth] = await Promise.all([
        DatabaseService.getDashboardStats(),
        DatabaseService.getMaintenanceAlerts(),
        getCarsWithOwners(),
        getVehicleExpenses(),
        ReservationsService.getReservations(),
        getMonthlyAgencyCommission()
      ]);

      setMonthlyCommission(commissionThisMonth);

      // Set cars and expenses for vidange alerts
      if (carsResult.success && carsResult.cars) {
        setCars(carsResult.cars.map(dbCar => ({
          id: dbCar.id || '',
          brand: dbCar.brand,
          model: dbCar.model,
          registration: dbCar.plate_number,
          year: dbCar.year,
          color: dbCar.color || 'Premium',
          vin: dbCar.vin || '',
          energy: dbCar.energy || 'Essence',
          transmission: dbCar.transmission || 'Automatique',
          seats: dbCar.seats || 5,
          doors: dbCar.doors || 4,
          priceDay: Math.round(Number(dbCar.price_per_day)),
          priceWeek: Math.round(Number(dbCar.price_week || dbCar.price_per_day * 7)),
          priceMonth: Math.round(Number(dbCar.price_month || dbCar.price_per_day * 30)),
          deposit: Math.round(Number(dbCar.deposit) || 0), // 0 = pas de caution (jamais inventée)
          priceDayEur: eurOrUndefined(dbCar.price_day_eur),
          priceWeekEur: eurOrUndefined(dbCar.price_week_eur),
          priceMonthEur: eurOrUndefined(dbCar.price_month_eur),
          depositEur: eurOrUndefined(dbCar.deposit_eur),
          images: dbCar.image_url ? [dbCar.image_url] : [],
          mileage: dbCar.mileage || 0,
          status: dbCar.status === 'maintenance' ? 'maintenance' : 'disponible',
          ownershipType: dbCar.ownership_type === 'consignment' ? 'consignment' : 'personal',
          ownerInfo: dbCar.owner
            ? {
                carId: dbCar.id || '',
                ownerName: dbCar.owner.owner_name,
                ownerPhone: dbCar.owner.owner_phone || undefined,
                internalRef: dbCar.owner.internal_ref || undefined,
                commissionType: normalizeCommissionType(dbCar.owner.commission_type),
                commissionValue: Number(dbCar.owner.commission_value || 0),
              }
            : null,
        })));
      }

      if (expensesResult.success && expensesResult.expenses) {
        setVehicleExpenses(expensesResult.expenses);
      }

      // Set reservations for alerts
      if (Array.isArray(reservationsResult)) {
        setReservations(reservationsResult);
      }

      // Map database stats to component state
      setStats({
        totalRevenue: dbStats.totalRevenue,
        totalClients: dbStats.totalClients,
        totalCars: dbStats.totalCars,
        activeReservations: dbStats.activeReservations,
        maintenanceAlerts: dbStats.maintenanceAlerts,
        monthlyRevenue: dbStats.monthlyRevenue || 0,
        totalReservations: dbStats.totalReservations || 0,
        availableCars: dbStats.availableCars || 0,
        personalCars: dbStats.personalCars || 0,
        consignmentCars: dbStats.consignmentCars || 0,
        overduePayments: dbStats.overduePayments || 0,
        recentReservations: dbStats.recentReservations || [],
        revenueByMonth: dbStats.revenueByMonth || [],
        carUtilization: dbStats.carUtilization || []
      });

      setLoading(false);
      setRefreshing(false);
    } catch (err: any) {
      console.error('Error loading dashboard data:', err);
      setError(err.message || 'Failed to load dashboard data');
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Chargement UNIQUE à l'arrivée sur la page — aucun rafraîchissement
  // automatique. Le bouton « Actualiser » relance le chargement à la demande.
  useEffect(() => {
    if (isAuthLoading) return;
    if (!user) return;
    loadDashboardData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isAuthLoading]);

  // Schedule notifications for reservations expiring tomorrow
  useEffect(() => {
    if (reservations.length === 0) return;

    // Request notification permission on first load
    requestNotificationPermission();

    // Get all alerts to find expiring_tomorrow alerts
    const allAlerts = getReservationAlerts(reservations);
    const expiringTomorrowAlerts = allAlerts.filter(a => a.type === 'expiring_tomorrow');

    // Schedule notifications for each expiring reservation
    expiringTomorrowAlerts.forEach(alert => {
      const returnDate = new Date(alert.reservation.step1.returnDate);
      const clientName = `${alert.reservation.client.firstName} ${alert.reservation.client.lastName}`;
      const vehicleName = `${alert.reservation.car.brand} ${alert.reservation.car.model}`;
      const message = `La réservation de ${clientName} pour ${vehicleName} expire demain!`;

      scheduleNotification(alert.reservationId, returnDate, message);
    });
  }, [reservations]);

  // Déclenche les notifications navigateur planifiées. Cette boucle ne touche
  // AUCUN état React : elle ne provoque donc aucun re-render / refresh de l'UI.
  useEffect(() => {
    checkAndTriggerScheduledNotifications();
    const notificationCheckInterval = setInterval(() => {
      checkAndTriggerScheduledNotifications();
    }, 60000);
    return () => clearInterval(notificationCheckInterval);
  }, []);

  // ── Alertes maintenance (vidange / assurance / contrôle / chaîne) ──────────
  const maintenanceAlerts = useMemo(() => cars
    .flatMap(car => [
      { type: 'vidange', alert: getVidangeAlert(car, vehicleExpenses), car },
      { type: 'assurance', alert: getAssuranceAlert(car, vehicleExpenses), car },
      { type: 'controle', alert: getControleAlert(car, vehicleExpenses), car },
      { type: 'chaine', alert: getChaineAlert(car, vehicleExpenses), car }
    ])
    .filter(item => item.alert !== null && item.alert.status !== 'ok')
    .map(item => ({
      ...item.alert,
      type: item.type,
      carId: item.car.id,
      carInfo: `${item.car.brand} ${item.car.model} - ${item.car.registration}`,
      id: `${item.car.id}-${item.type}`,
      severity: (item.alert as any).status === 'overdue' ? 'critical' : (item.alert as any).status === 'warning' ? 'high' : 'low',
      title: item.type === 'vidange' ? 'Vidange' : item.type === 'assurance' ? 'Assurance' : item.type === 'controle' ? 'Contrôle' : 'Chaîne',
      daysUntilDue: (item.alert as any).daysRemaining || 0,
      dueDate: (item.alert as any).expirationDate || null,
      currentMileage: (item.alert as any).currentMileage || 0,
      nextServiceMileage: (item.alert as any).nextVidangeKm || 0,
      isExpired: (item.alert as any).status === 'overdue',
      createdAt: new Date().toISOString()
    } as MaintenanceAlert)), [cars, vehicleExpenses]);

  const reservationAlerts = useMemo(() => getReservationAlerts(reservations), [reservations]);

  // Commandes du site public en attente d'acceptation par l'agence
  // (statut dédié 'website_reservation').
  const pendingWebOrdersCount = reservations.filter(
    r => r.source === 'website' && (r.status as string) === 'website_reservation'
  ).length;

  // ── File unifiée des notifications, triée par sévérité ─────────────────────
  const severityRank: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  type UnifiedAlert =
    | { kind: 'maintenance'; severity: string; data: MaintenanceAlert }
    | { kind: 'reservation'; severity: string; data: ReservationAlert };

  const unifiedAlerts: UnifiedAlert[] = useMemo(() => {
    const list: UnifiedAlert[] = [
      ...maintenanceAlerts.map(a => ({ kind: 'maintenance' as const, severity: a.severity, data: a })),
      ...reservationAlerts.map(a => ({ kind: 'reservation' as const, severity: a.severity, data: a })),
    ];
    return list.sort((a, b) => (severityRank[a.severity] ?? 9) - (severityRank[b.severity] ?? 9));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maintenanceAlerts, reservationAlerts]);

  const filteredAlerts = unifiedAlerts.filter(a =>
    alertFilter === 'all' ? true : alertFilter === 'maintenance' ? a.kind === 'maintenance' : a.kind === 'reservation'
  );
  const displayedAlerts = showAllAlerts ? filteredAlerts : filteredAlerts.slice(0, 6);

  const criticalCount = unifiedAlerts.filter(a => a.severity === 'critical').length;
  const highCount = unifiedAlerts.filter(a => a.severity === 'high').length;

  // ── Parc scindé : véhicules de l'agence / véhicules confiés (conciergerie) ──
  const personalCarsList    = cars.filter(c => c.ownershipType !== 'consignment');
  const consignmentCarsList = cars.filter(c => c.ownershipType === 'consignment');

  /** Disponible = ni en maintenance, ni couvert aujourd'hui par une réservation en cours. */
  const countAvailable = (list: Car[]) => {
    const today = new Date().toISOString().substring(0, 10);
    const busyCarIds = new Set(
      reservations
        .filter(r => ['pending', 'confirmed', 'active'].includes(r.status))
        .filter(r => {
          const dep = (r.step1?.departureDate || '').substring(0, 10);
          const ret = (r.step1?.returnDate || '').substring(0, 10);
          return dep <= today && today <= ret;
        })
        .map(r => r.carId || r.car?.id)
    );
    return list.filter(c => c.status !== 'maintenance' && !busyCarIds.has(c.id)).length;
  };

  const personalAvailableCount    = countAvailable(personalCarsList);
  const consignmentAvailableCount = countAvailable(consignmentCarsList);

  const handleMaintenanceAlertClick = (alert: MaintenanceAlert) => {
    // Navigate to maintenance page with pre-selected car and expense type
    navigate('/maintenance', {
      state: {
        selectedCarId: alert.carId,
        expenseType: alert.type,
        showExpenseModal: true
      }
    });
  };

  const handleReservationAlertClick = (alert: ReservationAlert) => {
    navigate('/planificateur', {
      state: {
        selectedReservationId: alert.reservationId,
        viewMode: 'details'
      }
    });
  };

  const fmtDA = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} DA`;

  if (loading) {
    return (
      <LoadingState
        message={
          lang === 'fr' ? 'Chargement du tableau de bord…' : 'جاري تحميل لوحة القيادة…'
        }
      />
    );
  }

  if (error) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title={lang === 'fr' ? 'Erreur de chargement' : 'خطأ في التحميل'}
        message={error}
        action={
          <Button variant="primary" icon={RefreshCw} onClick={() => loadDashboardData(true)}>
            {lang === 'fr' ? 'Réessayer' : 'إعادة المحاولة'}
          </Button>
        }
      />
    );
  }

  /* ── Indicateurs ────────────────────────────────────────────────────────
     Quatre chiffres, quatre tons, un par famille de sens — l'argent, le
     temps, le parc, les gens. L'ancien encart « Clients » affichait en
     sous-titre le nombre d'alertes : une information d'alerte rangée dans
     une tuile de clients, que la section d'alertes donnait déjà juste
     au-dessus. Il porte maintenant les paiements en retard, qui sont une
     information de client. */
  const kpiCards = [
    {
      key: 'revenue',
      label: lang === 'fr' ? 'Revenus du mois' : 'إيرادات الشهر',
      value: fmtDA(stats.monthlyRevenue),
      hint: lang === 'fr' ? `Total encaissé : ${fmtDA(stats.totalRevenue)}` : `الإجمالي : ${fmtDA(stats.totalRevenue)}`,
      icon: TrendingUp,
      tone: 'success' as const,
    },
    {
      key: 'reservations',
      label: lang === 'fr' ? 'Réservations actives' : 'الحجوزات النشطة',
      value: `${stats.activeReservations}`,
      hint: lang === 'fr' ? `${stats.totalReservations} au total` : `${stats.totalReservations} إجمالاً`,
      icon: Calendar,
      tone: 'info' as const,
    },
    {
      key: 'cars',
      label: lang === 'fr' ? 'Véhicules disponibles' : 'المركبات المتاحة',
      value: `${stats.availableCars}/${stats.totalCars}`,
      hint: lang === 'fr'
        ? `${stats.personalCars} agence · ${stats.consignmentCars} conciergerie`
        : `${stats.personalCars} وكالة · ${stats.consignmentCars} أمانة`,
      icon: CarFront,
      // Surtout pas le rouge de marque : en carbone il peint la VALEUR, et
      // « 8/11 » en rouge se lit comme une panne alors que tout va bien.
      tone: 'violet' as const,
    },
    {
      key: 'clients',
      label: lang === 'fr' ? 'Clients' : 'العملاء',
      value: `${stats.totalClients}`,
      hint: stats.overduePayments > 0
        ? (lang === 'fr' ? `${stats.overduePayments} paiement(s) en retard` : `${stats.overduePayments} دفعة متأخرة`)
        : (lang === 'fr' ? 'Aucun paiement en retard' : 'لا توجد دفعات متأخرة'),
      icon: Users,
      tone: 'neutral' as const,
    },
  ];

  const maintenanceCount = unifiedAlerts.filter((a) => a.kind === 'maintenance').length;
  const reservationCount = unifiedAlerts.filter((a) => a.kind === 'reservation').length;
  const allClear = unifiedAlerts.length === 0 && pendingWebOrdersCount === 0;

  const today = new Date().toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'ar-DZ', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });

  /** Une ligne d'alerte — même gabarit pour la maintenance et les réservations. */
  const alertRow = (
    key: string,
    tone: SeverityTone,
    Icon: typeof Droplet,
    kindLabel: string,
    title: string,
    context: string,
    message: string,
    chip: string,
    onClick: () => void,
    index: number,
  ) => (
    <motion.button
      key={key}
      variants={staggerItem}
      custom={index}
      whileHover={{ x: 3 }}
      transition={springSoft}
      onClick={onClick}
      className={`ds-alert ds-alert-${tone} group`}
    >
      <span className="ds-alert-icon">
        <Icon size={17} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2 flex-wrap">
          <span className="ds-alert-title truncate">{title}</span>
          <span className="ds-alert-meta uppercase tracking-wider">{kindLabel}</span>
        </span>
        <span className="block ds-alert-meta truncate">{context}</span>
        <span className="block ds-alert-msg truncate">{message}</span>
      </span>
      <span className="ds-alert-chip">{chip}</span>
      <ChevronRight
        size={15}
        className="shrink-0 text-saas-text-muted opacity-40 group-hover:opacity-100 transition-opacity rtl:rotate-180"
      />
    </motion.button>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        icon={LayoutDashboard}
        title={lang === 'fr' ? 'Tableau de bord' : 'لوحة القيادة'}
        subtitle={today}
        actions={
          <Button
            variant="outline"
            icon={RefreshCw}
            loading={refreshing}
            onClick={() => loadDashboardData(true)}
            title={lang === 'fr' ? 'Recharger les données' : 'إعادة تحميل البيانات'}
          >
            {lang === 'fr' ? 'Actualiser' : 'تحديث'}
          </Button>
        }
      />

      {/* ════ 1. CE QUI DEMANDE UNE ACTION ════
          Les alertes restent en tête : c'est la raison d'ouvrir un tableau
          de bord. Mais leur ENCOMBREMENT suit désormais leur nombre — tout
          allait bien et l'écran affichait quand même un grand cadre, un
          en-tête, trois filtres et un pavé « Aucune alerte ». Quand il n'y
          a rien à faire, il ne reste qu'une ligne. */}
      {allClear ? (
        <Notice tone="success" icon={CheckCircle2}>
          {lang === 'fr'
            ? 'Aucune alerte active — véhicules et réservations sous contrôle.'
            : 'لا توجد تنبيهات نشطة — المركبات والحجوزات تحت السيطرة.'}
        </Notice>
      ) : (
        <Section
          icon={Bell}
          title={lang === 'fr' ? 'Alertes & notifications' : 'التنبيهات والإشعارات'}
          actions={
            <div className="flex items-center gap-2.5">
              {criticalCount > 0 && (
                <Badge tone="danger" icon={AlertTriangle}>
                  {criticalCount} {lang === 'fr' ? 'critique' : 'حرج'}
                </Badge>
              )}
              {highCount > 0 && (
                <Badge tone="warning">
                  {highCount} {lang === 'fr' ? 'élevée' : 'مرتفع'}
                </Badge>
              )}
            </div>
          }
        >
          <div className="p-4 space-y-3">
            {/* Les commandes du site web passent avant : elles attendent une
                décision, alors qu'une échéance attend seulement une date. */}
            <AnimatePresence>
              {pendingWebOrdersCount > 0 && (
                <motion.button
                  initial={{ opacity: 0, y: -10, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.98 }}
                  transition={springSoft}
                  whileHover={{ y: -2 }}
                  onClick={() => navigate('/website-commandes')}
                  className="ds-panel ds-panel-violet w-full text-start flex items-center gap-4 cursor-pointer"
                >
                  <motion.span
                    animate={{ rotate: [0, -12, 10, -8, 0] }}
                    transition={{ duration: 1.6, repeat: Infinity, repeatDelay: 1.4 }}
                    className="ds-panel-icon"
                  >
                    <Bell size={18} />
                  </motion.span>
                  <span className="flex-1 min-w-0">
                    <span className="ds-panel-title">
                      {lang === 'fr'
                        ? `${pendingWebOrdersCount} nouvelle${pendingWebOrdersCount > 1 ? 's' : ''} commande${pendingWebOrdersCount > 1 ? 's' : ''} du site web`
                        : `${pendingWebOrdersCount} طلب جديد من الموقع`}
                    </span>
                    <span className="block ds-panel-text mt-1">
                      {lang === 'fr'
                        ? 'En attente de votre acceptation — cliquez pour les traiter'
                        : 'في انتظار موافقتك — انقر لمعالجتها'}
                    </span>
                  </span>
                  <span className="ds-btn ds-btn-fill ds-btn-primary h-9 px-3.5 text-xs gap-1.5 rounded-lg shrink-0 hidden sm:inline-flex">
                    {lang === 'fr' ? 'Traiter' : 'معالجة'}
                    <ArrowRight size={14} className="rtl:rotate-180" />
                  </span>
                </motion.button>
              )}
            </AnimatePresence>

            {/* Le filtre ne sert que s'il y a des deux sortes. */}
            {maintenanceCount > 0 && reservationCount > 0 && (
              <SegmentedTabs
                size="sm"
                value={alertFilter}
                onChange={setAlertFilter}
                options={[
                  { value: 'all',          label: lang === 'fr' ? 'Toutes' : 'الكل',           icon: ListFilter,     count: unifiedAlerts.length },
                  { value: 'maintenance',  label: lang === 'fr' ? 'Maintenance' : 'الصيانة',   icon: Wrench,         count: maintenanceCount },
                  { value: 'reservations', label: lang === 'fr' ? 'Réservations' : 'الحجوزات', icon: CalendarClock,  count: reservationCount },
                ]}
              />
            )}

            <motion.div variants={staggerContainer} initial="hidden" animate="visible" className="space-y-2">
              {displayedAlerts.map((item, index) => {
                const tone = severityTone(item.severity);
                if (item.kind === 'maintenance') {
                  const alert = item.data;
                  return alertRow(
                    `m-${alert.id}`,
                    tone,
                    maintenanceIcon(alert.type),
                    lang === 'fr' ? 'Maintenance' : 'صيانة',
                    alert.title,
                    alert.carInfo,
                    alert.message,
                    alert.isExpired
                      ? (lang === 'fr' ? 'EXPIRÉ' : 'منتهي')
                      : (alert.type === 'vidange' || alert.type === 'chaine')
                        ? `${Math.max(0, (alert.nextServiceMileage || 0) - (alert.currentMileage || 0)).toLocaleString('fr-FR')} km`
                        : `${alert.daysUntilDue} ${lang === 'fr' ? 'j' : 'ي'}`,
                    () => handleMaintenanceAlertClick(alert),
                    index,
                  );
                }
                const alert = item.data;
                return alertRow(
                  `r-${alert.id}`,
                  tone,
                  CalendarClock,
                  lang === 'fr' ? 'Réservation' : 'حجز',
                  alert.title,
                  `${alert.car?.brand ?? ''} ${alert.car?.model ?? ''} · ${alert.reservation?.client?.firstName ?? ''} ${alert.reservation?.client?.lastName ?? ''}`.trim(),
                  alert.message,
                  alert.daysOverdue !== undefined && alert.daysOverdue > 0
                    ? (lang === 'fr' ? `+${alert.daysOverdue} j` : `+${alert.daysOverdue} ي`)
                    : alert.daysUntil !== undefined
                      ? (alert.daysUntil === 0
                          ? (lang === 'fr' ? "Aujourd'hui" : 'اليوم')
                          : `${alert.daysUntil} ${lang === 'fr' ? 'j' : 'ي'}`)
                      : (lang === 'fr' ? 'À traiter' : 'إجراء مطلوب'),
                  () => handleReservationAlertClick(alert),
                  index,
                );
              })}
            </motion.div>

            {filteredAlerts.length > 6 && (
              <Button
                variant="ghost"
                block
                icon={showAllAlerts ? ChevronUp : ChevronDown}
                onClick={() => setShowAllAlerts(!showAllAlerts)}
              >
                {showAllAlerts
                  ? (lang === 'fr' ? 'Réduire' : 'تقليص')
                  : (lang === 'fr' ? `Voir les ${filteredAlerts.length - 6} autres` : `عرض ${filteredAlerts.length - 6} أخرى`)}
              </Button>
            )}
          </div>
        </Section>
      )}

      {/* ════ 2. L'ÉTAT DE L'ACTIVITÉ ════ */}
      <StatRow cols={4}>
        {kpiCards.map((kpi, i) => (
          <StatTile
            key={kpi.key}
            index={i}
            icon={kpi.icon}
            tone={kpi.tone}
            value={kpi.value}
            label={kpi.label}
            hint={kpi.hint}
          />
        ))}
      </StatRow>

      {/* ════ 3. LE PARC — agence d'un côté, conciergerie de l'autre ════ */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Section
          icon={CarFront}
          title={lang === 'fr' ? 'Mes véhicules personnels' : 'مركباتي الشخصية'}
          actions={
            <Button
              variant="ghost"
              size="xs"
              iconRight={ArrowRight}
              onClick={() => navigate('/vehicules', { state: { carsTab: 'personal' } })}
            >
              {lang === 'fr' ? 'Voir tout' : 'عرض الكل'}
            </Button>
          }
        >
          <div className="p-4 space-y-3">
            <div className="flex items-baseline gap-2">
              <span className="ds-tile-value">{stats.personalCars}</span>
              <span className="ds-tile-hint">
                {personalAvailableCount}/{personalCarsList.length}{' '}
                {lang === 'fr' ? 'disponibles' : 'متاحة'}
              </span>
            </div>

            <div className="space-y-1.5">
              {personalCarsList.slice(0, 5).map((car) => (
                <div
                  key={car.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg ds-well"
                >
                  <span className="text-xs font-bold text-saas-text-main truncate">
                    {car.brand} {car.model}
                  </span>
                  <Badge tone={car.status === 'maintenance' ? 'neutral' : 'success'}>
                    {car.status === 'maintenance'
                      ? (lang === 'fr' ? 'Maintenance' : 'صيانة')
                      : (lang === 'fr' ? 'Disponible' : 'متاح')}
                  </Badge>
                </div>
              ))}
              {personalCarsList.length === 0 && (
                <p className="ds-field-hint text-center py-4">
                  {lang === 'fr' ? 'Aucun véhicule personnel.' : 'لا توجد مركبات شخصية.'}
                </p>
              )}
            </div>
          </div>
        </Section>

        {/* Conciergerie — données propriétaire visibles par l'admin uniquement */}
        <Section
          icon={Handshake}
          title={lang === 'fr' ? 'Véhicules en conciergerie' : 'مركبات بالوكالة'}
          actions={
            <Button
              variant="ghost"
              size="xs"
              iconRight={ArrowRight}
              onClick={() => navigate('/vehicules', { state: { carsTab: 'consignment' } })}
            >
              {lang === 'fr' ? 'Voir tout' : 'عرض الكل'}
            </Button>
          }
        >
          <div className="p-4 space-y-3">
            <div className="flex items-baseline gap-2">
              <span className="ds-tile-value">{stats.consignmentCars}</span>
              <span className="ds-tile-hint">
                {consignmentAvailableCount}/{consignmentCarsList.length}{' '}
                {lang === 'fr' ? 'disponibles' : 'متاحة'}
              </span>
            </div>

            <div className="ds-panel ds-panel-warning">
              <div className="flex items-center gap-3">
                <span className="ds-panel-icon">
                  <Coins size={17} />
                </span>
                <div className="min-w-0">
                  <p className="ds-panel-text uppercase tracking-widest font-extrabold">
                    {lang === 'fr' ? 'Commission agence — ce mois' : 'عمولة الوكالة — هذا الشهر'}
                  </p>
                  <p className="ds-tile-value mt-0.5">{fmtDA(monthlyCommission)}</p>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              {consignmentCarsList.slice(0, 5).map((car) => (
                <div
                  key={car.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg ds-well"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-saas-text-main truncate">
                      {car.ownerInfo?.internalRef && (
                        <span className="text-saas-text-muted" dir="ltr">
                          {car.ownerInfo.internalRef} ·{' '}
                        </span>
                      )}
                      {car.brand} {car.model}
                    </p>
                    {car.ownerInfo && (
                      <p className="ds-field-hint truncate">{car.ownerInfo.ownerName}</p>
                    )}
                  </div>
                  {car.ownerInfo && (
                    <Badge tone="warning">
                      {car.ownerInfo.commissionValue.toLocaleString('fr-FR')}{' '}
                      {car.ownerInfo.commissionType === 'percentage'
                        ? '%'
                        : car.ownerInfo.commissionType === 'per_day'
                          ? (lang === 'fr' ? 'DA/j' : 'دج/ي')
                          : 'DA'}
                    </Badge>
                  )}
                </div>
              ))}
              {consignmentCarsList.length === 0 && (
                <p className="ds-field-hint text-center py-4">
                  {lang === 'fr' ? 'Aucun véhicule en conciergerie.' : 'لا توجد مركبات بالوكالة.'}
                </p>
              )}
            </div>
          </div>
        </Section>
      </div>

      {/* ════ 4. LES TENDANCES ════ */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Section icon={TrendingUp} title={lang === 'fr' ? 'Évolution des revenus' : 'تطور الإيرادات'}>
          <div className="p-4 space-y-2.5">
            {stats.revenueByMonth.map((item, index) => {
              const maxRevenue = Math.max(...stats.revenueByMonth.map((m) => m.revenue), 1);
              return (
                <div key={item.month} className="flex items-center gap-3">
                  <span className="w-9 shrink-0 text-[11px] font-black text-saas-text-muted uppercase">
                    {item.month}
                  </span>
                  <div className="flex-1 ds-meter ds-meter-success">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${(item.revenue / maxRevenue) * 100}%` }}
                      transition={{ delay: 0.2 + index * 0.06, duration: 0.65, ease: easeEnter }}
                      className="ds-meter-fill"
                    />
                  </div>
                  <span className="w-24 text-end text-xs font-black text-saas-text-main tabular-nums">
                    {item.revenue.toLocaleString('fr-FR')}{' '}
                    <span className="text-[10px] text-saas-text-muted">DA</span>
                  </span>
                </div>
              );
            })}
            {stats.revenueByMonth.length === 0 && (
              <p className="ds-field-hint text-center py-6">
                {lang === 'fr' ? 'Aucune donnée de revenus.' : 'لا توجد بيانات إيرادات.'}
              </p>
            )}
          </div>
        </Section>

        <Section icon={Gauge} title={lang === 'fr' ? "Taux d'utilisation" : 'معدلات الاستخدام'}>
          <div className="p-4 space-y-3.5">
            {stats.carUtilization.map((car, index) => {
              /* Un taux ÉLEVÉ est une bonne nouvelle commerciale, mais au-delà
                 de 80 % le véhicule n'a plus de marge pour une immobilisation :
                 d'où le rouge, qui signale la tension, pas l'échec. */
              const tone = car.utilization > 80 ? 'danger' : car.utilization > 60 ? 'warning' : 'success';
              return (
                <div key={car.carId}>
                  <div className="flex items-center justify-between gap-3 mb-1.5">
                    <span className="text-xs font-bold text-saas-text-main truncate">
                      {car.carInfo}
                    </span>
                    <Badge tone={tone}>{car.utilization}%</Badge>
                  </div>
                  <div className={`ds-meter ds-meter-${tone}`}>
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${car.utilization}%` }}
                      transition={{ delay: 0.25 + index * 0.06, duration: 0.65, ease: easeEnter }}
                      className="ds-meter-fill"
                    />
                  </div>
                </div>
              );
            })}
            {stats.carUtilization.length === 0 && (
              <p className="ds-field-hint text-center py-6">
                {lang === 'fr' ? "Aucune donnée d'utilisation." : 'لا توجد بيانات استخدام.'}
              </p>
            )}
          </div>
        </Section>
      </div>

      {/* ════ 5. RACCOURCIS ════
          Trois pavés dégradés pleine surface se disputaient l'attention avec
          le reste de la page — bleu, vert, violet, chacun aussi fort que le
          bouton principal. Ce sont des raccourcis : ils se tiennent en bas,
          en surfaces calmes dont seule la vignette porte la couleur. */}
      <motion.div
        variants={staggerContainer}
        initial="hidden"
        animate="visible"
        className="grid grid-cols-1 md:grid-cols-3 gap-4"
      >
        {[
          {
            icon: Plus,
            tone: 'primary',
            title: lang === 'fr' ? 'Nouvelle réservation' : 'حجز جديد',
            desc: lang === 'fr' ? 'Créer une réservation pour vos clients' : 'إنشاء حجز جديد لعملائك',
            to: '/planificateur',
          },
          {
            icon: CarFront,
            tone: 'success',
            title: lang === 'fr' ? 'Ajouter un véhicule' : 'إضافة مركبة',
            desc: lang === 'fr' ? 'Étendre votre flotte automobile' : 'توسيع أسطول سياراتك',
            to: '/vehicules',
          },
          {
            icon: BarChart3,
            tone: 'violet',
            title: lang === 'fr' ? 'Rapports détaillés' : 'تقارير مفصلة',
            desc: lang === 'fr' ? 'Analyser vos performances' : 'تحليل أدائك وإحصائياتك',
            to: '/rapports',
          },
        ].map((action) => (
          <motion.button
            key={action.to}
            variants={staggerItem}
            whileHover={{ y: -4 }}
            whileTap={{ scale: 0.99 }}
            transition={springSoft}
            onClick={() => navigate(action.to)}
            className={`ds-panel ds-panel-${action.tone} text-start flex items-center gap-3.5 cursor-pointer`}
          >
            <span className="ds-panel-icon">
              <action.icon size={18} />
            </span>
            <span className="flex-1 min-w-0">
              <span className="ds-panel-title">{action.title}</span>
              <span className="block ds-panel-text mt-0.5 truncate">{action.desc}</span>
            </span>
            <ArrowRight size={16} className="shrink-0 text-saas-text-muted rtl:rotate-180" />
          </motion.button>
        ))}
      </motion.div>
    </div>
  );
};
