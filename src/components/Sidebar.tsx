/**
 * ══════════════════════════════════════════════════════════════════════════
 * BARRE LATÉRALE
 * ──────────────────────────────────────────────────────────────────────────
 * Trois choix de conception, dans l'ordre d'importance :
 *
 * 1. ELLE NE DÉFILE PAS AVEC LA PAGE. Sur grand écran, l'élément est en
 *    `position: fixed` : le contenu principal défile sous lui, la navigation
 *    reste à sa place. Auparavant la barre portait `lg:static lg:sticky`
 *    — deux valeurs de `position` contradictoires sur un même élément, donc
 *    un comportement livré au hasard de l'ordre des règles.
 *
 * 2. ELLE A SON PROPRE DÉFILEMENT. Seule la liste des liens défile
 *    (`.ds-sidebar-scroll`), entre un en-tête et un pied fixes : la marque
 *    reste visible en haut, la déconnexion reste atteignable en bas, même
 *    sur un écran de portable où les quatorze entrées ne tiennent pas.
 *    `overscroll-behavior: contain` empêche le défilement de « sauter » sur
 *    la page une fois la liste arrivée en butée.
 *
 * 3. LES ENTRÉES SONT GROUPÉES et portent des icônes vectorielles. Quatorze
 *    liens à la file sont un mur ; rangés sous Pilotage / Exploitation /
 *    Répertoire / Finance / Site web / Système, ils se retrouvent d'un coup
 *    d'œil. Le fond de l'entrée active est un élément UNIQUE que Motion
 *    déplace d'un lien à l'autre (`layoutId`), ce qui donne un glissement
 *    continu là où une classe conditionnelle ferait un saut.
 * ══════════════════════════════════════════════════════════════════════════
 */
import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { LogOut, X, PanelLeftClose } from 'lucide-react';
import { SIDEBAR_ITEMS, SIDEBAR_GROUPS } from '../constants';
import { Language, SidebarItem } from '../types';
import {
  AGENCY_BRANDING_EVENT,
  DatabaseService,
  DEFAULT_AGENCY_NAME,
} from '../services/DatabaseService';
import { BrandMark } from './BrandMark';
import { springDrawer, springSoft, springSnappy } from './ui/motion';

interface SidebarProps {
  lang: Language;
  isVisible: boolean;
  setIsVisible: (val: boolean) => void;
  onLogout: () => void;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  alertsCount?: number;
  webOrdersCount?: number;
  /** Interfaces the logged-in account may open; undefined = all. */
  allowedTabs?: string[];
}

/** Largeur de la barre. Partagée avec App.tsx via la marge du contenu. */
export const SIDEBAR_WIDTH = 17.5; // rem (= w-70)

export const Sidebar: React.FC<SidebarProps> = ({
  lang,
  isVisible,
  setIsVisible,
  onLogout,
  activeTab,
  setActiveTab,
  alertsCount = 0,
  webOrdersCount = 0,
  allowedTabs,
}) => {
  const isRtl = lang === 'ar';
  const [agencyData, setAgencyData] = useState({
    name: DEFAULT_AGENCY_NAME,
    logo: '',
    navbarLogo: '',
  });

  // Nom et logo de l'agence, rechargés après chaque sauvegarde des réglages :
  // sans l'écouteur, le nouveau nom n'apparaissait qu'au rechargement complet.
  useEffect(() => {
    const loadAgencyData = async () => {
      try {
        const branding = await DatabaseService.getAgencyBranding();
        setAgencyData({
          name: branding.name,
          logo: branding.logo,
          navbarLogo: branding.navbar_logo,
        });
      } catch (error) {
        console.error('Error loading agency data:', error);
        setAgencyData({ name: DEFAULT_AGENCY_NAME, logo: '', navbarLogo: '' });
      }
    };

    loadAgencyData();
    window.addEventListener(AGENCY_BRANDING_EVENT, loadAgencyData);
    return () => window.removeEventListener(AGENCY_BRANDING_EVENT, loadAgencyData);
  }, []);

  // Les trois premiers mots suffisent : le premier neutre, le reste accentué.
  const [firstWord, ...restWords] = agencyData.name.trim().split(/\s+/).slice(0, 3);

  // Les entrées rangées par groupe, une seule fois. Un groupe vide (toutes ses
  // entrées retirées) disparaît au lieu d'afficher un intitulé orphelin.
  const grouped = useMemo(
    () =>
      SIDEBAR_GROUPS.map((group) => ({
        ...group,
        items: SIDEBAR_ITEMS.filter(
          (item) => item.group === group.id && (!allowedTabs || allowedTabs.includes(item.id))
        ),
      })).filter((group) => group.items.length > 0),
    [allowedTabs?.join('|')]
  );

  /** Compteur à afficher à droite d'une entrée, s'il y en a un. */
  const countFor = (item: SidebarItem): { value: number; tone: string } | null => {
    if (item.id === 'dashboard' && alertsCount > 0)
      return { value: alertsCount, tone: 'ds-nav-count-alert' };
    if (item.id === 'web-orders' && webOrdersCount > 0)
      return { value: webOrdersCount, tone: 'ds-nav-count-info' };
    return null;
  };

  const handleNavigate = (id: string) => {
    setActiveTab(id);
    // Sur téléphone la barre recouvre le contenu : elle se referme une fois
    // la destination choisie, sinon l'utilisateur ne voit pas où il a atterri.
    if (window.innerWidth < 1024) setIsVisible(false);
  };

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.aside
          initial={{ x: isRtl ? '100%' : '-100%' }}
          animate={{ x: 0 }}
          exit={{ x: isRtl ? '100%' : '-100%' }}
          transition={springDrawer}
          // `fixed` sur tous les formats : c'est ce qui la détache du flux et
          // la laisse immobile pendant que le contenu principal défile.
          className="ds-sidebar fixed inset-y-0 z-50 w-[86vw] max-w-[17.5rem] lg:w-70 lg:max-w-none ltr:left-0 rtl:right-0"
        >
          {/* ── En-tête : la marque, toujours visible ── */}
          <div className="ds-sidebar-head">
            <button
              onClick={() => handleNavigate('dashboard')}
              className="flex items-center gap-3 min-w-0 text-start group"
              title={agencyData.name}
            >
              {/* L'écusson détouré, pas le wordmark : ce dernier est un bloc
                  3:2 que la pastille ronde recadrait en `object-cover`, n'en
                  montrant qu'une tranche de la silhouette. */}
              <motion.span
                whileHover={{ scale: 1.06, rotate: -3 }}
                transition={springSnappy}
                className="shrink-0"
              >
                <BrandMark
                  logo={agencyData.navbarLogo}
                  fallbackLogo={agencyData.logo}
                  name={agencyData.name}
                  size={38}
                />
              </motion.span>
              <span className="min-w-0">
                <span className="block text-base font-black tracking-tighter uppercase truncate font-display text-saas-text-main leading-tight">
                  {firstWord}
                  {restWords.length > 0 && (
                    <span className="text-saas-primary-via">&nbsp;{restWords.join(' ')}</span>
                  )}
                </span>
                <span className="block text-[8px] font-black uppercase tracking-[0.26em] text-saas-text-muted mt-0.5">
                  {lang === 'fr' ? 'Back-office' : 'لوحة التحكم'}
                </span>
              </span>
            </button>

            {/* Fermeture : croix sur téléphone, chevron sur grand écran. */}
            <button
              onClick={() => setIsVisible(false)}
              className="ds-btn ds-btn-ghost h-9 w-9 !px-0 rounded-xl shrink-0"
              title={lang === 'fr' ? 'Masquer le menu' : 'إخفاء القائمة'}
            >
              <X size={18} className="lg:hidden" />
              <PanelLeftClose size={17} className="hidden lg:block rtl:rotate-180" />
            </button>
          </div>

          {/* ── Liens : LA SEULE ZONE QUI DÉFILE ── */}
          <nav className="ds-sidebar-scroll" aria-label={lang === 'fr' ? 'Navigation' : 'التنقل'}>
            {grouped.map((group) => (
              <div key={group.id}>
                <p className="ds-nav-group">{group.label[lang]}</p>

                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = activeTab === item.id;
                    const count = countFor(item);
                    const Icon = item.icon;

                    return (
                      <motion.button
                        key={item.id}
                        onClick={() => handleNavigate(item.id)}
                        whileTap={{ scale: 0.975 }}
                        transition={springSnappy}
                        aria-current={active ? 'page' : undefined}
                        className={`ds-nav-item ${active ? 'ds-nav-item-on' : ''}`}
                      >
                        {/* Un seul fond pour toute la barre : Motion l'anime
                            de l'ancienne entrée vers la nouvelle. */}
                        {active && (
                          <motion.span
                            layoutId="sidebar-active-pill"
                            transition={springSoft}
                            className="ds-nav-pill"
                          />
                        )}

                        <span className="ds-nav-icon">
                          <Icon size={16} />
                        </span>
                        <span className="ds-nav-label">{item.label[lang]}</span>

                        {count && (
                          <motion.span
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            transition={springSnappy}
                            className={`ds-nav-count ${count.tone}`}
                          >
                            {/* Au-delà de 99, le chiffre déborderait de la
                                pastille : on tronque. */}
                            {count.value > 99 ? '99+' : count.value}
                          </motion.span>
                        )}
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          {/* ── Pied : déconnexion, toujours atteignable ── */}
          <div className="ds-sidebar-foot">
            <motion.button
              onClick={onLogout}
              whileHover={{ x: isRtl ? -2 : 2 }}
              whileTap={{ scale: 0.98 }}
              transition={springSnappy}
              className="ds-nav-logout"
            >
              <LogOut size={16} className="shrink-0 rtl:rotate-180" />
              <span>{lang === 'fr' ? 'Déconnexion' : 'تسجيل الخروج'}</span>
            </motion.button>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
};
