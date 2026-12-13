import React, { useState, useEffect } from 'react';
import { Language, WebsiteOrder, Car, Agency } from '../types';
import { motion, AnimatePresence } from 'motion/react';
import {
  Calendar, Users, Car as CarIcon, Plus, Search, Filter, Eye, Edit, Trash2,
  CheckCircle, XCircle, Clock, MapPin, Fuel, Camera, FileText, CreditCard,
  DollarSign, AlertTriangle, Phone, Mail, User, Loader, ShoppingCart,
} from 'lucide-react';
import {
  PageHeader, Toolbar, SegmentedTabs, SearchField, StatRow, StatTile,
  Badge, LoadingState, EmptyState,
} from './ui';
import { DatabaseService } from '../services/DatabaseService';
import { ReservationsService } from '../services/ReservationsService';
import { getReservationDeliveryLines, deliveryLegLabel, isAgencyDeliveryService } from '../utils/agencyDelivery';
import { DEFAULT_EUR_RATE, dzdToEur, formatMoney } from '../utils/currency';

import { usePermissions } from '../permissions';
import { CarPicture } from './ui/CarPicture';
import { useEscapeKey } from './ui/useEscapeKey';
interface WebsiteOrdersProps {
  lang: Language;
  /** Appelé après acceptation / annulation / suppression d'une commande,
   *  pour permettre au planificateur de se rafraîchir. */
  onOrdersChanged?: () => void;
}

/** Statuts qu'une commande du site prend une fois acceptée par l'agence. */
const ACCEPTED_STATUSES = ['pending', 'accepted', 'confirmed', 'active'];

type OrderTab = 'website_reservation' | 'accepted' | 'completed' | 'cancelled' | 'all';

/** Une commande appartient-elle à l'onglet demandé ? */
const matchesTab = (status: string, tab: OrderTab): boolean => {
  switch (tab) {
    case 'all':      return true;
    case 'accepted': return ACCEPTED_STATUSES.includes(status);
    default:         return status === tab;
  }
};

/**
 * Seules une commande jamais acceptée et une commande annulée peuvent être
 * supprimées. Une fois acceptée, elle vit dans le planificateur : la supprimer
 * ici effacerait la réservation, ses paiements et son contrat.
 */
const isDeletable = (status: string) => status === 'website_reservation' || status === 'cancelled';

/** Pastille de statut (couleur + libellé bilingue) d'une commande du site. */
const statusBadge = (status: string, lang: Language): { className: string; label: string } => {
  if (status === 'cancelled') {
    return { className: 'bg-red-100 text-red-800', label: lang === 'fr' ? '❌ Annulée' : '❌ ملغاة' };
  }
  if (status === 'completed') {
    return { className: 'bg-slate-200 text-slate-700', label: lang === 'fr' ? '✅ Terminée' : '✅ منتهية' };
  }
  if (ACCEPTED_STATUSES.includes(status)) {
    return { className: 'bg-green-100 text-green-800', label: lang === 'fr' ? '✔️ Acceptée' : '✔️ مقبولة' };
  }
  return { className: 'bg-yellow-100 text-yellow-800', label: lang === 'fr' ? '🆕 Nouvelle commande' : '🆕 طلب جديد' };
};

export const WebsiteOrders: React.FC<WebsiteOrdersProps> = ({ lang, onOrdersChanged }) => {
  const { can, isAdmin } = usePermissions();
  const [orders, setOrders] = useState<WebsiteOrder[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  // Par défaut : les commandes qui attendent une décision de l'agence.
  const [filterStatus, setFilterStatus] = useState<OrderTab>('website_reservation');
  const [selectedOrder, setSelectedOrder] = useState<WebsiteOrder | null>(null);
  const [showOrderDetails, setShowOrderDetails] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<string | null>(null);
  // Annuler une commande prévient le client par erreur si l'on clique trop vite :
  // on demande confirmation, comme pour la suppression.
  const [showCancelConfirm, setShowCancelConfirm] = useState<string | null>(null);
  useEscapeKey(!!showCancelConfirm, () => setShowCancelConfirm(null));
  useEscapeKey(!!showDeleteConfirm, () => setShowDeleteConfirm(null));
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState<string | null>(null);

  // Load website orders from database
  useEffect(() => {
    loadWebsiteOrders();
  }, []);

  const loadWebsiteOrders = async () => {
    try {
      setIsLoading(true);
      const data = await DatabaseService.getWebsiteOrders();
      setOrders(data || []);
    } catch (err) {
      console.error('Error loading website orders:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const filteredOrders = orders.filter(order => {
    // `order.car` est la ligne brute de la table cars (plate_number, pas
    // registration) et peut être vide si le véhicule a été supprimé.
    const q = searchQuery.trim().toLowerCase();
    const car = (order.car || {}) as any;
    const matchesSearch = !q || [
      order.step2?.firstName, order.step2?.lastName, order.step2?.phone,
      car.brand, car.model, car.plate_number, car.registration,
    ].some(v => String(v ?? '').toLowerCase().includes(q));

    return matchesSearch && matchesTab(order.status, filterStatus);
  });

  /** Compteur par onglet, calculé sur toutes les commandes du site. */
  const tabCount = (tab: OrderTab) => orders.filter(o => matchesTab(o.status, tab)).length;

  const handleViewDetails = (order: WebsiteOrder) => {
    setSelectedOrder(order);
    setShowOrderDetails(true);
  };

  const handleConfirmOrder = async (orderId: string) => {
    try {
      setIsProcessing(orderId);

      // Accepter une commande du site : elle passe au statut 'pending' et rejoint
      // le planificateur (avec le badge « 🌐 Site web ») pour l'inspection. Elle
      // reste consultable ici, dans l'onglet « Acceptées ».
      await DatabaseService.updateWebsiteOrderStatus(orderId, 'pending');

      setOrders(prev => prev.map(order =>
        order.id === orderId ? { ...order, status: 'pending' as const } : order
      ));

      if (selectedOrder?.id === orderId) {
        setShowOrderDetails(false);
        setSelectedOrder(null);
      }

      onOrdersChanged?.();
      console.log(`Order ${orderId} accepted → moved to Planner as pending`);
    } catch (err) {
      console.error('Error accepting order:', err);
      alert(lang === 'fr' ? 'Erreur lors de l\'acceptation de la commande' : 'خطأ في قبول الطلب');
    } finally {
      setIsProcessing(null);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    try {
      setIsProcessing(orderId);
      
      // Update the website order status in database
      await DatabaseService.updateWebsiteOrderStatus(orderId, 'cancelled');

      // Update local state
      setOrders(prev => prev.map(order =>
        order.id === orderId ? { ...order, status: 'cancelled' as const } : order
      ));

      if (selectedOrder?.id === orderId) {
        setSelectedOrder(prev => prev ? { ...prev, status: 'cancelled' } : null);
      }

      onOrdersChanged?.();
      console.log(`Order ${orderId} cancelled`);
    } catch (err) {
      console.error('Error cancelling order:', err);
      alert(lang === 'fr' ? 'Erreur lors de l\'annulation de la commande' : 'خطأ في إلغاء الطلب');
    } finally {
      setIsProcessing(null);
    }
  };

  const handleDeleteOrder = (orderId: string) => {
    const order = orders.find(o => o.id === orderId);
    if (order && !isDeletable(order.status)) return;
    setShowDeleteConfirm(orderId);
  };

  const confirmDeleteOrder = async () => {
    if (showDeleteConfirm) {
      try {
        setIsProcessing(showDeleteConfirm);
        
        // Delete from database
        await DatabaseService.deleteWebsiteOrder(showDeleteConfirm);

        // Update local state
        setOrders(prev => prev.filter(order => order.id !== showDeleteConfirm));
        setShowDeleteConfirm(null);
        
        if (selectedOrder?.id === showDeleteConfirm) {
          setSelectedOrder(null);
          setShowOrderDetails(false);
        }
        onOrdersChanged?.();
      } catch (err) {
        console.error('Error deleting order:', err);
        alert(lang === 'fr' ? 'Erreur lors de la suppression de la commande' : 'خطأ في حذف الطلب');
        setShowDeleteConfirm(null);
      } finally {
        setIsProcessing(null);
      }
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        icon={ShoppingCart}
        title={lang === 'fr' ? 'Commandes du site' : 'طلبات الموقع'}
        subtitle={
          lang === 'fr'
            ? 'Demandes de réservation reçues depuis le site public'
            : 'طلبات الحجز الواردة من الموقع العام'
        }
        meta={
          tabCount('website_reservation') > 0 ? (
            <Badge tone="warning" icon={Clock} pulse>
              {tabCount('website_reservation')} {lang === 'fr' ? 'à traiter' : 'للمعالجة'}
            </Badge>
          ) : undefined
        }
      />

      {/* ── Filtres par état, avec leur compteur ───────────────────────────── */}
      <Toolbar>
        <SegmentedTabs
          value={filterStatus}
          onChange={setFilterStatus}
          options={[
            { value: 'website_reservation' as const, label: lang === 'fr' ? 'Nouvelles' : 'جديدة',  count: tabCount('website_reservation') },
            { value: 'accepted'            as const, label: lang === 'fr' ? 'Acceptées' : 'مقبولة', count: tabCount('accepted') },
            { value: 'completed'           as const, label: lang === 'fr' ? 'Terminées' : 'منتهية', count: tabCount('completed') },
            { value: 'cancelled'           as const, label: lang === 'fr' ? 'Annulées'  : 'ملغاة',  count: tabCount('cancelled') },
            { value: 'all'                 as const, label: lang === 'fr' ? 'Toutes'    : 'الكل',   count: tabCount('all') },
          ]}
        />
        <SearchField
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder={lang === 'fr' ? 'Rechercher une commande…' : 'البحث عن طلب…'}
          className="flex-1 min-w-[12rem] max-w-sm"
        />
      </Toolbar>

      {/* ── Indicateurs ────────────────────────────────────────────────────── */}
      <StatRow cols={4}>
        <StatTile index={0} tone="warning" icon={Clock}
          value={tabCount('website_reservation')}
          label={lang === 'fr' ? 'Nouvelles · à traiter' : 'جديدة · للمعالجة'} />
        <StatTile index={1} tone="success" icon={CheckCircle}
          value={tabCount('accepted')}
          label={lang === 'fr' ? 'Acceptées' : 'مقبولة'} />
        <StatTile index={2} tone="danger" icon={XCircle}
          value={tabCount('cancelled')}
          label={lang === 'fr' ? 'Annulées' : 'ملغاة'} />
        <StatTile index={3} tone="info" icon={ShoppingCart}
          value={orders.length}
          label={lang === 'fr' ? 'Total des commandes' : 'إجمالي الطلبات'} />
      </StatRow>

      {/* Orders Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {isLoading ? (
          <div className="col-span-full">
            <LoadingState
              message={lang === 'fr' ? 'Chargement des commandes…' : 'جاري تحميل الطلبات…'}
            />
          </div>
        ) : filteredOrders.length === 0 ? (
          // Empty state
          <div className="col-span-full flex flex-col items-center justify-center py-12">
            <div className="text-6xl mb-4">📭</div>
            <p className="text-slate-600 font-bold text-center">
              {lang === 'fr' 
                ? 'Aucune commande trouvée' 
                : 'لم يتم العثور على أي طلبات'}
            </p>
            <p className="text-slate-500 text-sm mt-2">
              {lang === 'fr'
                ? 'Les commandes du site web apparaîtront ici'
                : 'ستظهر طلبات الموقع الإلكتروني هنا'}
            </p>
          </div>
        ) : (
          filteredOrders.map((order) => (
          <motion.div
            key={order.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-2xl shadow-lg border border-slate-200 flex flex-col relative"
          >
            {/* Car Image */}
            <div className="relative h-48 overflow-hidden rounded-t-2xl">
              <CarPicture
                src={order.car?.image_url || order.car?.images?.[0]}
                alt={`${order.car?.brand ?? ''} ${order.car?.model ?? ''}`}
                className="w-full h-full"
                iconSize={44}
              />
              {/* Client Avatar - Circular with Border */}
              <div className="absolute top-4 right-4 w-16 h-16 rounded-full border-4 border-white overflow-hidden shadow-lg bg-slate-100 flex items-center justify-center">
                {order.step2?.photo ? (
                  <img
                    src={order.step2.photo}
                    alt={`${order.step2.firstName} ${order.step2.lastName}`}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : order.step2?.scannedDocuments && order.step2.scannedDocuments.length > 0 ? (
                  <img
                    src={order.step2.scannedDocuments[0]}
                    alt={`${order.step2.firstName} ${order.step2.lastName}`}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="text-2xl">👤</span>
                )}
              </div>
              {/* Status Badge and Website Badge Stack */}
              <div className="absolute top-4 left-4 flex flex-col gap-1">
                <span className={`px-3 py-1 rounded-full text-xs font-bold ${statusBadge(order.status, lang).className}`}>
                  {statusBadge(order.status, lang).label}
                </span>
                <span className="px-2 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-800 w-fit">
                  🌐 Website
                </span>
              </div>
            </div>

            {/* Content */}
            <div className="p-6">
              {/* Client & Car Info */}
              <div className="space-y-3 mb-4">
                <div>
                  <h3 className="font-bold text-lg text-slate-900">
                    {order.step2.firstName} {order.step2.lastName}
                  </h3>
                  <p className="text-sm text-slate-600">
                    📱 {order.step2.phone}
                  </p>
                </div>
                <div>
                  <h4 className="font-bold text-slate-900">
                    🚗 {order.car?.brand || 'N/A'} {order.car?.model || 'N/A'}
                  </h4>
                  <p className="text-sm text-slate-600">
                    🏷️ {order.car?.plate_number || 'N/A'}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-sm text-slate-600">
                  <Calendar className="w-4 h-4" />
                  <span>{order.step1.departureDate} → {order.step1.returnDate}</span>
                </div>
                <div className="flex items-center gap-2 text-sm text-slate-600">
                  <Clock className="w-4 h-4" />
                  <span>{order.totalDays} {lang === 'fr' ? 'jours' : 'أيام'}</span>
                </div>
                
                {/* Pricing Section */}
                <div className="mt-3 p-4 bg-gradient-to-r from-white to-slate-50 rounded-xl border border-slate-200">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs text-slate-500">{lang === 'fr' ? 'Total Réservation' : 'الإجمالي'}</div>
                      {order.paymentCurrency === 'EUR' ? (
                        <>
                          <div className="text-xl font-black text-slate-900">
                            {formatMoney(order.totalPriceEur ?? dzdToEur(order.totalPrice, order.euroRate || DEFAULT_EUR_RATE), 'EUR')}
                          </div>
                          <div className="text-xs text-slate-500">≈ {formatMoney(order.totalPrice, 'DZD')}</div>
                        </>
                      ) : (
                        <div className="text-xl font-black text-slate-900">{formatMoney(order.totalPrice, 'DZD')}</div>
                      )}
                    </div>
                    <div className="text-right space-y-1">
                      <div className="text-xs text-slate-500">{lang === 'fr' ? 'Statut' : 'الحالة'}</div>
                      <span className={`px-2 py-1 rounded-full text-xs font-bold ${statusBadge(order.status, lang).className}`}>
                        {statusBadge(order.status, lang).label}
                      </span>
                      <div>
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          order.paymentCurrency === 'EUR' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'}`}>
                          {order.paymentCurrency === 'EUR' ? '💶 EUR' : '💵 DZD'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Actions - simplified car card style buttons */}
              <div className="grid grid-cols-4 gap-2 mb-3">
                <button
                  onClick={() => handleViewDetails(order)}
                  disabled={isProcessing === order.id}
                  className="p-2.5 rounded-xl bg-saas-bg hover:bg-saas-secondary-start/10 text-saas-text-muted transition-all hover:scale-105 flex flex-col items-center gap-1 border border-saas-border hover:border-saas-secondary-start/20 disabled:opacity-50 disabled:cursor-not-allowed"
                  title={lang === 'fr' ? 'Détails' : 'التفاصيل'}
                >
                  <span className="text-lg">👁️</span>
                  <span className="text-[8px] uppercase font-bold">{lang === 'fr' ? 'Détails' : 'تفاصيل'}</span>
                </button>

                {(can('web-orders','accept')) && (
<button
                  onClick={() => handleConfirmOrder(order.id)}
                  disabled={order.status !== 'website_reservation' || isProcessing === order.id}
                  className={`p-2.5 rounded-xl transition-all flex flex-col items-center gap-1 border ${
                    order.status === 'website_reservation' && isProcessing !== order.id
                      ? 'bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white border-transparent'
                      : 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                  }`}
                  title={lang === 'fr' ? 'Accepter' : 'قبول'}
                >
                  {isProcessing === order.id ? (
                    <Loader className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span className="text-lg">✅</span>
                      <span className="text-[8px] uppercase font-bold">{lang === 'fr' ? 'Accepter' : 'قبول'}</span>
                    </>
                  )}
                </button>
)}

                {(can('web-orders','accept')) && (
<button
                  onClick={() => setShowCancelConfirm(order.id)}
                  disabled={order.status !== 'website_reservation' || isProcessing === order.id}
                  className={`p-2.5 rounded-xl transition-all flex flex-col items-center gap-1 border ${
                    order.status === 'website_reservation' && isProcessing !== order.id
                      ? 'bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-600 hover:to-amber-700 text-white border-transparent'
                      : 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                  }`}
                  title={lang === 'fr' ? 'Annuler' : 'إلغاء'}
                >
                  {isProcessing === order.id ? (
                    <Loader className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span className="text-lg">❌</span>
                      <span className="text-[8px] uppercase font-bold">{lang === 'fr' ? 'Annuler' : 'إلغاء'}</span>
                    </>
                  )}
                </button>
)}

                {/* Une commande acceptée ou terminée est une réservation à part entière :
                    la supprimer d'ici effacerait son historique et sa comptabilité. */}
                {(can('web-orders','delete')) && (
<button
                  onClick={() => handleDeleteOrder(order.id)}
                  disabled={!isDeletable(order.status) || isProcessing === order.id}
                  className="p-2.5 rounded-xl bg-saas-danger-start/5 hover:bg-saas-danger-start hover:text-white text-saas-danger-start transition-all hover:scale-105 flex flex-col items-center gap-1 border border-saas-danger-start/10 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-saas-danger-start/5 disabled:hover:text-saas-danger-start disabled:hover:scale-100"
                  title={isDeletable(order.status)
                    ? (lang === 'fr' ? 'Supprimer' : 'حذف')
                    : (lang === 'fr' ? 'Impossible : la commande a été acceptée' : 'غير ممكن: تم قبول الطلب')}
                >
                  <span className="text-lg">🗑️</span>
                </button>
)}
              </div>
            </div>
          </motion.div>
        ))
        )}
      </div>

      {/* Order Details Modal */}
      <AnimatePresence>
        {showOrderDetails && selectedOrder && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50"
            onClick={() => setShowOrderDetails(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-6">
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-2xl font-black text-slate-900">
                    📋 {lang === 'fr' ? 'Détails de la Commande' : 'تفاصيل الطلب'}
                  </h2>
                  <button
                    onClick={() => setShowOrderDetails(false)}
                    className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    ✕
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Order Info */}
                  <div className="space-y-6">
                    <div className="bg-gradient-to-r from-slate-50 to-gray-50 rounded-2xl p-6 border border-slate-200">
                      <h3 className="text-lg font-black text-slate-900 mb-4">
                        📋 {lang === 'fr' ? 'Informations Commande' : 'معلومات الطلب'}
                      </h3>
                      <div className="space-y-3">
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'N° Commande:' : 'رقم الطلب:'}</span>
                          <span className="font-mono">{selectedOrder.id}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Date création:' : 'تاريخ الإنشاء:'}</span>
                          <span>{new Date(selectedOrder.createdAt).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'ar-DZ')}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Statut:' : 'الحالة:'}</span>
                          <span className={`px-3 py-1 rounded-full text-xs font-bold ${statusBadge(selectedOrder.status, lang).className}`}>
                            {statusBadge(selectedOrder.status, lang).label}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Source:' : 'المصدر:'}</span>
                          <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded text-xs font-bold">
                            🌐 {lang === 'fr' ? 'Site Web' : 'الموقع الإلكتروني'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-2xl p-6 border border-blue-200">
                      <h3 className="text-lg font-black text-blue-900 mb-4">
                        👤 {lang === 'fr' ? 'Informations Client' : 'معلومات العميل'}
                      </h3>
                      <div className="space-y-3">
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Nom:' : 'الاسم:'}</span>
                          <span>{selectedOrder.step2.firstName} {selectedOrder.step2.lastName}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Téléphone:' : 'الهاتف:'}</span>
                          <span>{selectedOrder.step2.phone}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Email:' : 'البريد:'}</span>
                          <span className="text-sm">{selectedOrder.step2.email}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Wilaya:' : 'الولاية:'}</span>
                          <span>{selectedOrder.step2.wilaya}</span>
                        </div>
                        {selectedOrder.step2.completeAddress && (
                          <div className="flex justify-between">
                            <span className="font-bold">{lang === 'fr' ? 'Adresse:' : 'العنوان:'}</span>
                            <span className="text-sm text-right">{selectedOrder.step2.completeAddress}</span>
                          </div>
                        )}
                        {selectedOrder.step2.licenseNumber && (
                          <div className="flex justify-between">
                            <span className="font-bold">{lang === 'fr' ? 'N° Permis:' : 'رقم الرخصة:'}</span>
                            <span>{selectedOrder.step2.licenseNumber}</span>
                          </div>
                        )}
                        {selectedOrder.step2.dateOfBirth && (
                          <div className="flex justify-between">
                            <span className="font-bold">{lang === 'fr' ? 'Date Naissance:' : 'تاريخ الميلاد:'}</span>
                            <span>{selectedOrder.step2.dateOfBirth}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Documents Section */}
                    {selectedOrder.step2.scannedDocuments && selectedOrder.step2.scannedDocuments.length > 0 && (
                      <div className="bg-gradient-to-r from-amber-50 to-orange-50 rounded-2xl p-6 border border-amber-200">
                        <h3 className="text-lg font-black text-amber-900 mb-4">
                          📄 {lang === 'fr' ? 'Documents Scannés' : 'الوثائق الممسوحة'}
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {selectedOrder.step2.scannedDocuments.map((docUrl, index) => (
                            <div key={index} className="relative group">
                              <img
                                src={docUrl}
                                alt={`${lang === 'fr' ? 'Document' : 'وثيقة'} ${index + 1}`}
                                className="w-full h-32 object-cover rounded-lg border border-amber-300 cursor-pointer hover:shadow-lg transition-shadow"
                                onClick={() => window.open(docUrl, '_blank')}
                              />
                              <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-30 transition-all duration-200 rounded-lg flex items-center justify-center">
                                <div className="opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                                  <Eye className="w-6 h-6 text-white" />
                                </div>
                              </div>
                              <div className="absolute bottom-2 left-2 bg-amber-600 text-white text-xs px-2 py-1 rounded">
                                {lang === 'fr' ? `Doc ${index + 1}` : `وثيقة ${index + 1}`}
                              </div>
                            </div>
                          ))}
                        </div>
                        <p className="text-sm text-amber-700 mt-3">
                          {lang === 'fr' 
                            ? `📎 ${selectedOrder.step2.scannedDocuments.length} document(s) téléchargé(s) par le client` 
                            : `📎 ${selectedOrder.step2.scannedDocuments.length} وثيقة تم رفعها من قبل العميل`}
                        </p>
                      </div>
                    )}

                    <div className="bg-gradient-to-r from-green-50 to-emerald-50 rounded-2xl p-6 border border-green-200">
                      <h3 className="text-lg font-black text-green-900 mb-4">
                        🚗 {lang === 'fr' ? 'Informations Véhicule' : 'معلومات المركبة'}
                      </h3>
                      <div className="space-y-3">
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Modèle:' : 'الموديل:'}</span>
                          <span>{selectedOrder.car?.brand || 'N/A'} {selectedOrder.car?.model || 'N/A'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Immatriculation:' : 'رقم اللوحة:'}</span>
                          <span>{selectedOrder.car?.plate_number || 'N/A'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Couleur:' : 'اللون:'}</span>
                          <span>{selectedOrder.car?.color || 'N/A'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Année:' : 'السنة:'}</span>
                          <span>{selectedOrder.car?.year || 'N/A'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Énergie:' : 'الطاقة:'}</span>
                          <span>{selectedOrder.car?.energy || 'N/A'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Transmission:' : 'النقل:'}</span>
                          <span>{selectedOrder.car?.transmission || 'N/A'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Prix/jour:' : 'السعر/يوم:'}</span>
                          <span>{selectedOrder.car?.price_per_day ? parseInt(selectedOrder.car.price_per_day).toLocaleString('fr-FR') : 'N/A'} DA</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Caution:' : 'الكفالة:'}</span>
                          <span>{selectedOrder.car?.deposit ? parseInt(selectedOrder.car.deposit).toLocaleString('fr-FR') : 'N/A'} DA</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Dates & Pricing */}
                  <div className="space-y-6">
                    <div className="bg-gradient-to-r from-purple-50 to-pink-50 rounded-2xl p-6 border border-purple-200">
                      <h3 className="text-lg font-black text-purple-900 mb-4">
                        📅 {lang === 'fr' ? 'Dates de Location' : 'تواريخ التأجير'}
                      </h3>
                      <div className="space-y-3">
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Départ:' : 'المغادرة:'}</span>
                          <span>{selectedOrder.step1.departureDate} à {selectedOrder.step1.departureTime}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Retour:' : 'العودة:'}</span>
                          <span>{selectedOrder.step1.returnDate} à {selectedOrder.step1.returnTime}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-bold">{lang === 'fr' ? 'Durée:' : 'المدة:'}</span>
                          <span>{selectedOrder.totalDays} {lang === 'fr' ? 'jours' : 'أيام'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="bg-gradient-to-r from-orange-50 to-yellow-50 rounded-2xl p-6 border border-orange-200">
                      <h3 className="text-lg font-black text-orange-900 mb-4">
                        💰 {lang === 'fr' ? 'Tarification & Paiement' : 'التسعير والدفع'}
                      </h3>
                      {(() => {
                        const deliveryLines = getReservationDeliveryLines(selectedOrder.step3.additionalServices);
                        const deliveryTotal = deliveryLines.reduce((sum, l) => sum + l.amount, 0);
                        const servicesTotal = Math.max(0, (selectedOrder.servicesTotal || 0) - deliveryTotal);
                        const carPortion = Math.max(0, selectedOrder.totalPrice - servicesTotal - deliveryTotal);
                        const payInEur = selectedOrder.paymentCurrency === 'EUR';
                        const rate = selectedOrder.euroRate || DEFAULT_EUR_RATE;
                        // Le total euro convenu fait foi ; à défaut on reconvertit le total DZD.
                        const totalEur = selectedOrder.totalPriceEur ?? dzdToEur(selectedOrder.totalPrice, rate);
                        return (
                          <div className="space-y-3">
                            {/* Devise réglée par le client */}
                            <div className="flex justify-between items-center pb-3 border-b border-orange-300">
                              <span className="font-bold">{lang === 'fr' ? 'Devise de paiement:' : 'عملة الدفع:'}</span>
                              <span className={`px-3 py-1 rounded-full text-sm font-black ${
                                payInEur ? 'bg-blue-100 text-blue-800 border border-blue-300'
                                         : 'bg-emerald-100 text-emerald-800 border border-emerald-300'}`}>
                                {payInEur ? '💶 EUR (€)' : '💵 DZD (DA)'}
                              </span>
                            </div>

                            <div className="flex justify-between">
                              <span className="font-bold">{lang === 'fr' ? 'Prix véhicule:' : 'سعر المركبة:'}</span>
                              <span>
                                {formatMoney(carPortion, 'DZD')}
                                {payInEur && <span className="text-slate-500 ml-2">≈ {formatMoney(dzdToEur(carPortion, rate), 'EUR')}</span>}
                              </span>
                            </div>
                            {servicesTotal > 0 && (
                              <div className="flex justify-between">
                                <span className="font-bold">{lang === 'fr' ? 'Services:' : 'الخدمات:'}</span>
                                <span>
                                  {formatMoney(servicesTotal, 'DZD')}
                                  {payInEur && <span className="text-slate-500 ml-2">≈ {formatMoney(dzdToEur(servicesTotal, rate), 'EUR')}</span>}
                                </span>
                              </div>
                            )}

                            {deliveryLines.map(line => (
                              <div key={line.leg} className="flex justify-between">
                                <span className="font-bold">🚚 {deliveryLegLabel(line.leg, lang)}:</span>
                                <span>
                                  {formatMoney(line.amount, 'DZD')}
                                  {payInEur && <span className="text-slate-500 ml-2">≈ {formatMoney(dzdToEur(line.amount, rate), 'EUR')}</span>}
                                </span>
                              </div>
                            ))}

                            <div className="border-t border-orange-300 pt-3 flex justify-between font-black text-lg">
                              <span>{lang === 'fr' ? 'Total à payer:' : 'المبلغ المستحق:'}</span>
                              <span className="text-orange-600">
                                {payInEur ? formatMoney(totalEur, 'EUR') : formatMoney(selectedOrder.totalPrice, 'DZD')}
                              </span>
                            </div>

                            {/* Contre-valeur + taux : l'agence encaisse en euros mais
                                comptabilise en dinars. */}
                            {payInEur && (
                              <div className="bg-white/70 rounded-xl p-3 border border-orange-200 space-y-1 text-sm">
                                <div className="flex justify-between">
                                  <span className="text-slate-600">{lang === 'fr' ? 'Contre-valeur en dinars:' : 'ما يعادل بالدينار:'}</span>
                                  <span className="font-bold text-slate-800">{formatMoney(selectedOrder.totalPrice, 'DZD')}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-600">{lang === 'fr' ? 'Taux appliqué:' : 'السعر المطبق:'}</span>
                                  <span className="font-bold text-slate-800">{rate.toLocaleString('fr-FR')} DA / €</span>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Frais de livraison d'agence */}
                    {getReservationDeliveryLines(selectedOrder.step3.additionalServices).length > 0 && (
                      <div className="bg-gradient-to-r from-sky-50 to-cyan-50 rounded-2xl p-6 border border-sky-200">
                        <h3 className="text-lg font-black text-sky-900 mb-4">
                          🚚 {lang === 'fr' ? 'Frais de livraison' : 'رسوم التوصيل'}
                        </h3>
                        <div className="space-y-2">
                          {getReservationDeliveryLines(selectedOrder.step3.additionalServices).map(line => (
                            <div key={line.leg} className="flex justify-between items-center">
                              <span className="font-bold">
                                {deliveryLegLabel(line.leg, lang)}
                                {line.label.includes(' — ') && (
                                  <span className="ml-1 font-medium text-slate-500">({line.label.split(' — ')[1]})</span>
                                )}
                              </span>
                              <span className="text-sky-700 font-bold">{line.amount.toLocaleString('fr-FR')} DA</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Services */}
                    {selectedOrder.step3.additionalServices.filter(sv => !isAgencyDeliveryService(sv)).length > 0 && (
                      <div className="bg-gradient-to-r from-indigo-50 to-blue-50 rounded-2xl p-6 border border-indigo-200">
                        <h3 className="text-lg font-black text-indigo-900 mb-4">
                          🛎️ {lang === 'fr' ? 'Services Supplémentaires' : 'الخدمات الإضافية'}
                        </h3>
                        <div className="space-y-2">
                          {selectedOrder.step3.additionalServices.filter(sv => !isAgencyDeliveryService(sv)).map((service) => (
                            <div key={service.id} className="flex justify-between items-center">
                              <span className="font-bold">{service.name}</span>
                              <span className="text-indigo-700">{service.price.toLocaleString('fr-FR')} DA</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex gap-3 mt-6 pt-6 border-t border-slate-200">
                  <button
                    onClick={() => setShowOrderDetails(false)}
                    className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2 px-4 rounded-lg border border-slate-200 hover:border-slate-300 transition-all"
                  >
                    {lang === 'fr' ? 'Fermer' : 'إغلاق'}
                  </button>
                  {selectedOrder.status === 'website_reservation' && (
                    <>
                      <button
                        onClick={() => setShowCancelConfirm(selectedOrder.id)}
                        className="flex-1 bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-600 hover:to-amber-700 text-white font-bold py-2 px-4 rounded-lg transition-all text-sm"
                      >
                        ❌ {lang === 'fr' ? 'Annuler' : 'إلغاء'}
                      </button>
                      <button
                        onClick={() => {
                          handleConfirmOrder(selectedOrder.id);
                        }}
                        className="flex-1 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white font-bold py-2 px-4 rounded-lg transition-all text-sm"
                      >
                        ✅ {lang === 'fr' ? 'Accepter' : 'قبول'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Cancel Confirmation Modal */}
      <AnimatePresence>
        {showCancelConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4"
            onClick={() => setShowCancelConfirm(null)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6"
              onClick={e => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
            >
              <div className="text-center">
                <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center">
                  <XCircle size={32} />
                </div>
                <h3 className="text-xl font-black text-slate-900 mb-2">
                  {lang === 'fr' ? 'Annuler cette commande ?' : 'إلغاء هذا الطلب؟'}
                </h3>
                <p className="text-slate-600 mb-6">
                  {lang === 'fr'
                    ? 'La commande passera dans l\'onglet « Annulées » et le véhicule redeviendra disponible sur ces dates.'
                    : 'سينتقل الطلب إلى قسم « الملغاة » وتعود السيارة متاحة في هذه التواريخ.'}
                </p>
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowCancelConfirm(null)}
                    className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-3 px-4 rounded-xl transition-colors"
                  >
                    {lang === 'fr' ? 'Retour' : 'رجوع'}
                  </button>
                  <button
                    onClick={() => {
                      const id = showCancelConfirm;
                      setShowCancelConfirm(null);
                      if (id) handleCancelOrder(id);
                    }}
                    className="flex-1 bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-600 hover:to-amber-700 text-white font-bold py-3 px-4 rounded-xl transition-all"
                  >
                    {lang === 'fr' ? 'Oui, annuler' : 'نعم، إلغاء'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {showDeleteConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6"
            >
              <div className="text-center">
                <div className="text-6xl mb-4">⚠️</div>
                <h3 className="text-xl font-black text-slate-900 mb-2">
                  {lang === 'fr' ? 'Confirmer la Suppression' : 'تأكيد الحذف'}
                </h3>
                <p className="text-slate-600 mb-6">
                  {lang === 'fr' 
                    ? 'Êtes-vous sûr de vouloir supprimer cette commande ? Cette action est irréversible.' 
                    : 'هل أنت متأكد من أنك تريد حذف هذا الطلب؟ هذا الإجراء لا رجعة فيه.'}
                </p>
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowDeleteConfirm(null)}
                    className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-3 px-4 rounded-xl transition-colors"
                  >
                    {lang === 'fr' ? 'Annuler' : 'إلغاء'}
                  </button>
                  <button
                    onClick={confirmDeleteOrder}
                    className="flex-1 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white font-bold py-3 px-4 rounded-xl transition-all"
                  >
                    🗑️ {lang === 'fr' ? 'Supprimer' : 'حذف'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};