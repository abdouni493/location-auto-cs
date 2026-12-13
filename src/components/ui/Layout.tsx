/**
 * ══════════════════════════════════════════════════════════════════════════
 * BRIQUES DE MISE EN PAGE — l'ossature commune à toutes les interfaces
 * ──────────────────────────────────────────────────────────────────────────
 * Chaque page du back-office répète la même structure : un en-tête titré,
 * une rangée d'indicateurs, une barre de filtres, puis une grille ou un
 * tableau. Ces composants la figent, pour que « Véhicules » et « Dépenses »
 * se ressemblent sans qu'on y pense.
 * ══════════════════════════════════════════════════════════════════════════
 */
import React from 'react';
import { motion } from 'motion/react';
import { easeEnter, springSoft, staggerContainer, staggerItem } from './motion';

/* ── En-tête de page ──────────────────────────────────────────────────────── */

export interface PageHeaderProps {
  /** Icône lucide. Remplace les émojis : net à toute taille, teintable. */
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  /** Ligne de contexte, en petites capitales espacées. */
  subtitle?: string;
  /** Boutons alignés à droite. */
  actions?: React.ReactNode;
  /** Pastilles d'information sous le titre. */
  meta?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  icon: Icon,
  title,
  subtitle,
  actions,
  meta,
}) => (
  <motion.header
    initial={{ opacity: 0, y: -12 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.34, ease: easeEnter }}
    className="ds-pagehead"
  >
    {/* Liseré lumineux : marque le haut de la page sans ajouter de couleur. */}
    <span aria-hidden className="ds-pagehead-glow" />

    <div className="relative flex flex-col lg:flex-row lg:items-center gap-5 lg:gap-8">
      <div className="flex items-center gap-4 min-w-0 flex-1">
        <motion.span
          initial={{ scale: 0.5, opacity: 0, rotate: -10 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={{ delay: 0.06, ...springSoft }}
          className="ds-pagehead-icon"
        >
          <Icon size={24} />
        </motion.span>

        <div className="min-w-0">
          <h1 className="ds-pagehead-title">{title}</h1>
          {subtitle && <p className="ds-pagehead-sub">{subtitle}</p>}
          {meta && <div className="flex flex-wrap items-center gap-2 mt-3">{meta}</div>}
        </div>
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>
      )}
    </div>
  </motion.header>
);

/* ── Indicateur chiffré ───────────────────────────────────────────────────── */

export type TileTone =
  | 'primary'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'violet'
  | 'neutral';

const TILE_TONES: Record<TileTone, string> = {
  primary: 'ds-tile-primary',
  success: 'ds-tile-success',
  warning: 'ds-tile-warning',
  danger: 'ds-tile-danger',
  info: 'ds-tile-info',
  violet: 'ds-tile-violet',
  neutral: 'ds-tile-neutral',
};

export interface StatTileProps {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  value: React.ReactNode;
  label: string;
  /** Unité affichée en petit à côté de la valeur (DZD, jours…). */
  unit?: string;
  tone?: TileTone;
  /** Rend la tuile cliquable (et le signale au survol). */
  onClick?: () => void;
  /** Ligne de détail sous le libellé. */
  hint?: string;
  /** Rang dans la rangée : décale l'entrée en cascade. */
  index?: number;
}

export const StatTile: React.FC<StatTileProps> = ({
  icon: Icon,
  value,
  label,
  unit,
  tone = 'primary',
  onClick,
  hint,
  index = 0,
}) => (
  <motion.div
    initial={{ opacity: 0, y: 14, scale: 0.97 }}
    animate={{ opacity: 1, y: 0, scale: 1 }}
    transition={{ delay: index * 0.06, ...springSoft }}
    whileHover={onClick ? { y: -4, scale: 1.015 } : { y: -2 }}
    onClick={onClick}
    role={onClick ? 'button' : undefined}
    tabIndex={onClick ? 0 : undefined}
    onKeyDown={
      onClick
        ? (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onClick();
            }
          }
        : undefined
    }
    className={`ds-tile ${TILE_TONES[tone]} ${onClick ? 'cursor-pointer' : ''}`}
  >
    <span className="ds-tile-icon">
      <Icon size={20} />
    </span>

    <div className="min-w-0 flex-1">
      <div className="flex items-baseline gap-1.5">
        <span className="ds-tile-value">{value}</span>
        {unit && <span className="ds-tile-unit">{unit}</span>}
      </div>
      <p className="ds-tile-label">{label}</p>
      {hint && <p className="ds-tile-hint">{hint}</p>}
    </div>
  </motion.div>
);

/** Rangée d'indicateurs : la grille responsive est décidée une seule fois. */
export const StatRow: React.FC<{ children: React.ReactNode; cols?: 2 | 3 | 4 | 5 }> = ({
  children,
  cols = 3,
}) => {
  const grid = {
    2: 'sm:grid-cols-2',
    3: 'sm:grid-cols-2 lg:grid-cols-3',
    4: 'sm:grid-cols-2 lg:grid-cols-4',
    5: 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5',
  }[cols];
  return <div className={`grid grid-cols-1 ${grid} gap-3.5`}>{children}</div>;
};

/* ── Carte ────────────────────────────────────────────────────────────────── */

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  /** La carte se soulève au survol (listes cliquables). */
  interactive?: boolean;
  onClick?: () => void;
  /** Rang dans une grille, pour l'entrée en cascade. */
  index?: number;
  /** Retire l'animation d'entrée (carte déjà dans un conteneur animé). */
  static?: boolean;
}> = ({ children, className = '', interactive = false, onClick, index = 0, static: isStatic }) => {
  const common = `ds-card ${interactive ? 'ds-card-interactive' : ''} ${className}`;
  if (isStatic) {
    return (
      <div className={common} onClick={onClick}>
        {children}
      </div>
    );
  }
  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ delay: Math.min(index * 0.045, 0.4), ...springSoft }}
      whileHover={interactive ? { y: -5 } : undefined}
      onClick={onClick}
      className={common}
    >
      {children}
    </motion.div>
  );
};

/** Grille de cartes animée en cascade. */
export const CardGrid: React.FC<{
  children: React.ReactNode;
  cols?: 1 | 2 | 3 | 4;
  className?: string;
}> = ({ children, cols = 3, className = '' }) => {
  const grid = {
    1: '',
    2: 'md:grid-cols-2',
    3: 'md:grid-cols-2 xl:grid-cols-3',
    4: 'md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4',
  }[cols];
  return (
    <motion.div
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className={`grid grid-cols-1 ${grid} gap-4 ${className}`}
    >
      {children}
    </motion.div>
  );
};

/** Élément d'une CardGrid : hérite de la cascade du parent. */
export const GridItem: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <motion.div variants={staggerItem} className={className}>
    {children}
  </motion.div>
);

/* ── Section ──────────────────────────────────────────────────────────────── */

export const Section: React.FC<{
  title?: string;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** Sans cadre : juste un titre au-dessus du contenu. */
  bare?: boolean;
  /** Ajoute la marge intérieure du corps (formulaires). */
  padded?: boolean;
}> = ({ title, icon: Icon, actions, children, className = '', bare = false, padded = false }) => (
  <section className={bare ? className : `ds-section ${className}`}>
    {(title || actions) && (
      <div className="ds-section-head">
        <div className="flex items-center gap-2.5 min-w-0">
          {Icon && (
            <span className="ds-section-icon">
              <Icon size={15} />
            </span>
          )}
          {title && <h3 className="ds-section-title">{title}</h3>}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
    )}
    {padded ? <div className="p-4 sm:p-5">{children}</div> : children}
  </section>
);

/* ── Barre d'outils ──────────────────────────────────────────────────────── */

export const Toolbar: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <motion.div
    initial={{ opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ delay: 0.08, duration: 0.3, ease: easeEnter }}
    className={`ds-toolbar ${className}`}
  >
    {children}
  </motion.div>
);

/* ── États vides et chargement ───────────────────────────────────────────── */

export const EmptyState: React.FC<{
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  message?: string;
  action?: React.ReactNode;
}> = ({ icon: Icon, title, message, action }) => (
  <motion.div
    initial={{ opacity: 0, scale: 0.97 }}
    animate={{ opacity: 1, scale: 1 }}
    transition={springSoft}
    className="ds-empty"
  >
    <motion.span
      // Respiration très lente : signale « rien ici, mais tout va bien ».
      animate={{ y: [0, -6, 0] }}
      transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
      className="ds-empty-icon"
    >
      <Icon size={30} />
    </motion.span>
    <h3 className="ds-empty-title">{title}</h3>
    {message && <p className="ds-empty-msg">{message}</p>}
    {action && <div className="mt-6">{action}</div>}
  </motion.div>
);

export const LoadingState: React.FC<{ message?: string }> = ({ message }) => (
  <div className="ds-empty">
    {/* Trois points qui pulsent en décalé : plus calme qu'un spinner, et
        l'attente paraît plus courte qu'avec une rotation continue. */}
    <div className="flex items-center gap-2 mb-5">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          animate={{ scale: [1, 1.5, 1], opacity: [0.35, 1, 0.35] }}
          transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.16, ease: 'easeInOut' }}
          className="w-2.5 h-2.5 rounded-full bg-saas-primary-via"
        />
      ))}
    </div>
    {message && <p className="ds-empty-msg">{message}</p>}
  </div>
);

/* ── Squelette de chargement ─────────────────────────────────────────────── */

export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`ds-skeleton ${className}`} />
);
