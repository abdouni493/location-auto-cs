import React, { useState, useEffect } from 'react';
import { Agency, Language } from '../types';
import { AgencyCard } from './AgencyCard';
import { AgencyModal } from './AgencyModal';
import { ConfirmModal } from './ConfirmModal';
import { Plus, Search, Building2, AlertTriangle } from 'lucide-react';
import {
  PageHeader, Toolbar, SearchField, Button, Badge, Notice, EmptyState, LoadingState,
} from './ui';
import { motion, AnimatePresence } from 'motion/react';
import { DatabaseService } from '../services/DatabaseService';

import { usePermissions } from '../permissions';
interface AgenciesPageProps {
  lang: Language;
}

export const AgenciesPage: React.FC<AgenciesPageProps> = ({ lang }) => {
  const { can, isAdmin } = usePermissions();
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [selectedAgency, setSelectedAgency] = useState<Agency | undefined>(undefined);
  const [searchTerm, setSearchTerm] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredAgencies = agencies.filter(agency =>
    agency.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    agency.city.toLowerCase().includes(searchTerm.toLowerCase())
  );

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const list = await DatabaseService.getAgencies();
        setAgencies(list);
      } catch (err) {
        console.error('Failed to load agencies', err);
        setError('Impossible de charger les agences');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleAddAgency = () => {
    setSelectedAgency(undefined);
    setIsModalOpen(true);
  };

  const handleEditAgency = (agency: Agency) => {
    setSelectedAgency(agency);
    setIsModalOpen(true);
  };

  const handleDeleteClick = (id: string) => {
    setDeleteTarget(id);
    setIsConfirmOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (deleteTarget) {
      try {
        await DatabaseService.deleteAgency(deleteTarget);
        setAgencies(prev => prev.filter(a => a.id !== deleteTarget));
      } catch (err) {
        console.error('Failed to delete agency', err);
        setError('Erreur lors de la suppression');
      }
      setDeleteTarget(null);
    }
  };

  const handleSaveAgency = async (agencyData: Partial<Agency>) => {
    try {
      if (selectedAgency) {
        const updated = await DatabaseService.updateAgency(selectedAgency.id, agencyData as Partial<Agency>);
        setAgencies(prev => prev.map(a => (a.id === updated.id ? updated : a)));
      } else {
        const created = await DatabaseService.createAgency(agencyData as Omit<Agency, 'id' | 'created_at'>);
        setAgencies(prev => [...prev, created]);
      }
    } catch (err) {
      console.error('Error saving agency', err);
      setError('Erreur lors de l\'enregistrement');
    } finally {
      setIsModalOpen(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Building2}
        title={lang === 'fr' ? 'Agences' : 'الوكالات'}
        subtitle={lang === 'fr' ? 'Points de location et dépôts' : 'نقاط الإيجار والمستودعات'}
        meta={
          !loading ? (
            <Badge tone="info" icon={Building2}>
              {filteredAgencies.length} {lang === 'fr' ? 'agences' : 'وكالة'}
            </Badge>
          ) : undefined
        }
        actions={
          ((can('agencies','create')) ? (
<Button variant="primary" icon={Plus} onClick={handleAddAgency}>
            {lang === 'fr' ? 'Nouvelle agence' : 'وكالة جديدة'}
          </Button>
) : null)
        }
      />

      {error && (
        <Notice tone="error" icon={AlertTriangle}>
          {error}
        </Notice>
      )}

      <Toolbar>
        <SearchField
          value={searchTerm}
          onChange={setSearchTerm}
          placeholder={lang === 'fr' ? 'Rechercher une agence…' : 'ابحث عن وكالة…'}
          className="flex-1 min-w-[12rem]"
        />
      </Toolbar>

      {/* Agencies Grid */}
      <motion.div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <AnimatePresence mode="popLayout">
          {filteredAgencies.length > 0 ? (
            filteredAgencies.map((agency) => (
              <AgencyCard
                key={agency.id}
                agency={agency}
                lang={lang}
                onEdit={!(can('agencies','edit')) ? undefined : () => handleEditAgency(agency)}
                onDelete={!(can('agencies','delete')) ? undefined : () => handleDeleteClick(agency.id)}
              />
            ))
          ) : (
            <div className="col-span-full">
              <EmptyState
                icon={Building2}
                title={lang === 'fr' ? 'Aucune agence' : 'لا توجد وكالات'}
                message={
                  lang === 'fr'
                    ? 'Aucune agence ne correspond à cette recherche.'
                    : 'لا توجد وكالة تطابق هذا البحث.'
                }
                action={
                  ((can('agencies','create')) ? (
<Button variant="primary" icon={Plus} onClick={handleAddAgency}>
                    {lang === 'fr' ? 'Nouvelle agence' : 'وكالة جديدة'}
                  </Button>
) : null)
                }
              />
            </div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* Modals */}
      <AgencyModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveAgency}
        agency={selectedAgency}
        lang={lang}
      />

      <ConfirmModal
        isOpen={isConfirmOpen}
        onClose={() => {
          setIsConfirmOpen(false);
          setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDelete}
        title={{
          fr: '🗑️ Supprimer Agence',
          ar: '🗑️ حذف الوكالة',
        }}
        message={{
          fr: 'Êtes-vous certain de vouloir supprimer cette agence ? Cette action est irréversible.',
          ar: 'هل تريد بالتأكيد حذف هذه الوكالة؟ هذا الإجراء غير قابل للعكس.',
        }}
        lang={lang}
      />
    </div>
  );
};
