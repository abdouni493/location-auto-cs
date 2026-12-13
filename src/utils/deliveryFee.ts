/**
 * Règle des frais de livraison / restitution de l'agence.
 *
 * RÈGLE CLIENT (décembre 2026) :
 *  - Livraison à Alger             → 100 % des frais reviennent à l'agence ;
 *  - Livraison inter-wilayas       → 100 % des frais reviennent à l'agence ;
 *  - Location de MOINS de 10 jours → les frais sont facturés au CLIENT ;
 *  - Location de 10 jours ou PLUS  → les frais sont pris en charge par le
 *    PROPRIÉTAIRE du véhicule (ils ne sont pas facturés au client, ils sont
 *    déduits de son reversement).
 *
 * Quel que soit le lieu de livraison ou la durée, les frais de livraison ET de
 * restitution sont conservés INTÉGRALEMENT par l'agence : ils n'entrent donc
 * jamais dans la base de commission d'un véhicule en conciergerie (cf.
 * `utils/consignmentMath`).
 *
 * Seul le PAYEUR dépend de la durée ; le bénéficiaire est toujours l'agence.
 */
export const DELIVERY_OWNER_THRESHOLD_DAYS = 10;

/** Montant par défaut des frais de livraison automatiques (DA). */
export const DELIVERY_DEFAULT_FEE_DZD = 300;

/**
 * Option « Livraison à Alger (aéroport) » (DA).
 *
 * Elle est proposée pour TOUTE durée de location ; seul le payeur change :
 *  - moins de 10 jours      → facturée au client (s'ajoute au total) ;
 *  - 10 jours ou plus       → à la charge du propriétaire du véhicule (non
 *    facturée au client, déduite de son reversement).
 * Dans les deux cas, le montant reste acquis à l'agence.
 */
export const AIRPORT_DELIVERY_FEE_DZD = 3000;

export type DeliveryFeePayer = 'client' | 'owner';

/** Normalise un seuil de jours (valeur positive), en retombant sur le défaut. */
export const resolveDeliveryThreshold = (thresholdDays?: number): number => {
  const n = Number(thresholdDays);
  return Number.isFinite(n) && n > 0 ? n : DELIVERY_OWNER_THRESHOLD_DAYS;
};

export const getDeliveryFeePayer = (
  totalDays: number,
  thresholdDays: number = DELIVERY_OWNER_THRESHOLD_DAYS,
): DeliveryFeePayer =>
  totalDays >= resolveDeliveryThreshold(thresholdDays) ? 'owner' : 'client';

/**
 * Les frais de livraison ne sont ajoutés au total facturé au client que
 * lorsqu'ils sont à sa charge (durée < seuil). Au-delà, ils sont déduits du
 * reversement au propriétaire et n'apparaissent pas sur sa facture.
 */
export const getClientDeliveryFee = (
  deliveryFee: number,
  totalDays: number,
  thresholdDays: number = DELIVERY_OWNER_THRESHOLD_DAYS,
): number =>
  deliveryFee > 0 && getDeliveryFeePayer(totalDays, thresholdDays) === 'client' ? deliveryFee : 0;

/** Frais à la charge du propriétaire (durée >= seuil) — déduits de son reversement. */
export const getOwnerDeliveryFee = (
  deliveryFee: number,
  totalDays: number,
  thresholdDays: number = DELIVERY_OWNER_THRESHOLD_DAYS,
): number =>
  deliveryFee > 0 && getDeliveryFeePayer(totalDays, thresholdDays) === 'owner' ? deliveryFee : 0;

/** Décomposition des frais de livraison / restitution d'une location. */
export interface DeliveryFeeSplit {
  /** Option « livraison Alger / aéroport » portée par `reservations.delivery_fee`. */
  vehicleFee: number;
  /** Frais d'agence aller + retour (lignes de services, catégorie `livraison`). */
  agencyFees: number;
  /** Total des frais de livraison + restitution — 100 % acquis à l'agence. */
  total: number;
  /** Qui règle ces frais : le client (< seuil) ou le propriétaire (>= seuil). */
  payer: DeliveryFeePayer;
  /** Part facturée au client (ajoutée à son total). */
  clientPaid: number;
  /** Part prise en charge par le propriétaire (déduite de son reversement). */
  ownerPaid: number;
}

/** Décompose un couple (frais véhicule, frais d'agence) selon la durée. */
export const splitDeliveryFees = (
  vehicleFee: number,
  agencyFees: number,
  totalDays: number,
  thresholdDays: number = DELIVERY_OWNER_THRESHOLD_DAYS,
): DeliveryFeeSplit => {
  const v = Math.max(0, Number(vehicleFee) || 0);
  const a = Math.max(0, Number(agencyFees) || 0);
  const total = v + a;
  const payer = getDeliveryFeePayer(totalDays, thresholdDays);
  return {
    vehicleFee: v,
    agencyFees: a,
    total,
    payer,
    clientPaid: payer === 'client' ? total : 0,
    ownerPaid: payer === 'owner' ? total : 0,
  };
};
