import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate, Routes, Route, Navigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Sidebar } from './components/Sidebar';
import { Navbar } from './components/Navbar';
import { Login } from './components/Login';
import { CarsPage } from './components/CarsPage';
import { MaintenancePage } from './components/MaintenancePage';
import { AgenciesPage } from './components/AgenciesPage';
import { ClientsPage } from './components/ClientsPage';
import { EquipePage } from './components/EquipePage';
import { ExpensesPage } from './components/ExpensesPage';
import { ConfigPage } from './components/ConfigPage';
import { WebsiteManagementPage } from './components/WebsiteManagementPage';
import { WebsiteOrders } from './components/WebsiteOrders';
import { ProtectionServicesPage } from './components/ProtectionServicesPage';
import { PlannerPage } from './components/PlannerPage';
import { Website } from './components/Website';
import { DashboardPage } from './components/DashboardPage';
import ReportsPage from './components/ReportsPage';
import { CarGainsPage } from './components/CarGainsPage';
import { ReservationsPage } from './components/ReservationsPage';
import { Language, User, UserRole, Car, Agency } from './types';
import { PageHeader, EmptyState, pageVariants } from './components/ui';
import { supabase, supabaseConfigured } from './supabase';
import { SIDEBAR_ITEMS } from './constants';
import { AGENCY_BRANDING_EVENT, DatabaseService } from './services/DatabaseService';
import { applyBranding, BRANDING_CACHE_KEY } from './utils/branding';
import { setupErrorInterceptor } from './utils/errorInterceptor';
import { AuthService } from './services/AuthService';
import { PermissionsProvider, allowedTabs, hasPermission } from './permissions';

// Initialize global error interceptor on load
setupErrorInterceptor();

// Make Supabase available globally for console debugging
if (typeof window !== 'undefined') {
  (window as any).__supabase__ = supabase;
}

const LoadingScreen = () => (
  <div className="min-h-screen flex items-center justify-center bg-saas-bg">
    <div className="text-center">
      <motion.div
        animate={{ rotate: 360 }}
        transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
        className="w-12 h-12 border-4 border-saas-primary-via border-t-saas-primary-start rounded-full mx-auto mb-4"
      />
      <p className="text-saas-text-muted">Chargement...</p>
    </div>
  </div>
);

interface DashboardLayoutProps {
  lang: Language;
  setLang: (lang: Language) => void;
  user: User | null;
  isAuthLoading: boolean;
  activeTab: string;
  onTabChange: (tabId: string) => void;
  isSidebarVisible: boolean;
  setIsSidebarVisible: (visible: boolean) => void;
  onLogout: () => void;
  maintenanceAlertsCount: number;
  webOrdersCount: number;
  cars: Car[];
}

/**
 * Layout du back-office (sidebar + navbar + page active).
 *
 * IMPORTANT : ce composant est défini au niveau MODULE (et non à l'intérieur
 * de <App/>). Défini dans App, son identité changeait à chaque re-render du
 * parent, forçant React à démonter/remonter tout l'écran actif — chaque page
 * rechargeait alors ses données ("auto-refresh" subi par l'utilisateur).
 */
const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  lang, setLang, user, isAuthLoading, activeTab, onTabChange,
  isSidebarVisible, setIsSidebarVisible, onLogout,
  maintenanceAlertsCount, webOrdersCount, cars,
}) => {
  const activeItem = SIDEBAR_ITEMS.find(item => item.id === activeTab) || SIDEBAR_ITEMS[0];
  // Interfaces this account may open (all of them for the admin).
  const visibleTabs = allowedTabs(user);

  const renderContent = () => {
    // A worker opening an interface he was not given (typed URL, old link…).
    if (!hasPermission(user, activeTab, 'view')) {
      return (
        <EmptyState
          icon={activeItem.icon}
          title={lang === 'fr' ? 'Accès non autorisé' : 'وصول غير مسموح'}
          message={
            lang === 'fr'
              ? "L'administrateur ne vous a pas donné accès à cette interface."
              : 'لم يمنحك المدير صلاحية الوصول إلى هذه الواجهة.'
          }
        />
      );
    }
    switch (activeTab) {
      case 'dashboard':
        return <DashboardPage lang={lang} isAuthLoading={isAuthLoading} user={user} />;
      case 'planner':
        return <PlannerPage lang={lang} isAuthLoading={isAuthLoading} user={user} />;
      case 'car-gains':
        return <CarGainsPage lang={lang} />;
      case 'vehicles':
        return <CarsPage lang={lang} isAuthLoading={isAuthLoading} user={user} />;
      case 'maintenance':
        return <MaintenancePage lang={lang} isAuthLoading={isAuthLoading} user={user} />;
      case 'agencies':
        return <AgenciesPage lang={lang} />;
      case 'clients':
        return <ClientsPage lang={lang} isAuthLoading={isAuthLoading} user={user} />;
      case 'team':
        return <EquipePage lang={lang} />;
      case 'expenses':
        return <ExpensesPage lang={lang} cars={cars} />;
      case 'web-mgmt':
        return <WebsiteManagementPage lang={lang} />;
      case 'web-orders':
        return <WebsiteOrders lang={lang} />;
      case 'protection-services':
        return <ProtectionServicesPage lang={lang} />;
      case 'reservations':
        return <ReservationsPage lang={lang} isAuthLoading={isAuthLoading} user={user} />;
      case 'reports':
        return <ReportsPage lang={lang} />;
      case 'config':
        return user ? <ConfigPage lang={lang} user={user} /> : null;
      default:
        // `activeItem.icon` est désormais un COMPOSANT d'icône (lucide) et non
        // plus une chaîne d'émoji : il se passe aux briques du système, qui le
        // rendent à la bonne taille et à la couleur du thème.
        return (
          <div className="space-y-6">
            <PageHeader
              icon={activeItem.icon}
              title={activeItem.label[lang]}
              subtitle={lang === 'fr' ? 'Section en préparation' : 'قسم قيد الإعداد'}
            />
            <EmptyState
              icon={activeItem.icon}
              title={lang === 'fr' ? 'Contenu en développement' : 'المحتوى قيد التطوير'}
              message={
                lang === 'fr'
                  ? "Cette section est en cours de modernisation pour rejoindre le reste de l'interface."
                  : 'هذا القسم قيد التحديث ليتناسب مع بقية الواجهة.'
              }
            />
          </div>
        );
    }
  };

  return (
    /* La barre latérale est en `position: fixed` (cf. Sidebar.tsx) : elle est
       donc SORTIE du flux. Le contenu ne peut plus être son voisin dans un
       `flex`, il reçoit à la place un décalage intérieur de sa largeur, posé
       en `padding-inline-start` pour valoir à droite en arabe. Le défilement
       reste celui de la page : la barre ne bouge pas, et les en-têtes
       `sticky` des pages continuent de fonctionner — ce qu'un conteneur
       `overflow-y-auto` intermédiaire aurait cassé. */
    <div className={`min-h-screen bg-saas-bg text-saas-text-main ${lang === 'ar' ? 'font-arabic' : ''}`}>
      {!supabaseConfigured && (
        <div className="fixed inset-0 bg-yellow-100 text-yellow-900 flex items-center justify-center z-50 p-4 text-center">
          <strong>Warning:</strong> Supabase variables are missing. Set
          <code className="mx-1">VITE_SUPABASE_URL</code> and
          <code className="mx-1">VITE_SUPABASE_ANON_KEY</code> in your environment.
        </div>
      )}
      <Sidebar
        lang={lang}
        isVisible={isSidebarVisible}
        setIsVisible={setIsSidebarVisible}
        onLogout={onLogout}
        activeTab={activeTab}
        setActiveTab={onTabChange}
        alertsCount={maintenanceAlertsCount}
        webOrdersCount={webOrdersCount}
        allowedTabs={visibleTabs}
      />

      <div
        className={`flex min-h-screen flex-col min-w-0 transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isSidebarVisible ? 'lg:ps-70' : 'ps-0'
        }`}
      >
        <Navbar
          user={user}
          lang={lang}
          setLang={setLang}
          toggleSidebar={() => setIsSidebarVisible(!isSidebarVisible)}
        />

        <main className="admin-main flex-1 min-w-0 p-3 sm:p-5 lg:p-8">
          {/* `mode="wait"` : l'ancienne page finit de sortir avant que la
              nouvelle entre, sinon les deux se superposent et la hauteur
              saute. Les variantes sont partagées (ui/motion.ts) pour que
              toutes les pages changent de la même façon. */}
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              variants={pageVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              {renderContent()}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Mobile Overlay */}
      <AnimatePresence>
        {isSidebarVisible && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsSidebarVisible(false)}
            className="fixed inset-0 bg-black/20 backdrop-blur-sm z-40 lg:hidden"
          />
        )}
      </AnimatePresence>
    </div>
  );
};

/** URL of every back-office interface. */
const TAB_URLS: Record<string, string> = {
  'dashboard': '/dashboard',
  'planner': '/planificateur',
  'car-gains': '/gains-vehicule',
  'vehicles': '/vehicules',
  'maintenance': '/maintenance',
  'clients': '/clients',
  'agencies': '/agences',
  'team': '/equipe',
  'expenses': '/depenses',
  'web-mgmt': '/website-management',
  'web-orders': '/website-commandes',
  'protection-services': '/protection-services',
  'reservations': '/reservations',
  'reports': '/rapports',
  'config': '/configuration',
};

/** Route protégée : spinner pendant l'auth, redirection sinon, layout complet une fois connecté. */
const ProtectedRoute: React.FC<DashboardLayoutProps> = (props) => {
  if (props.isAuthLoading) {
    return <LoadingScreen />;
  }

  if (!props.user) {
    return <Navigate to="/login" replace />;
  }

  // Interface not granted → send the worker to the first one he may open.
  if (!hasPermission(props.user, props.activeTab, 'view')) {
    const first = allowedTabs(props.user)[0];
    if (first && first !== props.activeTab) {
      return <Navigate to={TAB_URLS[first] || '/configuration'} replace />;
    }
  }

  return (
    <PermissionsProvider user={props.user}>
      <DashboardLayout {...props} />
    </PermissionsProvider>
  );
};

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [lang, setLang] = useState<Language>('fr');
  const [user, setUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true); // Add loading state
  const [isSidebarVisible, setIsSidebarVisible] = useState(window.innerWidth >= 1024);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [cars, setCars] = useState<Car[]>([]);
  const [specialOffers, setSpecialOffers] = useState<any[]>([]);
  const [contactInfo, setContactInfo] = useState<any>(null);
  const [websiteSettings, setWebsiteSettings] = useState<any>(null);
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [isLoadingAgenciesForWebsite, setIsLoadingAgenciesForWebsite] = useState(true);
  const [maintenanceAlertsCount, setMaintenanceAlertsCount] = useState(0);
  const [webOrdersCount, setWebOrdersCount] = useState(0);

  // Refs to prevent multiple listener initialization (especially important in StrictMode dev environment)
  const authListenerInitialized = useRef(false);
  const isWebsiteMode = location.pathname === '/website';

  // Le site public est noir, l'admin reste clair : les deux partagent le même
  // <body>, donc on marque la racine pour que index.css bascule la surface
  // (fond, couleur de texte héritée, scrollbar) sans contaminer le back-office.
  useEffect(() => {
    document.documentElement.dataset.surface = isWebsiteMode ? 'site' : 'admin';
  }, [isWebsiteMode]);

  // Sync URL with active tab - extract tab from URL on mount and when URL changes
  useEffect(() => {
    const pathname = location.pathname;

    // Map URL paths to tab IDs
    const pathMap: Record<string, string> = {
      '/dashboard': 'dashboard',
      '/planificateur': 'planner',
      '/gains-vehicule': 'car-gains',
      '/vehicules': 'vehicles',
      '/maintenance': 'maintenance',
      '/clients': 'clients',
      '/agences': 'agencies',
      '/equipe': 'team',
      '/depenses': 'expenses',
      '/website-management': 'web-mgmt',
      '/website-commandes': 'web-orders',
      '/protection-services': 'protection-services',
      '/reservations': 'reservations',
      '/rapports': 'reports',
      '/configuration': 'config',
      '/': 'dashboard', // Default to dashboard
    };

    const tabId = pathMap[pathname] || 'dashboard';
    setActiveTab(tabId);
  }, [location.pathname]);

  // Responsive sidebar visibility
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        setIsSidebarVisible(true);
      } else {
        setIsSidebarVisible(false);
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Update URL when active tab changes
  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId);

    const urlMap = TAB_URLS;

    // Navigate with empty state to clear any previous location.state
    // This prevents pages like MaintenancePage from re-opening modals
    // triggered by previous dashboard alert clicks
    navigate(urlMap[tabId] || '/dashboard', { state: {} });
  };

  useEffect(() => {
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  // Badges de la sidebar (alertes maintenance / commandes web).
  // Chargés UNE fois à la connexion — plus d'intervalle de rafraîchissement :
  // l'utilisateur recharge lui-même quand il veut des données fraîches.
  useEffect(() => {
    if (!user || isAuthLoading) return;

    const loadAlerts = async () => {
      // Badges : chargés seulement si l'utilisateur peut ouvrir l'interface.
      if (hasPermission(user, 'dashboard', 'view') || hasPermission(user, 'maintenance', 'view')) {
        try {
          const alerts = await DatabaseService.getMaintenanceAlerts();
          setMaintenanceAlertsCount(alerts.length);
        } catch (err) {
          console.error('Error loading alerts:', err);
          setMaintenanceAlertsCount(0);
        }
      } else {
        setMaintenanceAlertsCount(0);
      }
      // Commandes du site en attente d'acceptation (badge planificateur)
      if (hasPermission(user, 'web-orders', 'view')) {
        try {
          const orders = await DatabaseService.getWebsiteOrders();
          setWebOrdersCount(orders.filter(o => o.status === 'website_reservation').length);
        } catch (err) {
          console.error('Error loading website orders count:', err);
          setWebOrdersCount(0);
        }
      } else {
        setWebOrdersCount(0);
      }
    };

    loadAlerts();
  }, [user, isAuthLoading]);

  // Load cars from database. La table cars est lisible en anonyme (RLS),
  // ce qui permet au site public d'afficher les vraies voitures sans connexion.
  useEffect(() => {
    const loadCars = async () => {
      try {
        const dbCars = await DatabaseService.getCars();
        setCars(dbCars.length > 0 ? dbCars : mockCars);
      } catch (error) {
        console.error('Failed to load cars from database:', error);
        // Fallback to mock data if database load fails
        setCars(mockCars);
      }
    };

    loadCars();
  }, [user]); // Recharge après connexion/déconnexion

  // Load website data from database
  useEffect(() => {
    const loadWebsiteData = async () => {
      try {
        const [dbSpecialOffers, dbContactInfo, dbWebsiteSettings] = await Promise.all([
          DatabaseService.getSpecialOffers(),
          DatabaseService.getWebsiteContacts(),
          DatabaseService.getWebsiteSettings(),
        ]);

        setSpecialOffers(dbSpecialOffers);
        setContactInfo(dbContactInfo || mockContactInfo);
        setWebsiteSettings(dbWebsiteSettings || mockWebsiteSettings);

        // Onglet du navigateur : uniquement le nom et le logo de l'agence
        // saisis dans Paramètres (le logo sert aussi de favicon).
        applyBranding(dbWebsiteSettings);
      } catch (error) {
        console.error('Failed to load website data from database:', error);
        // Fallback to mock data if database load fails
        setSpecialOffers([]);
        setContactInfo(mockContactInfo);
        setWebsiteSettings(mockWebsiteSettings);
      }
    };

    loadWebsiteData();
    // Nouveau nom / logo enregistré dans Paramètres : l'onglet suit aussitôt.
    const onBranding = () => {
      DatabaseService.getWebsiteSettings().then(applyBranding).catch(() => {});
    };
    window.addEventListener(AGENCY_BRANDING_EVENT, onBranding);
    return () => window.removeEventListener(AGENCY_BRANDING_EVENT, onBranding);
  }, []); // Load once on mount

  // fetch agencies for public website mode (used by ReservationWizard)
  useEffect(() => {
    if (!isWebsiteMode) return;

    const loadAgencies = async () => {
      try {
        const dbAgencies = await DatabaseService.getAgencies();
        setAgencies(dbAgencies.length > 0 ? dbAgencies : mockAgencies);
      } catch (err) {
        console.error('Failed to load agencies for website:', err);
        setAgencies(mockAgencies);
      } finally {
        setIsLoadingAgenciesForWebsite(false);
      }
    };

    loadAgencies();
  }, [isWebsiteMode]);

  // Define mock data immediately (used as fallback)
  const mockCars: Car[] = [
    {
      id: '1',
      brand: 'Toyota',
      model: 'Prius',
      registration: 'AB-123-CD',
      year: 2021,
      color: 'Blanc',
      vin: 'VIN123456',
      energy: 'Hybride',
      transmission: 'Automatique',
      seats: 5,
      doors: 4,
      priceDay: 5000,
      priceWeek: 28000,
      priceMonth: 90000,
      deposit: 50000,
      images: ['https://images.unsplash.com/photo-1560958089-b8a63dd8aa8b?w=500&h=400&fit=crop'],
      mileage: 45000,
    },
    {
      id: '2',
      brand: 'Mercedes',
      model: 'E-Class',
      registration: 'AB-456-EF',
      year: 2022,
      color: 'Noir',
      vin: 'VIN789012',
      energy: 'Essence',
      transmission: 'Automatique',
      seats: 5,
      doors: 4,
      priceDay: 12000,
      priceWeek: 70000,
      priceMonth: 200000,
      deposit: 100000,
      images: ['https://images.unsplash.com/photo-1552820728-8ac41f1ce891?w=500&h=400&fit=crop'],
      mileage: 23000,
    },
    {
      id: '3',
      brand: 'BMW',
      model: 'X5',
      registration: 'AB-789-GH',
      year: 2023,
      color: 'Gris',
      vin: 'VIN345678',
      energy: 'Essence',
      transmission: 'Automatique',
      seats: 7,
      doors: 4,
      priceDay: 15000,
      priceWeek: 85000,
      priceMonth: 250000,
      deposit: 125000,
      images: ['https://images.unsplash.com/photo-1605559424843-9e4c3ff86981?w=500&h=400&fit=crop'],
      mileage: 5000,
    },
  ];

  const mockAgencies: Agency[] = [
    {
      id: '1',
      name: 'Luxdrive Alger Centre',
      address: 'Boulevard Didouche Mourad',
      city: 'Alger',
      createdAt: new Date().toISOString(),
    },
    {
      id: '2',
      name: 'Luxdrive Oran',
      address: 'Boulevard Khémisti',
      city: 'Oran',
      createdAt: new Date().toISOString(),
    },
    {
      id: '3',
      name: 'Luxdrive Annaba',
      address: 'Rue Larbi Ben Mhidi',
      city: 'Annaba',
      createdAt: new Date().toISOString(),
    },
  ];

  const mockContactInfo = {
    facebook: 'https://facebook.com/luxdrive',
    instagram: '@luxdrive_dz',
    tiktok: '@luxdrive',
    whatsapp: '+213 5 1234 5678',
    phone: '+213 5 1234 5678',
    address: 'Alger, Algeria',
    email: 'contact@luxdrive.com',
  };

  // Repli si la base est injoignable : jamais un nom de site inventé, seulement
  // le dernier nom d'agence connu (cache du branding), sinon rien.
  const mockWebsiteSettings = {
    name: (() => {
      try { return JSON.parse(localStorage.getItem(BRANDING_CACHE_KEY) || 'null')?.name || ''; } catch { return ''; }
    })(),
    description: '',
    logo: '',
  };

  const handleLogin = (userObj: User) => {
    setUser(userObj);
    setIsAuthLoading(false);
  };

  // Session restoration on app mount: Supabase keeps the session (admin or
  // worker) in localStorage and refreshes it; we only re-read role/permissions.
  useEffect(() => {
    if (authListenerInitialized.current) return;
    authListenerInitialized.current = true;

    const restoreSession = async () => {
      try {
        const restored = await AuthService.loadCurrentUser();
        setUser(restored);
      } catch (error) {
        console.error('[Auth] Session restoration error:', error);
        setUser(null);
      } finally {
        setIsAuthLoading(false);
      }
    };

    restoreSession();

    // Signed out elsewhere (other tab, expired refresh token) → back to login.
    const { data } = supabase.auth.onAuthStateChange((event: string) => {
      if (event === 'SIGNED_OUT') setUser(null);
    });
    return () => data?.subscription?.unsubscribe();
  }, []);

  const handleLogout = async () => {
    await AuthService.signOut();
    setUser(null);
    navigate('/login');
  };

  /**
   * Voitures transmises au site public.
   *
   * La protection principale est structurelle : `car_owners` n'a aucune policy
   * pour le rôle `anon`. Ceci est la ceinture côté front — on retire tout champ
   * propriétaire avant qu'il ne puisse atteindre un composant du site.
   */
  const publicCars = (cars.length > 0 ? cars : mockCars)
    .filter(car => car.isHiddenFromSite !== true)
    .map(({ ownerInfo, ...rest }) => ({ ...rest, ownerInfo: undefined }));

  const protectedProps: DashboardLayoutProps = {
    lang,
    setLang,
    user,
    isAuthLoading,
    activeTab,
    onTabChange: handleTabChange,
    isSidebarVisible,
    setIsSidebarVisible,
    onLogout: handleLogout,
    maintenanceAlertsCount,
    webOrdersCount,
    cars,
  };

  return (
    <Routes>
      {/* Website route */}
      <Route path="/website" element={
        <Website
          lang={lang}
          onLangChange={setLang}
          // Le site public exclut les voitures masquées (isHiddenFromSite)
          cars={publicCars}
          agencies={agencies.length > 0 ? agencies : mockAgencies}
          isLoadingAgencies={isLoadingAgenciesForWebsite}
          specialOffers={specialOffers}
          contactInfo={contactInfo}
          websiteSettings={websiteSettings}
        />
      } />

      {/* Login route */}
      <Route path="/login" element={
        isAuthLoading ? (
          <LoadingScreen />
        ) : user ? (
          <Navigate to="/dashboard" replace />
        ) : (
          <Login lang={lang} onLogin={handleLogin} />
        )
      } />

      {/* Dashboard and all interface routes - all protected */}
      <Route path="/dashboard" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/planificateur" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/gains-vehicule" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/vehicules" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/maintenance" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/clients" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/agences" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/equipe" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/personalisation" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/depenses" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/website-management" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/website-commandes" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/protection-services" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/reservations" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/rapports" element={<ProtectedRoute {...protectedProps} />} />
      <Route path="/configuration" element={<ProtectedRoute {...protectedProps} />} />

      {/* Default redirect */}
      <Route path="/" element={
        isAuthLoading ? <LoadingScreen /> : <Navigate to={user ? "/dashboard" : "/login"} replace />
      } />

      {/* Fallback for unknown routes */}
      <Route path="*" element={
        isAuthLoading ? <LoadingScreen /> : <Navigate to={user ? "/dashboard" : "/login"} replace />
      } />
    </Routes>
  );
}
