import { supabase } from '../supabase';
import { ReservationDetails, VehicleInspection, Payment, ProtectionAssurance } from '../types';
import { eurOrUndefined } from '../utils/currency';
import { inspectionCategory } from '../utils/inspectionCategory';
import { splitPlaceFromServices, extractDeliveryPlace, getFeePayer, reservationDeliveryPlace } from '../utils/deliveryFee';
import { reservationDeliveryTotal } from '../utils/agencyDelivery';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Une réservation dont le véhicule ou le client a été supprimé arrive avec une
 * relation `null` (FK `on delete set null`). Les écrans (détails, planificateur,
 * alertes, impressions) lisent `reservation.car.images`, `reservation.client
 * .firstName`… sans garde : un `null` faisait planter toute la page. On renvoie
 * donc un objet de remplacement, clairement libellé, plutôt que `null`.
 * L'id vide garantit qu'il ne correspond à aucun véhicule / client réel.
 */
const deletedCarPlaceholder = (): any => ({
  id: '',
  brand: 'Véhicule supprimé',
  model: '',
  registration: '—',
  year: undefined,
  color: '',
  energy: '',
  transmission: '',
  seats: undefined,
  doors: undefined,
  priceDay: 0,
  priceWeek: 0,
  priceMonth: 0,
  deposit: 0,
  priceDayEur: undefined,
  priceWeekEur: undefined,
  priceMonthEur: undefined,
  depositEur: undefined,
  images: [] as string[],
  mileage: 0,
  vin: '',
  isDeleted: true,
});

const deletedClientPlaceholder = (clientId?: string | null): any => ({
  id: clientId || '',
  firstName: 'Client',
  lastName: 'supprimé',
  phone: '',
  email: '',
  profilePhoto: '',
  dateOfBirth: '',
  placeOfBirth: '',
  wilaya: '',
  completeAddress: '',
  idCardNumber: '',
  licenseNumber: '',
  licenseExpirationDate: '',
  licenseDeliveryDate: '',
  licenseDeliveryPlace: '',
  documentType: '',
  documentNumber: '',
  documentDeliveryDate: '',
  documentExpirationDate: '',
  documentDeliveryAddress: '',
  createdAt: '',
  isDeleted: true,
});

/**
 * Emplacements photo et agence d'une inspection enregistrée. `exteriorPhotos`
 * reste la liste d'affichage ; ces champs permettent au formulaire de
 * modification de réécrire l'inspection sans décaler ni perdre de photo.
 */
const inspectionPhotoSlots = (row: any) => ({
  exteriorFrontPhoto: row?.exterior_front_photo || null,
  exteriorRearPhoto: row?.exterior_rear_photo || null,
  otherPhotos: ((row?.other_photos || []) as string[]).filter(Boolean),
  agencyId: row?.agency_id || undefined,
});

// Mappe un forfait d'assurance de protection embarqué (avec ses items + statut).
function mapProtectionAssurance(pa: any): ProtectionAssurance | undefined {
  if (!pa) return undefined;
  return {
    id: pa.id,
    name: pa.name,
    pricePerDay: Math.round(Number(pa.price_per_day) || 0),
    isActive: pa.is_active,
    createdAt: pa.created_at,
    items: (pa.protection_assurance_item_links || [])
      .map((link: any) => ({
        linkId: link.id,
        itemId: link.item?.id || null,
        name: link.item?.item_name || '',
        status: !!link.status,
        displayOrder: link.item?.display_order ?? 0,
      }))
      .sort((x: any, y: any) => (x.displayOrder ?? 0) - (y.displayOrder ?? 0)),
  };
}

// =========================================
// RESERVATIONS SERVICE
// =========================================
export class ReservationsService {
  static async safeReservationUpdate(id: string, updateData: Record<string, any>) {
    const isCommissionError = (err: any) =>
      !!err && String(err.message || '').includes('commission_type');

    const first = await supabase.from('reservations').update(updateData).eq('id', id);
    if (!isCommissionError(first.error)) return first;

    // 1) Snapshot neutre : type NULL + montant renseigné.
    console.warn('⚠️ commission_type check failed, retrying with neutral snapshot');
    const snapshot = await this.buildCommissionSnapshot(id);
    const retryData = {
      ...updateData,
      commission_type: null,
      commission_value: snapshot.commission_value ?? updateData.commission_value ?? null,
      // 0 ⇒ l'interface ré-estime la commission avec le barème actuel.
      commission_amount: snapshot.commission_amount ?? updateData.commission_amount ?? 0,
    };
    const second = await supabase.from('reservations').update(retryData).eq('id', id);
    if (!isCommissionError(second.error)) return second;

    // 2) Le trigger de la base recopie le barème du propriétaire (ex. 'per_day')
    //    même quand le montant est fourni. On présente TEMPORAIREMENT au trigger
    //    un barème accepté ('amount', montant = valeur × jours, soit le même
    //    total), puis on restaure exactement le barème du propriétaire.
    console.warn('⚠️ commission_type still rejected, using temporary owner scale');
    const { data: res } = await supabase
      .from('reservations')
      .select('car_id, total_days')
      .eq('id', id)
      .single();
    if (!res?.car_id) return second;

    const { data: owner } = await supabase
      .from('car_owners')
      .select('id, commission_type, commission_value')
      .eq('car_id', res.car_id)
      .limit(1)
      .maybeSingle();
    if (!owner || owner.commission_type === 'amount' || owner.commission_type === 'percentage') {
      return second;
    }

    const value = Number(owner.commission_value) || 0;
    const amount =
      owner.commission_type === 'per_day'
        ? Math.round(value * Math.max(1, Number(res.total_days) || 0) * 100) / 100
        : value;

    const { error: tmpError } = await supabase
      .from('car_owners')
      .update({ commission_type: 'amount', commission_value: amount })
      .eq('id', owner.id);
    if (tmpError) {
      console.error('❌ Temporary owner scale failed:', tmpError);
      return second;
    }

    try {
      const { commission_type, commission_value, commission_amount, ...base } = retryData as any;
      return await supabase
        .from('reservations')
        .update({ ...base, commission_amount: null })
        .eq('id', id);
    } finally {
      const { error: restoreError } = await supabase
        .from('car_owners')
        .update({ commission_type: owner.commission_type, commission_value: owner.commission_value })
        .eq('id', owner.id);
      if (restoreError) console.error('❌ Failed to restore owner commission scale:', restoreError);
    }
  }

  /**
   * Fige la commission conciergerie AVANT le passage en `completed`.
   *
   * Le trigger DB `snapshot_reservation_commission` recopie
   * `car_owners.commission_type` dans `reservations.commission_type`, dont la
   * contrainte CHECK n'accepte que 'amount' | 'percentage'. Avec le barème
   * 'per_day', la clôture échouait (reservations_commission_type_check).
   * On calcule donc le snapshot ici : `commission_amount` étant renseigné, le
   * trigger ne fait plus rien. Le barème 'per_day' est enregistré comme un
   * montant égal à valeur × jours, ce qui donne le même total.
   * `commission_type` est laissé à NULL : NULL satisfait toujours la contrainte
   * CHECK, quelles que soient les valeurs qu'elle autorise.
   */
  static async buildCommissionSnapshot(reservationId: string): Promise<Record<string, any>> {
    try {
      const { data: res, error } = await supabase
        .from('reservations')
        .select('car_id, total_price, total_days, commission_amount, delivery_fee, departure_agency:agencies!reservations_departure_agency_fkey(name), reservation_services(*)')
        .eq('id', reservationId)
        .single();
      if (error || !res || res.commission_amount != null || !res.car_id) return {};

      const { data: car } = await supabase
        .from('cars')
        .select('ownership_type')
        .eq('id', res.car_id)
        .maybeSingle();
      if (!car || car.ownership_type !== 'consignment') return {};

      const { data: owner } = await supabase
        .from('car_owners')
        .select('commission_type, commission_value')
        .eq('car_id', res.car_id)
        .limit(1)
        .maybeSingle();
      if (!owner) return {};

      const value = Number(owner.commission_value) || 0;
      const round2 = (n: number) => Math.round(n * 100) / 100;
      if (owner.commission_type === 'percentage') {
        // Base hors livraison payée par le client : ces frais reviennent à
        // 100 % à l'agence (même règle que utils/consignmentMath).
        const r: any = res;
        const services = r.reservation_services || [];
        const place = reservationDeliveryPlace({
          deliveryPlace: extractDeliveryPlace(services),
          departureAgencyName: Array.isArray(r.departure_agency) ? r.departure_agency[0]?.name : r.departure_agency?.name,
        });
        const clientDelivery = getFeePayer(place, Number(r.total_days) || 0) === 'client'
          ? (Number(r.delivery_fee) || 0) + reservationDeliveryTotal(services)
          : 0;
        const base = Math.max(0, (Number(r.total_price) || 0) - clientDelivery);
        return {
          commission_type: null,
          commission_value: value,
          commission_amount: round2(base * value / 100),
        };
      }
      if (owner.commission_type === 'per_day') {
        const amount = round2(value * Math.max(1, Number(res.total_days) || 0));
        return { commission_type: null, commission_value: amount, commission_amount: amount };
      }
      return { commission_type: null, commission_value: value, commission_amount: round2(value) };
    } catch (err) {
      console.warn('⚠️ Commission snapshot failed (non-blocking):', err);
      return {};
    }
  }

  // ========== RESERVATIONS ==========
  
  static async createReservation(data: {
    clientId: string;
    carId: string;
    departureDate: string;
    departureTime: string;
    departureAgencyId: string;
    returnDate: string;
    returnTime: string;
    returnAgencyId: string;
    pricePerDay: number;
    priceWeek?: number;
    priceMonth?: number;
    totalDays: number;
    totalPrice: number;
    deposit: number;
    discountAmount?: number;
    discountType?: 'percentage' | 'fixed';
    advancePayment?: number;
    remainingPayment: number;
    notes?: string;
    status?: string;
    /** Le total inclut la TVA (le montant se déduit du total, il n'est pas stocké). */
    tvaApplied?: boolean;
    cautionAmountDzd?: number;
    cautionCurrency?: 'DZD' | 'EUR';
    euroRate?: number;
    /** Devise dans laquelle le client règle la location. Les colonnes DZD restent la référence. */
    paymentCurrency?: 'DZD' | 'EUR';
    totalPriceEur?: number | null;
    advancePaymentEur?: number | null;
    remainingPaymentEur?: number | null;
    assuranceEnabled?: boolean;
    assurancePercentage?: number;
    protectionAssuranceId?: string | null;
    protectionAssuranceName?: string | null;
    protectionAssurancePrice?: number | null;
    /**
     * Frais de livraison (DA). Le payeur n'est PAS stocké : il se calcule avec
     * `getFeePayer(lieu, jours)` (utils/deliveryFee) à partir du lieu figé dans
     * les services. La colonne `delivery_fee_payer` d'un ancien trigger est ignorée.
     */
    deliveryFee?: number;
    createdBy?: string;
    createdByName?: string;
  }): Promise<{ id: string }> {
    const { data: reservation, error } = await supabase
      .from('reservations')
      .insert([{
        client_id: data.clientId,
        car_id: data.carId,
        departure_date: data.departureDate,
        departure_time: data.departureTime,
        departure_agency_id: data.departureAgencyId,
        return_date: data.returnDate,
        return_time: data.returnTime,
        return_agency_id: data.returnAgencyId,
        price_per_day: data.pricePerDay,
        price_week: data.priceWeek,
        price_month: data.priceMonth,
        total_days: data.totalDays,
        total_price: data.totalPrice,
        deposit: data.deposit,
        discount_amount: data.discountAmount || 0,
        discount_type: data.discountType,
        advance_payment: data.advancePayment || 0,
        remaining_payment: data.remainingPayment,
        status: data.status || 'pending',
        notes: data.notes,
        tva_applied: data.tvaApplied || false,
        caution_amount_dzd: data.cautionAmountDzd || data.deposit,
        caution_currency: data.cautionCurrency || 'DZD',
        euro_rate: data.euroRate || 145,
        payment_currency: data.paymentCurrency || 'DZD',
        total_price_eur: data.totalPriceEur ?? null,
        advance_payment_eur: data.advancePaymentEur ?? null,
        remaining_payment_eur: data.remainingPaymentEur ?? null,
        assurance_enabled: data.assuranceEnabled || false,
        assurance_percentage: data.assurancePercentage || null,
        protection_assurance_id: data.protectionAssuranceId || null,
        protection_assurance_name: data.protectionAssuranceName || null,
        protection_assurance_price: data.protectionAssurancePrice || 0,
        delivery_fee: data.deliveryFee || 0,
        created_by: data.createdBy || null,
        created_by_name: data.createdByName || null,
        // Réservation créée manuellement depuis le planificateur (agence),
        // par opposition aux commandes du site public (source = 'website').
        source: 'agency',
      }])
      .select()
      .single();

    if (error) throw error;
    return { id: reservation.id };
  }

  static async addCautionAmountDzdColumn(): Promise<void> {
    try {
      // This is a helper to ensure the column exists
      // In production, this should be run as a migration
      // La colonne `caution_amount_dzd` est créée par supabase_full_setup.sql :
      // aucun appel réseau (l'ancien rpc('exec') n'existe pas côté Supabase).
    } catch (e) {
      // Silently fail - column might already exist
    }
  }

  static async getReservations(filters?: {
    status?: string;
    clientId?: string;
    carId?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<ReservationDetails[]> {
    let query = supabase
      .from('reservations')
      .select(`
        *,
        client:clients(*),
        car:cars(*),
        departure_agency:agencies!reservations_departure_agency_fkey(*),
        return_agency:agencies!reservations_return_agency_fkey(*),
        vehicle_inspections(
          *,
          inspection_responses(
            *,
            checklist_item:inspection_checklist_items(*)
          )
        ),
        reservation_services(*),
        payments(*),
        protection_assurance:protection_assurances!reservations_protection_assurance_fkey(
          id, name, price_per_day, is_active, created_at,
          protection_assurance_item_links(
            id, status, item:protection_assurance_items(id, item_name, display_order)
          )
        )
      `);

    if (filters?.status) {
      query = query.eq('status', filters.status);
    }
    if (filters?.clientId) {
      query = query.eq('client_id', filters.clientId);
    }
    if (filters?.carId) {
      query = query.eq('car_id', filters.carId);
    }
    if (filters?.startDate) {
      query = query.gte('departure_date', filters.startDate);
    }
    if (filters?.endDate) {
      query = query.lte('return_date', filters.endDate);
    }

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching reservations:', error);
      throw error;
    }

    // Debug: Log raw data to check if creator fields exist
    if (data && data.length > 0) {
      console.log('📦 Raw reservation data from DB (first item):', {
        id: data[0].id,
        created_by: data[0].created_by,
        created_by_name: data[0].created_by_name,
        allKeys: Object.keys(data[0])
      });
    }

    return (data || []).map(res => ({
      id: res.id,
      clientId: res.client_id,
      departure_agency_id: res.departure_agency_id,
      return_agency_id: res.return_agency_id,
      client: res.client ? {
        id: res.client.id,
        firstName: res.client.first_name || res.client.firstName,
        lastName: res.client.last_name || res.client.lastName,
        phone: res.client.phone,
        email: res.client.email,
        dateOfBirth: res.client.date_of_birth || res.client.dateOfBirth,
        placeOfBirth: res.client.place_of_birth || res.client.placeOfBirth,
        profilePhoto: res.client.profile_photo || res.client.profilePhoto,
        wilaya: res.client.wilaya,
        completeAddress: res.client.complete_address || res.client.completeAddress,
        idCardNumber: res.client.id_card_number || res.client.idCardNumber,
        licenseNumber: res.client.license_number || res.client.licenseNumber,
        licenseExpirationDate: res.client.license_expiration_date || res.client.licenseExpirationDate,
        licenseDeliveryDate: res.client.license_delivery_date || res.client.licenseDeliveryDate,
        licenseDeliveryPlace: res.client.license_delivery_place || res.client.licenseDeliveryPlace,
        documentType: res.client.document_type || res.client.documentType,
        documentNumber: res.client.document_number || res.client.documentNumber,
        documentDeliveryDate: res.client.document_delivery_date || res.client.documentDeliveryDate,
        documentExpirationDate: res.client.document_expiration_date || res.client.documentExpirationDate,
        documentDeliveryAddress: res.client.document_delivery_address || res.client.documentDeliveryAddress,
        createdAt: res.client.created_at,
      } : deletedClientPlaceholder(res.client_id),
      carId: res.car_id,
      car: res.car ? {
        id: res.car.id,
        brand: res.car.brand,
        model: res.car.model,
        registration: res.car.plate_number || res.car.registration,
        year: res.car.year,
        color: res.car.color,
        energy: res.car.energy,
        transmission: res.car.transmission,
        seats: res.car.seats,
        doors: res.car.doors,
        priceDay: res.car.price_per_day,
        priceWeek: res.car.price_week,
        priceMonth: res.car.price_month,
        deposit: res.car.deposit,
        // Tarifs euros de la fiche véhicule : `undefined` quand la colonne est vide,
        // ce qui laisse l'application convertir depuis le dinar.
        priceDayEur: eurOrUndefined(res.car.price_day_eur),
        priceWeekEur: eurOrUndefined(res.car.price_week_eur),
        priceMonthEur: eurOrUndefined(res.car.price_month_eur),
        depositEur: eurOrUndefined(res.car.deposit_eur),
        images: res.car.image_url ? [res.car.image_url] : [],
        mileage: res.car.mileage,
        vin: res.car.vin,
      } : deletedCarPlaceholder(),
      step1: {
        carId: res.car_id,
        departureDate: res.departure_date,
        departureTime: res.departure_time,
        departureAgency: res.departure_agency_id,
        returnDate: res.return_date,
        returnTime: res.return_time,
        returnAgency: res.return_agency_id,
        departureAgencyName: res.departure_agency?.name || undefined,
        returnAgencyName: res.return_agency?.name || undefined,
        differentReturnAgency: res.departure_agency_id !== res.return_agency_id,
      },
      step2: {
        firstName: res.client?.first_name || res.client?.firstName || '',
        lastName: res.client?.last_name || res.client?.lastName || '',
        phone: res.client?.phone || '',
        email: res.client?.email || '',
        dateOfBirth: res.client?.dateOfBirth,
        placeOfBirth: res.client?.placeOfBirth,
        licenseNumber: res.client?.licenseNumber || '',
        licenseExpiration: res.client?.licenseExpirationDate,
        licenseDelivery: res.client?.licenseDeliveryDate,
        licenseDeliveryPlace: res.client?.licenseDeliveryPlace,
        additionalDocType: res.client?.documentType === 'none' ? undefined : (res.client?.documentType as any),
        additionalDocNumber: res.client?.documentNumber,
        additionalDocDelivery: res.client?.documentDeliveryDate,
        additionalDocExpiration: res.client?.documentExpirationDate,
        additionalDocDeliveryAddress: res.client?.documentDeliveryAddress,
        wilaya: res.client?.wilaya || '',
        completeAddress: res.client?.completeAddress,
        scannedDocuments: res.client?.scannedDocuments,
        photo: res.client?.profilePhoto,
      },
      totalDays: res.total_days,
      totalPrice: res.total_price,
      deposit: res.deposit,
      discountAmount: res.discount_amount || 0,
      discountType: res.discount_type,
      advancePayment: res.advance_payment || 0,
      remainingPayment: res.remaining_payment,
      tvaApplied: res.tva_applied || false,
      additionalFees: res.additional_fees || 0,
      deliveryFee: Number(res.delivery_fee || 0),
      deliveryFeePayer: res.delivery_fee_payer || undefined,
      deliveryPlace: extractDeliveryPlace(res.reservation_services),
      commissionAmount: res.commission_amount != null ? Number(res.commission_amount) : undefined,
      status: res.status,
      notes: res.notes,
      conditions: res.conditions,
      createdAt: res.created_at,
      activatedAt: res.activated_at,
      completedAt: res.completed_at,
      // Caution and Assurance fields
      cautionAmountDzd: res.caution_amount_dzd || res.deposit,
      cautionCurrency: res.caution_currency || 'DZD',
      euroRate: res.euro_rate || 145,
      paymentCurrency: res.payment_currency === 'EUR' ? 'EUR' : 'DZD',
      totalPriceEur: res.total_price_eur ?? null,
      advancePaymentEur: res.advance_payment_eur ?? null,
      remainingPaymentEur: res.remaining_payment_eur ?? null,
      assuranceEnabled: res.assurance_enabled || false,
      assurancePercentage: res.assurance_percentage,
      // Forfait d'assurance de protection sélectionné
      protectionAssuranceId: res.protection_assurance_id || undefined,
      protectionAssuranceName: res.protection_assurance_name || undefined,
      protectionAssurancePrice: res.protection_assurance_price != null ? Number(res.protection_assurance_price) : undefined,
      protectionAssurance: mapProtectionAssurance(res.protection_assurance),
      departureInspection: (() => {
        const departureInspections = res.vehicle_inspections?.filter((i: any) => i.type === 'departure') || [];
        if (departureInspections.length === 0) return undefined;
        const latest = departureInspections.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
        return {
          id: latest.id,
          reservationId: latest.reservation_id,
          type: latest.type,
          mileage: latest.mileage,
          fuelLevel: latest.fuel_level,
          location: res.departure_agency?.name || latest.agency_id || '',
          date: latest.date,
          time: latest.time,
          interiorPhotos: latest.interior_photo ? [latest.interior_photo] : [],
          exteriorPhotos: [
            latest.exterior_front_photo,
            latest.exterior_rear_photo,
            ...(latest.other_photos || []),
          ].filter(Boolean),
          inspectionItems: (latest.inspection_responses || []).map((resp: any) => ({
            id: resp.checklist_item?.id || resp.checklist_item_id,
            responseId: resp.id,
            name: resp.checklist_item?.item_name || '',
            checked: resp.status,
            category: inspectionCategory(resp.checklist_item?.category)
          })),
          notes: latest.notes,
          createdAt: latest.created_at,
          signature: latest.client_signature,
          ...inspectionPhotoSlots(latest),
        };
      })(),
      returnInspection: (() => {
        const returnInspections = res.vehicle_inspections?.filter((i: any) => i.type === 'return') || [];
        if (returnInspections.length === 0) return undefined;
        const latest = returnInspections.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
        return {
          id: latest.id,
          reservationId: latest.reservation_id,
          type: latest.type,
          mileage: latest.mileage,
          fuelLevel: latest.fuel_level,
          location: res.return_agency?.name || latest.agency_id || '',
          date: latest.date,
          time: latest.time,
          interiorPhotos: latest.interior_photo ? [latest.interior_photo] : [],
          exteriorPhotos: [
            latest.exterior_front_photo,
            latest.exterior_rear_photo,
            ...(latest.other_photos || []),
          ].filter(Boolean),
          inspectionItems: (latest.inspection_responses || []).map((resp: any) => ({
            id: resp.checklist_item?.id || resp.checklist_item_id,
            responseId: resp.id,
            name: resp.checklist_item?.item_name || '',
            checked: resp.status,
            category: inspectionCategory(resp.checklist_item?.category)
          })),
          notes: latest.notes,
          createdAt: latest.created_at,
          signature: latest.client_signature,
          ...inspectionPhotoSlots(latest),
        };
      })(),
      // La ligne « lieu de livraison » (0 DA) n'est pas un service : cf. deliveryPlace.
      additionalServices: splitPlaceFromServices<any>(res.reservation_services).services,
      payments: res.payments || [],
      excessMileage: res.excess_mileage,
      missingFuel: res.missing_fuel,
      createdBy: res.created_by,
      createdByName: res.created_by_name,
      // Origine : 'website' (site public) ou 'agency' (admin, défaut).
      // Colonne ajoutée par la migration 20260708_reservation_source.sql ;
      // absente = ancienne base → traitée comme 'agency'.
      source: (res.source === 'website' ? 'website' : 'agency') as 'website' | 'agency',
    })).map(mapped => {
      console.log('✅ Mapped reservation:', {
        id: mapped.id,
        createdBy: mapped.createdBy,
        createdByName: mapped.createdByName
      });
      return mapped;
    });
  }

  static async getReservationById(id: string): Promise<ReservationDetails> {
    const { data, error } = await supabase
      .from('reservations')
      .select(`
        *,
        client:clients(*),
        car:cars(*),
        departure_agency:agencies!reservations_departure_agency_fkey(*),
        return_agency:agencies!reservations_return_agency_fkey(*),
        vehicle_inspections(
          *,
          inspection_responses(
            *,
            checklist_item:inspection_checklist_items(*)
          )
        ),
        reservation_services(*),
        payments(*),
        protection_assurance:protection_assurances!reservations_protection_assurance_fkey(
          id, name, price_per_day, is_active, created_at,
          protection_assurance_item_links(
            id, status, item:protection_assurance_items(id, item_name, display_order)
          )
        )
      `)
      .eq('id', id)
      .single();

    if (error) throw error;

    return {
      id: data.id,
      clientId: data.client_id,
      client: data.client ? {
        id: data.client.id,
        firstName: data.client.first_name || data.client.firstName,
        lastName: data.client.last_name || data.client.lastName,
        phone: data.client.phone,
        email: data.client.email,
        profilePhoto: data.client.profile_photo || data.client.profilePhoto,
        dateOfBirth: data.client.date_of_birth || data.client.dateOfBirth,
        placeOfBirth: data.client.place_of_birth || data.client.placeOfBirth,
        wilaya: data.client.wilaya,
        completeAddress: data.client.complete_address || data.client.completeAddress,
        idCardNumber: data.client.id_card_number || data.client.idCardNumber,
        licenseNumber: data.client.license_number || data.client.licenseNumber,
        licenseExpirationDate: data.client.license_expiration_date || data.client.licenseExpirationDate,
        licenseDeliveryDate: data.client.license_delivery_date || data.client.licenseDeliveryDate,
        licenseDeliveryPlace: data.client.license_delivery_place || data.client.licenseDeliveryPlace,
        documentType: data.client.document_type || data.client.documentType,
        documentNumber: data.client.document_number || data.client.documentNumber,
        documentDeliveryDate: data.client.document_delivery_date || data.client.documentDeliveryDate,
        documentExpirationDate: data.client.document_expiration_date || data.client.documentExpirationDate,
        documentDeliveryAddress: data.client.document_delivery_address || data.client.documentDeliveryAddress,
        createdAt: data.client.created_at,
      } : deletedClientPlaceholder(data.client_id),
      carId: data.car_id,
      car: data.car ? {
        id: data.car.id,
        brand: data.car.brand,
        model: data.car.model,
        registration: data.car.plate_number || data.car.registration,
        year: data.car.year,
        color: data.car.color,
        energy: data.car.energy,
        transmission: data.car.transmission,
        seats: data.car.seats,
        doors: data.car.doors,
        priceDay: data.car.price_per_day,
        priceWeek: data.car.price_week,
        priceMonth: data.car.price_month,
        deposit: data.car.deposit,
        // Tarifs euros de la fiche véhicule : `undefined` quand la colonne est vide,
        // ce qui laisse l'application convertir depuis le dinar.
        priceDayEur: eurOrUndefined(data.car.price_day_eur),
        priceWeekEur: eurOrUndefined(data.car.price_week_eur),
        priceMonthEur: eurOrUndefined(data.car.price_month_eur),
        depositEur: eurOrUndefined(data.car.deposit_eur),
        images: data.car.image_url ? [data.car.image_url] : [],
        mileage: data.car.mileage,
        vin: data.car.vin,
      } : deletedCarPlaceholder(),
      step1: {
        carId: data.car_id,
        departureDate: data.departure_date,
        departureTime: data.departure_time,
        departureAgency: data.departure_agency_id,
        returnDate: data.return_date,
        returnTime: data.return_time,
        returnAgency: data.return_agency_id,
        departureAgencyName: data.departure_agency?.name || undefined,
        returnAgencyName: data.return_agency?.name || undefined,
        differentReturnAgency: data.departure_agency_id !== data.return_agency_id,
      },
      step2: {
        firstName: data.client?.first_name || data.client?.firstName || '',
        lastName: data.client?.last_name || data.client?.lastName || '',
        phone: data.client?.phone || '',
        email: data.client?.email || '',
        dateOfBirth: data.client?.date_of_birth || data.client?.dateOfBirth,
        placeOfBirth: data.client?.place_of_birth || data.client?.placeOfBirth,
        licenseNumber: data.client?.license_number || data.client?.licenseNumber || '',
        licenseExpiration: data.client?.license_expiration_date || data.client?.licenseExpirationDate,
        licenseDelivery: data.client?.license_delivery_date || data.client?.licenseDeliveryDate,
        licenseDeliveryPlace: data.client?.license_delivery_place || data.client?.licenseDeliveryPlace,
        additionalDocType: (data.client?.document_type || data.client?.documentType) === 'none' ? undefined : (data.client?.document_type || data.client?.documentType),
        additionalDocNumber: data.client?.document_number || data.client?.additionalDocNumber,
        additionalDocDelivery: data.client?.document_delivery_date || data.client?.additionalDocDelivery,
        additionalDocExpiration: data.client?.document_expiration_date || data.client?.additionalDocExpiration,
        additionalDocDeliveryAddress: data.client?.document_delivery_address || data.client?.additionalDocDeliveryAddress,
        wilaya: data.client?.wilaya || '',
        completeAddress: data.client?.complete_address || data.client?.completeAddress,
        scannedDocuments: data.client?.scanned_documents || data.client?.scannedDocuments,
        photo: data.client?.profile_photo || data.client?.profilePhoto,
      },
      additionalServices: splitPlaceFromServices<any>(data.reservation_services).services,
      payments: data.payments || [],
      excessMileage: data.excess_mileage,
      missingFuel: data.missing_fuel,
      additionalFees: data.additional_fees || 0,
      deliveryFee: Number(data.delivery_fee || 0),
      deliveryFeePayer: data.delivery_fee_payer || undefined,
      deliveryPlace: extractDeliveryPlace(data.reservation_services),
      commissionAmount: data.commission_amount != null ? Number(data.commission_amount) : undefined,
      tvaApplied: data.tva_applied || false,
      deposit: data.deposit,
      totalDays: data.total_days,
      totalPrice: data.total_price,
      discountAmount: data.discount_amount || 0,
      discountType: data.discount_type,
      advancePayment: data.advance_payment || 0,
      remainingPayment: data.remaining_payment,
      status: data.status,
      createdAt: data.created_at,
      activatedAt: data.activated_at,
      completedAt: data.completed_at,
      notes: data.notes,
      conditions: data.conditions,
      assuranceEnabled: data.assurance_enabled || false,
      assurancePercentage: data.assurance_percentage,
      protectionAssuranceId: data.protection_assurance_id || undefined,
      protectionAssuranceName: data.protection_assurance_name || undefined,
      protectionAssurancePrice: data.protection_assurance_price != null ? Number(data.protection_assurance_price) : undefined,
      protectionAssurance: mapProtectionAssurance(data.protection_assurance),
      departureInspection: (() => {
        // Get latest departure inspection (most recent by created_at)
        const departureInspections = data.vehicle_inspections?.filter((i: any) => i.type === 'departure') || [];
        if (departureInspections.length === 0) return undefined;
        const latest = departureInspections.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
        return {
          id: latest.id,
          reservationId: latest.reservation_id,
          type: latest.type,
          mileage: latest.mileage,
          fuelLevel: latest.fuel_level,
          location: latest.agency_id || '',
          date: latest.date,
          time: latest.time,
          interiorPhotos: latest.interior_photo ? [latest.interior_photo] : [],
          exteriorPhotos: [
            latest.exterior_front_photo,
            latest.exterior_rear_photo,
            ...(latest.other_photos || []),
          ].filter(Boolean),
          inspectionItems: (latest.inspection_responses || []).map((resp: any) => ({
            id: resp.checklist_item?.id || resp.checklist_item_id,
            responseId: resp.id,
            name: resp.checklist_item?.item_name || '',
            checked: resp.status,
            category: inspectionCategory(resp.checklist_item?.category)
          })),
          notes: latest.notes,
          createdAt: latest.created_at,
          signature: latest.client_signature,
          ...inspectionPhotoSlots(latest),
        };
      })(),
      returnInspection: (() => {
        // Get latest return inspection (most recent by created_at)
        const returnInspections = data.vehicle_inspections?.filter((i: any) => i.type === 'return') || [];
        if (returnInspections.length === 0) return undefined;
        const latest = returnInspections.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
        return {
          id: latest.id,
          reservationId: latest.reservation_id,
          type: latest.type,
          mileage: latest.mileage,
          fuelLevel: latest.fuel_level,
          location: latest.agency_id || '',
          date: latest.date,
          time: latest.time,
          interiorPhotos: latest.interior_photo ? [latest.interior_photo] : [],
          exteriorPhotos: [
            latest.exterior_front_photo,
            latest.exterior_rear_photo,
            ...(latest.other_photos || []),
          ].filter(Boolean),
          inspectionItems: (latest.inspection_responses || []).map((resp: any) => ({
            id: resp.checklist_item?.id || resp.checklist_item_id,
            responseId: resp.id,
            name: resp.checklist_item?.item_name || '',
            checked: resp.status,
            category: inspectionCategory(resp.checklist_item?.category)
          })),
          notes: latest.notes,
          createdAt: latest.created_at,
          signature: latest.client_signature,
          ...inspectionPhotoSlots(latest),
        };
      })(),
      createdBy: data.created_by,
      createdByName: data.created_by_name,
      source: (data.source === 'website' ? 'website' : 'agency') as 'website' | 'agency',
    };
  }

  static async updateReservation(id: string, updates: Partial<{
    carId: string;
    clientId: string;
    departureDate: string;
    returnDate: string;
    departureTime: string;
    returnTime: string;
    /** Agences de départ / retour (le formulaire de modification les rend modifiables). */
    departureAgencyId: string;
    returnAgencyId: string;
    totalDays: number;
    status: string;
    discountAmount: number;
    discountType: string;
    advancePayment: number;
    remainingPayment: number;
    notes: string;
    conditionsText?: string;
    /**
     * Le montant de la TVA n'est pas stocké : il se déduit de `tva_applied`
     * et de `total_price` (qui l'inclut déjà). Seul le drapeau est persisté.
     */
    tvaApplied: boolean;
    additionalFees: number;
    /** Le payeur se déduit du lieu figé et de la durée (utils/deliveryFee). */
    deliveryFee: number;
    totalPrice: number;
    deposit: number;
    activatedAt?: string;
    completedAt?: string;
    cautionAmountDzd: number;
    cautionCurrency: 'DZD' | 'EUR';
    euroRate: number;
    paymentCurrency: 'DZD' | 'EUR';
    totalPriceEur: number | null;
    advancePaymentEur: number | null;
    remainingPaymentEur: number | null;
    assuranceEnabled: boolean;
    assurancePercentage: number;
    protectionAssuranceId: string | null;
    protectionAssuranceName: string | null;
    protectionAssurancePrice: number | null;
  }>): Promise<void> {
    const updateData: any = {};

    // Only include fields that are actually provided
    // Booking details
    if (updates.carId !== undefined) updateData.car_id = updates.carId;
    if (updates.clientId !== undefined) updateData.client_id = updates.clientId;
    if (updates.departureDate !== undefined) updateData.departure_date = updates.departureDate;
    if (updates.returnDate !== undefined) updateData.return_date = updates.returnDate;
    if (updates.departureTime !== undefined) updateData.departure_time = updates.departureTime;
    if (updates.returnTime !== undefined) updateData.return_time = updates.returnTime;
    if (updates.departureAgencyId) updateData.departure_agency_id = updates.departureAgencyId;
    if (updates.returnAgencyId) updateData.return_agency_id = updates.returnAgencyId;
    if (updates.totalDays !== undefined) updateData.total_days = updates.totalDays;
    
    // Status & Financial fields
    if (updates.status !== undefined) updateData.status = updates.status;
    if (updates.status === 'completed') {
      Object.assign(updateData, await this.buildCommissionSnapshot(id));
    }
    if (updates.discountAmount !== undefined) updateData.discount_amount = updates.discountAmount;
    if (updates.discountType !== undefined) updateData.discount_type = updates.discountType;
    if (updates.advancePayment !== undefined) updateData.advance_payment = updates.advancePayment;
    if (updates.remainingPayment !== undefined) updateData.remaining_payment = updates.remainingPayment;
    if (updates.notes !== undefined) updateData.notes = updates.notes;
    if (updates.conditionsText !== undefined) updateData.conditions = updates.conditionsText;
    if (updates.tvaApplied !== undefined) updateData.tva_applied = updates.tvaApplied;
    if (updates.additionalFees !== undefined) updateData.additional_fees = updates.additionalFees;
    if (updates.deliveryFee !== undefined) updateData.delivery_fee = updates.deliveryFee;
    if (updates.totalPrice !== undefined) updateData.total_price = updates.totalPrice;
    if (updates.deposit !== undefined) updateData.deposit = updates.deposit;
    if (updates.activatedAt !== undefined) updateData.activated_at = updates.activatedAt;
    if (updates.completedAt !== undefined) updateData.completed_at = updates.completedAt;
    // Caution and Assurance fields
    if (updates.cautionAmountDzd !== undefined) updateData.caution_amount_dzd = updates.cautionAmountDzd;
    if (updates.cautionCurrency !== undefined) updateData.caution_currency = updates.cautionCurrency;
    if (updates.euroRate !== undefined) updateData.euro_rate = updates.euroRate;
    if (updates.paymentCurrency !== undefined) updateData.payment_currency = updates.paymentCurrency;
    if (updates.totalPriceEur !== undefined) updateData.total_price_eur = updates.totalPriceEur;
    if (updates.advancePaymentEur !== undefined) updateData.advance_payment_eur = updates.advancePaymentEur;
    if (updates.remainingPaymentEur !== undefined) updateData.remaining_payment_eur = updates.remainingPaymentEur;
    if (updates.assuranceEnabled !== undefined) updateData.assurance_enabled = updates.assuranceEnabled;
    if (updates.assurancePercentage !== undefined) updateData.assurance_percentage = updates.assurancePercentage;
    if (updates.protectionAssuranceId !== undefined) updateData.protection_assurance_id = updates.protectionAssuranceId;
    if (updates.protectionAssuranceName !== undefined) updateData.protection_assurance_name = updates.protectionAssuranceName;
    if (updates.protectionAssurancePrice !== undefined) updateData.protection_assurance_price = updates.protectionAssurancePrice;

    // Remove caution_amount_dzd from updateData if it exists and is invalid, as it may not exist in the schema yet
    // The column should be added via migration first
    try {
      const { error } = await this.safeReservationUpdate(id, updateData);

      if (error) {
        // If the error is about caution_amount_dzd column not existing, retry without it
        if (error.message && error.message.includes('caution_amount_dzd')) {
          delete updateData.caution_amount_dzd;
          const { error: retryError } = await this.safeReservationUpdate(id, updateData);
          if (retryError) throw retryError;
        } else {
          throw error;
        }
      }
    } catch (e) {
      throw e;
    }
  }

  static async activateReservation(id: string): Promise<void> {
    const { error } = await supabase
      .from('reservations')
      .update({
        status: 'active',
        activated_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (error) throw error;
  }

  static async activateReservationWithInspection(data: {
    reservationId: string;
    carId: string;
    mileage: number;
    fuelLevel: 'full' | 'half' | 'quarter' | 'eighth' | 'empty';
    location: string;
    notes?: string;
    signatureDataUrl?: string;
    departurePhotos?: string[];
    inspectionItems: any[];
    departureAgencyId?: string;
  }): Promise<void> {
    // First activate the reservation
    await this.activateReservation(data.reservationId);

    // Inspection de départ déjà saisie à la création (étape 3) : on la met à
    // jour avec ce qui vient d'être constaté plutôt que d'en créer une seconde
    // (contrainte unique reservation_id + type).
    const { data: existingInspection } = await supabase
      .from('vehicle_inspections')
      .select('id')
      .eq('reservation_id', data.reservationId)
      .eq('type', 'departure')
      .maybeSingle();

    if (existingInspection) {
      const patch: Record<string, unknown> = {};
      if (Number.isFinite(data.mileage)) patch.mileage = data.mileage;
      if (data.fuelLevel) patch.fuel_level = data.fuelLevel;
      if (data.notes) patch.notes = data.notes;
      if (Object.keys(patch).length > 0) {
        const { error: inspError } = await supabase
          .from('vehicle_inspections')
          .update(patch)
          .eq('id', existingInspection.id);
        if (inspError) throw inspError;
      }
      if (Number.isFinite(data.mileage)) {
        await supabase
          .from('cars')
          .update({ mileage: data.mileage, fuel_level: data.fuelLevel })
          .eq('id', data.carId);
      }
      const items = (data.inspectionItems || []).filter((item: any) => UUID_RE.test(String(item?.id || '')));
      if (items.length > 0) {
        const { DatabaseService } = await import('./DatabaseService');
        await DatabaseService.upsertInspectionResponses(items.map((item: any) => ({
          inspection_id: existingInspection.id,
          checklist_item_id: item.id,
          status: !!item.checked,
          note: item.note || null,
        })));
      }
      return;
    }

    // Upload signature if provided
    let signatureUrl = '';
    if (data.signatureDataUrl) {
      const response = await fetch(data.signatureDataUrl);
      const blob = await response.blob();
      const file = new File([blob], `signature-departure-${data.reservationId}-${Date.now()}.png`, { type: 'image/png' });
      signatureUrl = await this.uploadSignature(file, data.reservationId);
    }

    // Upload departure photos if provided
    let photoUrls: string[] = [];
    if (data.departurePhotos && data.departurePhotos.length > 0) {
      for (let i = 0; i < data.departurePhotos.length; i++) {
        const photoDataUrl = data.departurePhotos[i];
        const response = await fetch(photoDataUrl);
        const blob = await response.blob();
        const file = new File([blob], `departure-photo-${data.reservationId}-${i}-${Date.now()}.jpg`, { type: 'image/jpeg' });
        const url = await this.uploadInspectionPhoto(file, data.reservationId, 'other');
        photoUrls.push(url);
      }
    }

    // Kilométrage + niveau de carburant au départ. (`energy` est le TYPE de
    // carburant — Essence/Diesel — et ne doit jamais recevoir le niveau.)
    await supabase
      .from('cars')
      .update({ mileage: data.mileage, fuel_level: data.fuelLevel })
      .eq('id', data.carId);

    // Agence de départ de la réservation (le lieu saisi n'est pas un identifiant).
    const agencyId = data.departureAgencyId || '';
    // Date/heure au format attendu par PostgreSQL, quelle que soit la langue du
    // navigateur (toLocaleDateString() donnait « 13/12/2026 », refusé).
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const isoDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const isoTime = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

    await this.createInspection({
      reservationId: data.reservationId,
      type: 'departure',
      mileage: data.mileage,
      fuelLevel: data.fuelLevel,
      agencyId: agencyId,
      date: isoDate,
      time: isoTime,
      notes: data.notes,
      exteriorFrontPhotoUrl: photoUrls.length > 0 ? photoUrls[0] : undefined,
      interiorPhotoUrl: photoUrls.length > 1 ? photoUrls[1] : undefined,
      otherPhotosUrls: photoUrls.length > 2 ? photoUrls.slice(2) : [],
      clientSignatureUrl: signatureUrl,
    });

    // Save inspection items if provided
    if (data.inspectionItems && data.inspectionItems.length > 0) {
      const { data: inspection } = await supabase
        .from('vehicle_inspections')
        .select('id')
        .eq('reservation_id', data.reservationId)
        .eq('type', 'departure')
        .single();

      if (inspection) {
        // Seuls les points de la liste maître (id UUID) ont une ligne en base.
        const responses = data.inspectionItems
          .filter((item: any) => UUID_RE.test(String(item?.id || '')))
          .map((item: any) => ({
            inspection_id: inspection.id,
            checklist_item_id: item.id,
            status: !!item.checked,
            note: item.note || null
          }));
        if (responses.length > 0) {
          const { error: respError } = await supabase.from('inspection_responses').insert(responses);
          if (respError) console.warn('Inspection responses not saved:', respError.message);
        }
      }
    }
  }

  static async completeReservationWithInspection(data: {
    reservationId: string;
    carId: string;
    returnMileage: number;
    returnFuelLevel: 'full' | 'half' | 'quarter' | 'eighth' | 'empty';
    returnLocation: string;
    excessMileage?: number;
    missingFuel?: number;
    signatureDataUrl?: string;
    notes?: string;
    inspectionItems: any[];
    returnAgencyId?: string;
    /** Date (YYYY-MM-DD) et heure (HH:MM) de retour constatées ; défaut : maintenant. */
    returnDate?: string;
    returnTime?: string;
  }): Promise<void> {
    try {
      console.log('📋 Starting completion process for reservation:', data.reservationId);

      // Validate inputs
      if (!data.reservationId || !data.carId || data.returnMileage === undefined) {
        throw new Error('Missing required fields: reservationId, carId, or returnMileage');
      }

      console.log('✅ Inputs validated');

      // Upload signature if provided
      let signatureUrl = '';
      if (data.signatureDataUrl) {
        try {
          console.log('📸 Uploading signature...');
          const response = await fetch(data.signatureDataUrl);
          const blob = await response.blob();
          const file = new File([blob], `signature-return-${data.reservationId}-${Date.now()}.png`, { type: 'image/png' });
          signatureUrl = await this.uploadSignature(file, data.reservationId);
          console.log('✅ Signature uploaded');
        } catch (err) {
          console.warn('⚠️ Signature upload failed (non-blocking):', err);
        }
      }

      // Create the return inspection
      console.log('🔍 Creating return inspection...');
      const now = new Date();
      // Date LOCALE au format YYYY-MM-DD (toISOString passait en UTC : la veille
      // après minuit heure d'Algérie).
      const dateString = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      // Format time as HH:MM:SS
      const hours = String(now.getHours()).padStart(2, '0');
      const minutes = String(now.getMinutes()).padStart(2, '0');
      const seconds = String(now.getSeconds()).padStart(2, '0');
      const timeString = `${hours}:${minutes}:${seconds}`;
      
      const inspectionData = {
        reservationId: data.reservationId,
        type: 'return' as const,
        mileage: data.returnMileage,
        fuelLevel: data.returnFuelLevel,
        agencyId: data.returnAgencyId || data.returnLocation,
        date: /^\d{4}-\d{2}-\d{2}$/.test(data.returnDate || '') ? data.returnDate! : dateString,
        time: /^\d{2}:\d{2}/.test(data.returnTime || '')
          ? (data.returnTime!.length === 5 ? `${data.returnTime}:00` : data.returnTime!)
          : timeString,
        notes: data.notes,
        clientSignatureUrl: signatureUrl,
      };

      const { id: inspectionId } = await this.createInspection(inspectionData);
      console.log('✅ Return inspection created:', inspectionId);

      // Save inspection responses (checklist items) for return inspection
      if (data.inspectionItems && data.inspectionItems.length > 0) {
        try {
          console.log('📝 Saving inspection responses...');
          const responses = data.inspectionItems.map((item: any) => ({
            inspection_id: inspectionId,
            checklist_item_id: item.id,
            status: !!item.checked,
            note: item.note || null
          }));
          // Use upsert to avoid duplicates
          const { DatabaseService } = await import('./DatabaseService');
          await DatabaseService.upsertInspectionResponses(responses);
          console.log('✅ Inspection responses saved');
        } catch (err) {
          console.warn('⚠️ Failed to save inspection responses (non-blocking):', err);
        }
      }

      // Update the car's mileage
      console.log('🚗 Updating car mileage...');
      const { error: carError } = await supabase
        .from('cars')
        .update({ mileage: data.returnMileage, fuel_level: data.returnFuelLevel })
        .eq('id', data.carId);

      if (carError) {
        console.error('❌ Car update failed:', carError);
        throw new Error(`Failed to update car mileage: ${carError.message}`);
      }
      console.log('✅ Car mileage updated');

      // Update reservation with completion data
      console.log('📋 Updating reservation status to completed...');
      const updateData: any = {
        status: 'completed',
        completed_at: new Date().toISOString(),
        ...(await this.buildCommissionSnapshot(data.reservationId)),
      };

      if (data.excessMileage !== undefined) updateData.excess_mileage = data.excessMileage;
      if (data.missingFuel !== undefined) updateData.missing_fuel = data.missingFuel;
      if (data.notes) updateData.notes = data.notes;

      console.log('Update data:', updateData);

      const { error } = await this.safeReservationUpdate(data.reservationId, updateData);

      if (error) {
        console.error('❌ Reservation update failed:', error);
        console.error('Error code:', error.code);
        console.error('Error message:', error.message);
        console.error('Error details:', error);
        throw new Error(`Failed to complete reservation: ${error.message}`);
      }

      console.log('✅ Reservation completion successful');
    } catch (error: any) {
      console.error('❌ Error in completeReservationWithInspection:', error);
      console.error('Full error object:', JSON.stringify(error, null, 2));
      throw error;
    }
  }

  static async cancelReservation(id: string): Promise<void> {
    // First, get the reservation to find the car ID
    const { data: reservation, error: fetchError } = await supabase
      .from('reservations')
      .select('car_id')
      .eq('id', id)
      .single();

    if (fetchError) throw fetchError;

    // Update reservation status to cancelled
    const { error } = await supabase
      .from('reservations')
      .update({ status: 'cancelled' })
      .eq('id', id);

    if (error) throw error;

    // With period-based availability, we no longer need to update car status globally
    // The car status is no longer used for availability checks - only date overlaps matter
  }

  static async deleteReservation(id: string): Promise<void> {
    // First, get the reservation to find the car ID
    const { data: reservation, error: fetchError } = await supabase
      .from('reservations')
      .select('car_id')
      .eq('id', id)
      .single();

    if (fetchError) throw fetchError;

    // Delete the reservation
    const { error } = await supabase
      .from('reservations')
      .delete()
      .eq('id', id);

    if (error) throw error;

    // With period-based availability, we no longer need to update car status globally
    // The car status is no longer used for availability checks - only date overlaps matter
  }

  // ========== VEHICLE INSPECTIONS ==========

  static async createInspection(data: {
    reservationId: string;
    type: 'departure' | 'return';
    mileage: number;
    fuelLevel: 'full' | 'half' | 'quarter' | 'eighth' | 'empty';
    agencyId: string;
    date: string;
    time: string;
    notes?: string;
    exteriorFrontPhotoUrl?: string;
    exteriorRearPhotoUrl?: string;
    interiorPhotoUrl?: string;
    otherPhotosUrls?: string[];
    clientSignatureUrl?: string;
  }): Promise<{ id: string }> {
    const { data: inspection, error } = await supabase
      .from('vehicle_inspections')
      .upsert([{
        reservation_id: data.reservationId,
        type: data.type,
        mileage: data.mileage,
        fuel_level: data.fuelLevel,
        // agency_id est un uuid : un lieu saisi à la main (texte libre) le ferait échouer.
        agency_id: UUID_RE.test(data.agencyId || '') ? data.agencyId : null,
        date: data.date,
        time: data.time,
        notes: data.notes,
        exterior_front_photo: data.exteriorFrontPhotoUrl,
        exterior_rear_photo: data.exteriorRearPhotoUrl,
        interior_photo: data.interiorPhotoUrl,
        other_photos: data.otherPhotosUrls || [],
        client_signature: data.clientSignatureUrl,
      }], { onConflict: 'reservation_id,type' })
      .select()
      .single();

    if (error) throw error;
    return { id: inspection.id };
  }

  static async getInspection(id: string): Promise<VehicleInspection> {
    const { data, error } = await supabase
      .from('vehicle_inspections')
      .select(`
        *,
        inspection_responses(
          *,
          checklist_item:inspection_checklist_items(*)
        )
      `)
      .eq('id', id)
      .single();

    if (error) throw error;

    return {
      id: data.id,
      reservationId: data.reservation_id,
      type: data.type,
      mileage: data.mileage,
      fuelLevel: data.fuel_level,
      location: data.agency_id,
      date: data.date,
      time: data.time,
      interiorPhotos: data.interior_photo ? [data.interior_photo] : [],
      exteriorPhotos: [
        data.exterior_front_photo,
        data.exterior_rear_photo,
        ...(data.other_photos || []),
      ].filter(Boolean),
      inspectionItems: data.inspection_responses || [],
      notes: data.notes,
      createdAt: data.created_at,
    };
  }

  static async saveInspectionResponse(inspectionId: string, checklistItemId: string, status: boolean, note?: string): Promise<void> {
    const { error } = await supabase
      .from('inspection_responses')
      .upsert(
        {
          inspection_id: inspectionId,
          checklist_item_id: checklistItemId,
          status,
          note,
        },
        { onConflict: 'inspection_id,checklist_item_id' }
      );

    if (error) throw error;
  }

  static async getChecklistItems(): Promise<any[]> {
    const { data, error } = await supabase
      .from('inspection_checklist_items')
      .select('*')
      .order('category')
      .order('display_order');

    if (error) throw error;
    return data || [];
  }

  static async addCustomChecklistItem(category: string, itemName: string): Promise<{ id: string }> {
    const { data, error } = await supabase
      .from('inspection_checklist_items')
      .insert([{
        category,
        item_name: itemName,
        display_order: 999, // Add at end
      }])
      .select()
      .single();

    if (error) throw error;
    return { id: data.id };
  }

  static async deleteChecklistItem(id: string): Promise<void> {
    const { error } = await supabase
      .from('inspection_checklist_items')
      .delete()
      .eq('id', id);

    if (error) throw error;
  }

  // ========== RESERVATION SERVICES ==========

  static async addService(data: {
    reservationId: string;
    category: 'decoration' | 'equipment' | 'insurance' | 'service' | 'driver';
    serviceName: string;
    description?: string;
    price: number;
    driverId?: string;
    driverCaution?: number;
  }): Promise<{ id: string }> {
    const { data: service, error } = await supabase
      .from('reservation_services')
      .insert([{
        reservation_id: data.reservationId,
        category: data.category,
        service_name: data.serviceName,
        description: data.description,
        price: data.price,
        driver_id: data.driverId,
        driver_caution: data.driverCaution || 0,
      }])
      .select()
      .single();

    if (error) throw error;
    return { id: service.id };
  }

  static async deleteService(serviceId: string): Promise<void> {
    const { error } = await supabase
      .from('reservation_services')
      .delete()
      .eq('id', serviceId);

    if (error) throw error;
  }

  static async getServices(reservationId: string): Promise<any[]> {
    const { data, error } = await supabase
      .from('reservation_services')
      .select('*')
      .eq('reservation_id', reservationId);

    if (error) throw error;
    return data || [];
  }

  static async updateReservationServices(reservationId: string, services: any[]): Promise<void> {
    // First, delete all existing services for this reservation
    const { error: deleteError } = await supabase
      .from('reservation_services')
      .delete()
      .eq('reservation_id', reservationId);

    if (deleteError) throw deleteError;

    // Then, add the new services
    if (services.length > 0) {
      const servicesToInsert = services.map(service => ({
        reservation_id: reservationId,
        category: service.category,
        service_name: service.service_name || service.name || service.serviceName,
        description: service.description,
        price: service.price,
        driver_id: service.driver_id || service.driverId,
        driver_caution: service.driver_caution || service.driverCaution || 0
      }));

      const { error: insertError } = await supabase
        .from('reservation_services')
        .insert(servicesToInsert);

      if (insertError) throw this.describeMissingDriverColumns(insertError);
    }
  }

  /**
   * `driver_id` / `driver_caution` sont ajoutées par la migration
   * 20260710_reservation_services_driver_and_agency_branding.sql. Sans elle,
   * PostgREST renvoie « Could not find the 'driver_caution' column … in the
   * schema cache » : on le traduit en consigne actionnable plutôt que de laisser
   * fuir le jargon, et surtout on n'écrit PAS la réservation sans sa caution.
   */
  private static describeMissingDriverColumns(error: any): Error {
    const message = error?.message || '';
    if (/driver_caution|driver_id/.test(message)) {
      return new Error(
        "La base de données n'est pas à jour : exécutez la migration " +
        '20260710_reservation_services_driver_and_agency_branding.sql ' +
        `dans le SQL Editor de Supabase. (${message})`
      );
    }
    return error;
  }

  // ========== PAYMENTS ==========

  static async addPayment(data: {
    reservationId: string;
    amount: number;
    paymentMethod: 'cash' | 'card' | 'transfer' | 'check';
    date: string;
    note?: string;
  }): Promise<{ id: string }> {
    const { data: payment, error } = await supabase
      .from('payments')
      .insert([{
        reservation_id: data.reservationId,
        amount: data.amount,
        // La colonne s'appelle `method` (cf. supabase_full_setup.sql).
        method: data.paymentMethod,
        date: data.date,
        note: data.note,
      }])
      .select()
      .single();

    if (error) throw error;
    return { id: payment.id };
  }

  static async getPayments(reservationId: string): Promise<Payment[]> {
    const { data, error } = await supabase
      .from('payments')
      .select('*')
      .eq('reservation_id', reservationId)
      .order('date', { ascending: false });

    if (error) throw error;

    return (data || []).map(p => ({
      id: p.id,
      reservationId: p.reservation_id,
      amount: p.amount,
      date: p.date,
      method: p.method ?? p.payment_method,
      note: p.note,
      createdAt: p.created_at,
    }));
  }

  static async deletePayment(paymentId: string): Promise<void> {
    const { error } = await supabase
      .from('payments')
      .delete()
      .eq('id', paymentId);

    if (error) throw error;
  }

  // ========== PHOTO UPLOAD UTILITIES ==========

  static async uploadInspectionPhoto(
    file: File,
    reservationId: string,
    photoType: 'exterior-front' | 'exterior-rear' | 'interior' | 'other'
  ): Promise<string> {
    if (!file.type.startsWith('image/')) {
      throw new Error('File must be an image');
    }

    const maxSize = 5 * 1024 * 1024; // 5MB
    if (file.size > maxSize) {
      throw new Error('File size must be less than 5MB');
    }

    const fileExt = file.name.split('.').pop();
    const fileName = `inspection-${reservationId}-${photoType}-${Date.now()}.${fileExt}`;

    const { data, error } = await supabase.storage
      .from('inspection')
      .upload(fileName, file, {
        cacheControl: '3600',
        upsert: false,
      });

    if (error) throw error;

    const { data: publicUrl } = supabase.storage
      .from('inspection')
      .getPublicUrl(data.path);

    return publicUrl.publicUrl;
  }

  static async uploadSignature(
    file: File,
    reservationId: string
  ): Promise<string> {
    if (!file.type.startsWith('image/')) {
      throw new Error('File must be an image');
    }

    const fileExt = file.name.split('.').pop();
    const fileName = `signature-${reservationId}-${Date.now()}.${fileExt}`;

    const { data, error } = await supabase.storage
      .from('inspection')
      .upload(fileName, file, {
        cacheControl: '3600',
        upsert: false,
      });

    if (error) throw error;

    const { data: publicUrl } = supabase.storage
      .from('inspection')
      .getPublicUrl(data.path);

    return publicUrl.publicUrl;
  }

  static async deleteInspectionFile(filePath: string): Promise<void> {
    const { error } = await supabase.storage
      .from('inspection')
      .remove([filePath]);

    if (error) throw error;
  }
}
