/**
 * ══════════════════════════════════════════════════════════════════════════
 * BRIQUES DE FORMULAIRE partagées par les fenêtres « Nouveau … »
 * (employé, client, agence, dépense) : sélecteur de photo et groupe de choix.
 * ══════════════════════════════════════════════════════════════════════════
 */
import React from 'react';
import { motion } from 'motion/react';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import { springSnappy } from './motion';

/** Photo ronde (ou carrée) + boutons Ajouter / Retirer. */
export const PhotoPicker: React.FC<{
  src?: string | null;
  uploading?: boolean;
  onFile: (file: File) => void;
  onRemove?: () => void;
  /** Contenu affiché sans photo (initiales, icône). */
  placeholder?: React.ReactNode;
  title: string;
  hint?: string;
  addLabel: string;
  changeLabel: string;
  removeLabel?: string;
  shape?: 'circle' | 'square';
}> = ({ src, uploading, onFile, onRemove, placeholder, title, hint, addLabel, changeLabel, removeLabel, shape = 'circle' }) => (
  <div className="flex items-center gap-4 p-4 rounded-2xl border border-dashed border-saas-border bg-saas-bg">
    <div
      className={`relative w-20 h-20 flex-shrink-0 overflow-hidden flex items-center justify-center text-2xl font-black text-white bg-gradient-to-br from-saas-primary-start to-saas-primary-end shadow-md ${
        shape === 'circle' ? 'rounded-full' : 'rounded-2xl'
      }`}
    >
      {src ? <img src={src} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" /> : placeholder}
      {uploading && (
        <span className="absolute inset-0 bg-black/55 flex items-center justify-center">
          <Loader2 size={22} className="animate-spin text-white" />
        </span>
      )}
    </div>
    <div className="min-w-0 flex-1 space-y-2">
      <div>
        <p className="text-sm font-black text-saas-text-main">{title}</p>
        {hint && <p className="text-xs text-saas-text-muted">{hint}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <label className={`ds-btn ds-btn-outline h-9 px-3.5 text-xs gap-2 rounded-xl cursor-pointer ${uploading ? 'opacity-50 pointer-events-none' : ''}`}>
          <Camera size={15} /> {src ? changeLabel : addLabel}
          <input
            type="file"
            accept="image/*"
            className="hidden"
            disabled={uploading}
            onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }}
          />
        </label>
        {src && onRemove && removeLabel && (
          <button type="button" onClick={onRemove} className="ds-btn ds-btn-ghost h-9 px-3 text-xs gap-1.5 rounded-xl">
            <Trash2 size={14} /> {removeLabel}
          </button>
        )}
      </div>
    </div>
  </div>
);

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
}

/** Choix exclusif présenté en cartes (remplace les listes déroulantes courtes). */
export function ChoiceGroup<T extends string>({
  value, options, onChange, cols = 3, ariaLabel,
}: {
  value: T | undefined | null;
  options: ChoiceOption<T>[];
  onChange: (v: T) => void;
  cols?: 2 | 3 | 4;
  ariaLabel?: string;
}) {
  const grid = cols === 2 ? 'grid-cols-2' : cols === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3';
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={`grid ${grid} gap-2`}>
      {options.map(o => {
        const on = o.value === value;
        const Icon = o.icon;
        return (
          <motion.button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            whileTap={{ scale: 0.97 }}
            transition={springSnappy}
            onClick={() => onChange(o.value)}
            className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-start transition-all ${
              on
                ? 'border-saas-primary-via bg-saas-primary-via/10 text-saas-text-main shadow-sm'
                : 'border-saas-border bg-saas-bg text-saas-text-muted hover:border-saas-primary-via/50'
            }`}
          >
            {Icon && (
              <span className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${on ? 'bg-saas-primary-via text-white' : 'bg-saas-surface border border-saas-border'}`}>
                <Icon size={16} />
              </span>
            )}
            <span className="min-w-0">
              <span className="block text-[13px] font-black leading-tight">{o.label}</span>
              {o.hint && <span className="block text-[11px] text-saas-text-muted leading-tight mt-0.5">{o.hint}</span>}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}
