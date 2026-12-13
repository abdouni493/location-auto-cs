import React, { useState } from 'react';
import { Car, Language } from '../types';
import {
  Eye, CarFront, Fuel, Settings2, Users, DoorOpen, Gauge, Palette, CalendarDays, Hash,
  Wallet, Euro, Handshake, FileText,
} from 'lucide-react';
import { Modal, Button, Badge, BadgeTone } from './ui';
import { carUnitPrices, formatMoney, DEFAULT_EUR_RATE } from '../utils/currency';

interface CarDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  car: Car;
  lang: Language;
}

const STATUS: Record<string, { tone: BadgeTone; fr: string; ar: string }> = {
  disponible: { tone: 'success', fr: 'Disponible', ar: 'متاح' },
  reserve: { tone: 'warning', fr: 'Réservé', ar: 'محجوز' },
  louer: { tone: 'danger', fr: 'En location', ar: 'في الإيجار' },
  maintenance: { tone: 'neutral', fr: 'En maintenance', ar: 'في الصيانة' },
};

/** Fiche lecture seule d'un véhicule : visuels, caractéristiques et tarifs. */
export const CarDetailsModal: React.FC<CarDetailsModalProps> = ({ isOpen, onClose, car, lang }) => {
  const T = (fr: string, ar: string) => (lang === 'ar' ? ar : fr);
  const images = (car.images || []).filter(Boolean);
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const cover = images[active] || images[0];
  const status = STATUS[car.status || 'disponible'] || STATUS.disponible;
  const eur = carUnitPrices(car, 'EUR', DEFAULT_EUR_RATE);
  const da = (n?: number) => (n ? `${n.toLocaleString('fr-FR')} DA` : '—');

  const specs = [
    { icon: Fuel, label: T('Énergie', 'الطاقة'), v: car.energy },
    { icon: Settings2, label: T('Boîte', 'ناقل الحركة'), v: car.transmission },
    { icon: Users, label: T('Places', 'المقاعد'), v: car.seats },
    { icon: DoorOpen, label: T('Portes', 'الأبواب'), v: car.doors },
    { icon: Gauge, label: T('Kilométrage', 'الكيلومترات'), v: `${(car.mileage || 0).toLocaleString('fr-FR')} km` },
    { icon: Palette, label: T('Couleur', 'اللون'), v: car.color },
  ];

  const prices = [
    { label: T('Jour', 'يوم'), dzd: car.priceDay, eur: eur.day },
    { label: T('Semaine', 'أسبوع'), dzd: car.priceWeek, eur: eur.week },
    { label: T('Mois', 'شهر'), dzd: car.priceMonth, eur: eur.month },
    { label: T('Caution', 'الكفالة'), dzd: car.deposit, eur: eur.deposit },
  ];

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="xl"
      icon={Eye}
      title={`${car.brand} ${car.model}`}
      subtitle={T('Fiche du véhicule', 'بطاقة المركبة')}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {T('Fermer', 'إغلاق')}
        </Button>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-5">
        {/* ── Visuels ── */}
        <div className="space-y-3">
          <div className="relative aspect-video overflow-hidden rounded-2xl border border-saas-border bg-saas-bg">
            {cover && !failed[cover] ? (
              <img
                src={cover}
                alt={`${car.brand} ${car.model}`}
                onError={() => setFailed(f => ({ ...f, [cover]: true }))}
                className="h-full w-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-saas-text-muted">
                <CarFront size={52} strokeWidth={1.25} />
                <span className="text-[11px] font-bold uppercase tracking-[0.2em]">{T('Aucune photo', 'لا توجد صورة')}</span>
              </div>
            )}
            <div className="absolute top-3 start-3 flex gap-1.5">
              <Badge tone={status.tone}>{T(status.fr, status.ar)}</Badge>
              {car.ownershipType === 'consignment' && (
                <Badge tone="warning" icon={Handshake}>{T('Conciergerie', 'بالوكالة')}</Badge>
              )}
            </div>
          </div>
          {images.length > 1 && (
            <div className="grid grid-cols-4 gap-2">
              {images.map((img, i) => (
                <button
                  key={img + i}
                  type="button"
                  onClick={() => setActive(i)}
                  className={`aspect-video overflow-hidden rounded-xl border transition-colors ${
                    i === active ? 'border-saas-primary-via' : 'border-saas-border hover:border-saas-text-muted'
                  }`}
                >
                  <img src={img} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                </button>
              ))}
            </div>
          )}

          <div className="ds-well grid grid-cols-2 gap-3 p-4">
            <div>
              <p className="ds-label flex items-center gap-1.5"><Hash size={11} /> {T('Immatriculation', 'رقم التسجيل')}</p>
              <p className="mt-1 font-display text-base font-bold text-saas-text-main ds-num" dir="ltr">{car.registration || '—'}</p>
            </div>
            <div>
              <p className="ds-label flex items-center gap-1.5"><CalendarDays size={11} /> {T('Année', 'السنة')}</p>
              <p className="mt-1 font-display text-base font-bold text-saas-text-main ds-num">{car.year || '—'}</p>
            </div>
            <div className="col-span-2">
              <p className="ds-label">{T('N° de châssis (VIN)', 'رقم الهيكل (VIN)')}</p>
              <p className="mt-1 font-mono text-sm font-semibold tracking-wider text-saas-text-main break-all" dir="ltr">{car.vin || '—'}</p>
            </div>
          </div>
        </div>

        {/* ── Fiche ── */}
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {specs.map((s, i) => (
              <div key={i} className="ds-well px-3 py-2.5">
                <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-saas-text-muted">
                  <s.icon size={12} className="text-saas-primary-via" /> {s.label}
                </p>
                <p className="mt-1 truncate text-[13px] font-semibold text-saas-text-main">{s.v || '—'}</p>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <p className="ds-label flex items-center gap-1.5"><Wallet size={12} /> {T('Tarifs', 'الأسعار')}</p>
            <div className="overflow-hidden rounded-2xl border border-saas-border">
              {prices.map((p, i) => (
                <div
                  key={i}
                  className={`flex items-center justify-between gap-3 px-4 py-3 ${i > 0 ? 'border-t border-saas-border' : ''} ${
                    i === 3 ? 'bg-saas-bg' : ''
                  }`}
                >
                  <span className="text-[13px] text-saas-text-muted">{p.label}</span>
                  <span className="text-end">
                    <span className="block font-display text-[15px] font-bold text-saas-text-main ds-num">{da(p.dzd)}</span>
                    {p.eur ? (
                      <span className="flex items-center justify-end gap-1 text-[11px] text-saas-text-muted ds-num">
                        <Euro size={10} /> {formatMoney(p.eur, 'EUR')}
                      </span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {car.description && (
            <div className="space-y-2">
              <p className="ds-label flex items-center gap-1.5"><FileText size={12} /> {T('Description publique', 'الوصف العام')}</p>
              <p className="ds-well p-4 text-[13px] leading-relaxed text-saas-text-main whitespace-pre-line">{car.description}</p>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
