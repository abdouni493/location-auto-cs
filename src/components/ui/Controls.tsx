/**
 * ══════════════════════════════════════════════════════════════════════════
 * CONTRÔLES — pastilles d'état, onglets, champs, bascules
 * ──────────────────────────────────────────────────────────────────────────
 * Petits composants très répétés dans le produit. Les centraliser évite les
 * dérives : un statut « Terminée » a la même pastille partout, un champ de
 * recherche le même comportement sur les douze pages.
 * ══════════════════════════════════════════════════════════════════════════
 */
import React, { useId } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Search, X, ChevronDown } from 'lucide-react';
import { springSnappy, springSoft, expandVariants } from './motion';

/* ── Pastille ─────────────────────────────────────────────────────────────── */

export type BadgeTone =
  | 'primary'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'violet'
  | 'neutral';

const BADGE_TONES: Record<BadgeTone, string> = {
  primary: 'ds-badge-primary',
  success: 'ds-badge-success',
  warning: 'ds-badge-warning',
  danger: 'ds-badge-danger',
  info: 'ds-badge-info',
  violet: 'ds-badge-violet',
  neutral: 'ds-badge-neutral',
};

export const Badge: React.FC<{
  children: React.ReactNode;
  tone?: BadgeTone;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  /** Point clignotant à gauche : état « en cours », « en direct ». */
  pulse?: boolean;
  className?: string;
}> = ({ children, tone = 'neutral', icon: Icon, pulse = false, className = '' }) => (
  <span className={`ds-badge ${BADGE_TONES[tone]} ${className}`}>
    {pulse && (
      <motion.span
        animate={{ opacity: [1, 0.3, 1], scale: [1, 1.25, 1] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
        className="w-1.5 h-1.5 rounded-full bg-current shrink-0"
      />
    )}
    {Icon && <Icon size={11} className="shrink-0" />}
    {children}
  </span>
);

/* ── Onglets segmentés ───────────────────────────────────────────────────── */

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  /** Compteur affiché à droite du libellé. */
  count?: number;
}

/**
 * Le curseur actif est un unique élément partagé (`layoutId`) : Motion
 * l'interpole d'un onglet à l'autre, ce qui donne le glissement fluide
 * impossible à obtenir avec une simple classe conditionnelle.
 */
export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  className = '',
}: {
  // `NoInfer` : le type des onglets est déduit de `value` SEULEMENT. Sans
  // cela, TypeScript mêle les deux sources et élargit `'fr' | 'ar'` en
  // `string`, ce qui fait échouer l'appelant sur `onChange`.
  options: SegmentOption<NoInfer<T>>[];
  value: T;
  onChange: (v: NoInfer<T>) => void;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const groupId = useId();
  return (
    <div className={`ds-seg ${size === 'sm' ? 'ds-seg-sm' : ''} ${className}`}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`ds-seg-btn ${active ? 'ds-seg-btn-on' : ''}`}
          >
            {active && (
              <motion.span
                layoutId={`seg-${groupId}`}
                transition={springSoft}
                className="ds-seg-pill"
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5">
              {opt.icon && <opt.icon size={14} />}
              {opt.label}
              {opt.count !== undefined && (
                <span className="ds-seg-count">{opt.count}</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ── Champ de recherche ──────────────────────────────────────────────────── */

export const SearchField: React.FC<{
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}> = ({ value, onChange, placeholder, className = '' }) => (
  <div className={`ds-search ${className}`}>
    <Search size={16} className="ds-search-icon" />
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="ds-search-input"
    />
    {/* Le bouton d'effacement n'existe que s'il y a quelque chose à effacer :
        il apparaît en zoom pour qu'on remarque son arrivée. */}
    <AnimatePresence>
      {value && (
        <motion.button
          type="button"
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.6 }}
          transition={springSnappy}
          onClick={() => onChange('')}
          className="ds-search-clear"
          aria-label="Effacer"
        >
          <X size={13} />
        </motion.button>
      )}
    </AnimatePresence>
  </div>
);

/* ── Champs de formulaire ────────────────────────────────────────────────── */

export const Field: React.FC<{
  label: string;
  /** Astérisque rouge à côté du libellé. */
  required?: boolean;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}> = ({ label, required, hint, error, children, className = '' }) => {
  // Relie le libellé au contrôle (clic sur le libellé, lecteurs d'écran) :
  // l'enfant unique reçoit un id généré s'il n'en a pas déjà un.
  const autoId = useId();
  let control = children;
  let controlId: string | undefined;
  if (React.isValidElement(children) && LINKABLE.has(children.type as any)) {
    const el = children as React.ReactElement<{ id?: string }>;
    controlId = el.props.id || autoId;
    if (!el.props.id) control = React.cloneElement(el, { id: controlId });
  }
  return (
  <div className={`space-y-1.5 ${className}`}>
    <label className="ds-label" htmlFor={controlId}>
      {label}
      {required && <span className="text-saas-danger-start ms-0.5">*</span>}
    </label>
    {control}
    {/* L'erreur remplace l'indice : jamais les deux, pour ne pas noyer le message. */}
    <AnimatePresence mode="wait">
      {error ? (
        <motion.p
          key="err"
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          className="ds-field-error"
        >
          {error}
        </motion.p>
      ) : (
        hint && (
          <p key="hint" className="ds-field-hint">
            {hint}
          </p>
        )
      )}
    </AnimatePresence>
  </div>
  );
};

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className = '',
  ...rest
}) => <input className={`ds-input ${className}`} {...rest} />;

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({
  className = '',
  ...rest
}) => <textarea className={`ds-input resize-y min-h-24 ${className}`} {...rest} />;

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className = '',
  children,
  ...rest
}) => (
  <div className="relative">
    <select className={`ds-input ds-select ${className}`} {...rest}>
      {children}
    </select>
    <ChevronDown
      size={15}
      className="absolute end-3 top-1/2 -translate-y-1/2 pointer-events-none text-saas-text-muted"
    />
  </div>
);

/** Contrôles dont <Field> relie automatiquement le libellé. */
const LINKABLE = new Set<unknown>(['input', 'select', 'textarea', Input, Select, Textarea]);

/**
 * Déclare un composant de saisie composé (ex. champ montant avec symbole) :
 * placé seul dans un `Field`, il reçoit l'id qui relie le libellé au champ.
 * Le composant doit transmettre `id` à son `<input>`.
 */
export function linkableControl<C>(component: C): C {
  LINKABLE.add(component);
  return component;
}

/* ── Case à cocher ───────────────────────────────────────────────────────── */

/**
 * Case dessinée plutôt que native : la coche entre en ressort et la couleur
 * suit les jetons du thème. La case natale reste dans le DOM (accessibilité,
 * envoi de formulaire) mais invisible.
 */
export const Checkbox: React.FC<{
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: React.ReactNode;
  hint?: React.ReactNode;
  disabled?: boolean;
  /** Présente la case comme une carte cliquable pleine largeur. */
  card?: boolean;
  tone?: BadgeTone;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
}> = ({ checked, onChange, label, hint, disabled, card = false, tone = 'primary', icon: Icon }) => (
  <label
    className={
      card
        ? `ds-check-card ${checked ? `ds-check-card-on ds-check-${tone}` : ''} ${
            disabled ? 'opacity-50 pointer-events-none' : ''
          }`
        : `ds-check-row ${disabled ? 'opacity-50 pointer-events-none' : ''}`
    }
  >
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="sr-only"
    />
    <motion.span
      animate={checked ? { scale: [1, 1.18, 1] } : { scale: 1 }}
      transition={springSnappy}
      className={`ds-check-box ${checked ? 'ds-check-box-on' : ''}`}
    >
      <AnimatePresence>
        {checked && (
          <motion.span
            initial={{ scale: 0, rotate: -40 }}
            animate={{ scale: 1, rotate: 0 }}
            exit={{ scale: 0 }}
            transition={springSnappy}
          >
            <Check size={13} strokeWidth={3.5} />
          </motion.span>
        )}
      </AnimatePresence>
    </motion.span>

    {(label || Icon) && (
      <span className="flex-1 min-w-0 flex items-center gap-2.5">
        {Icon && <Icon size={17} className="shrink-0 opacity-70" />}
        <span className="min-w-0">
          {label && <span className="ds-check-label">{label}</span>}
          {hint && <span className="ds-check-hint">{hint}</span>}
        </span>
      </span>
    )}
  </label>
);

/* ── Interrupteur ────────────────────────────────────────────────────────── */

export const Switch: React.FC<{
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  /** Nom accessible quand aucun libellé n'est affiché à côté de l'interrupteur. */
  ariaLabel?: string;
  disabled?: boolean;
}> = ({ checked, onChange, label, ariaLabel, disabled }) => (
  <label className={`ds-switch-row ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label || ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`ds-switch ${checked ? 'ds-switch-on' : ''}`}
    >
      {/* `layout` fait glisser la pastille : la position est déduite de
          `justify-*`, Motion anime la différence. */}
      <motion.span layout transition={springSnappy} className="ds-switch-knob" />
    </button>
    {label && <span className="ds-check-label">{label}</span>}
  </label>
);

/* ── Volet dépliable ─────────────────────────────────────────────────────── */

export const Reveal: React.FC<{ open: boolean; children: React.ReactNode }> = ({
  open,
  children,
}) => (
  <AnimatePresence initial={false}>
    {open && (
      <motion.div
        variants={expandVariants}
        initial="hidden"
        animate="visible"
        exit="exit"
        className="overflow-hidden"
      >
        {children}
      </motion.div>
    )}
  </AnimatePresence>
);

/* ── Notification en ligne ───────────────────────────────────────────────── */

export const Notice: React.FC<{
  tone: 'success' | 'error' | 'info' | 'warning';
  children: React.ReactNode;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
}> = ({ tone, children, icon: Icon }) => (
  <motion.div
    initial={{ opacity: 0, y: -10, scale: 0.98 }}
    animate={{ opacity: 1, y: 0, scale: 1 }}
    exit={{ opacity: 0, y: -8, scale: 0.98 }}
    transition={springSoft}
    className={`ds-notice ds-notice-${tone}`}
  >
    {Icon && <Icon size={17} className="shrink-0 mt-0.5" />}
    <span className="flex-1 min-w-0">{children}</span>
  </motion.div>
);
