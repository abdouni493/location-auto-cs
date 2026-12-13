import React, { useState, useEffect } from 'react';
import { StoreExpense, VehicleExpense, Language, Car, MaintenanceAlert } from '../types';
import { StoreExpenseCard } from './StoreExpenseCard';
import { StoreExpenseModal } from './StoreExpenseModal';
import { VehicleExpenseCard } from './VehicleExpenseCard';
import { VehicleExpenseModal } from './VehicleExpenseModal';
import { ConfirmModal } from './ConfirmModal';
import { Plus, Loader2, AlertCircle, TrendingDown, Store, CarFront } from 'lucide-react';
import {
  PageHeader, Toolbar, SegmentedTabs, SearchField, Button, Notice, EmptyState, LoadingState,
} from './ui';
import { motion, AnimatePresence } from 'motion/react';
import { getStoreExpenses, addStoreExpense, updateStoreExpense, deleteStoreExpense, getVehicleExpenses, addVehicleExpense, updateVehicleExpense, deleteVehicleExpense } from '../services/expenseService';
import { DatabaseService } from '../services/DatabaseService';
import { getVidangeAlert, getAssuranceAlert, getControleAlert, getChaineAlert } from '../utils/vidangeAlerts';

import { usePermissions } from '../permissions';
interface ExpensesPageProps {
  lang: Language;
  cars: Car[];
}

export const ExpensesPage: React.FC<ExpensesPageProps> = ({ lang, cars }) => {
  const { can, isAdmin } = usePermissions();
  const [expenseType, setExpenseType] = useState<'store' | 'vehicle'>('vehicle');
  const [storeExpenses, setStoreExpenses] = useState<StoreExpense[]>([]);
  const [vehicleExpenses, setVehicleExpenses] = useState<VehicleExpense[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingExpense, setEditingExpense] = useState<StoreExpense | VehicleExpense | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ isOpen: boolean; id: string | null }>({ isOpen: false, id: null });
  const [searchQuery, setSearchQuery] = useState('');

  // build alert payload from computed alert object
  const buildMaintenanceAlert = (
    car: Car,
    type: 'vidange' | 'assurance' | 'controle' | 'chaine',
    alertObj: any
  ): Omit<MaintenanceAlert, 'id' | 'created_at'> => {
    const severity: 'low' | 'medium' | 'high' | 'critical' =
      alertObj.status === 'overdue'
        ? 'critical'
        : alertObj.status === 'warning'
        ? 'high'
        : 'medium';

    return {
      carId: car.id,
      carInfo: `${car.brand} ${car.model} - ${car.registration}`,
      type,
      title:
        type === 'vidange'
          ? alertObj.status === 'overdue'
            ? 'Vidange en retard'
            : 'Vidange planifiée'
          : type === 'chaine'
          ? alertObj.status === 'overdue'
            ? 'Chaîne en retard'
            : 'Chaîne planifiée'
          : type === 'assurance'
          ? alertObj.status === 'overdue'
            ? 'Assurance expirée'
            : 'Assurance à jour'
          : alertObj.status === 'overdue'
          ? 'Contrôle technique expirée'
          : 'Contrôle technique à jour',
      message: alertObj.message,
      severity,
      dueDate:
        (type === 'assurance' || type === 'controle') && alertObj.expirationDate
          ? alertObj.expirationDate.toISOString().split('T')[0]
          : undefined,
      isExpired: alertObj.status === 'overdue',
      daysUntilDue:
        alertObj.status === 'overdue'
          ? -alertObj.daysRemaining
          : alertObj.daysRemaining,
      currentMileage: alertObj.currentMileage,
      nextServiceMileage: alertObj.nextVidangeKm,
      createdAt: new Date().toISOString(),
    };
  };

  // Load expenses from database on mount
  useEffect(() => {
    const loadExpenses = async () => {
      try {
        setIsLoading(true);
        setError(null);

        const [storeResult, vehicleResult] = await Promise.all([
          getStoreExpenses(),
          getVehicleExpenses(),
        ]);

        if (storeResult.success && storeResult.expenses) {
          setStoreExpenses(storeResult.expenses);
        }

        if (vehicleResult.success && vehicleResult.expenses) {
          setVehicleExpenses(vehicleResult.expenses);
        }

        setError(null);
      } catch (err: any) {
        console.error('Error loading expenses:', err);
        if (err.message?.includes('JWT') || err.message?.includes('auth') || err.code === 'PGRST301') {
          setError('Session expirée. Veuillez vous reconnecter.');
        } else {
          setError('Failed to load expenses');
        }
      } finally {
        setIsLoading(false);
      }
    };

    loadExpenses();
  }, []);

  // Filter vehicle expenses by car name or chassis number
  const filteredVehicleExpenses = vehicleExpenses.filter(expense => {
    const car = cars.find(c => c.id === expense.carId);
    if (!car) return false;
    const searchLower = searchQuery.toLowerCase();
    return (
      car.brand.toLowerCase().includes(searchLower) ||
      car.model.toLowerCase().includes(searchLower) ||
      car.registration.toLowerCase().includes(searchLower) ||
      car.vin.toLowerCase().includes(searchLower)
    );
  });

  // Get all vehicle expenses sorted by date (newest first) for the Entretien interface
  const allVehicleExpenses = [...vehicleExpenses].sort((a, b) => 
    new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  // Store Expenses
  const handleSaveStoreExpense = async (data: Partial<StoreExpense>) => {
    try {
      if (editingExpense && 'cost' in editingExpense && storeExpenses.some(e => e.id === editingExpense.id)) {
        // Update existing store expense
        const result = await updateStoreExpense(editingExpense.id, data);
        if (result.success && result.expense) {
          setStoreExpenses(storeExpenses.map(e => e.id === editingExpense.id ? result.expense : e));
        }
      } else {
        // Add new store expense
        const newExpenseData = {
          name: data.name || '',
          cost: data.cost || 0,
          date: data.date || new Date().toISOString().split('T')[0],
          note: data.note,
          icon: data.icon || '🏪',
        };
        const result = await addStoreExpense(newExpenseData);
        if (result.success && result.expense) {
          setStoreExpenses([...storeExpenses, result.expense]);
        }
      }
      setIsModalOpen(false);
      setEditingExpense(null);
    } catch (err) {
      console.error('Error saving store expense:', err);
      setError('Failed to save store expense');
    }
  };

  const handleDeleteStoreExpense = (id: string) => {
    setDeleteConfirm({ isOpen: true, id });
  };

  const confirmDeleteStoreExpense = async () => {
    if (deleteConfirm.id) {
      try {
        const result = await deleteStoreExpense(deleteConfirm.id);
        if (result.success) {
          setStoreExpenses(storeExpenses.filter(e => e.id !== deleteConfirm.id));
        }
      } catch (err) {
        console.error('Error deleting store expense:', err);
        setError('Failed to delete store expense');
      }
    }
    setDeleteConfirm({ isOpen: false, id: null });
  };

  // Vehicle Expenses
  const handleSaveVehicleExpense = async (data: Partial<VehicleExpense>) => {
    try {
      if (editingExpense && 'carId' in editingExpense && vehicleExpenses.some(e => e.id === editingExpense.id)) {
        // Update existing vehicle expense
        const result = await updateVehicleExpense(editingExpense.id, data);
        if (result.success && result.expense) {
          const updatedExpenses = vehicleExpenses.map(e => e.id === editingExpense.id ? result.expense! : e);
          setVehicleExpenses(updatedExpenses);

          // also sync alerts similar to new expense case
          if (data.type === 'vidange' || data.type === 'assurance' || data.type === 'controle' || data.type === 'chaine') {
            const car = cars.find(c => c.id === result.expense!.carId);
            if (car) {
              try {
                let alertObj: any = null;
                if (data.type === 'vidange') {
                  alertObj = getVidangeAlert(car, updatedExpenses);
                } else if (data.type === 'chaine') {
                  alertObj = getChaineAlert(car, updatedExpenses);
                } else if (data.type === 'assurance') {
                  alertObj = getAssuranceAlert(car, updatedExpenses);
                } else if (data.type === 'controle') {
                  alertObj = getControleAlert(car, updatedExpenses);
                }
                await DatabaseService.deleteMaintenanceAlert(car.id, data.type || '');
                if (alertObj) {
                  const maintenanceAlert = buildMaintenanceAlert(car, data.type as 'vidange' | 'assurance' | 'controle' | 'chaine', alertObj);
                  await DatabaseService.createMaintenanceAlert(maintenanceAlert);
                }
              } catch (alertError) {
                console.warn('Error syncing maintenance alert:', alertError);
              }
            }
          }
        }
      } else {
        // Add new vehicle expense
        const newExpenseData = {
          carId: data.carId || '',
          type: data.type || 'autre',
          cost: data.cost || 0,
          date: data.date || new Date().toISOString().split('T')[0],
          note: data.note,
          currentMileage: data.currentMileage,
          nextVidangeKm: data.nextVidangeKm,
          expenseName: data.expenseName,
          expirationDate: data.expirationDate,
          // Include filter tracking for vidange
          oilFilterChanged: (data as any).oilFilterChanged || false,
          airFilterChanged: (data as any).airFilterChanged || false,
          fuelFilterChanged: (data as any).fuelFilterChanged || false,
          acFilterChanged: (data as any).acFilterChanged || false,
        };
        const result = await addVehicleExpense(newExpenseData);
        if (result.success && result.expense) {
          // append expense first
          const newExpenses = [...vehicleExpenses, result.expense];
          setVehicleExpenses(newExpenses);

          // If the type should generate an alert, sync alerts to follow latest expense
          if (data.type === 'vidange' || data.type === 'assurance' || data.type === 'controle' || data.type === 'chaine') {
            const car = cars.find(c => c.id === result.expense!.carId);
            if (car) {
              try {
                // compute alert based on updated expenses
                let alertObj: any = null;
                if (data.type === 'vidange') {
                  alertObj = getVidangeAlert(car, newExpenses);
                } else if (data.type === 'chaine') {
                  alertObj = getChaineAlert(car, newExpenses);
                } else if (data.type === 'assurance') {
                  alertObj = getAssuranceAlert(car, newExpenses);
                } else if (data.type === 'controle') {
                  alertObj = getControleAlert(car, newExpenses);
                }

                // first delete previous alerts for this car/type
                await DatabaseService.deleteMaintenanceAlert(car.id, data.type || '');

                if (alertObj) {
                  // use helper to build payload
                  const maintenanceAlert = buildMaintenanceAlert(car, data.type as 'vidange' | 'assurance' | 'controle' | 'chaine', alertObj);
                  await DatabaseService.createMaintenanceAlert(maintenanceAlert);
                  console.log(`Synced ${data.type} alert for car ${car.id}`);
                } else {
                  console.log(`No ${data.type} alert required for car ${car.id}`);
                }
              } catch (alertError) {
                console.warn('Error syncing maintenance alert:', alertError);
              }
            }
          }
        }
      }
      setIsModalOpen(false);
      setEditingExpense(null);
    } catch (err) {
      console.error('Error saving vehicle expense:', err);
      setError('Failed to save vehicle expense');
    }
  };

  const handleDeleteVehicleExpense = (id: string) => {
    setDeleteConfirm({ isOpen: true, id });
  };

  const confirmDeleteVehicleExpense = async () => {
    if (deleteConfirm.id) {
      try {
        const result = await deleteVehicleExpense(deleteConfirm.id);
        if (result.success) {
          setVehicleExpenses(vehicleExpenses.filter(e => e.id !== deleteConfirm.id));
        }
      } catch (err) {
        console.error('Error deleting vehicle expense:', err);
        setError('Failed to delete vehicle expense');
      }
    }
    setDeleteConfirm({ isOpen: false, id: null });
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-saas-bg via-saas-bg-light to-saas-bg p-4 sm:p-6 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-12 h-12 text-saas-primary-via animate-spin mx-auto mb-4" />
          <p className="text-saas-text-muted font-bold">{lang === 'fr' ? 'Chargement...' : 'جاري التحميل...'}</p>
        </div>
      </div>
    );
  }

  return (
    /* Comme les autres pages, elle vit dans le <main> de l'application : pas
       de second fond ni de largeur maximale propre. */
    <div className="space-y-5">
      <PageHeader
        icon={TrendingDown}
        title={{ fr: 'Dépenses', ar: 'النفقات' }[lang]}
        subtitle={
          { fr: 'Magasin et entretien des véhicules', ar: 'المتجر وصيانة المركبات' }[lang]
        }
        actions={
          ((can('expenses','create')) ? (
<Button
            variant="primary"
            icon={Plus}
            onClick={() => {
              setEditingExpense(null);
              setIsModalOpen(true);
            }}
          >
            {{ fr: 'Ajouter une dépense', ar: 'إضافة نفقة' }[lang]}
          </Button>
) : null)
        }
      />

      {error && (
        <Notice tone="error" icon={AlertCircle}>
          <span className="flex items-center justify-between gap-4 w-full">
            <span className="min-w-0">{error}</span>
            {error.includes('Session expirée') && (
              <Button size="xs" variant="danger" onClick={() => window.location.reload()}>
                {lang === 'fr' ? 'Se reconnecter' : 'إعادة الاتصال'}
              </Button>
            )}
          </span>
        </Notice>
      )}

      {/* ── Magasin / Véhicules ──
          Un choix franc entre deux natures de dépense : il commande tout le
          contenu sous lui, donc il est en tête, pleine largeur. */}
      <Toolbar>
        <SegmentedTabs
          value={expenseType}
          onChange={(value) => {
            setExpenseType(value);
            setEditingExpense(null);
            setIsModalOpen(false);
          }}
          options={[
            {
              value: 'store' as const,
              label: { fr: 'Magasin', ar: 'المتجر' }[lang],
              icon: Store,
            },
            {
              value: 'vehicle' as const,
              label: { fr: 'Véhicules', ar: 'المركبات' }[lang],
              icon: CarFront,
            },
          ]}
        />

        {/* La recherche ne concerne que les frais de véhicule : elle n'apparaît
            donc que dans cet onglet, au lieu de rester grisée. */}
        {expenseType === 'vehicle' && (
          <SearchField
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder={
              lang === 'fr'
                ? 'Marque, modèle ou plaque…'
                : 'العلامة أو النموذج أو اللوحة…'
            }
            className="flex-1 min-w-[12rem] max-w-sm"
          />
        )}
      </Toolbar>

        {/* Store Expenses */}
        {expenseType === 'store' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
            <AnimatePresence>
              {storeExpenses.map((expense, index) => (
                <StoreExpenseCard
                  key={expense.id}
                  expense={expense}
                  index={index}
                  lang={lang}
                  onEdit={!(can('expenses','edit')) ? undefined : () => {
                    setEditingExpense(expense);
                    setIsModalOpen(true);
                  }}
                  onDelete={!(can('expenses','delete')) ? undefined : () => handleDeleteStoreExpense(expense.id)}
                />
              ))}
            </AnimatePresence>
          </div>
        )}

        {/* Vehicle Expenses */}
        {expenseType === 'vehicle' && (
          <>
            {/* Vidange Alerts */}
            <div className="mb-8 space-y-4">
              {cars.map((car) => {
                const vidangeAlert = getVidangeAlert(car, vehicleExpenses);
                if (!vidangeAlert || vidangeAlert.status === 'ok') return null;

                return (
                  <motion.div
                    key={car.id}
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`p-5 rounded-2xl border-2 flex items-center gap-4 ${
                      vidangeAlert.status === 'overdue'
                        ? 'bg-red-50 border-red-300'
                        : vidangeAlert.status === 'warning'
                        ? 'bg-amber-50 border-amber-300'
                        : 'bg-green-50 border-green-300'
                    }`}
                  >
                    <AlertCircle className={`flex-shrink-0 ${
                      vidangeAlert.status === 'overdue'
                        ? 'text-red-600'
                        : vidangeAlert.status === 'warning'
                        ? 'text-amber-600'
                        : 'text-green-600'
                    }`} size={24} />
                    <div className="flex-1">
                      <p className={`font-black text-sm uppercase tracking-tight ${
                        vidangeAlert.status === 'overdue'
                          ? 'text-red-700'
                          : vidangeAlert.status === 'warning'
                          ? 'text-amber-700'
                          : 'text-green-700'
                      }`}>
                        {car.brand} {car.model} ({car.registration}): {vidangeAlert.message}
                      </p>
                      <p className={`text-xs mt-1 ${
                        vidangeAlert.status === 'overdue'
                          ? 'text-red-600'
                          : vidangeAlert.status === 'warning'
                          ? 'text-amber-600'
                          : 'text-green-600'
                      }`}>
                        Kilométrage actuel: {vidangeAlert.currentMileage.toLocaleString('fr-FR')} KM | Prochaine vidange à: {vidangeAlert.nextVidangeKm.toLocaleString('fr-FR')} KM
                      </p>
                    </div>
                  </motion.div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
            <AnimatePresence>
              {filteredVehicleExpenses.length > 0 ? (
                filteredVehicleExpenses.map((expense, index) => {
                  const car = cars.find(c => c.id === expense.carId);
                  return (
                    <VehicleExpenseCard
                      key={expense.id}
                      expense={expense}
                      car={car}
                      index={index}
                      lang={lang}
                      onEdit={!(can('expenses','edit')) ? undefined : () => {
                        setEditingExpense(expense);
                        setIsModalOpen(true);
                      }}
                      onDelete={!(can('expenses','delete')) ? undefined : () => handleDeleteVehicleExpense(expense.id)}
                    />
                  );
                })
              ) : (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="col-span-full text-center py-12"
                >
                  <p className="text-saas-text-muted text-lg">
                    {lang === 'fr'
                      ? 'Aucune dépense de véhicule trouvée'
                      : 'لم يتم العثور على نفقات المركبة'}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
            </div>
          </>
        )}

      {/* État vide — commun aux deux onglets, avec le bon libellé et la
          bonne icône selon la nature de dépense affichée. */}
      {((expenseType === 'store' && storeExpenses.length === 0) ||
        (expenseType === 'vehicle' && vehicleExpenses.length === 0)) && (
        <EmptyState
          icon={expenseType === 'store' ? Store : CarFront}
          title={{ fr: 'Aucune dépense', ar: 'لا توجد نفقات' }[lang]}
          message={
            expenseType === 'store'
              ? { fr: "Aucune dépense de magasin n'a encore été enregistrée.", ar: 'لم يتم تسجيل أي نفقة للمتجر بعد.' }[lang]
              : { fr: "Aucun frais de véhicule n'a encore été enregistré.", ar: 'لم يتم تسجيل أي رسوم للمركبات بعد.' }[lang]
          }
          action={
            ((can('expenses','create')) ? (
<Button
              variant="primary"
              icon={Plus}
              onClick={() => {
                setEditingExpense(null);
                setIsModalOpen(true);
              }}
            >
              {{ fr: 'Ajouter une dépense', ar: 'إضافة نفقة' }[lang]}
            </Button>
) : null)
          }
        />
      )}

      {/* Modals */}
      {expenseType === 'store' && (
        <StoreExpenseModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setEditingExpense(null);
          }}
          onSave={handleSaveStoreExpense}
          expense={editingExpense as StoreExpense | undefined}
          lang={lang}
        />
      )}

      {expenseType === 'vehicle' && (
        <VehicleExpenseModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setEditingExpense(null);
          }}
          onSave={handleSaveVehicleExpense}
          expense={editingExpense as VehicleExpense | undefined}
          cars={cars}
          lang={lang}
        />
      )}

      <ConfirmModal
        isOpen={deleteConfirm.isOpen}
        title={{fr: 'Supprimer la dépense', ar: 'حذف النفقة'}}
        message={{
          fr: 'Êtes-vous sûr de vouloir supprimer cette dépense ? Cette action est irréversible.',
          ar: 'هل أنت متأكد من حذف هذه النفقة؟ هذا الإجراء لا يمكن التراجع عنه.'
        }}
        onConfirm={expenseType === 'store' ? confirmDeleteStoreExpense : confirmDeleteVehicleExpense}
        onClose={() => setDeleteConfirm({ isOpen: false, id: null })}
        lang={lang}
      />
    </div>
  );
};
