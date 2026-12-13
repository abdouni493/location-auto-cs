-- ============================================================================
-- CORRECTIF — décembre 2026
-- ----------------------------------------------------------------------------
-- À exécuter UNE fois dans Supabase → SQL Editor (le script est idempotent :
-- le relancer ne casse rien). Inutile si vous venez d'exécuter la dernière
-- version de « supabase_full_setup.sql », qui contient déjà ces corrections.
--
--  1. « Erreur lors de la mise à jour des informations » / code 21000
--     « UPDATE requires a WHERE clause » en changeant le nom de l'agence :
--     le trigger qui recopie le nom vers agency_settings faisait un UPDATE
--     sans WHERE, refusé par l'extension `safeupdate` de Supabase.
--  2. Colonne manquante document_templates.has_conditions (création de
--     modèles de documents).
--  3. Check-list d'inspection : catégories semées en anglais alors que
--     l'application attend securite / equipements / confort (l'étape
--     « Inspection départ » s'affichait vide).
--  4. Références internes des véhicules de propriétaires : préfixe neutre
--     VH-001… au lieu de l'ancien CS-001… (initiales d'une ancienne enseigne).
--  5. Photos de véhicules : l'ancienne fiche de modification enregistrait
--     l'image d'illustration aléatoire (picsum.photos) comme photo réelle.
--  6. Commandes du site : « Reste à payer : 0 DA » au lieu du total (et pas de
--     bouton « Encaisser ») une fois la commande acceptée.
-- ============================================================================

-- 1. Synchronisation website_settings → agency_settings ----------------------
create or replace function public.sync_agency_settings_branding()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Supabase charge l'extension `safeupdate` pour les requêtes de l'API :
  -- tout UPDATE/DELETE sans clause WHERE y est refusé (« UPDATE requires a
  -- WHERE clause », code 21000) — y compris dans un trigger. D'où le WHERE.
  update public.agency_settings
     set agency_name = new.name, slogan = new.description, address = new.address,
         phone = new.phone, logo = new.logo, updated_at = now()
   where id is not null;
  if not found then
    insert into public.agency_settings (id, agency_name, slogan, address, phone, logo, updated_at)
    values ('00000000-0000-0000-0000-000000000001', new.name, new.description,
            new.address, new.phone, new.logo, now());
  end if;
  return new;
end;
$$;

drop trigger if exists trg_website_settings_sync_agency on public.website_settings;
create trigger trg_website_settings_sync_agency
  after insert or update on public.website_settings
  for each row execute function public.sync_agency_settings_branding();

grant execute on function public.sync_agency_settings_branding() to authenticated;

-- 2. Modèles de documents -----------------------------------------------------
alter table public.document_templates
  add column if not exists has_conditions boolean not null default false;

-- 3. Catégories de la check-list d'inspection ----------------------------------
update public.inspection_checklist_items
   set category = case category
                    when 'security'    then 'securite'
                    when 'equipment'   then 'equipements'
                    when 'comfort'     then 'confort'
                    when 'cleanliness' then 'confort'
                  end
 where category in ('security', 'equipment', 'comfort', 'cleanliness');

-- 4. Référence interne des véhicules de propriétaires ---------------------------
create or replace function public.set_car_owner_internal_ref()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_next int;
begin
  if new.internal_ref is null or btrim(new.internal_ref) = '' then
    select coalesce(max((regexp_replace(internal_ref, '\D', '', 'g'))::int), 0) + 1
      into v_next from public.car_owners where internal_ref ~ '^[A-Za-z]{1,4}-\d+$';
    new.internal_ref := 'VH-' || lpad(v_next::text, 3, '0');
  end if;
  return new;
end;
$$;

-- 5. Photos aléatoires enregistrées par erreur ---------------------------------
update public.cars set image_url = null where image_url like 'https://picsum.photos/%';

-- 6. Reste à payer des commandes du site --------------------------------------
create or replace function public.website_reservation_balance()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.source = 'website'
     and coalesce(new.remaining_payment, 0) = 0
     and coalesce(new.advance_payment, 0) = 0 then
    new.remaining_payment := coalesce(new.total_price, 0);
    if new.payment_currency = 'EUR' and new.total_price_eur is not null then
      new.remaining_payment_eur := new.total_price_eur;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_reservations_website_balance on public.reservations;
create trigger trg_reservations_website_balance
  before insert on public.reservations
  for each row execute function public.website_reservation_balance();

-- Commandes déjà reçues : aucun encaissement enregistré → tout reste à payer.
update public.reservations r
   set remaining_payment = r.total_price,
       remaining_payment_eur = case when r.payment_currency = 'EUR' then r.total_price_eur else r.remaining_payment_eur end
 where r.source = 'website'
   and coalesce(r.remaining_payment, 0) = 0
   and coalesce(r.advance_payment, 0) = 0
   and coalesce(r.total_price, 0) > 0
   and not exists (select 1 from public.payments p where p.reservation_id = r.id);

-- Recharge le cache de schéma de l'API (nouvelle colonne visible tout de suite).
notify pgrst, 'reload schema';
