import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Car, Language, VehicleExpense } from '../types';
import { MaintenanceCard } from './MaintenanceCard';
import { CarModal } from './CarModal';
import { VehicleExpenseModal } from './VehicleExpenseModal';
import { MaintenanceStatus, getMaintenanceStatus } from '../services/maintenanceService';
import { motion, AnimatePresence } from 'motion/react';
import {
  Search, Loader2, RefreshCw, Filter, Wrench, AlertOctagon, AlertTriangle, CircleCheck,
} from 'lucide-react';
import {
  PageHeader, Toolbar, SegmentedTabs, SearchField, Button, LoadingState, EmptyState,
} from './ui';
import { getCars, updateCar } from '../services/carService';
import { addVehicleExpense, updateVehicleExpense, getVehicleExpenses } from '../services/expenseService';

import { usePermissions } from '../permissions';
interface MaintenancePageProps {
  lang: Language;
  isAuthLoading?: boolean;
  user?: any;
}

export const MaintenancePage: React.FC<MaintenancePageProps> = ({
  lang,
  isAuthLoading = false,
  user = null,
}) => {
  const { can, isAdmin } = usePermissions();
  const location = useLocation();
  const [cars, setCars] = useState<Car[]>([]);
  const [maintenanceData, setMaintenanceData] = useState<MaintenanceStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'critical' | 'warning' | 'success'>('all');
  const [isCarModalOpen, setIsCarModalOpen] = useState(false);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [selectedCar, setSelectedCar] = useState<Car | null>(null);
  const [selectedExpenseType, setSelectedExpenseType] = useState<'vidange' | 'chaine' | 'assurance' | 'controle' | 'autre'>('vidange');
  const [prefilledExpense, setPrefilledExpense] = useState<Partial<VehicleExpense> | undefined>(undefined);

  const isRtl = lang === 'ar';

  // Load cars data
  const loadCarsData = async () => {
    try {
      setLoading(true);
      const result = await getCars();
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
          images: dbCar.image_url ? [dbCar.image_url] : [],
          mileage: dbCar.mileage || 0,
          status: (dbCar.status || 'disponible') as 'disponible' | 'louer' | 'maintenance' | 'available',
        }));

        setCars(mappedCars);

        // Load all vehicle expenses
        const expensesResult = await getVehicleExpenses();
        const allExpenses = expensesResult.expenses || [];
        console.log(`[MaintenancePage] Loaded ${allExpenses.length} total expenses`);

        // Load maintenance data with expenses
        const maintenanceStatus = await getMaintenanceStatus(mappedCars, allExpenses);
        setMaintenanceData(maintenanceStatus);
      }
    } catch (err) {
      console.error('Error loading cars:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthLoading) return;
    if (!user) return;

    loadCarsData();
  }, [user, isAuthLoading]);

  // Handle navigation from dashboard alert
  useEffect(() => {
    const state = location.state as any;
    // Guard: only proceed if state has all required fields and they are non-empty strings
    if (
      state &&
      typeof state.selectedCarId === 'string' && state.selectedCarId.length > 0 &&
      typeof state.expenseType === 'string' && state.expenseType.length > 0 &&
      state.showExpenseModal === true
    ) {
      // Find the car with the given ID
      const car = cars.find(c => c.id === state.selectedCarId);
      if (car) {
        setSelectedCar(car);
        setSelectedExpenseType(state.expenseType);
        setIsExpenseModalOpen(true);
        // Clear the location state immediately to prevent re-triggering
        window.history.replaceState({}, document.title);
      }
    }
  }, [location.state, cars]);

  const handleEditCar = (car: Car) => {
    setSelectedCar(car);
    setIsCarModalOpen(true);
  };

  const handleSaveCar = async (carData: Partial<Car>) => {
    try {
      if (selectedCar) {
        const updateData = {
          brand: carData.brand || selectedCar.brand,
          model: carData.model || selectedCar.model,
          year: carData.year || selectedCar.year,
          plate_number: carData.registration || selectedCar.registration,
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
          deposit: carData.deposit ?? selectedCar.deposit ?? 0,
          mileage: carData.mileage || selectedCar.mileage,
        };
        const result = await updateCar(selectedCar.id, updateData);
        if (result.success) {
          setCars(prev =>
            prev.map(c =>
              c.id === selectedCar.id ? { ...c, ...carData } : c
            )
          );
          // Reload maintenance data
          await loadCarsData();
        }
      }
      setIsCarModalOpen(false);
      setSelectedCar(null);
    } catch (err) {
      console.error('Error updating car:', err);
    }
  };

  const handleVidangeClick = (car: Car) => {
    setSelectedCar(car);
    setSelectedExpenseType('vidange');
    const expense: Partial<VehicleExpense> = {
      carId: car.id,
      type: 'vidange',
      date: new Date().toISOString().split('T')[0],
      currentMileage: car.mileage,
      // Intervalle (km) jusqu'à la prochaine : la fenêtre calcule elle-même
      // « prochaine à » = kilométrage actuel + intervalle.
      nextVidangeKm: 10000,
    };
    setPrefilledExpense(expense);
    setIsExpenseModalOpen(true);
  };

  const handleChaineClick = (car: Car) => {
    setSelectedCar(car);
    setSelectedExpenseType('chaine');
    const expense: Partial<VehicleExpense> = {
      carId: car.id,
      type: 'chaine',
      date: new Date().toISOString().split('T')[0],
      currentMileage: car.mileage,
      // Intervalle (km) jusqu'à la prochaine : la fenêtre calcule elle-même
      // « prochaine à » = kilométrage actuel + intervalle.
      nextVidangeKm: 10000,
    };
    setPrefilledExpense(expense);
    setIsExpenseModalOpen(true);
  };

  const handleAssuranceClick = (car: Car) => {
    setSelectedCar(car);
    setSelectedExpenseType('assurance');
    const expense: Partial<VehicleExpense> = {
      carId: car.id,
      type: 'assurance',
      date: new Date().toISOString().split('T')[0],
      expirationDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    };
    setPrefilledExpense(expense);
    setIsExpenseModalOpen(true);
  };

  const handleControleClick = (car: Car) => {
    setSelectedCar(car);
    setSelectedExpenseType('controle');
    const expense: Partial<VehicleExpense> = {
      carId: car.id,
      type: 'controle',
      date: new Date().toISOString().split('T')[0],
      expirationDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    };
    setPrefilledExpense(expense);
    setIsExpenseModalOpen(true);
  };

  const handleSaveExpense = async (expenseData: any) => {
    try {
      if (selectedCar) {
        // Toujours un AJOUT : chaque clic sur un bouton de maintenance crée une
        // nouvelle ligne dans l'historique des dépenses du véhicule, il ne modifie
        // jamais la dépense précédente. On respecte le type choisi dans le modal.
        const expense = {
          carId: selectedCar.id,
          type: expenseData.type || selectedExpenseType,
          cost: expenseData.cost || 0,
          date: expenseData.date || new Date().toISOString().split('T')[0],
          note: expenseData.note || '',
          currentMileage: expenseData.currentMileage ?? selectedCar.mileage,
          nextVidangeKm: expenseData.nextVidangeKm || null,
          expirationDate: expenseData.expirationDate || null,
          expenseName: expenseData.expenseName || '',
          oilFilterChanged: expenseData.oilFilterChanged || false,
          airFilterChanged: expenseData.airFilterChanged || false,
          fuelFilterChanged: expenseData.fuelFilterChanged || false,
          acFilterChanged: expenseData.acFilterChanged || false,
        };

        const result = await addVehicleExpense(expense);
        if (result.success) {
          // Reload maintenance data so the card shows the newly saved entry.
          await loadCarsData();
          setIsExpenseModalOpen(false);
          setSelectedCar(null);
          setPrefilledExpense(undefined);
        } else {
          console.error('Error saving expense:', result.error);
          alert(
            lang === 'fr'
              ? `Échec de l'enregistrement de la dépense : ${result.error || 'erreur inconnue'}`
              : `فشل حفظ النفقة: ${result.error || 'خطأ غير معروف'}`
          );
        }
      }
    } catch (err) {
      console.error('Error saving expense:', err);
    }
  };

  const filteredData = maintenanceData.filter(item => {
    const matchesSearch =
      item.car.brand.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.car.model.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.car.registration.toLowerCase().includes(searchTerm.toLowerCase());

    if (!matchesSearch) return false;

    if (filterStatus === 'all') return true;

    // Check if car has any item matching the status
    const items = [
      { type: 'vidange', value: item.vidange.kmRemaining, threshold: 1000 },
      { type: 'chaine', value: item.chaine.kmRemaining, threshold: 1000 },
      { type: 'assurance', value: item.assurance.daysRemaining, threshold: 30 },
      { type: 'controle', value: item.controleTechnique.daysRemaining, threshold: 30 },
    ];

    return items.some(item => {
      if (item.value === null || item.value === undefined) {
        return filterStatus === 'success';
      }

      if (item.type === 'vidange' || item.type === 'chaine') {
        if (filterStatus === 'critical') return item.value <= 0;
        if (filterStatus === 'warning') return item.value > 0 && item.value <= item.threshold;
        if (filterStatus === 'success') return item.value > item.threshold;
      } else {
        if (filterStatus === 'critical') return item.value < 0;
        if (filterStatus === 'warning') return item.value >= 0 && item.value <= item.threshold;
        if (filterStatus === 'success') return item.value > item.threshold;
      }
    });
  });

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Wrench}
        title={lang === 'fr' ? 'Maintenance' : 'الصيانة'}
        subtitle={
          lang === 'fr'
            ? 'Vidange · chaîne · assurance · contrôle technique'
            : 'تغيير الزيت · السلسلة · التأمين · الفحص الفني'
        }
        actions={
          <Button variant="ghost" icon={RefreshCw} loading={loading} onClick={loadCarsData}>
            {lang === 'fr' ? 'Actualiser' : 'تحديث'}
          </Button>
        }
      />

      {/* ── Filtres ──
          Les états sont ordonnés du plus urgent au plus sain : l'œil tombe
          d'abord sur ce qui demande une intervention. */}
      <Toolbar>
        <SegmentedTabs
          value={filterStatus}
          onChange={setFilterStatus}
          options={[
            { value: 'all' as const,      label: lang === 'fr' ? 'Tous' : 'الكل',       icon: Filter },
            { value: 'critical' as const, label: lang === 'fr' ? 'Critique' : 'حرج',    icon: AlertOctagon },
            { value: 'warning' as const,  label: lang === 'fr' ? 'Attention' : 'تنبيه', icon: AlertTriangle },
            { value: 'success' as const,  label: lang === 'fr' ? 'Bon' : 'جيد',         icon: CircleCheck },
          ]}
        />
        <SearchField
          value={searchTerm}
          onChange={setSearchTerm}
          placeholder={lang === 'fr' ? 'Rechercher un véhicule…' : 'بحث عن مركبة…'}
          className="flex-1 min-w-[12rem] max-w-sm"
        />
      </Toolbar>

      {/* Content Grid */}
      {loading ? (
        <LoadingState
          message={lang === 'fr' ? 'Chargement des véhicules…' : 'جاري تحميل السيارات…'}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
            <AnimatePresence mode="popLayout">
              {filteredData.map((maintenance) => (
                <MaintenanceCard
                  key={maintenance.car.id}
                  maintenance={maintenance}
                  lang={lang}
                  onEditCar={!(can('vehicles','edit') || can('maintenance','edit')) ? undefined : handleEditCar}
                  onVidangeClick={!(can('maintenance','create') || can('maintenance','edit')) ? () => {} : handleVidangeClick}
                  onChaineClick={!(can('maintenance','create') || can('maintenance','edit')) ? () => {} : handleChaineClick}
                  onAssuranceClick={!(can('maintenance','create') || can('maintenance','edit')) ? () => {} : handleAssuranceClick}
                  onControleClick={!(can('maintenance','create') || can('maintenance','edit')) ? () => {} : handleControleClick}
                />
              ))}
            </AnimatePresence>
          </div>

          {filteredData.length === 0 && (
            <EmptyState
              icon={Wrench}
              title={lang === 'fr' ? 'Aucun véhicule' : 'لا توجد مركبات'}
              message={
                lang === 'fr'
                  ? 'Aucun véhicule ne correspond à ce filtre ou à cette recherche.'
                  : 'لا توجد مركبة تطابق هذا الفلتر أو هذا البحث.'
              }
            />
          )}
        </>
      )}

      {/* Car Edit Modal */}
      <AnimatePresence>
        {isCarModalOpen && (
          <CarModal
            isOpen={isCarModalOpen}
            onClose={() => {
              setIsCarModalOpen(false);
              setSelectedCar(null);
            }}
            onSave={handleSaveCar}
            car={selectedCar || undefined}
            lang={lang}
          />
        )}
      </AnimatePresence>

      {/* Expense Modal */}
      <AnimatePresence>
        {isExpenseModalOpen && selectedCar && (
          <VehicleExpenseModal
            isOpen={isExpenseModalOpen}
            onClose={() => {
              setIsExpenseModalOpen(false);
              setSelectedCar(null);
              setPrefilledExpense(undefined);
            }}
            onSave={handleSaveExpense}
            expense={prefilledExpense as any}
            cars={[selectedCar]}
            lang={lang}
          />
        )}
      </AnimatePresence>
    </div>
  );
};