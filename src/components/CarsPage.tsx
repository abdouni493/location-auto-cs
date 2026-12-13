import React, { useState, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { Car, Rental, Language, Expense, ReservationDetails } from '../types';
import { CarCard } from './CarCard';
import { CarModal } from './CarModal';
import { CarDetailsModal } from './CarDetailsModal';
import { VehicleExpenseModal } from './VehicleExpenseModal';
import { HistoryModal } from './HistoryModal';
import { CarReportModal } from './CarReportModal';
import { ConfirmModal } from './ConfirmModal';
import { CommissionModal } from './CommissionModal';
import { ExchangeRateModal } from './ExchangeRateModal';
import {
  Plus, Search, Loader2, RefreshCw, ArrowRightLeft, CarFront, Handshake,
  CircleCheck, CalendarClock, KeyRound, Wrench, AlertTriangle,
} from 'lucide-react';
import {
  PageHeader, StatRow, StatTile, Toolbar, SegmentedTabs, SearchField,
  Button, Badge, Notice, LoadingState, EmptyState,
} from './ui';
import { motion } from 'motion/react';
import { getCarsWithOwners, addCar, updateCar, deleteCar, applyEurExchangeRate, AddCarData, CarOwnerInput } from '../services/carService';
import { eurOrUndefined, DEFAULT_EUR_RATE } from '../utils/currency';
import { normalizeCommissionType } from '../utils/consignmentMath';
import { DELIVERY_OWNER_THRESHOLD_DAYS, DELIVERY_DEFAULT_FEE_DZD } from '../utils/deliveryFee';
import { addVehicleExpense, getVehicleExpenses } from '../services/expenseService';
import { ReservationsService } from '../services/ReservationsService';
import { DatabaseService } from '../services/DatabaseService';

import { usePermissions } from '../permissions';
interface CarsPageProps {
  lang: Language;
  isAuthLoading?: boolean;
  user?: any;
}

export const CarsPage: React.FC<CarsPageProps> = ({ lang, isAuthLoading = false, user = null }) => {
  const { can, isAdmin } = usePermissions();
  const [cars, setCars] = useState<Car[]>([]);
  const [reservations, setReservations] = useState<ReservationDetails[]>([]);

  // ── Statuts réels calculés à partir des réservations ──────────────────────
  /** Calcule le statut réel de chaque voiture d'après les réservations chargées */
  const computeRealStatuses = (rawCars: Car[], allReservations: ReservationDetails[]): Car[] => {
    const today = new Date().toISOString().substring(0, 10);
    return rawCars.map(car => {
      // La maintenance reste la priorité (saisie manuellement)
      if (car.status === 'maintenance') return car;

      const carRes = allReservations.filter(r => r.carId === car.id || (r.car && r.car.id === car.id));
      const coversToday = (r: ReservationDetails) => {
        const dep = (r.step1?.departureDate || '').substring(0, 10);
        const ret = (r.step1?.returnDate    || '').substring(0, 10);
        return dep <= today && today <= ret;
      };

      const active   = carRes.find(r => r.status === 'active'    && coversToday(r));
      const reserved = carRes.find(r => (r.status === 'confirmed' || r.status === 'pending') && coversToday(r));

      let realStatus: Car['status'] = 'disponible';
      if (active)   realStatus = 'louer';
      else if (reserved) realStatus = 'reserve';

      return { ...car, status: realStatus };
    });
  };

  /** Retourne la réservation en cours pour une voiture donnée (pour afficher client + dates) */
  const getActiveReservationInfo = (carId: string) => {
    const today = new Date().toISOString().substring(0, 10);
    const res = reservations.find(r => {
      const id = r.carId || r.car?.id;
      if (id !== carId) return false;
      if (!['active', 'confirmed', 'pending'].includes(r.status)) return false;
      const dep = (r.step1?.departureDate || '').substring(0, 10);
      const ret = (r.step1?.returnDate    || '').substring(0, 10);
      return dep <= today && today <= ret;
    });
    if (!res) return null;
    return {
      clientName: res.client ? `${res.client.firstName} ${res.client.lastName}` : '',
      departureDate: res.step1?.departureDate || '',
      returnDate:    res.step1?.returnDate    || '',
    };
  };
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 250); // wait quarter-second after user stops typing

    return () => clearTimeout(timer);
  }, [searchTerm]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isCarModalOpen, setIsCarModalOpen] = useState(false);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [selectedCar, setSelectedCar] = useState<Car | null>(null);
  const [carToDelete, setCarToDelete] = useState<string | null>(null);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [reportExpenses, setReportExpenses] = useState<Expense[]>([]);
  const [reportReservations, setReportReservations] = useState<ReservationDetails[]>([]);
  const [isCommissionModalOpen, setIsCommissionModalOpen] = useState(false);
  const [commissionCar, setCommissionCar] = useState<Car | null>(null);
  const [isExchangeModalOpen, setIsExchangeModalOpen] = useState(false);
  // Dernier taux DA/€ appliqué, mémorisé localement pour pré-remplir la modale.
  const [lastEurRate, setLastEurRate] = useState<number>(() => {
    const saved = Number(localStorage.getItem('carsEurRate'));
    return Number.isFinite(saved) && saved > 0 ? saved : DEFAULT_EUR_RATE;
  });
  /**
   * Section active : véhicules de l'agence ou véhicules confiés par des tiers.
   * Le tableau de bord peut pré-sélectionner l'onglet via `location.state.carsTab`.
   */
  const location = useLocation();
  const [activeTab, setActiveTab] = useState<'personal' | 'consignment'>(
    (location.state as { carsTab?: 'personal' | 'consignment' } | null)?.carsTab || 'personal'
  );

  const loadCarsData = async () => {
    try {
      setLoading(true);
      setError(null);
      // Page admin : on charge aussi les données propriétaire des véhicules en conciergerie.
      const result = await getCarsWithOwners();
      if (result.success && result.cars) {
        const mappedCars: Car[] = result.cars.map(dbCar => ({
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
          // Conserve 'maintenance' si en DB ; le vrai statut sera recalculé avec les réservations
          status: dbCar.status === 'maintenance' ? 'maintenance' : 'disponible',
          fuelLevel: dbCar.fuel_level || 'full',
          isHiddenFromSite: dbCar.is_hidden_from_site === true,
          ownershipType: dbCar.ownership_type === 'consignment' ? 'consignment' : 'personal',
          description: dbCar.description || undefined,
          ownerInfo: dbCar.owner
            ? {
                id: dbCar.owner.id,
                carId: dbCar.owner.car_id || dbCar.id || '',
                ownerName: dbCar.owner.owner_name,
                ownerPhone: dbCar.owner.owner_phone || undefined,
                internalRef: dbCar.owner.internal_ref || undefined,
                consignmentDate: dbCar.owner.consignment_date || undefined,
                commissionType: normalizeCommissionType(dbCar.owner.commission_type),
                commissionValue: Number(dbCar.owner.commission_value || 0),
                contractUrl: dbCar.owner.contract_url || undefined,
                privateNotes: dbCar.owner.private_notes || undefined,
                deliveryFeeEnabled: dbCar.owner.delivery_fee_enabled ?? true,
                deliveryThresholdDays: dbCar.owner.delivery_threshold_days != null
                  ? Number(dbCar.owner.delivery_threshold_days) : undefined,
                deliveryFeeAmount: dbCar.owner.delivery_fee_amount != null
                  ? Number(dbCar.owner.delivery_fee_amount) : undefined,
              }
            : null,
        }));
        setCars(mappedCars);
      } else if (result.error) {
        setError(result.error);
      }
    } catch (err) {
      console.error('Error loading cars:', err);
      setError((lang === 'fr' ? 'Impossible de charger les véhicules' : 'تعذر تحميل المركبات'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Skip loading if authentication is still in progress or user not available
    if (isAuthLoading) return;
    if (!user) return;

    loadCarsData();
  }, [user, isAuthLoading]);

  useEffect(() => {
    // Skip loading if authentication is still in progress or user not available
    if (isAuthLoading) return;
    if (!user) return;

    const loadReservations = async () => {
      try {
        console.log('Loading reservations...');
        const reservationsData = await ReservationsService.getReservations();
        setReservations(reservationsData);
      } catch (err) {
        console.error('Error loading reservations:', err);
      }
    };

    loadReservations();
  }, [user, isAuthLoading]);

  // Voitures avec leur statut RÉEL calculé (dépend des réservations chargées)
  const carsWithRealStatus = useMemo(
    () => computeRealStatuses(cars, reservations),
    [cars, reservations]
  );

  const isConsignmentCar = (car: Car) => car.ownershipType === 'consignment';

  // Les deux sections : véhicules de l'agence / véhicules confiés.
  const personalCars    = useMemo(() => carsWithRealStatus.filter(c => !isConsignmentCar(c)), [carsWithRealStatus]);
  const consignmentCars = useMemo(() => carsWithRealStatus.filter(isConsignmentCar),          [carsWithRealStatus]);

  const sectionCars = activeTab === 'consignment' ? consignmentCars : personalCars;

  // Recherche et compteurs de statut portent sur la section active uniquement.
  const filteredCars = sectionCars.filter(car =>
    car.brand.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
    car.model.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
    (car.registration || '').toLowerCase().includes(debouncedSearch.toLowerCase()) ||
    (car.ownerInfo?.internalRef || '').toLowerCase().includes(debouncedSearch.toLowerCase())
  );

  // Compteurs par statut réel
  const counters = useMemo(() => ({
    disponible:  sectionCars.filter(c => c.status === 'disponible').length,
    reserve:     sectionCars.filter(c => c.status === 'reserve').length,
    louer:       sectionCars.filter(c => c.status === 'louer').length,
    maintenance: sectionCars.filter(c => c.status === 'maintenance').length,
  }), [sectionCars]);

  const handleEditCommission = (car: Car) => {
    setCommissionCar(car);
    setIsCommissionModalOpen(true);
  };

  const handleAddCar = () => {
    setSelectedCar(null);
    setIsCarModalOpen(true);
  };

  /**
   * Applique un taux DA/€ à TOUTE la flotte : les tarifs euros (jour/semaine/mois)
   * et la caution sont recalculés depuis les tarifs en dinars de chaque véhicule.
   */
  const handleApplyExchangeRate = async (rate: number) => {
    const result = await applyEurExchangeRate(
      rate,
      cars.map(c => ({
        id: c.id,
        priceDay: c.priceDay,
        priceWeek: c.priceWeek,
        priceMonth: c.priceMonth,
        deposit: c.deposit,
      }))
    );
    if (!result.success) {
      setError(result.error || (lang === 'fr' ? 'Impossible d\'appliquer le taux de change' : 'تعذر تطبيق سعر الصرف'));
      throw new Error(result.error || 'Failed to update exchange rate');
    }
    setLastEurRate(rate);
    localStorage.setItem('carsEurRate', String(rate));
    await loadCarsData();
  };

  const handleEditCar = (car: Car) => {
    setSelectedCar(car);
    setIsCarModalOpen(true);
  };

  /** CarOwnerInfo (camelCase, UI) → colonnes `car_owners`. `internal_ref` reste géré par la DB. */
  const toOwnerRow = (owner: Car['ownerInfo']): CarOwnerInput | undefined => {
    if (!owner) return undefined;
    return {
      owner_name: owner.ownerName.trim(),
      owner_phone: owner.ownerPhone || undefined,
      consignment_date: owner.consignmentDate || undefined,
      commission_type: owner.commissionType,
      commission_value: owner.commissionValue,
      contract_url: owner.contractUrl || undefined,
      private_notes: owner.privateNotes || undefined,
      delivery_fee_enabled: owner.deliveryFeeEnabled ?? true,
      delivery_threshold_days: owner.deliveryThresholdDays ?? DELIVERY_OWNER_THRESHOLD_DAYS,
      delivery_fee_amount: owner.deliveryFeeAmount ?? DELIVERY_DEFAULT_FEE_DZD,
    };
  };

  const handleSaveCar = async (carData: Partial<Car>) => {
    try {
      const ownershipType = carData.ownershipType || 'personal';
      const ownerRow = ownershipType === 'consignment' ? toOwnerRow(carData.ownerInfo) : undefined;

      if (selectedCar) {
        const updateData = {
          brand: carData.brand || selectedCar.brand,
          model: carData.model || selectedCar.model,
          year: carData.year || selectedCar.year,
          plate_number: carData.registration ?? selectedCar.registration,
          price_per_day: carData.priceDay || selectedCar.priceDay,
          status: carData.status || selectedCar.status || 'disponible',
          image_url: carData.images?.[0] || selectedCar.images[0],
          color: carData.color || selectedCar.color,
          vin: carData.vin || selectedCar.vin,
          energy: carData.energy || selectedCar.energy,
          transmission: carData.transmission || selectedCar.transmission,
          seats: carData.seats || selectedCar.seats,
          doors: carData.doors || selectedCar.doors,
          price_week: carData.priceWeek || selectedCar.priceWeek,
          price_month: carData.priceMonth || selectedCar.priceMonth,
          deposit: carData.deposit ?? selectedCar.deposit ?? 0, // une caution remise à 0 doit s'enregistrer
          // `?? null` et non `||` : un tarif euro remis à 0/vide doit être effacé en base.
          price_day_eur: carData.priceDayEur ?? null,
          price_week_eur: carData.priceWeekEur ?? null,
          price_month_eur: carData.priceMonthEur ?? null,
          deposit_eur: carData.depositEur ?? null,
          mileage: carData.mileage || selectedCar.mileage,
          fuel_level: carData.fuelLevel || selectedCar.fuelLevel || 'full',
          ownership_type: ownershipType,
          description: carData.description ?? selectedCar.description,
          owner: ownerRow,
        };
        const result = await updateCar(selectedCar.id, updateData);
        if (result.success) {
          // La référence interne peut venir d'être générée : on recharge depuis la DB.
          await loadCarsData();
        } else {
          setError(result.error || (lang === 'fr' ? 'Impossible d\'enregistrer le véhicule' : 'تعذر حفظ المركبة'));
          return;
        }
      } else {
        const newCarData: AddCarData = {
          brand: carData.brand || '',
          model: carData.model || '',
          year: carData.year || new Date().getFullYear(),
          plate_number: carData.registration || '',
          price_per_day: carData.priceDay || 0,
          status: 'disponible',
          image_url: carData.images?.[0],
          color: carData.color || '',
          vin: carData.vin || '',
          energy: carData.energy || 'Essence',
          transmission: carData.transmission || 'Manuelle',
          seats: carData.seats || 5,
          doors: carData.doors || 5,
          price_week: carData.priceWeek || 0,
          price_month: carData.priceMonth || 0,
          deposit: carData.deposit || 0,
          price_day_eur: carData.priceDayEur ?? null,
          price_week_eur: carData.priceWeekEur ?? null,
          price_month_eur: carData.priceMonthEur ?? null,
          deposit_eur: carData.depositEur ?? null,
          mileage: carData.mileage || 0,
          ownership_type: ownershipType,
          description: carData.description || undefined,
          owner: ownerRow,
        };
        const result = await addCar(newCarData);
        if (result.success && result.car) {
          await loadCarsData();
        } else {
          setError(result.error || (lang === 'fr' ? 'Impossible d\'enregistrer le véhicule' : 'تعذر حفظ المركبة'));
          return;
        }
      }
      setIsCarModalOpen(false);
    } catch (err) {
      console.error('Error saving car:', err);
      setError((lang === 'fr' ? 'Impossible d\'enregistrer le véhicule' : 'تعذر حفظ المركبة'));
    }
  };

  const handleDeleteCar = async (id: string) => {
    setCarToDelete(id);
    setIsConfirmModalOpen(true);
  };

  const confirmDelete = async () => {
    if (carToDelete) {
      try {
        const result = await deleteCar(carToDelete);
        if (result.success) {
          setCars(prev => prev.filter(c => c.id !== carToDelete));
          setCarToDelete(null);
          if (selectedCar?.id === carToDelete) {
            setIsCarModalOpen(false);
          }
        }
      } catch (err) {
        console.error('Error deleting car:', err);
        setError((lang === 'fr' ? 'Impossible de supprimer le véhicule' : 'تعذر حذف المركبة'));
      }
    }
  };

  const handleViewDetails = (car: Car) => {
    setSelectedCar(car);
    setIsDetailsModalOpen(true);
  };

  const handleHistory = (car: Car) => {
    setSelectedCar(car);
    setIsHistoryModalOpen(true);
  };

  const handleExpenses = (car: Car) => {
    setSelectedCar(car);
    setIsExpenseModalOpen(true);
  };

  const handleReports = async (car: Car) => {
    setSelectedCar(car);
    // Fetch all expenses for this car
    const expensesResult = await getVehicleExpenses();
    let carExpenses = [];
    if (expensesResult.success && expensesResult.expenses) {
      carExpenses = expensesResult.expenses.filter(e => e.carId === car.id);
    }
    setReportExpenses(carExpenses);
    // Locations de ce véhicule (une commande du site pas encore acceptée n'en est pas une)
    const carReservations = reservations.filter(
      r => r.carId === car.id && (r.status as string) !== 'website_reservation',
    );
    setReportReservations(carReservations);
    setIsReportModalOpen(true);
  };

  /**
   * Seul le basculement vers/depuis 'maintenance' est autorisé manuellement.
   * Les statuts 'disponible' / 'reserve' / 'louer' sont calculés automatiquement.
   */
  const handleStatusChange = async (carId: string, newStatus: string) => {
    const allowed = ['maintenance', 'disponible'];
    if (!allowed.includes(newStatus)) return; // Sécurité — ignore les appels non autorisés
    try {
      const result = await updateCar(carId, { status: newStatus } as any);
      if (result.success) {
        setCars(prev => prev.map(c =>
          c.id === carId ? { ...c, status: newStatus as Car['status'] } : c
        ));
      } else {
        setError((lang === 'fr' ? 'Impossible de changer le statut du véhicule' : 'تعذر تغيير حالة المركبة'));
      }
    } catch (err) {
      console.error('Error updating car status:', err);
      setError((lang === 'fr' ? 'Impossible de changer le statut du véhicule' : 'تعذر تغيير حالة المركبة'));
    }
  };

  const handleSaveExpense = async (
    expenseData: Partial<Expense> & {
      currentMileage?: number;
      nextVidangeKm?: number;
      expenseName?: string;
    }
  ) => {
    if (!selectedCar) return;
    try {
      const newExpense: Omit<import('../types').VehicleExpense, 'id' | 'createdAt'> = {
        carId: selectedCar.id,
        type: expenseData.type || 'autre',
        cost: expenseData.cost || 0,
        date: expenseData.date || new Date().toISOString().split('T')[0],
        note: expenseData.note,
        currentMileage: expenseData.currentMileage,
        nextVidangeKm: expenseData.nextVidangeKm,
        expirationDate: expenseData.expirationDate,
        expenseName: expenseData.expenseName || expenseData.name,
        // Filtres changés lors d'une vidange (fenêtre « dépense véhicule »).
        ...(['oilFilterChanged', 'airFilterChanged', 'fuelFilterChanged', 'acFilterChanged'] as const)
          .reduce((o, k) => ((expenseData as any)[k] !== undefined ? { ...o, [k]: (expenseData as any)[k] } : o), {}),
      } as any;
      const result = await addVehicleExpense(newExpense);
      if (!result.success) {
        console.error('Error saving expense to DB', result.error);
        setError((lang === 'fr' ? 'Impossible d\'enregistrer la dépense' : 'تعذر حفظ المصروف'));
      }
    } catch (err) {
      console.error('Unexpected error saving expense', err);
      setError((lang === 'fr' ? 'Impossible d\'enregistrer la dépense' : 'تعذر حفظ المصروف'));
    }
  };

  return (
    <div className="space-y-10">
      {error && (
        <Notice tone="error" icon={AlertTriangle}>
          {error}
        </Notice>
      )}

      <PageHeader
        icon={CarFront}
        title={lang === 'fr' ? 'Parc automobile' : 'أسطول السيارات'}
        subtitle={lang === 'fr' ? 'Gestion de votre flotte' : 'إدارة أسطولك'}
        meta={
          !loading ? (
            <>
              <Badge tone="success">
                {counters.disponible} {lang === 'fr' ? 'disponibles' : 'متاحة'}
              </Badge>
              <Badge tone="warning">
                {counters.reserve} {lang === 'fr' ? 'réservés' : 'محجوزة'}
              </Badge>
              <Badge tone="danger">
                {counters.louer} {lang === 'fr' ? 'en location' : 'في الإيجار'}
              </Badge>
            </>
          ) : undefined
        }
        actions={
          <>
            <Button variant="ghost" icon={RefreshCw} onClick={loadCarsData}>
              {lang === 'fr' ? 'Actualiser' : 'تحديث'}
            </Button>
            <Button
              variant="warning"
              icon={ArrowRightLeft}
              onClick={() => setIsExchangeModalOpen(true)}
            >
              {lang === 'fr' ? 'Taux de change' : 'سعر الصرف'}
            </Button>
            {(can('vehicles','create')) && (
<Button variant="primary" icon={Plus} onClick={handleAddCar}>
              {lang === 'fr' ? 'Nouveau véhicule' : 'مركبة جديدة'}
            </Button>
)}
          </>
        }
      />

      {/* ── Barre : recherche + partage personnel / conciergerie ───────────── */}
      {!loading && (
        <Toolbar>
          <SegmentedTabs
            value={activeTab}
            onChange={setActiveTab}
            options={[
              {
                value: 'personal' as const,
                label: lang === 'fr' ? 'Mes véhicules' : 'مركباتي',
                icon: CarFront,
                count: personalCars.length,
              },
              {
                value: 'consignment' as const,
                label: lang === 'fr' ? 'Conciergerie' : 'بالوكالة',
                icon: Handshake,
                count: consignmentCars.length,
              },
            ]}
          />
          <SearchField
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder={lang === 'fr' ? 'Rechercher un véhicule…' : 'بحث عن مركبة…'}
            className="flex-1 min-w-[12rem] max-w-sm"
          />
        </Toolbar>
      )}

      {/* ── Compteurs d'état du parc ───────────────────────────────────────── */}
      {!loading && (
        <StatRow cols={4}>
          <StatTile index={0} tone="success" icon={CircleCheck}
            value={counters.disponible}
            label={lang === 'fr' ? 'Disponibles' : 'متاحة'} />
          <StatTile index={1} tone="warning" icon={CalendarClock}
            value={counters.reserve}
            label={lang === 'fr' ? 'Réservés' : 'محجوزة'} />
          <StatTile index={2} tone="danger" icon={KeyRound}
            value={counters.louer}
            label={lang === 'fr' ? 'En location' : 'في الإيجار'} />
          <StatTile index={3} tone="neutral" icon={Wrench}
            value={counters.maintenance}
            label={lang === 'fr' ? 'Maintenance' : 'صيانة'} />
        </StatRow>
      )}

      {loading ? (
        <LoadingState
          message={lang === 'fr' ? 'Chargement des véhicules…' : 'جاري تحميل السيارات…'}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {filteredCars.map(car => (
              <CarCard
                key={car.id}
                car={car}
                lang={lang}
                onDelete={!(can('vehicles','delete')) ? undefined : handleDeleteCar}
                onEdit={!(can('vehicles','edit')) ? undefined : handleEditCar}
                onViewDetails={handleViewDetails}
                onHistory={handleHistory}
                onExpenses={!(can('vehicles','edit')) ? undefined : handleExpenses}
                onReports={handleReports}
                onStatusChange={!(can('vehicles','edit')) ? undefined : handleStatusChange}
                onEditCommission={!(can('vehicles','edit')) ? undefined : isConsignmentCar(car) ? handleEditCommission : undefined}
                activeReservationInfo={getActiveReservationInfo(car.id)}
              />
            ))}
          </div>

          {filteredCars.length === 0 && (
            <EmptyState
              icon={activeTab === 'consignment' ? Handshake : CarFront}
              title={searchTerm
                ? (lang === 'fr' ? 'Aucun résultat' : 'لا توجد نتائج')
                : activeTab === 'consignment'
                  ? (lang === 'fr' ? 'Aucun véhicule en conciergerie' : 'لا توجد مركبات بالوكالة')
                  : (lang === 'fr' ? 'Aucun véhicule pour le moment' : 'لا توجد مركبات حاليًا')}
              message={searchTerm
                ? (lang === 'fr' ? 'Essayez un autre mot-clé (marque, modèle, immatriculation).' : 'جرّب كلمة أخرى (العلامة، الطراز، الترقيم).')
                : (lang === 'fr' ? 'Ajoutez votre premier véhicule pour commencer.' : 'أضف مركبتك الأولى للبدء.')}
              action={!searchTerm && can('vehicles','create') ? (
                <Button variant="primary" icon={Plus} onClick={handleAddCar}>
                  {lang === 'fr' ? 'Nouveau véhicule' : 'مركبة جديدة'}
                </Button>
              ) : undefined}
            />
          )}
        </>
      )}

      <CarModal
        isOpen={isCarModalOpen}
        onClose={() => setIsCarModalOpen(false)}
        onSave={handleSaveCar}
        onDelete={!(can('vehicles','delete')) ? undefined : handleDeleteCar}
        car={selectedCar || undefined}
        lang={lang}
      />

      <CommissionModal
        isOpen={isCommissionModalOpen}
        onClose={() => setIsCommissionModalOpen(false)}
        onSaved={loadCarsData}
        car={commissionCar}
        lang={lang}
      />

      <ExchangeRateModal
        isOpen={isExchangeModalOpen}
        onClose={() => setIsExchangeModalOpen(false)}
        cars={cars}
        onApply={handleApplyExchangeRate}
        lang={lang}
        initialRate={lastEurRate}
      />

      <ConfirmModal
        isOpen={isConfirmModalOpen}
        onClose={() => setIsConfirmModalOpen(false)}
        onConfirm={confirmDelete}
        title={{
          fr: 'Confirmation de suppression',
          ar: 'تأكيد الحذف'
        }}
        message={{
          fr: 'Êtes-vous sûr de vouloir supprimer ce véhicule ? Cette action est irréversible.',
          ar: 'هل أنت متأكد من رغبتك في حذف هذه المركبة؟ هذا الإجراء لا يمكن التراجع عنه.'
        }}
        lang={lang}
      />

      {selectedCar && (
        <>
          <CarDetailsModal
            isOpen={isDetailsModalOpen}
            onClose={() => setIsDetailsModalOpen(false)}
            car={selectedCar}
            lang={lang}
          />
          <VehicleExpenseModal
            isOpen={isExpenseModalOpen}
            onClose={() => setIsExpenseModalOpen(false)}
            onSave={handleSaveExpense as any}
            cars={[selectedCar]}
            lang={lang}
          />
          <HistoryModal
            isOpen={isHistoryModalOpen}
            onClose={() => setIsHistoryModalOpen(false)}
            car={selectedCar}
            reservations={reservations}
            lang={lang}
          />
          <CarReportModal
            isOpen={isReportModalOpen}
            onClose={() => setIsReportModalOpen(false)}
            car={selectedCar}
            reservations={reportReservations}
            expenses={reportExpenses}
            lang={lang}
          />
        </>
      )}
    </div>
  );
};
