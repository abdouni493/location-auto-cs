import { ReservationDetails, CarOwnerInfo, CommissionType } from '../types';
import { reservationDeliveryTotal } from './agencyDelivery';
import { splitDeliveryFees, DeliveryFeeSplit, getFeePayer, reservationDeliveryPlace, DeliveryFeePayer, DeliveryPlace } from './deliveryFee';

/** Coerce une valeur brute de la DB vers un `CommissionType` connu. */
export const normalizeCommissionType = (raw: any): CommissionType =>
  raw === 'amount' ? 'amount' : raw === 'per_day' ? 'per_day' : 'percentage';

/**
 * CONCIERGERIE — calculs partagés (admin uniquement).
 *
 * Pour chaque location :
 *   1. Total facturé
 *   2. − Commission de l'agence (en pourcentage : calculée HORS livraison
 *        payée par le client)
 *   3. − Livraison payée par le client (100 % agence)
 *   4. = Part du propriétaire avant livraison
 *   5. − Livraison payée par le propriétaire (cas A : aéroport d'Alger, ≥ 10 j)
 *   6. = Net propriétaire (peut être négatif)
 *
 * Le payeur vient TOUJOURS de `getFeePayer(lieu, jours)` (utils/deliveryFee).
 */

/**
 * Frais de livraison d'une location, et qui les règle.
 *
 * Deux sources s'additionnent :
 *  - `reservation.deliveryFee` : la livraison de la réservation ;
 *  - les lignes de services de catégorie `livraison` : frais d'agence aller / retour.
 * Les deux suivent le payeur du lieu de livraison de la réservation.
 */
export const reservationDeliveryFees = (reservation: ReservationDetails): DeliveryFeeSplit =>
  splitDeliveryFees(
    Number(reservation.deliveryFee) || 0,
    reservationDeliveryTotal(reservation.additionalServices),
    getFeePayer(reservationDeliveryPlace(reservation), Number(reservation.totalDays) || 0),
  );

/**
 * Base de commission d'une location = total facturé − frais de livraison payés
 * par le client. Les frais revenant intégralement à l'agence, les inclure
 * reviendrait à en reverser une part au propriétaire.
 */
export const commissionBase = (reservation: ReservationDetails): number =>
  Math.max(0, (Number(reservation.totalPrice) || 0) - reservationDeliveryFees(reservation).clientPaid);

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
    // L'ancien trigger DB figeait « total × taux », livraison client comprise.
    // Reconnu à ce montant exact, il est recalculé hors livraison.
    const clientPaid = reservationDeliveryFees(reservation).clientPaid;
    const total = Number(reservation.totalPrice) || 0;
    if (
      owner.commissionType === 'percentage' && clientPaid > 0
      && Math.abs(Number(reservation.commissionAmount) - (total * owner.commissionValue) / 100) < 1
    ) {
      return estimateCommission(reservation, owner);
    }
    return Number(reservation.commissionAmount);
  }
  return estimateCommission(reservation, owner);
};

/** Les 6 étapes du calcul propriétaire pour UNE location. */
export interface OwnerShareBreakdown {
  /** 1. Total facturé au client. */
  total: number;
  /** 2. Commission de l'agence. */
  commission: number;
  /** 3. Livraison payée par le client (comprise dans le total, 100 % agence). */
  clientDelivery: number;
  /** 4. Part du propriétaire avant livraison = 1 − 2 − 3. */
  ownerShareBeforeDelivery: number;
  /** 5. Livraison payée par le propriétaire (non facturée au client). */
  ownerDelivery: number;
  /** 6. Net propriétaire = 4 − 5 (peut être négatif). */
  ownerNet: number;
  /** Ce que l'agence garde = commission + toute la livraison. */
  agencyPart: number;
  /** Base de la commission (total − livraison client). */
  commissionable: number;
  payer: DeliveryFeePayer;
  place: DeliveryPlace;
  /** Montant de livraison de la location, quel que soit le payeur. */
  deliveryTotal: number;
}

export const ownerShareBreakdown = (
  reservation: ReservationDetails,
  owner: Pick<CarOwnerInfo, 'commissionType' | 'commissionValue'>,
): OwnerShareBreakdown => {
  const total = Number(reservation.totalPrice) || 0;
  const fees = reservationDeliveryFees(reservation);
  const commission = reservationCommission(reservation, owner);
  const ownerShareBeforeDelivery = total - commission - fees.clientPaid;
  return {
    total,
    commission,
    clientDelivery: fees.clientPaid,
    ownerShareBeforeDelivery,
    ownerDelivery: fees.ownerPaid,
    ownerNet: ownerShareBeforeDelivery - fees.ownerPaid,
    agencyPart: commission + fees.clientPaid + fees.ownerPaid,
    commissionable: Math.max(0, total - fees.clientPaid),
    payer: fees.payer,
    place: reservationDeliveryPlace(reservation),
    deliveryTotal: fees.total,
  };
};

/** Frais de livraison à la charge du propriétaire (cas A : aéroport d'Alger, ≥ 10 j). */
export const ownerDeliveryFee = (reservation: ReservationDetails): number =>
  reservationDeliveryFees(reservation).ownerPaid;

/** Frais de livraison facturés au client (cas B et C) — acquis à l'agence. */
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

/**
 * Ventilation CLIENT d'une réservation (facture, contrat) :
 *   location hors livraison + livraison facturée = total à payer.
 * Quand le propriétaire paie (cas A), la livraison est « offerte » au client :
 * `offered` > 0 et elle n'entre pas dans le total.
 */
export interface ClientBillingSplit {
  /** Location (et options) hors livraison. */
  rental: number;
  /** Livraison facturée au client (0 si offerte). */
  delivery: number;
  /** Livraison offerte au client (payée par le propriétaire). */
  offered: number;
  /** Total à payer par le client (= `totalPrice`). */
  total: number;
  payer: DeliveryFeePayer;
  place: DeliveryPlace;
}

export const clientBillingSplit = (reservation: ReservationDetails): ClientBillingSplit => {
  const fees = reservationDeliveryFees(reservation);
  const total = Number(reservation.totalPrice) || 0;
  return {
    rental: Math.max(0, total - fees.clientPaid),
    delivery: fees.clientPaid,
    offered: fees.ownerPaid,
    total,
    payer: fees.payer,
    place: reservationDeliveryPlace(reservation),
  };
};
