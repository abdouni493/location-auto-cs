import React, { useState, useEffect } from 'react';
import { Client, Rental, Language } from '../types';
import { ClientCard } from './ClientCard';
import { ClientModal } from './ClientModal';
import { ClientDetailsModal } from './ClientDetailsModal';
import { ClientHistoryModal } from './ClientHistoryModal';
import { ConfirmModal } from './ConfirmModal';
import { Plus, Search, Users, AlertTriangle } from 'lucide-react';
import {
  PageHeader, Toolbar, SearchField, Button, Badge, Notice, EmptyState,
} from './ui';
import { motion, AnimatePresence } from 'motion/react';
import { DatabaseService } from '../services/DatabaseService';

import { usePermissions } from '../permissions';
interface ClientsPageProps {
  lang: Language;
  isAuthLoading?: boolean;
  user?: any;
}

// Mock rentals for history
const MOCK_RENTALS: Rental[] = [
  {
    id: '1',
    carId: '1',
    clientId: '1',
    startDate: '2024-01-15',
    endDate: '2024-01-20',
    totalCost: 125000,
    status: 'completed',
  },
  {
    id: '2',
    carId: '2',
    clientId: '1',
    startDate: '2024-02-10',
    endDate: '2024-02-15',
    totalCost: 150000,
    status: 'completed',
  },
];

export const ClientsPage: React.FC<ClientsPageProps> = ({ lang, isAuthLoading = false, user = null }) => {
  const { can, isAdmin } = usePermissions();
  const [clients, setClients] = useState<Client[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [selectedClient, setSelectedClient] = useState<Client | undefined>(undefined);
  const [searchTerm, setSearchTerm] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load clients from database
  useEffect(() => {
    // Skip loading if authentication is still in progress or user not available
    if (isAuthLoading) return;
    if (!user) return;

    const loadClients = async () => {
      setLoading(true);
      try {
        const list = await DatabaseService.getClients();
        setClients(list);
        setError(null);
      } catch (err: any) {
        console.error('Failed to load clients:', err);
        if (err.message?.includes('JWT') || err.message?.includes('auth') || err.code === 'PGRST301') {
          setError('Session expirée. Veuillez vous reconnecter.');
        } else {
          setError('Impossible de charger les clients');
        }
      } finally {
        setLoading(false);
      }
    };
    loadClients();
  }, [user, isAuthLoading]);

  const filteredClients = clients.filter(client =>
    `${client.firstName} ${client.lastName}`.toLowerCase().includes(searchTerm.toLowerCase()) ||
    client.phone.includes(searchTerm) ||
    client.email?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleAddClient = () => {
    setSelectedClient(undefined);
    setIsModalOpen(true);
  };

  const handleEditClient = (client: Client) => {
    setSelectedClient(client);
    setIsModalOpen(true);
  };

  const handleViewDetails = (client: Client) => {
    setSelectedClient(client);
    setIsDetailsOpen(true);
  };

  const handleViewHistory = (client: Client) => {
    setSelectedClient(client);
    setIsHistoryOpen(true);
  };

  const handleDeleteClick = (id: string) => {
    setDeleteTarget(id);
    setIsConfirmOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (deleteTarget) {
      try {
        await DatabaseService.deleteClient(deleteTarget);
        setClients(prev => prev.filter(c => c.id !== deleteTarget));
      } catch (err) {
        console.error('Failed to delete client:', err);
        setError('Erreur lors de la suppression');
      }
      setDeleteTarget(null);
    }
  };

  const handleSaveClient = async (clientData: Partial<Client>): Promise<void> => {
    try {
      if (selectedClient) {
        // Edit existing
        const updated = await DatabaseService.updateClient(selectedClient.id, clientData);
        setClients(prev => prev.map(c => (c.id === updated.id ? updated : c)));
      } else {
        // Create new
        const created = await DatabaseService.createClient(clientData as Omit<Client, 'id' | 'created_at'>);
        setClients(prev => [...prev, created]);
      }
      setIsModalOpen(false);
    } catch (err) {
      console.error('Error saving client:', err);
      throw new Error('Erreur lors de l\'enregistrement');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Users}
        title={lang === 'fr' ? 'Clients' : 'العملاء'}
        subtitle={
          lang === 'fr'
            ? 'Fiches clients et historique de location'
            : 'بطاقات العملاء وسجل الإيجار'
        }
        meta={
          <Badge tone="info" icon={Users}>
            {filteredClients.length} {lang === 'fr' ? 'clients' : 'عميل'}
          </Badge>
        }
        actions={
          ((can('clients','create')) ? (
<Button variant="primary" icon={Plus} onClick={handleAddClient}>
            {lang === 'fr' ? 'Nouveau client' : 'عميل جديد'}
          </Button>
) : null)
        }
      />

      {/* Une session expirée se répare d'un clic : le bouton vit dans le
          message plutôt que de laisser l'utilisateur chercher quoi faire. */}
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
          value={searchTerm}
          onChange={setSearchTerm}
          placeholder={lang === 'fr' ? 'Rechercher un client…' : 'ابحث عن عميل…'}
          className="flex-1 min-w-[12rem]"
        />
      </Toolbar>

      {/* Clients Grid */}
      <motion.div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <AnimatePresence mode="popLayout">
          {filteredClients.length > 0 ? (
            filteredClients.map((client) => (
              <ClientCard
                key={client.id}
                client={client}
                lang={lang}
                onEdit={!(can('clients','edit')) ? undefined : () => handleEditClient(client)}
                onDelete={!(can('clients','delete')) ? undefined : () => handleDeleteClick(client.id)}
                onViewDetails={() => handleViewDetails(client)}
                onHistory={() => handleViewHistory(client)}
              />
            ))
          ) : (
            <div className="col-span-full">
              <EmptyState
                icon={Users}
                title={lang === 'fr' ? 'Aucun client' : 'لا يوجد عملاء'}
                message={
                  lang === 'fr'
                    ? 'Aucun client ne correspond à cette recherche.'
                    : 'لا يوجد عميل يطابق هذا البحث.'
                }
                action={
                  ((can('clients','create')) ? (
<Button variant="primary" icon={Plus} onClick={handleAddClient}>
                    {lang === 'fr' ? 'Nouveau client' : 'عميل جديد'}
                  </Button>
) : null)
                }
              />
            </div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* Modals */}
      <ClientModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveClient}
        client={selectedClient}
        lang={lang}
      />

      {selectedClient && (
        <>
          <ClientDetailsModal
            isOpen={isDetailsOpen}
            onClose={() => setIsDetailsOpen(false)}
            client={selectedClient}
            lang={lang}
          />

          <ClientHistoryModal
            isOpen={isHistoryOpen}
            onClose={() => setIsHistoryOpen(false)}
            client={selectedClient}
            rentals={MOCK_RENTALS.filter(r => r.clientId === selectedClient.id)}
            lang={lang}
          />
        </>
      )}

      <ConfirmModal
        isOpen={isConfirmOpen}
        onClose={() => {
          setIsConfirmOpen(false);
          setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDelete}
        title={{
          fr: '🗑️ Supprimer Client',
          ar: '🗑️ حذف العميل',
        }}
        message={{
          fr: 'Êtes-vous certain de vouloir supprimer ce client ? Cette action est irréversible.',
          ar: 'هل تريد بالتأكيد حذف هذا العميل؟ هذا الإجراء غير قابل للعكس.',
        }}
        lang={lang}
      />
    </div>
  );
};
