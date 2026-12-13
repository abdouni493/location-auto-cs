import { ReservationDetails, CarOwnerInfo, CommissionType } from '../types';
import { reservationDeliveryTotal } from './agencyDelivery';
import { splitDeliveryFees, DeliveryFeeSplit } from './deliveryFee';

/** Coerce une valeur brute de la DB vers un `CommissionType` connu. */
export const normalizeCommissionType = (raw: any): CommissionType =>
  raw === 'amount' ? 'amount' : raw === 'per_day' ? 'per_day' : 'percentage';

/**
 * CONCIERGERIE — calculs partagés (admin uniquement).
 *
 * Miroir exact des règles côté base :
 *  - trigger `snapshot_reservation_commission` : à la clôture d'une location,
 *    commission = total_price × valeur/100 (percentage) ou montant fixe (amount),
 *    figée dans `reservations.commission_amount` ;
 *  - RÈGLE AGENCE : les frais de livraison / restitution (Alger comme
 *    inter-wilayas) reviennent à 100 % à l'agence. Ils sont donc RETIRÉS de la
 *    base de commission : le propriétaire ne touche aucune part des frais, que
 *    ce soit le client (< 10 jours) ou lui-même (>= 10 jours) qui les règle.
 *  - vue `consignment_earnings` :
 *      gross_revenue      = Σ total_price               (status = completed)
 *      agency_commission  = Σ commission_amount         (status = completed)
 *      owner_delivery_fees= Σ delivery_fee              (completed & payer = owner)
 *      owner_payout       = gross − commission − frais de livraison
 */

/**
 * Frais de livraison / restitution d'une location, et qui les règle.
 *
 * Deux sources s'additionnent :
 *  - `reservation.deliveryFee` : option « livraison Alger / aéroport » ;
 *  - les lignes de services de catégorie `livraison` : frais d'agence
 *    aller / retour (inter-wilayas).
 *
 * Le payeur découle de la durée (< 10 j : client ; >= 10 j : propriétaire),
 * mais le montant est TOUJOURS acquis à l'agence.
 */
export const reservationDeliveryFees = (
  reservation: ReservationDetails,
  thresholdDays?: number,
): DeliveryFeeSplit =>
  splitDeliveryFees(
    Number(reservation.deliveryFee) || 0,
    reservationDeliveryTotal(reservation.additionalServices),
    Number(reservation.totalDays) || 0,
    thresholdDays,
  );

/**
 * Base de commission d'une location = total facturé − frais de livraison payés
 * par le client. Les frais revenant intégralement à l'agence, les inclure
 * reviendrait à en reverser une part au propriétaire.
 */
export const commissionBase = (
  reservation: ReservationDetails,
  thresholdDays?: number,
): number =>
  Math.max(
    0,
    (Number(reservation.totalPrice) || 0) - reservationDeliveryFees(reservation, thresholdDays).clientPaid,
  );

/** Commission théorique d'une location selon le barème actuel du propriétaire. */
export const estimateCommission = (
  reservation: ReservationDetails,
  owner: Pick<CarOwnerInfo, 'commissionType' | 'commissionValue'>
): number => {
  const value = owner.commissionValue || 0;
  if (owner.commissionType === 'percentage') {
    // Base hors frais de livraison : ceux-ci reviennent à 100 % à l'agence.
    const total = commissionBase(reservation);
    return Math.round((total * value) / 100 * 100) / 100;
  }
  if (owner.commissionType === 'per_day') {
    // Commission par jour : montant fixe × nombre de jours loués (min. 1 jour).
    const days = Math.max(1, Number(reservation.totalDays) || 0);
    return Math.round(value * days * 100) / 100;
  }
  // 'amount' : commission fixe par location.
  return value;
};

/**
 * Commission d'une location.
 *
 *  - Barème « par jour » (`per_day`) : TOUJOURS recalculée au barème courant
 *    (montant/jour × jours loués). La commission par jour est déterministe
 *    (les jours ne changent plus après clôture) ; un snapshot figé à un ancien
 *    barème ferait diverger la commission de la règle « 1 000 DA par jour loué »
 *    attendue par le propriétaire. On ignore donc le snapshot pour ce barème.
 *  - Barèmes `percentage` / `amount` : snapshot figé en priorité (source de
 *    vérité, identique à la DB), sinon estimation avec le barème actuel.
 */
export const reservationCommission = (
  reservation: ReservationDetails,
  owner: Pick<CarOwnerInfo, 'commissionType' | 'commissionValue'>
): number => {
  if (owner.commissionType === 'per_day') {
    return estimateCommission(reservation, owner);
  }
  if (reservation.commissionAmount != null && reservation.commissionAmount > 0) {
    return Number(reservation.commissionAmount);
  }
  return estimateCommission(reservation, owner);
};

/** Frais de livraison à la charge du propriétaire (locations >= 10 jours). */
export const ownerDeliveryFee = (reservation: ReservationDetails): number =>
  reservationDeliveryFees(reservation).ownerPaid;

/** Frais de livraison facturés au client (locations < 10 jours) — acquis à l'agence. */
export const clientDeliveryFee = (reservation: ReservationDetails): number =>
  reservationDeliveryFees(reservation).clientPaid;

export interface ConsignmentSummary {
  /** Locations terminées (celles qui génèrent les montants figés). */
  completedCount: number;
  /** CA des locations terminées — même définition que `gross_revenue` en DB. */
  grossCompleted: number;
  /** Commission de l'agence sur les locations terminées. */
  commissionEarned: number;
  /** Frais de livraison pris en charge par le propriétaire (terminées). */
  ownerDeliveryFees: number;
  /** Frais de livraison facturés au client (terminées) — acquis à l'agence. */
  clientDeliveryFees: number;
  /** TOUS les frais de livraison / restitution (terminées) — 100 % agence. */
  deliveryFeesCompleted: number;
  /** À reverser au propriétaire = gross − commission − livraison propriétaire. */
  ownerPayout: number;
  /** Locations en cours / confirmées / en attente (non annulées, non terminées). */
  pendingCount: number;
  /** Commission estimée sur ces locations à venir (barème actuel). */
  commissionPending: number;
  /** Gain total agence sur les locations TERMINÉES = commission + livraison propriétaire. */
  agencyGain: number;

  // ── Totaux SUR TOUTE LA PÉRIODE (terminées + en cours) ────────────────────
  // Ce que l'agence doit toucher pour ce véhicule sur la période sélectionnée,
  // sans attendre la clôture des locations. C'est la lecture attendue par la
  // page « Gains par véhicule ».
  /** CA de toutes les locations non annulées de la période. */
  grossAll: number;
  /** Commission de l'agence sur toutes les locations non annulées (figée + estimée). */
  commissionTotal: number;
  /** Frais de livraison propriétaire sur toutes les locations non annulées. */
  ownerDeliveryFeesAll: number;
  /** Frais de livraison facturés au client sur toutes les locations non annulées. */
  clientDeliveryFeesAll: number;
  /** TOUS les frais de livraison / restitution de la période — 100 % agence. */
  deliveryFeesAll: number;
  /** Gain total agence sur la période = commission + livraison propriétaire. */
  agencyGainTotal: number;
  /** À reverser au propriétaire sur la période = grossAll − commission − livraison. */
  ownerPayoutTotal: number;
}

/** Agrège les gains conciergerie d'UN véhicule sur un jeu de réservations. */
export const computeConsignmentSummary = (
  reservations: ReservationDetails[],
  owner: Pick<CarOwnerInfo, 'commissionType' | 'commissionValue'>
): ConsignmentSummary => {
  const completed = reservations.filter(r => r.status === 'completed');
  const pending = reservations.filter(r => !['completed', 'cancelled'].includes(r.status));

  const grossCompleted = completed.reduce((s, r) => s + (Number(r.totalPrice) || 0), 0);
  const commissionEarned = completed.reduce((s, r) => s + reservationCommission(r, owner), 0);
  const ownerDeliveryFees = completed.reduce((s, r) => s + ownerDeliveryFee(r), 0);
  const clientDeliveryFees = completed.reduce((s, r) => s + clientDeliveryFee(r), 0);
  const commissionPending = pending.reduce((s, r) => s + estimateCommission(r, owner), 0);

  // Totaux « période » : mêmes formules, mais sur TOUTES les locations non
  // annulées (terminées + en cours), sans attendre la clôture.
  const grossPending = pending.reduce((s, r) => s + (Number(r.totalPrice) || 0), 0);
  const ownerDeliveryPending = pending.reduce((s, r) => s + ownerDeliveryFee(r), 0);
  const clientDeliveryPending = pending.reduce((s, r) => s + clientDeliveryFee(r), 0);
  const grossAll = grossCompleted + grossPending;
  const commissionTotal = commissionEarned + commissionPending;
  const ownerDeliveryFeesAll = ownerDeliveryFees + ownerDeliveryPending;
  const clientDeliveryFeesAll = clientDeliveryFees + clientDeliveryPending;

  return {
    completedCount: completed.length,
    grossCompleted,
    commissionEarned,
    ownerDeliveryFees,
    clientDeliveryFees,
    deliveryFeesCompleted: ownerDeliveryFees + clientDeliveryFees,
    // Les frais facturés au client ne sont jamais la propriété du propriétaire :
    // ils sortent de son reversement comme ceux qu'il prend à sa charge.
    ownerPayout: grossCompleted - commissionEarned - ownerDeliveryFees - clientDeliveryFees,
    pendingCount: pending.length,
    commissionPending,
    agencyGain: commissionEarned + ownerDeliveryFees + clientDeliveryFees,
    grossAll,
    commissionTotal,
    ownerDeliveryFeesAll,
    clientDeliveryFeesAll,
    deliveryFeesAll: ownerDeliveryFeesAll + clientDeliveryFeesAll,
    agencyGainTotal: commissionTotal + ownerDeliveryFeesAll + clientDeliveryFeesAll,
    ownerPayoutTotal: grossAll - commissionTotal - ownerDeliveryFeesAll - clientDeliveryFeesAll,
  };
};
