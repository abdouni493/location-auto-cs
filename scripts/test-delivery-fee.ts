/**
 * Vérification des règles de livraison (aucune dépendance de test) :
 *   npm run test:delivery
 */
import assert from 'node:assert/strict';
import {
  classifyPlace, getFeePayer, deliveryPlaceToService, extractDeliveryPlace, splitPlaceFromServices,
  DELIVERY_DEFAULT_FEE_DZD, DELIVERY_OWNER_THRESHOLD_DAYS,
} from '../src/utils/deliveryFee';
import { ownerShareBreakdown, clientBillingSplit, computeConsignmentSummary } from '../src/utils/consignmentMath';
import { computeConsignmentSplit } from '../src/utils/gainsMath';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

const ALGER_AIRPORT = 'Aéroport Houari Boumediene — Alger';
// Barème : l'agence prend 40 %, le propriétaire garde 60 %.
const owner = { commissionType: 'percentage' as const, commissionValue: 40 };

const reservation = (o: { totalPrice: number; deliveryFee: number; totalDays: number; place?: string; agency?: string; commissionAmount?: number }) => ({
  id: 'r', status: 'confirmed', totalPrice: o.totalPrice, deliveryFee: o.deliveryFee, totalDays: o.totalDays,
  additionalServices: [], payments: [], commissionAmount: o.commissionAmount,
  deliveryPlace: o.place ? { label: o.place, source: 'manual' as const } : undefined,
  step1: { departureAgencyName: o.agency || '' },
}) as any;

console.log('Constantes');
test('seuil 10 jours, frais par défaut 3 000 DA', () => {
  assert.equal(DELIVERY_OWNER_THRESHOLD_DAYS, 10);
  assert.equal(DELIVERY_DEFAULT_FEE_DZD, 3000);
});

console.log('Reconnaissance du lieu');
test('aéroport principal (accents, casse, arabe, IATA)', () => {
  for (const p of ["Aéroport d'Alger", 'AEROPORT HOUARI BOUMEDIENE', 'aerogare alger', 'Algiers Airport', 'مطار الجزائر', 'Airport ALG', ALGER_AIRPORT]) {
    assert.equal(classifyPlace(p), 'main_airport', p);
  }
});
test('autres aéroports', () => {
  for (const p of ["Aéroport d'Oran Ahmed Ben Bella", 'Aéroport de Constantine, Algérie', 'Airport Annaba', 'مطار وهران']) {
    assert.equal(classifyPlace(p), 'other_airport', p);
  }
});
test('agences (y compris à Alger, rue Houari Boumediene)', () => {
  for (const p of ['Agence Alger Centre', 'Rue Houari Boumediene, Oran', 'Agence Bab Ezzouar', '']) {
    assert.equal(classifyPlace(p), 'agency', p);
  }
});

console.log('Payeur — getFeePayer(lieu, jours)');
test('cas A : aéroport d’Alger, ≥ 10 j → propriétaire', () => {
  assert.equal(getFeePayer(ALGER_AIRPORT, 10), 'owner');
  assert.equal(getFeePayer(ALGER_AIRPORT, 14), 'owner');
});
test('cas B : aéroport d’Alger, < 10 j → client', () => {
  assert.equal(getFeePayer(ALGER_AIRPORT, 9), 'client');
});
test('cas C : autre aéroport ou agence, toute durée → client', () => {
  assert.equal(getFeePayer('Aéroport d’Oran', 30), 'client');
  assert.equal(getFeePayer('Agence Alger Centre', 30), 'client');
});
test('forçage manuel de la nature du lieu', () => {
  assert.equal(getFeePayer({ label: 'Terminal 1', kind: 'main_airport' }, 12), 'owner');
  assert.equal(getFeePayer({ label: ALGER_AIRPORT, kind: 'agency' }, 12), 'client');
});

console.log('Calculs propriétaire / client');
test('exemple : 14 j, 20 000 DA, livraison 4 000, propriétaire 60 % → net 8 000', () => {
  const r = reservation({ totalPrice: 20000, deliveryFee: 4000, totalDays: 14, place: ALGER_AIRPORT });
  const b = ownerShareBreakdown(r, owner);
  assert.equal(b.payer, 'owner');
  assert.equal(b.total, 20000);              // 1. le client paie 20 000
  assert.equal(b.commission, 8000);          // 2.
  assert.equal(b.clientDelivery, 0);         // 3.
  assert.equal(b.ownerShareBeforeDelivery, 12000); // 4.
  assert.equal(b.ownerDelivery, 4000);       // 5.
  assert.equal(b.ownerNet, 8000);            // 6.
  assert.equal(b.agencyPart, 12000);         // commission + 4 000
  const bill = clientBillingSplit(r);
  assert.deepEqual([bill.rental, bill.delivery, bill.offered, bill.total], [20000, 0, 4000, 20000]);
});
test('cas B : 7 j à l’aéroport d’Alger → livraison ajoutée, hors base de commission', () => {
  const r = reservation({ totalPrice: 24000, deliveryFee: 4000, totalDays: 7, place: ALGER_AIRPORT });
  const b = ownerShareBreakdown(r, owner);
  assert.equal(b.payer, 'client');
  assert.equal(b.commission, 8000);          // 40 % de 20 000, pas de 24 000
  assert.equal(b.clientDelivery, 4000);
  assert.equal(b.ownerShareBeforeDelivery, 12000);
  assert.equal(b.ownerDelivery, 0);
  assert.equal(b.ownerNet, 12000);
  const bill = clientBillingSplit(r);
  assert.deepEqual([bill.rental, bill.delivery, bill.offered, bill.total], [20000, 4000, 0, 24000]);
});
test('cas C : agence, 14 j → client paie', () => {
  const r = reservation({ totalPrice: 24000, deliveryFee: 4000, totalDays: 14, agency: 'Agence Alger Centre' });
  const b = ownerShareBreakdown(r, owner);
  assert.equal(b.payer, 'client');
  assert.equal(b.ownerNet, 12000);
});
test('net propriétaire négatif possible', () => {
  const r = reservation({ totalPrice: 5000, deliveryFee: 4000, totalDays: 10, place: ALGER_AIRPORT });
  assert.equal(ownerShareBreakdown(r, owner).ownerNet, 3000 - 4000);
});
test('ancien snapshot (total × taux, livraison comprise) recalculé hors livraison', () => {
  const r = reservation({ totalPrice: 24000, deliveryFee: 4000, totalDays: 7, place: ALGER_AIRPORT, commissionAmount: 9600 });
  assert.equal(ownerShareBreakdown(r, owner).commission, 8000);
});
test('totaux de période : avant livraison, − livraison, net', () => {
  const rs = [
    reservation({ totalPrice: 20000, deliveryFee: 4000, totalDays: 14, place: ALGER_AIRPORT }),
    reservation({ totalPrice: 24000, deliveryFee: 4000, totalDays: 7, place: ALGER_AIRPORT }),
  ];
  const split = computeConsignmentSplit({ consignment: computeConsignmentSummary(rs, owner), expenses: 1000 })!;
  assert.equal(split.ownerGross, 12000 + 12000);
  assert.equal(split.ownerDelivery, 4000);
  assert.equal(split.ownerAfterDelivery, 20000);
  assert.equal(split.ownerNet, 19000);
  assert.equal(split.agencyPart + split.ownerNet + split.expenses, split.gross);
});

console.log('Lieu figé sur la réservation');
test('aller-retour par reservation_services, retiré des services', () => {
  const row = deliveryPlaceToService({ label: ALGER_AIRPORT, kind: 'main_airport', source: 'agency' })!;
  assert.equal(row.price, 0);
  const services = [{ category: 'service', service_name: 'GPS', price: 500 }, row];
  const { services: rest, place } = splitPlaceFromServices(services);
  assert.equal(rest.length, 1);
  assert.deepEqual(place, { label: ALGER_AIRPORT, kind: 'main_airport', source: 'agency' });
  assert.deepEqual(extractDeliveryPlace(services), place);
});
test('le lieu figé prime sur le nom actuel de l’agence', () => {
  const r = reservation({ totalPrice: 20000, deliveryFee: 4000, totalDays: 14, place: ALGER_AIRPORT, agency: 'Agence renommée' });
  assert.equal(ownerShareBreakdown(r, owner).payer, 'owner');
});

console.log(`\n${passed} vérifications réussies.`);
