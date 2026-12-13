import React, { useState, useEffect } from 'react';
import { Worker, Language } from '../types';
import { WorkerCard } from './WorkerCard';
import { WorkerModal } from './WorkerModal';
import { WorkerDetailsModal } from './WorkerDetailsModal';
import { WorkerPaymentModal } from './WorkerPaymentModal';
import { WorkerAdvanceModal } from './WorkerAdvanceModal';
import { WorkerAbsenceModal } from './WorkerAbsenceModal';
import { WorkerHistoryModal } from './WorkerHistoryModal';
import { ConfirmModal } from './ConfirmModal';
import { Plus, Search, Loader2, UserCog, AlertTriangle, RefreshCw } from 'lucide-react';
import {
  PageHeader, Toolbar, SearchField, Button, Badge, Notice, EmptyState, LoadingState,
} from './ui';
import { motion, AnimatePresence } from 'motion/react';
import { DatabaseService } from '../services/DatabaseService';
import { usePermissions } from '../permissions';

interface EquipePageProps {
  lang: Language;
}

const INITIAL_WORKERS: Worker[] = [
  {
    id: '1',
    fullName: 'Ahmed Boudjellal',
    dateOfBirth: '1990-05-15',
    phone: '+213 5 1234 5678',
    email: 'ahmed.boudjellal@email.com',
    address: 'Alger, Algeria',
    profilePhoto: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop',
    type: 'driver',
    paymentType: 'daily',
    baseSalary: 3500,
    username: 'ahmed.boudj',
    password: 'SecurePass123',
    advances: [
      { id: '1', amount: 500, date: '2026-02-15', note: 'Emergency' },
      { id: '2', amount: 300, date: '2026-02-28', note: '' },
    ],
    absences: [
      { id: '1', cost: 350, date: '2026-03-01', note: 'Sick leave' },
      { id: '2', cost: 350, date: '2026-03-02', note: '' },
    ],
    payments: [],
    createdAt: new Date().toISOString(),
  },
  {
    id: '2',
    fullName: 'Fatima Zahra',
    dateOfBirth: '1988-03-20',
    phone: '+213 5 9876 5432',
    email: 'fatima.zahra@email.com',
    address: 'Oran, Algeria',
    profilePhoto: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop',
    type: 'admin',
    paymentType: 'monthly',
    baseSalary: 45000,
    username: 'fatima.zahra',
    password: 'Admin@Pass456',
    advances: [
      { id: '1', amount: 2000, date: '2026-02-01', note: 'Salary advance' },
    ],
    absences: [],
    payments: [],
    createdAt: new Date().toISOString(),
  },
];

export const EquipePage: React.FC<EquipePageProps> = ({ lang }) => {
  const { can, isAdmin } = usePermissions();
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState<Worker | null>(null);
  const [selectedWorker, setSelectedWorker] = useState<Worker | null>(null);
  const [activeModal, setActiveModal] = useState<'details' | 'payment' | 'advance' | 'absence' | 'history' | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ isOpen: boolean; workerId: string | null }>({ isOpen: false, workerId: null });

  // Load workers on component mount
  useEffect(() => {
    loadWorkers();
  }, []);

  const loadWorkers = async () => {
    try {
      setLoading(true);
      const data = await DatabaseService.getWorkers();
      setWorkers(data);
    } catch (err) {
      console.error('Error loading workers:', err);
      setError('Erreur lors du chargement des travailleurs');
    } finally {
      setLoading(false);
    }
  };

  const filteredWorkers = workers.filter(w =>
    w.fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    w.email.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleSaveWorker = async (workerData: Partial<Worker>): Promise<void> => {
    try {
      if (editingWorker) {
        // Edit existing
        const updated = await DatabaseService.updateWorker(editingWorker.id, workerData);
        setWorkers(workers.map(w => w.id === updated.id ? { ...updated, advances: w.advances, absences: w.absences, payments: w.payments } : w));
      } else {
        // Create new
        const created = await DatabaseService.createWorker(workerData as Omit<Worker, 'id' | 'createdAt' | 'advances' | 'absences' | 'payments'>);
        setWorkers(prev => [...prev, created]);
      }
      setIsModalOpen(false);
      setEditingWorker(null);
    } catch (err) {
      console.error('Error saving worker:', err);
      throw new Error('Erreur lors de l\'enregistrement');
    }
  };

  const handleDeleteWorker = (workerId: string) => {
    setDeleteConfirm({ isOpen: true, workerId });
  };

  // Open various modals for a selected worker
  const handleOpenModal = (
    worker: Worker,
    modal: 'details' | 'payment' | 'advance' | 'absence' | 'history'
  ) => {
    setSelectedWorker(worker);
    setActiveModal(modal);
  };

  const confirmDelete = async () => {
    if (deleteConfirm.workerId) {
      try {
        await DatabaseService.deleteWorker(deleteConfirm.workerId);
        setWorkers(workers.filter(w => w.id !== deleteConfirm.workerId));
        setDeleteConfirm({ isOpen: false, workerId: null });
      } catch (err) {
        console.error('Error deleting worker:', err);
        setError('Erreur lors de la suppression');
      }
    }
  };

  return (
    /* La page vit DANS le <main> de l'application, qui porte déjà son fond et
       ses marges : le `min-h-screen` + dégradé d'origine créait un second
       fond, décalé de celui du reste du produit. */
    <div className="space-y-5">
      <PageHeader
        icon={UserCog}
        title={lang === 'fr' ? 'Équipe' : 'الفريق'}
        subtitle={lang === 'fr' ? 'Salaires, avances et absences' : 'الرواتب والسلف والغياب'}
        meta={
          !loading ? (
            <Badge tone="info" icon={UserCog}>
              {filteredWorkers.length} {lang === 'fr' ? 'membres' : 'عضو'}
            </Badge>
          ) : undefined
        }
        actions={
          can('team', 'create') ? (
          <Button
            variant="primary"
            icon={Plus}
            onClick={() => {
              setEditingWorker(null);
              setIsModalOpen(true);
            }}
          >
            {lang === 'fr' ? 'Ajouter' : 'إضافة'}
          </Button>
          ) : undefined
        }
      />

      {error && (
        <Notice tone="error" icon={AlertTriangle}>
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

      <Toolbar>
        <SearchField
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder={lang === 'fr' ? 'Rechercher un travailleur…' : 'ابحث عن عامل…'}
          className="flex-1 min-w-[12rem]"
        />
      </Toolbar>

        {/* Workers Grid */}
        {loading ? (
          <LoadingState
            message={lang === 'fr' ? 'Chargement des travailleurs…' : 'جاري تحميل العمال…'}
          />
        ) : error ? (
          <EmptyState
            icon={AlertTriangle}
            title={lang === 'fr' ? 'Chargement impossible' : 'تعذر التحميل'}
            message={error}
            action={
              <Button variant="primary" icon={RefreshCw} onClick={loadWorkers}>
                {lang === 'fr' ? 'Réessayer' : 'إعادة المحاولة'}
              </Button>
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
              <AnimatePresence>
                {filteredWorkers.map((worker, index) => (
                  <WorkerCard
                    key={worker.id}
                    worker={worker}
                    index={index}
                    lang={lang}
                    onDetails={() => handleOpenModal(worker, 'details')}
                    onPayment={can('team', 'payments') ? () => handleOpenModal(worker, 'payment') : undefined}
                    onAdvance={can('team', 'payments') ? () => handleOpenModal(worker, 'advance') : undefined}
                    onAbsence={can('team', 'payments') ? () => handleOpenModal(worker, 'absence') : undefined}
                    onHistory={() => handleOpenModal(worker, 'history')}
                    onEdit={can('team', 'edit') && (isAdmin || worker.type !== 'admin') ? () => {
                      setEditingWorker(worker);
                      setIsModalOpen(true);
                    } : undefined}
                    onDelete={can('team', 'delete') && (isAdmin || worker.type !== 'admin') ? () => handleDeleteWorker(worker.id) : undefined}
                  />
                ))}
              </AnimatePresence>
            </div>

            {filteredWorkers.length === 0 && (
              <EmptyState
                icon={UserCog}
                title={lang === 'fr' ? 'Aucun membre' : 'لا يوجد أعضاء'}
                message={
                  lang === 'fr'
                    ? 'Aucun travailleur ne correspond à cette recherche.'
                    : 'لا يوجد عامل يطابق هذا البحث.'
                }
              />
            )}
          </>
        )}

      {/* Modals */}
      <WorkerModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingWorker(null);
        }}
        onSave={handleSaveWorker}
        worker={editingWorker || undefined}
        lang={lang}
      />

      {selectedWorker && (
        <>
          <WorkerDetailsModal
            isOpen={activeModal === 'details'}
            onClose={() => setActiveModal(null)}
            worker={selectedWorker}
            lang={lang}
          />

          <WorkerPaymentModal
            isOpen={activeModal === 'payment'}
            onClose={() => setActiveModal(null)}
            worker={selectedWorker}
            lang={lang}
            onCreatePayment={(payment) => {
              setWorkers(workers.map(w =>
                w.id === selectedWorker.id
                  ? { ...w, payments: [...w.payments, payment], advances: [], absences: [] }
                  : w
              ));
              setActiveModal(null);
            }}
          />

          <WorkerAdvanceModal
            isOpen={activeModal === 'advance'}
            onClose={() => setActiveModal(null)}
            worker={selectedWorker}
            onAddAdvance={(advance) => {
              setWorkers(workers.map(w =>
                w.id === selectedWorker.id
                  ? { ...w, advances: [...w.advances, advance] }
                  : w
              ));
              setActiveModal(null);
            }}
            lang={lang}
          />

          <WorkerAbsenceModal
            isOpen={activeModal === 'absence'}
            onClose={() => setActiveModal(null)}
            worker={selectedWorker}
            onAddAbsence={(absence) => {
              setWorkers(workers.map(w =>
                w.id === selectedWorker.id
                  ? { ...w, absences: [...w.absences, absence] }
                  : w
              ));
              setActiveModal(null);
            }}
            lang={lang}
          />

          <WorkerHistoryModal
            isOpen={activeModal === 'history'}
            onClose={() => setActiveModal(null)}
            worker={selectedWorker}
            lang={lang}
          />
        </>
      )}

      <ConfirmModal
        isOpen={deleteConfirm.isOpen}
        title={lang === 'fr' ? 'Supprimer le travailleur' : 'حذف العامل'}
        message={
          deleteConfirm.workerId
            ? `${lang === 'fr' ? 'Êtes-vous sûr de vouloir supprimer' : 'هل أنت متأكد من حذف'} ${workers.find(w => w.id === deleteConfirm.workerId)?.fullName} ? ${lang === 'fr' ? 'Cette action est irréversible.' : 'هذا الإجراء لا يمكن التراجع عنه.'}`
            : lang === 'fr'
            ? 'Êtes-vous sûr de vouloir supprimer ce travailleur ? Cette action est irréversible.'
            : 'هل أنت متأكد من حذف هذا العامل؟ هذا الإجراء لا يمكن التراجع عنه.'
        }
        onConfirm={confirmDelete}
        onClose={() => setDeleteConfirm({ isOpen: false, workerId: null })}
        lang={lang}
      />
    </div>
  );
};
