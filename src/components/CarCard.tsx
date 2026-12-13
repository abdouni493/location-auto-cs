import React, { useState } from 'react';
import { Car, Language } from '../types';
import { motion } from 'motion/react';
import {
  Eye,
  EyeOff,
  Pencil,
  History,
  Receipt,
  FileBarChart,
  Trash2,
  Wrench,
  CheckCircle2,
  Fuel,
  Settings2,
  Users,
  Palette,
  Gauge,
  CarFront,
  Handshake,
  Lock,
  Phone,
  User,
  CalendarRange,
  Coins,
} from 'lucide-react';
import { carUnitPrices, formatMoney, DEFAULT_EUR_RATE } from '../utils/currency';
import { Badge, BadgeTone, Button, ActionIcon, ActionBar } from './ui';

interface CarCardProps {
  car: Car;
  lang: Language;
  // Actions admin — optionnelles : chaque bouton n'apparaît que si son callback est fourni,
  // ce qui permet de réutiliser la même carte dans l'interface Offres.
  onDelete?: (id: string) => void;
  onEdit?: (car: Car) => void;
  onViewDetails?: (car: Car) => void;
  onHistory?: (car: Car) => void;
  onExpenses?: (car: Car) => void;
  onReports?: (car: Car) => void;
  onStatusChange?: (carId: string, newStatus: string) => void;
  /** Toggle masquer/afficher la voiture sur le site public (interface Offres). */
  onToggleVisibility?: (car: Car) => void;
  /** Raccourci « Modifier commission » — véhicules en conciergerie uniquement. */
  onEditCommission?: (car: Car) => void;
  /** Réservation en cours pour ce véhicule (si louer/reserve) */
  activeReservationInfo?: { clientName: string; departureDate: string; returnDate: string } | null;
}

// 4 statuts : disponible · reserve · louer · maintenance
const STATUS: Record<string, { tone: BadgeTone; fr: string; ar: string; pulse?: boolean }> = {
  disponible: { tone: 'success', fr: 'Disponible', ar: 'متاح' },
  reserve: { tone: 'warning', fr: 'Réservé', ar: 'محجوز' },
  louer: { tone: 'danger', fr: 'En location', ar: 'في الإيجار', pulse: true },
  maintenance: { tone: 'neutral', fr: 'En maintenance', ar: 'في الصيانة' },
};

const shortDate = (d: string) => {
  const date = new Date(d);
  return isNaN(date.getTime()) ? '—' : date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
};

export const CarCard: React.FC<CarCardProps> = ({
  car,
  lang,
  onDelete,
  onEdit,
  onViewDetails,
  onHistory,
  onExpenses,
  onReports,
  onStatusChange,
  onToggleVisibility,
  onEditCommission,
  activeReservationInfo,
}) => {
  const T = (fr: string, ar: string) => (lang === 'ar' ? ar : fr);
  const [imgFailed, setImgFailed] = useState(false);

  const status = STATUS[car.status || 'disponible'] || STATUS.disponible;
  const isMaintenance = car.status === 'maintenance';
  const isHidden = car.isHiddenFromSite === true;
  const isConsignment = car.ownershipType === 'consignment';
  const owner = car.ownerInfo;
  const cover = car.images?.find(Boolean);
  const showImage = !!cover && !imgFailed;

  const eur = formatMoney(carUnitPrices(car, 'EUR', DEFAULT_EUR_RATE).day, 'EUR');
  const specs = [
    { icon: Fuel, v: car.energy },
    { icon: Settings2, v: car.transmission },
    { icon: Users, v: `${car.seats || 0} ${T('places', 'مقاعد')}` },
    { icon: Palette, v: car.color || '—' },
  ];

  const hasSecondary = !!(onHistory || onExpenses || onReports || onStatusChange || onDelete);

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 14, scale: 0.98 }}
      animate={{ opacity: isHidden ? 0.7 : 1, y: 0, scale: 1 }}
      transition={{ duration: 0.3 }}
      className="ds-card group overflow-hidden h-full"
    >
      {/* ── Visuel ── */}
      <div className="relative aspect-[16/10] overflow-hidden bg-saas-bg">
        {showImage ? (
          <img
            src={cover}
            alt={`${car.brand} ${car.model}`}
            loading="lazy"
            onError={() => setImgFailed(true)}
            className={`h-full w-full object-cover transition-transform duration-700 group-hover:scale-105 ${isHidden ? 'grayscale' : ''}`}
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[radial-gradient(circle_at_30%_20%,color-mix(in_srgb,var(--color-saas-primary-via)_18%,transparent),transparent_60%)]">
            <CarFront size={44} strokeWidth={1.25} className="text-saas-text-muted/60" />
            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-saas-text-muted/70">
              {T('Aucune photo', 'لا توجد صورة')}
            </span>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/60 to-transparent" />

        <div className="absolute top-2.5 start-2.5 flex flex-wrap items-center gap-1.5">
          <Badge tone={status.tone} pulse={status.pulse} className="backdrop-blur-md">
            {T(status.fr, status.ar)}
          </Badge>
          {isHidden && (
            <Badge tone="neutral" icon={EyeOff} className="backdrop-blur-md">
              {T('Masqué', 'مخفي')}
            </Badge>
          )}
        </div>
        <span className="absolute top-2.5 end-2.5 rounded-lg bg-black/55 px-2 py-1 text-[10px] font-bold text-white backdrop-blur-md ds-num">
          {car.year}
        </span>
        {isConsignment && (
          <span className="absolute bottom-2.5 start-2.5 inline-flex items-center gap-1.5 rounded-lg bg-black/55 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-300 backdrop-blur-md">
            <Handshake size={12} /> {T('Conciergerie', 'بالوكالة')}
          </span>
        )}
        <span className="absolute bottom-2.5 end-2.5 inline-flex items-center gap-1 text-[10px] font-semibold text-white/85 ds-num">
          <Gauge size={12} /> {(car.mileage || 0).toLocaleString('fr-FR')} km
        </span>
      </div>

      {/* ── Fiche ── */}
      <div className="flex flex-1 flex-col gap-4 p-4">
        <div className="min-w-0">
          <h3 className="truncate font-display text-[17px] font-bold leading-tight text-saas-text-main">
            {car.brand} <span className="text-saas-primary-via">{car.model}</span>
          </h3>
          <p className="mt-0.5 truncate text-[11px] font-semibold tracking-wider text-saas-text-muted ds-num" dir="ltr">
            {car.registration || T('Sans immatriculation', 'بدون ترقيم')}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
          {specs.map((s, i) => (
            <span key={i} className="flex min-w-0 items-center gap-1.5 text-[12px] text-saas-text-muted">
              <s.icon size={13} className="shrink-0 text-saas-primary-via" />
              <span className="truncate">{s.v}</span>
            </span>
          ))}
        </div>

        {/* Réservation en cours (louer / reserve) */}
        {activeReservationInfo && (car.status === 'louer' || car.status === 'reserve') && (
          <div className="ds-well flex items-center gap-2.5 px-3 py-2">
            <CalendarRange size={15} className="shrink-0 text-saas-primary-via" />
            <div className="min-w-0 text-[11px] leading-tight">
              <p className="truncate font-bold text-saas-text-main">{activeReservationInfo.clientName}</p>
              <p className="text-saas-text-muted ds-num">
                {shortDate(activeReservationInfo.departureDate)} → {shortDate(activeReservationInfo.returnDate)}
              </p>
            </div>
          </div>
        )}

        {/* Bloc conciergerie — données PRIVÉES, jamais rendues sur le site public */}
        {isConsignment && (
          <div className="ds-well space-y-2 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">
                <Lock size={11} /> {T('Propriétaire', 'المالك')}
              </span>
              {owner?.internalRef && (
                <span className="rounded-md bg-saas-surface px-1.5 py-0.5 text-[10px] font-bold text-saas-text-main ds-num" dir="ltr">
                  {owner.internalRef}
                </span>
              )}
            </div>
            {owner ? (
              <div className="space-y-1 text-[12px]">
                <p className="flex items-center gap-1.5 truncate font-semibold text-saas-text-main">
                  <User size={12} className="shrink-0 text-saas-text-muted" /> {owner.ownerName || '—'}
                </p>
                {owner.ownerPhone && (
                  <p className="flex items-center gap-1.5 text-saas-text-muted" dir="ltr">
                    <Phone size={12} className="shrink-0" /> {owner.ownerPhone}
                  </p>
                )}
                <p className="flex items-center gap-1.5 text-saas-text-muted">
                  <Coins size={12} className="shrink-0" />
                  <span className="font-semibold text-saas-text-main ds-num">
                    {(owner.commissionValue || 0).toLocaleString('fr-FR')}{' '}
                    {owner.commissionType === 'percentage' ? '%' : owner.commissionType === 'per_day' ? T('DA / jour', 'دج / يوم') : 'DA'}
                  </span>
                  {T('de commission', 'عمولة')}
                </p>
              </div>
            ) : (
              <p className="text-[11px] text-saas-text-muted">{T('Propriétaire non renseigné', 'المالك غير محدد')}</p>
            )}
            {onEditCommission && (
              <Button size="xs" variant="outline" icon={Coins} block onClick={() => onEditCommission(car)}>
                {T('Modifier la commission', 'تعديل العمولة')}
              </Button>
            )}
          </div>
        )}

        {/* Tarifs */}
        <div className="mt-auto flex items-end justify-between gap-3 border-t border-saas-border pt-3">
          <div className="min-w-0">
            <p className="font-display text-xl font-bold leading-none text-saas-text-main ds-num">
              {(car.priceDay || 0).toLocaleString('fr-FR')}
              <span className="ms-1 text-[11px] font-semibold text-saas-text-muted">{T('DA / jour', 'دج / يوم')}</span>
            </p>
            <p
              className="mt-1 text-[11px] font-semibold text-saas-text-muted ds-num"
              title={car.priceDayEur === undefined
                ? T(`Converti au taux de ${DEFAULT_EUR_RATE} DA/€`, `محوّل بسعر ${DEFAULT_EUR_RATE} دج/€`)
                : T('Tarif en euros défini pour ce véhicule', 'سعر باليورو محدد لهذه المركبة')}
            >
              {car.priceDayEur === undefined && '≈ '}{eur} {T('/ jour', '/ يوم')}
            </p>
          </div>
          {car.deposit ? (
            <div className="text-end">
              <p className="text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">{T('Caution', 'الكفالة')}</p>
              <p className="text-[12px] font-semibold text-saas-text-main ds-num">{car.deposit.toLocaleString('fr-FR')} DA</p>
            </div>
          ) : null}
        </div>

        {/* Toggle visibilité site (interface Offres) */}
        {onToggleVisibility && (
          <Button
            size="sm"
            variant={isHidden ? 'success' : 'secondary'}
            icon={isHidden ? Eye : EyeOff}
            block
            onClick={() => onToggleVisibility(car)}
          >
            {isHidden ? T('Afficher sur le site', 'إظهار على الموقع') : T('Masquer du site', 'إخفاء من الموقع')}
          </Button>
        )}

        {(onViewDetails || onEdit) && (
          <div className="flex gap-2">
            {onViewDetails && (
              <Button size="sm" variant="secondary" icon={Eye} className="flex-1" onClick={() => onViewDetails(car)}>
                {T('Détails', 'التفاصيل')}
              </Button>
            )}
            {onEdit && (
              <Button size="sm" variant="outline" icon={Pencil} className="flex-1" onClick={() => onEdit(car)}>
                {T('Modifier', 'تعديل')}
              </Button>
            )}
          </div>
        )}

        {hasSecondary && (
          <ActionBar className="justify-between">
            <div className="flex items-center gap-1.5">
              {onHistory && <ActionIcon icon={History} tone="view" label={T('Historique', 'السجل')} onClick={() => onHistory(car)} />}
              {onExpenses && <ActionIcon icon={Receipt} tone="money" label={T('Dépenses', 'المصاريف')} onClick={() => onExpenses(car)} />}
              {onReports && <ActionIcon icon={FileBarChart} tone="print" label={T('Rapport', 'التقرير')} onClick={() => onReports(car)} />}
              {onStatusChange && (
                <ActionIcon
                  icon={isMaintenance ? CheckCircle2 : Wrench}
                  tone={isMaintenance ? 'invoice' : 'edit'}
                  label={isMaintenance ? T('Fin de maintenance', 'إنهاء الصيانة') : T('Mettre en maintenance', 'وضع في الصيانة')}
                  onClick={() => onStatusChange(car.id, isMaintenance ? 'disponible' : 'maintenance')}
                />
              )}
            </div>
            {onDelete && <ActionIcon icon={Trash2} tone="delete" label={T('Supprimer', 'حذف')} onClick={() => onDelete(car.id)} />}
          </ActionBar>
        )}
      </div>
    </motion.article>
  );
};
