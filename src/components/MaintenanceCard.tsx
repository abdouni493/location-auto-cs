import React from 'react';
import { motion } from 'motion/react';
import { Car, Language } from '../types';
import { MaintenanceStatus, getStatusColor } from '../services/maintenanceService';
import {
  Pencil, Droplets, Link2, ShieldCheck, ClipboardCheck, Gauge, Settings2, Fuel,
  CircleCheck, AlertTriangle, OctagonAlert, CircleDashed, Plus,
} from 'lucide-react';
import { CarPicture } from './ui/CarPicture';
import { springSoft } from './ui';

interface MaintenanceCardProps {
  maintenance: MaintenanceStatus;
  lang: Language;
  onEditCar?: (car: Car) => void;
  onVidangeClick: (car: Car, expenseId?: string) => void;
  onChaineClick: (car: Car, expenseId?: string) => void;
  onAssuranceClick: (car: Car, expenseId?: string) => void;
  onControleClick: (car: Car, expenseId?: string) => void;
}

/** État d'un élément : 'none' = jamais renseigné (ce n'est PAS « à jour »). */
type Health = 'none' | 'success' | 'warning' | 'critical';

const HEALTH_TONE: Record<Health, string> = {
  none: 'tone-neutral',
  success: 'tone-success',
  warning: 'tone-warning',
  critical: 'tone-danger',
};

const HEALTH_RANK: Record<Health, number> = { none: 0, success: 1, warning: 2, critical: 3 };

const fmtDate = (d: string | null | undefined, lang: Language) => {
  if (!d) return null;
  const dt = new Date(d.length <= 10 ? `${d}T12:00:00` : d);
  return isNaN(dt.getTime())
    ? d
    : dt.toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'ar-DZ', { day: '2-digit', month: 'short', year: 'numeric' });
};

const n = (v: number) => Math.abs(Math.round(v)).toLocaleString('fr-FR');

export const MaintenanceCard: React.FC<MaintenanceCardProps> = ({
  maintenance,
  lang,
  onEditCar,
  onVidangeClick,
  onChaineClick,
  onAssuranceClick,
  onControleClick,
}) => {
  const { car, vidange, chaine, assurance, controleTechnique } = maintenance;
  const fr = lang === 'fr';

  const health = (type: 'vidange' | 'chaine' | 'assurance' | 'controle', v: number | null): Health =>
    v === null || v === undefined ? 'none' : getStatusColor(type, v);

  /** Kilométrique : « 12 400 km » restants, ou « dépassé de 300 km ». */
  const kmValue = (v: number | null) =>
    v === null ? (fr ? 'Non renseigné' : 'غير مسجل')
      : v <= 0 ? (fr ? `Dépassé de ${n(v)} km` : `متجاوز بـ ${n(v)} كم`)
      : `${n(v)} ${fr ? 'km' : 'كم'}`;

  /** Échéance : « 42 j » restants, ou « expiré depuis 3 j ». */
  const dayValue = (v: number | null) =>
    v === null ? (fr ? 'Non renseigné' : 'غير مسجل')
      : v < 0 ? (fr ? `Expiré · ${n(v)} j` : `منتهي · ${n(v)} ي`)
      : v === 0 ? (fr ? "Expire aujourd'hui" : 'ينتهي اليوم')
      : `${n(v)} ${fr ? 'j restants' : 'يوم متبقي'}`;

  const items = [
    {
      key: 'vidange',
      icon: Droplets,
      label: fr ? 'Vidange' : 'تغيير الزيت',
      health: health('vidange', vidange.kmRemaining),
      value: kmValue(vidange.kmRemaining),
      // nextMileage est un INTERVALLE : la cible = relevé du dernier entretien + intervalle.
      sub: vidange.nextMileage != null && vidange.lastMileage != null
        ? `${fr ? 'Prochaine à' : 'القادم عند'} ${(vidange.lastMileage + vidange.nextMileage).toLocaleString('fr-FR')} km`
        : null,
      onClick: () => onVidangeClick(car, vidange.expense?.id),
    },
    {
      key: 'chaine',
      icon: Link2,
      label: fr ? 'Chaîne' : 'السلسلة',
      health: health('chaine', chaine.kmRemaining),
      value: kmValue(chaine.kmRemaining),
      // nextMileage est un INTERVALLE : la cible = relevé du dernier entretien + intervalle.
      sub: chaine.nextMileage != null && chaine.lastMileage != null
        ? `${fr ? 'Prochaine à' : 'القادم عند'} ${(chaine.lastMileage + chaine.nextMileage).toLocaleString('fr-FR')} km`
        : null,
      onClick: () => onChaineClick(car, chaine.expense?.id),
    },
    {
      key: 'assurance',
      icon: ShieldCheck,
      label: fr ? 'Assurance' : 'التأمين',
      health: health('assurance', assurance.daysRemaining),
      value: dayValue(assurance.daysRemaining),
      sub: assurance.expirationDate ? `${fr ? 'Échéance' : 'الانتهاء'} ${fmtDate(assurance.expirationDate, lang)}` : null,
      onClick: () => onAssuranceClick(car, assurance.expense?.id),
    },
    {
      key: 'controle',
      icon: ClipboardCheck,
      label: fr ? 'Contrôle' : 'الفحص الفني',
      health: health('controle', controleTechnique.daysRemaining),
      value: dayValue(controleTechnique.daysRemaining),
      sub: controleTechnique.expirationDate ? `${fr ? 'Échéance' : 'الانتهاء'} ${fmtDate(controleTechnique.expirationDate, lang)}` : null,
      onClick: () => onControleClick(car, controleTechnique.expense?.id),
    },
  ];

  // État global = le pire des quatre ; « à configurer » si rien n'est renseigné.
  const worst = items.reduce<Health>((w, i) => (HEALTH_RANK[i.health] > HEALTH_RANK[w] ? i.health : w), 'none');
  const allEmpty = items.every(i => i.health === 'none');
  const overall = allEmpty
    ? { tone: 'tone-neutral', icon: CircleDashed, label: fr ? 'À configurer' : 'غير مهيأ' }
    : worst === 'critical'
    ? { tone: 'tone-danger', icon: OctagonAlert, label: fr ? 'Urgent' : 'عاجل' }
    : worst === 'warning'
    ? { tone: 'tone-warning', icon: AlertTriangle, label: fr ? 'À surveiller' : 'للمراقبة' }
    : { tone: 'tone-success', icon: CircleCheck, label: fr ? 'À jour' : 'محدّث' };
  const OverallIcon = overall.icon;

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={springSoft}
      className={`group res-card overflow-hidden ${overall.tone}`}
    >
      {/* ── Photo + état global ── */}
      <div className="relative h-36 overflow-hidden">
        <CarPicture
          src={car.images?.[0]}
          alt={`${car.brand} ${car.model}`}
          className="w-full h-full transition-transform duration-700 group-hover:scale-105"
          iconSize={40}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-black/10" />
        <span className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: 'var(--ds-tone)' }} />

        <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2">
          <span className="res-chip res-chip-tone">
            <OverallIcon size={12} /> {overall.label}
          </span>
          <div className="flex items-center gap-1.5">
            {car.year ? <span className="res-chip">{car.year}</span> : null}
            {onEditCar && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.08 }}
                whileTap={{ scale: 0.92 }}
                onClick={() => onEditCar(car)}
                title={fr ? 'Modifier le véhicule' : 'تعديل المركبة'}
                aria-label={fr ? 'Modifier le véhicule' : 'تعديل المركبة'}
                className="res-chip !p-1.5 hover:!bg-white/25 transition-colors"
              >
                <Pencil size={13} />
              </motion.button>
            )}
          </div>
        </div>

        <div className="absolute bottom-3 inset-x-3 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-black text-white text-base leading-tight truncate drop-shadow-md">
              {car.brand} {car.model}
            </h3>
            <span dir="ltr" className="inline-block mt-1 px-2 py-0.5 rounded-md bg-white/95 text-slate-900 text-[11px] font-black tracking-[0.12em] shadow-sm">
              {car.registration}
            </span>
          </div>
        </div>
      </div>

      <div className="p-4 flex-1 flex flex-col gap-3.5">
        {/* ── Kilométrage ── */}
        <div className="res-well flex items-center gap-3 px-3.5 py-2.5">
          <span className="w-9 h-9 rounded-xl flex items-center justify-center bg-saas-primary-via/10 text-saas-primary-via flex-shrink-0">
            <Gauge size={18} />
          </span>
          <div className="min-w-0">
            <p className="ds-eyebrow">{fr ? 'Kilométrage actuel' : 'العداد الحالي'}</p>
            <p className="text-lg font-black text-saas-text-main leading-tight whitespace-nowrap">
              {(Number(car.mileage) || 0).toLocaleString('fr-FR')} <span className="text-xs text-saas-text-muted">km</span>
            </p>
          </div>
        </div>

        {/* ── Les quatre échéances ── */}
        <div className="grid grid-cols-2 gap-2.5">
          {items.map(item => {
            const Icon = item.icon;
            const empty = item.health === 'none';
            return (
              <motion.button
                key={item.key}
                type="button"
                onClick={item.onClick}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.97 }}
                transition={springSoft}
                className={`mt-tile ${HEALTH_TONE[item.health]}`}
              >
                <span className="flex items-center justify-between gap-2 w-full">
                  <span className="mt-tile-icon"><Icon size={15} /></span>
                  {empty
                    ? <Plus size={14} className="text-saas-text-muted" />
                    : <span className="mt-tile-dot" />}
                </span>
                <span className="mt-tile-label">{item.label}</span>
                <span className="mt-tile-value">{item.value}</span>
                <span className="mt-tile-sub">
                  {item.sub ?? (empty ? (fr ? 'Cliquer pour ajouter' : 'اضغط للإضافة') : ' ')}
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* ── Caractéristiques ── */}
      <div className="px-4 py-3 border-t border-saas-border flex items-center justify-between gap-3 text-[11px] font-bold text-saas-text-muted uppercase tracking-wider">
        <span className="inline-flex items-center gap-1.5 min-w-0 truncate"><Settings2 size={14} /> {car.transmission || '—'}</span>
        <span className="inline-flex items-center gap-1.5 min-w-0 truncate"><Fuel size={14} /> {car.energy || '—'}</span>
      </div>
    </motion.article>
  );
};
