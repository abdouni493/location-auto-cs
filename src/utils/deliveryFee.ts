/**
 * FRAIS DE LIVRAISON — règle unique « qui paie ? ».
 *
 * Une réservation porte un montant de livraison (`reservations.delivery_fee`,
 * 3 000 DA par défaut, modifiable) et un LIEU de livraison (pris de l'agence de
 * départ, ou saisi à la main). Le payeur dépend du lieu ET de la durée :
 *
 *  - Cas A : aéroport principal (Alger / Houari Boumediene) et 10 jours ou plus
 *            → le PROPRIÉTAIRE paie. Les frais ne sont PAS ajoutés au total du
 *            client ; ils sont retirés de la part du propriétaire et conservés
 *            par l'agence.
 *  - Cas B : aéroport principal et moins de 10 jours → le CLIENT paie (ajouté
 *            au total).
 *  - Cas C : tout autre aéroport ou toute agence, quelle que soit la durée
 *            → le CLIENT paie (ajouté au total).
 *
 * Dans tous les cas le montant revient à l'agence : il n'entre jamais dans la
 * base de la commission en pourcentage.
 *
 * `getFeePayer(place, days)` est le SEUL endroit où cette règle est écrite :
 * formulaire, facture, contrat, page des gains et rapport PDF l'appellent tous.
 *
 * Stockage (aucune colonne ajoutée) : le lieu retenu est figé sur la réservation
 * sous la forme d'une ligne `reservation_services` à 0 DA, catégorie
 * `delivery_place` (cf. `deliveryPlaceToService` / `extractDeliveryPlace`). La
 * colonne `delivery_fee_payer` remplie par un ancien trigger (règle « durée
 * seule ») est ignorée par l'application.
 */

/** Durée (jours) à partir de laquelle le propriétaire paie, pour l'aéroport principal. */
export const DELIVERY_OWNER_THRESHOLD_DAYS = 10;

/** Montant par défaut des frais de livraison (DA). */
export const DELIVERY_DEFAULT_FEE_DZD = 3000;

/** @deprecated alias conservé pour les anciens imports. */
export const AIRPORT_DELIVERY_FEE_DZD = DELIVERY_DEFAULT_FEE_DZD;

export type DeliveryFeePayer = 'client' | 'owner';

/** Nature d'un lieu de livraison. */
export type PlaceKind = 'main_airport' | 'other_airport' | 'agency';

export const PLACE_KINDS: PlaceKind[] = ['main_airport', 'other_airport', 'agency'];

/** Lieu de livraison figé sur une réservation. */
export interface DeliveryPlace {
  /** Libellé lisible (nom de l'agence ou saisie libre). */
  label: string;
  /** Nature forcée à la main ; absente ⇒ déduite du libellé. */
  kind?: PlaceKind;
  /** Origine du libellé : agence de départ ou saisie manuelle. */
  source?: 'agency' | 'manual';
}

/* ── Reconnaissance du lieu ─────────────────────────────────────────────── */

/** Minuscules, sans accents ni ponctuation superflue (l'arabe est conservé). */
export const normalizePlaceText = (value: string | null | undefined): string =>
  String(value || '')
    .normalize('NFD')
    // Accents latins et marques arabes (hamza décomposée, voyelles brèves).
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
    .toLowerCase()
    .replace(/[’'`´\-_/.,;:()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Mots qui désignent un aéroport. */
const AIRPORT_WORDS = ['aéroport', 'airport', 'aérogare', 'aero port', 'مطار'];

/** Expressions qui désignent l'aéroport principal (Alger). */
const MAIN_AIRPORT_PHRASES = [
  'houari boumediene', 'houari boumedienne', 'boumediene', 'boumedienne', 'dar el beida',
  'هواري بومدين', 'بومدين', 'الجزائر', 'دار البيضاء',
];

/** Mots entiers désignant Alger (« algerie » ne doit PAS correspondre) + code IATA ALG. */
const MAIN_AIRPORT_TOKENS = ['alger', 'algiers', 'alg'];

// Les listes passent par la même normalisation que le texte comparé.
const hasWord = (text: string, words: string[]) => words.some(w => text.includes(normalizePlaceText(w)));
const hasToken = (text: string, tokens: string[]) => text.split(' ').some(t => tokens.includes(t));

/**
 * Classe un lieu d'après son nom / adresse :
 *  - « main_airport »  : un aéroport situé à Alger (ou nommé Houari Boumediene) ;
 *  - « other_airport » : tout autre aéroport ;
 *  - « agency »        : le reste (agences, y compris en ville à Alger).
 */
export const classifyPlace = (...texts: (string | null | undefined)[]): PlaceKind => {
  const text = normalizePlaceText(texts.filter(Boolean).join(' '));
  if (!text) return 'agency';
  // Un mot « aéroport » est exigé : « Houari Boumediene » est aussi un nom de rue
  // très courant, une agence en ville ne doit pas passer pour l'aéroport.
  if (!hasWord(text, AIRPORT_WORDS)) return 'agency';
  return hasWord(text, MAIN_AIRPORT_PHRASES) || hasToken(text, MAIN_AIRPORT_TOKENS)
    ? 'main_airport'
    : 'other_airport';
};

/** Nature effective d'un lieu : forçage manuel, sinon déduction du libellé. */
export const resolvePlaceKind = (place: DeliveryPlace | string | null | undefined): PlaceKind => {
  if (!place) return 'agency';
  if (typeof place === 'string') return classifyPlace(place);
  return place.kind && PLACE_KINDS.includes(place.kind) ? place.kind : classifyPlace(place.label);
};

export const placeKindLabel = (kind: PlaceKind, lang: 'fr' | 'ar' | string = 'fr'): string => {
  const fr = { main_airport: 'Aéroport d’Alger', other_airport: 'Autre aéroport', agency: 'Agence' };
  const ar = { main_airport: 'مطار الجزائر', other_airport: 'مطار آخر', agency: 'وكالة' };
  return (lang === 'ar' ? ar : fr)[kind];
};

/* ── LA règle ───────────────────────────────────────────────────────────── */

/**
 * Qui paie la livraison ?
 * Seul l'aéroport principal, pour une location d'au moins
 * `DELIVERY_OWNER_THRESHOLD_DAYS` jours, est à la charge du propriétaire.
 */
export const getFeePayer = (
  place: DeliveryPlace | string | null | undefined,
  days: number,
): DeliveryFeePayer =>
  resolvePlaceKind(place) === 'main_airport' && (Number(days) || 0) >= DELIVERY_OWNER_THRESHOLD_DAYS
    ? 'owner'
    : 'client';

/** Décomposition des frais de livraison d'une location. */
export interface DeliveryFeeSplit {
  /** Montant de livraison de la réservation (`reservations.delivery_fee`). */
  vehicleFee: number;
  /** Frais d'agence aller + retour (lignes de services, catégorie `livraison`). */
  agencyFees: number;
  /** Total des frais de livraison — 100 % acquis à l'agence. */
  total: number;
  payer: DeliveryFeePayer;
  /** Part facturée au client (comprise dans son total). */
  clientPaid: number;
  /** Part retirée de la part du propriétaire (non facturée au client). */
  ownerPaid: number;
}

/** Applique le payeur à un couple (frais de la réservation, frais d'agence). */
export const splitDeliveryFees = (
  vehicleFee: number,
  agencyFees: number,
  payer: DeliveryFeePayer,
): DeliveryFeeSplit => {
  const v = Math.max(0, Number(vehicleFee) || 0);
  const a = Math.max(0, Number(agencyFees) || 0);
  const total = v + a;
  return {
    vehicleFee: v,
    agencyFees: a,
    total,
    payer,
    clientPaid: payer === 'client' ? total : 0,
    ownerPaid: payer === 'owner' ? total : 0,
  };
};

/* ── Stockage du lieu sur la réservation ────────────────────────────────── */

/** Catégorie de la ligne `reservation_services` qui fige le lieu (prix 0). */
export const DELIVERY_PLACE_CATEGORY = 'delivery_place';

export const isDeliveryPlaceService = (s: any): boolean =>
  !!s && s.category === DELIVERY_PLACE_CATEGORY;

/** Ligne `reservation_services` qui enregistre le lieu (0 DA : n'affecte aucun total). */
export const deliveryPlaceToService = (place: DeliveryPlace | null | undefined) => {
  if (!place || !String(place.label || '').trim()) return null;
  return {
    category: DELIVERY_PLACE_CATEGORY,
    service_name: String(place.label).trim(),
    // `kind` forcé (ou vide) | origine
    description: `${place.kind || ''}|${place.source || 'agency'}`,
    price: 0,
  };
};

/** Relit le lieu figé depuis les services d'une réservation. */
export const extractDeliveryPlace = (services: any[] | null | undefined): DeliveryPlace | undefined => {
  const row = (services || []).find(isDeliveryPlaceService);
  if (!row) return undefined;
  const [kindRaw, sourceRaw] = String(row.description || '').split('|');
  const kind = PLACE_KINDS.includes(kindRaw as PlaceKind) ? (kindRaw as PlaceKind) : undefined;
  return {
    label: row.service_name || row.name || '',
    kind,
    source: sourceRaw === 'manual' ? 'manual' : 'agency',
  };
};

/** Sépare la ligne « lieu » des vrais services (à appliquer dès le chargement). */
export const splitPlaceFromServices = <S>(services: S[] | null | undefined): { services: S[]; place?: DeliveryPlace } => ({
  services: (services || []).filter(s => !isDeliveryPlaceService(s)),
  place: extractDeliveryPlace(services as any[]),
});

/**
 * Lieu de livraison d'une réservation : le lieu figé, sinon (anciennes
 * réservations) le nom de l'agence de départ.
 */
export const reservationDeliveryPlace = (r: any): DeliveryPlace => {
  if (r?.deliveryPlace?.label || r?.deliveryPlace?.kind) return r.deliveryPlace;
  const label = r?.step1?.departureAgencyName
    || r?.step1?.departureLocation
    || r?.departureAgencyName
    || '';
  return { label, source: 'agency' };
};
