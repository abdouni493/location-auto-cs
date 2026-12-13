-- ============================================================================
--  AUTO LOCATION — COMPLETE SUPABASE SETUP (single script)
-- ============================================================================
--  Project : https://cbcnhbhqhzcaswzoxclu.supabase.co
--
--  HOW TO RUN
--    Supabase dashboard → SQL Editor → New query → paste this WHOLE file → Run.
--    The script is idempotent: running it again is safe.
--
--  WHAT IT CREATES
--    1. Every table used by every interface of the app (dashboard, planner,
--       contracts/reservations, vehicles, maintenance, clients, agencies, team,
--       expenses, gains, reports, website management, website orders,
--       protection/insurance, settings, public website) with all relations.
--    2. Accounts in Supabase AUTHENTICATION (auth.users) for:
--         • the ADMIN, created from the login page button
--           "Créer un compte administrateur" (RPC create_first_admin). The
--           button disappears as soon as an admin exists (RPC admin_exists).
--         • every WORKER created from the Team (Équipe) interface
--           (RPC admin_create_worker). Workers log in on the same login page
--           with their email (or username) + password.
--    3. A PERMISSION system: the admin chooses, per worker, which interfaces
--       the worker can open and which action buttons he can use
--       (workers.permissions, read by the app through get_my_access()).
--       The same permissions are enforced again in the database (RLS).
--    4. Business triggers (delivery fee payer, consignment commission,
--       long-duration fee, branding sync, consignment ref numbers…).
--    5. All RPC functions the app calls (public booking, promo codes,
--       availability, account management…).
--    6. Storage buckets for every image the app uploads and displays
--       (cars, clients, worker, workers, inspection, website, contracts).
--    7. Row Level Security on every table.
--
--  AFTER RUNNING (recommended, Supabase dashboard):
--    Authentication → Sign In / Providers → Email : keep the Email provider ON.
--    Authentication → Sign In / Providers → "Allow new users to sign up" can be
--    turned OFF: the admin and the workers are created by this script's
--    functions, not by public sign-up, so logins keep working.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. EXTENSIONS
-- ----------------------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;   -- crypt(), gen_salt()
create extension if not exists "uuid-ossp" with schema extensions;


-- ============================================================================
-- 1. ACCOUNTS : PROFILES (one row per auth.users account)
-- ============================================================================
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  full_name     text,
  username      text,
  email         text,
  role          text not null default 'pending',   -- 'admin' | 'worker' | 'driver' | 'pending'
  profile_photo text,                              -- public URL ("workers" bucket)
  agency_id     uuid,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.profiles add column if not exists profile_photo text;
alter table public.profiles add column if not exists agency_id     uuid;
alter table public.profiles add column if not exists is_active     boolean not null default true;
alter table public.profiles add column if not exists updated_at    timestamptz not null default now();
create index if not exists idx_profiles_email    on public.profiles (lower(email));
create index if not exists idx_profiles_username on public.profiles (lower(username));


-- ============================================================================
-- 2. AGENCIES, CARS, CAR OWNERS (consignment), CLIENTS
-- ============================================================================
create table if not exists public.agencies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  address     text,
  city        text,
  created_at  timestamptz not null default now()
);

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_agency_fkey') then
    alter table public.profiles
      add constraint profiles_agency_fkey foreign key (agency_id)
      references public.agencies(id) on delete set null;
  end if;
end $$;

create table if not exists public.cars (
  id                  uuid primary key default gen_random_uuid(),
  brand               text not null,
  model               text not null,
  plate_number        text,
  year                int,
  color               text default 'Premium',
  vin                 text,
  energy              text default 'Essence',
  transmission        text default 'Automatique',
  seats               int default 5,
  doors               int default 4,
  price_per_day       numeric not null default 0,
  price_week          numeric,
  price_month         numeric,
  deposit             numeric,
  price_day_eur       numeric,
  price_week_eur      numeric,
  price_month_eur     numeric,
  deposit_eur         numeric,
  image_url           text,                       -- public URL ("cars" bucket)
  mileage             int default 0,
  fuel_level          text,
  status              text default 'disponible',  -- only 'maintenance' is stored manually
  is_hidden_from_site boolean not null default false,
  ownership_type      text not null default 'personal',
  description         text,
  created_at          timestamptz not null default now(),
  constraint cars_ownership_type_check check (ownership_type in ('personal', 'consignment')),
  constraint cars_eur_prices_non_negative check (
    coalesce(price_day_eur, 0) >= 0 and coalesce(price_week_eur, 0) >= 0 and
    coalesce(price_month_eur, 0) >= 0 and coalesce(deposit_eur, 0) >= 0)
);
create index if not exists idx_cars_ownership_type on public.cars(ownership_type);

create table if not exists public.car_owners (
  id                      uuid primary key default gen_random_uuid(),
  car_id                  uuid not null unique references public.cars(id) on delete cascade,
  owner_name              text not null,
  owner_phone             text,
  internal_ref            text unique,                       -- VH-001, VH-002… (trigger)
  consignment_date        date default current_date,
  commission_type         text not null default 'percentage',
  commission_value        numeric not null default 0,
  delivery_fee_enabled    boolean not null default true,
  delivery_threshold_days integer not null default 10,
  delivery_fee_amount     numeric not null default 300,
  contract_url            text,                              -- path in the private "contracts" bucket
  private_notes           text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint car_owners_commission_type_check check (commission_type in ('amount', 'percentage', 'per_day')),
  constraint car_owners_commission_value_check check (commission_value >= 0),
  constraint car_owners_delivery_threshold_check check (delivery_threshold_days >= 1),
  constraint car_owners_delivery_fee_amount_check check (delivery_fee_amount >= 0)
);
create index if not exists idx_car_owners_car on public.car_owners(car_id);

create table if not exists public.clients (
  id                        uuid primary key default gen_random_uuid(),
  first_name                text not null default '',
  last_name                 text not null default '',
  phone                     text,
  email                     text,
  date_of_birth             date,
  place_of_birth            text,
  id_card_number            text,
  license_number            text,
  license_expiration_date   date,
  license_delivery_date     date,
  license_delivery_place    text,
  document_type             text,
  document_number           text,
  document_delivery_date    date,
  document_expiration_date  date,
  document_delivery_address text,
  wilaya                    text,
  complete_address          text,
  profile_photo             text,                        -- public URL ("clients" bucket)
  scanned_documents         jsonb default '[]'::jsonb,   -- array of public URLs ("clients" bucket)
  agency_id                 uuid references public.agencies(id) on delete set null,
  created_at                timestamptz not null default now()
);


-- ============================================================================
-- 3. TEAM (ÉQUIPE) : WORKERS + ADVANCES / ABSENCES / SALARY PAYMENTS
-- ============================================================================
-- Each worker is linked to his Supabase Authentication account (auth_user_id).
-- Passwords are NEVER stored here: they live hashed in auth.users.
-- permissions = { "<interface id>": ["view","create","edit","delete",…], … }
create table if not exists public.workers (
  id            uuid primary key default gen_random_uuid(),
  auth_user_id  uuid unique references auth.users(id) on delete set null,
  full_name     text not null,
  date_of_birth date,
  phone         text,
  email         text unique,
  address       text,
  profile_photo text,                             -- public URL ("worker" bucket)
  type          text not null default 'worker',   -- 'admin' | 'worker' | 'driver'
  payment_type  text,                             -- 'daily' | 'monthly'
  base_salary   numeric default 0,
  username      text,
  permissions   jsonb not null default '{}'::jsonb,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  constraint workers_type_check check (type in ('admin', 'worker', 'driver'))
);
alter table public.workers add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;
alter table public.workers add column if not exists permissions  jsonb not null default '{}'::jsonb;
alter table public.workers add column if not exists is_active    boolean not null default true;
alter table public.workers drop column if exists password;   -- plaintext passwords are gone
create unique index if not exists workers_username_unique on public.workers (lower(username)) where username is not null and username <> '';

create table if not exists public.worker_advances (
  id         uuid primary key default gen_random_uuid(),
  worker_id  uuid not null references public.workers(id) on delete cascade,
  amount     numeric not null default 0,
  date       date not null default current_date,
  note       text,
  created_at timestamptz not null default now()
);

create table if not exists public.worker_absences (
  id         uuid primary key default gen_random_uuid(),
  worker_id  uuid not null references public.workers(id) on delete cascade,
  cost       numeric not null default 0,
  date       date not null default current_date,
  note       text,
  created_at timestamptz not null default now()
);

create table if not exists public.worker_payments (
  id          uuid primary key default gen_random_uuid(),
  worker_id   uuid not null references public.workers(id) on delete cascade,
  amount      numeric not null default 0,
  date        date not null default current_date,
  base_salary numeric default 0,
  advances    numeric default 0,
  absences    numeric default 0,
  net_salary  numeric default 0,
  note        text,
  created_at  timestamptz not null default now()
);
create index if not exists idx_worker_advances_worker on public.worker_advances(worker_id);
create index if not exists idx_worker_absences_worker on public.worker_absences(worker_id);
create index if not exists idx_worker_payments_worker on public.worker_payments(worker_id);


-- ============================================================================
-- 4. EXPENSES, MAINTENANCE, SERVICES, PROTECTION / INSURANCE
-- ============================================================================
create table if not exists public.store_expenses (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  cost       numeric not null default 0,
  date       date not null default current_date,
  note       text,
  icon       text,
  created_at timestamptz not null default now()
);

create table if not exists public.vehicle_expenses (
  id                  uuid primary key default gen_random_uuid(),
  car_id              uuid references public.cars(id) on delete cascade,
  type                text,                     -- vidange | assurance | controle | chaine | autre
  cost                numeric not null default 0,
  date                date not null default current_date,
  note                text,
  current_mileage     int,
  next_vidange_km     int,
  expiration_date     date,
  expense_name        text,
  oil_filter_changed  boolean not null default false,
  air_filter_changed  boolean not null default false,
  fuel_filter_changed boolean not null default false,
  ac_filter_changed   boolean not null default false,
  created_at          timestamptz not null default now()
);
create index if not exists idx_vehicle_expenses_car on public.vehicle_expenses(car_id);

create table if not exists public.maintenance_alerts (
  id                   uuid primary key default gen_random_uuid(),
  car_id               uuid references public.cars(id) on delete cascade,
  car_info             text,
  type                 text,
  title                text,
  message              text,
  severity             text default 'medium',   -- low | medium | high | critical
  due_date             date,
  is_expired           boolean default false,
  days_until_due       int,
  current_mileage      int,
  next_service_mileage int,
  created_at           timestamptz not null default now()
);

-- Additional paid services (decoration, equipment, insurance, service, agency delivery…)
create table if not exists public.services (
  id           uuid primary key default gen_random_uuid(),
  category     text,
  service_name text not null,
  description  text,
  price        numeric not null default 0,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists public.protection_assurances (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  price_per_day numeric not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now()
);

create table if not exists public.protection_assurance_items (
  id            uuid primary key default gen_random_uuid(),
  item_name     text not null,
  display_order int default 0,
  created_at    timestamptz not null default now()
);

create table if not exists public.protection_assurance_item_links (
  id           uuid primary key default gen_random_uuid(),
  assurance_id uuid not null references public.protection_assurances(id) on delete cascade,
  item_id      uuid not null references public.protection_assurance_items(id) on delete cascade,
  status       boolean not null default true,
  created_at   timestamptz not null default now()
);


-- ============================================================================
-- 5. RESERVATIONS (contracts + website orders), SERVICES, PAYMENTS, INSPECTIONS
-- ============================================================================
-- Named FK constraints are REQUIRED: the app embeds
--   agencies!reservations_departure_agency_fkey / _return_agency_fkey
--   protection_assurances!reservations_protection_assurance_fkey
create table if not exists public.reservations (
  id                          uuid primary key default gen_random_uuid(),
  client_id                   uuid references public.clients(id) on delete set null,
  car_id                      uuid references public.cars(id) on delete set null,
  departure_date              date,
  departure_time              text,
  departure_agency_id         uuid,
  return_date                 date,
  return_time                 text,
  return_agency_id            uuid,
  price_per_day               numeric default 0,
  price_week                  numeric,
  price_month                 numeric,
  total_days                  int default 0,
  total_price                 numeric default 0,
  deposit                     numeric default 0,
  additional_fees             numeric default 0,
  discount_amount             numeric default 0,
  discount_type               text,
  advance_payment             numeric default 0,
  remaining_payment           numeric default 0,
  caution_amount_dzd          numeric,
  caution_currency            text default 'DZD',
  euro_rate                   numeric default 145,
  payment_currency            text not null default 'DZD',
  total_price_eur             numeric,
  advance_payment_eur         numeric,
  remaining_payment_eur       numeric,
  assurance_enabled           boolean default false,
  assurance_percentage        numeric,
  protection_assurance_id     uuid,
  protection_assurance_name   text,
  protection_assurance_price  numeric default 0,
  tva_applied                 boolean default false,
  excess_mileage              numeric,
  missing_fuel                numeric,
  delivery_fee                numeric not null default 0,
  delivery_fee_payer          text,
  long_duration_fee           numeric not null default 0,
  commission_type             text,
  commission_value            numeric,
  commission_amount           numeric,
  notes                       text,
  conditions                  text,
  source                      text default 'agency',     -- 'website' | 'agency'
  -- website_reservation → pending/accepted → confirmed → active → completed | cancelled
  status                      text not null default 'pending',
  created_by                  text,
  created_by_name             text,
  created_at                  timestamptz not null default now(),
  activated_at                timestamptz,
  completed_at                timestamptz,
  constraint reservations_departure_agency_fkey
    foreign key (departure_agency_id) references public.agencies(id) on delete set null,
  constraint reservations_return_agency_fkey
    foreign key (return_agency_id) references public.agencies(id) on delete set null,
  constraint reservations_protection_assurance_fkey
    foreign key (protection_assurance_id) references public.protection_assurances(id) on delete set null,
  constraint reservations_payment_currency_check check (payment_currency in ('DZD', 'EUR')),
  constraint reservations_delivery_fee_payer_check
    check (delivery_fee_payer is null or delivery_fee_payer in ('client', 'owner')),
  constraint reservations_long_duration_fee_check check (long_duration_fee >= 0)
);
create index if not exists idx_reservations_car    on public.reservations(car_id);
create index if not exists idx_reservations_client on public.reservations(client_id);
create index if not exists idx_reservations_status on public.reservations(status);
create index if not exists idx_reservations_dates  on public.reservations(departure_date, return_date);

create table if not exists public.reservation_services (
  id             uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  category       text,
  service_name   text,
  description    text,
  price          numeric not null default 0,
  driver_id      uuid references public.workers(id) on delete set null,
  driver_caution numeric not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists idx_reservation_services_res    on public.reservation_services(reservation_id);
create index if not exists idx_reservation_services_driver on public.reservation_services(driver_id);

create table if not exists public.payments (
  id             uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  amount         numeric not null default 0,
  date           date not null default current_date,
  method         text default 'cash',     -- cash | card | transfer | check
  status         text default 'paid',
  note           text,
  created_at     timestamptz not null default now()
);
create index if not exists idx_payments_res on public.payments(reservation_id);

create table if not exists public.inspection_checklist_items (
  id            uuid primary key default gen_random_uuid(),
  category      text,                  -- securite | equipements | confort
  item_name     text not null,
  display_order int default 0,
  created_at    timestamptz not null default now()
);

create table if not exists public.vehicle_inspections (
  id                    uuid primary key default gen_random_uuid(),
  reservation_id        uuid not null references public.reservations(id) on delete cascade,
  type                  text not null,                -- 'departure' | 'return'
  mileage               int,
  fuel_level            text,
  agency_id             uuid references public.agencies(id) on delete set null,
  exterior_front_photo  text,                         -- public URL ("inspection" bucket)
  exterior_rear_photo   text,
  interior_photo        text,
  other_photos          jsonb default '[]'::jsonb,
  client_signature      text,
  notes                 text,
  date                  date,
  time                  text,
  created_at            timestamptz not null default now(),
  constraint unique_reservation_type_inspection unique (reservation_id, type)
);

create table if not exists public.inspection_responses (
  id                uuid primary key default gen_random_uuid(),
  inspection_id     uuid not null references public.vehicle_inspections(id) on delete cascade,
  checklist_item_id uuid references public.inspection_checklist_items(id) on delete cascade,
  status            boolean not null default false,
  note              text,
  created_at        timestamptz not null default now(),
  constraint inspection_responses_unique unique (inspection_id, checklist_item_id)
);


-- ============================================================================
-- 6. WEBSITE : OFFERS, PROMO CODES, CONTACTS, SETTINGS, DOCUMENT TEMPLATES
-- ============================================================================
create table if not exists public.special_offers (
  id             uuid primary key default gen_random_uuid(),
  car_id         uuid references public.cars(id) on delete cascade,
  old_price      numeric,
  new_price      numeric,
  note           text,
  is_active      boolean not null default true,
  label          text,
  discount_type  text,                 -- 'percentage' | 'fixed'
  discount_value numeric,
  start_date     date,
  end_date       date,
  created_at     timestamptz not null default now()
);

create table if not exists public.offers (
  id         uuid primary key default gen_random_uuid(),
  car_id     uuid references public.cars(id) on delete cascade,
  price      numeric,
  note       text,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.promo_codes (
  id                  uuid primary key default gen_random_uuid(),
  code                text not null,
  discount_percentage numeric not null default 0,
  is_active           boolean not null default true,
  is_used             boolean not null default false,
  used_at             timestamptz,
  reservation_id      uuid references public.reservations(id) on delete set null,
  created_at          timestamptz not null default now(),
  constraint promo_codes_code_unique unique (code)
);

create table if not exists public.website_contacts (
  id         uuid primary key default gen_random_uuid(),
  facebook   text,
  instagram  text,
  tiktok     text,
  whatsapp   text,
  phone      text,
  address    text,
  email      text,
  updated_at timestamptz not null default now()
);

-- Single row (id 00000000-0000-0000-0000-000000000001)
create table if not exists public.website_settings (
  id                 uuid primary key default gen_random_uuid(),
  name               text default '',
  description        text default '',
  logo               text default '',        -- public URL ("website" bucket)
  navbar_logo        text default '',        -- public URL ("website" bucket)
  phone_number_2     text default '',
  bank_number        text default '',
  address            text default '',
  phone              text default '',
  landing_background text default '',        -- public URL ("website" bucket)
  singleton          boolean not null default true,
  updated_at         timestamptz not null default now(),
  constraint website_settings_singleton_true check (singleton)
);
alter table public.website_settings add column if not exists navbar_logo text default '';
create unique index if not exists website_settings_one_row on public.website_settings (singleton);

-- Single row (id 00000000-0000-0000-0000-000000000001), mirrors the branding
create table if not exists public.agency_settings (
  id                 uuid primary key default gen_random_uuid(),
  agency_name        text,
  slogan             text,
  address            text,
  phone              text,
  logo               text,
  document_templates jsonb default '{}'::jsonb,
  singleton          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint agency_settings_singleton_true check (singleton)
);
create unique index if not exists agency_settings_one_row on public.agency_settings (singleton);

create table if not exists public.document_templates (
  id            uuid primary key default gen_random_uuid(),
  agency_id     uuid,
  template_type text not null,          -- contrat | devis | facture | recu | engagement
  name          text,
  template      jsonb not null default '{}'::jsonb,
  is_default    boolean not null default false,
  has_conditions boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
-- Bases créées avant l'ajout de la colonne (TemplateService l'écrit).
alter table public.document_templates add column if not exists has_conditions boolean not null default false;

insert into public.website_settings (id) values ('00000000-0000-0000-0000-000000000001')
on conflict do nothing;
insert into public.agency_settings (id) values ('00000000-0000-0000-0000-000000000001')
on conflict do nothing;


-- ============================================================================
-- 7. VIEWS
-- ============================================================================
-- admin_count : number of admins (kept for compatibility, the login page now
-- uses the admin_exists() function).
create or replace view public.admin_count as
  select count(*)::int as count from public.profiles where role = 'admin';

-- Consignment earnings per car (respects the caller's RLS: security_invoker)
drop view if exists public.consignment_earnings;
create view public.consignment_earnings with (security_invoker = true) as
select
  c.id as car_id, c.brand, c.model, c.plate_number,
  o.internal_ref, o.owner_name, o.owner_phone, o.commission_type, o.commission_value,
  count(r.id) filter (where r.status = 'completed') as completed_rentals,
  coalesce(sum(r.total_price) filter (where r.status = 'completed'), 0) as gross_revenue,
  coalesce(sum(r.commission_amount) filter (where r.status = 'completed'), 0) as agency_commission,
  coalesce(sum(r.delivery_fee) filter (where r.status = 'completed' and r.delivery_fee_payer = 'owner'), 0) as owner_delivery_fees,
  coalesce(sum(r.total_price) filter (where r.status = 'completed'), 0)
    - coalesce(sum(r.commission_amount) filter (where r.status = 'completed'), 0)
    - coalesce(sum(r.delivery_fee) filter (where r.status = 'completed' and r.delivery_fee_payer = 'owner'), 0) as owner_payout
from public.cars c
join public.car_owners o on o.car_id = c.id
left join public.reservations r on r.car_id = c.id
where c.ownership_type = 'consignment'
group by c.id, c.brand, c.model, c.plate_number, o.internal_ref, o.owner_name,
         o.owner_phone, o.commission_type, o.commission_value;


-- ============================================================================
-- 8. SECURITY HELPERS (who is the caller, what may he do)
-- ============================================================================
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_active
  );
$$;

create or replace function public.current_worker_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.workers where auth_user_id = auth.uid() and is_active limit 1;
$$;

-- Admin, or an active worker account.
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.current_worker_id() is not null;
$$;

-- Admin → always true. Worker → true when permissions[interface] contains action.
create or replace function public.has_permission(p_interface text, p_action text default 'view')
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.workers w
    where w.auth_user_id = auth.uid()
      and w.is_active
      and coalesce(w.permissions -> p_interface, '[]'::jsonb) ? p_action
  );
$$;

-- True when the caller may act on ANY of the given interfaces with that action.
create or replace function public.has_any_permission(p_interfaces text[], p_action text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.workers w, unnest(p_interfaces) i
    where w.auth_user_id = auth.uid() and w.is_active
      and coalesce(w.permissions -> i, '[]'::jsonb) ? p_action
  );
$$;


-- ============================================================================
-- 9. AUTH ACCOUNT FUNCTIONS (admin + workers in Supabase Authentication)
-- ============================================================================

-- 9.1 Internal: create an email/password account directly in auth.users
--     (confirmed immediately, so the person can log in right away).
create or replace function public._create_auth_user(
  p_email text, p_password text, p_role text, p_full_name text, p_username text
) returns uuid
language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  v_uid   uuid := gen_random_uuid();
  v_email text := lower(btrim(p_email));
begin
  if v_email is null or v_email = '' or position('@' in v_email) = 0 then
    raise exception 'INVALID_EMAIL';
  end if;
  if p_password is null or length(p_password) < 6 then
    raise exception 'PASSWORD_TOO_SHORT';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'EMAIL_TAKEN';
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
    v_email, extensions.crypt(p_password, extensions.gen_salt('bf')),
    now(), now(), now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'app_role', p_role),
    jsonb_build_object('full_name', p_full_name, 'username', p_username, 'role', p_role),
    '', '', '', ''
  );

  insert into auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) values (
    gen_random_uuid(), v_uid, v_uid::text,
    jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
    'email', now(), now(), now()
  );

  return v_uid;
end;
$$;
revoke all on function public._create_auth_user(text, text, text, text, text) from public, anon, authenticated;

-- 9.2 auth.users → profiles. The role comes ONLY from raw_app_meta_data
--     (set by this script's functions), never from user-editable metadata:
--     a public sign-up gets role 'pending' and has no access to anything.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, username, email, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(nullif(new.raw_user_meta_data->>'username', ''), split_part(new.email, '@', 1)),
    new.email,
    coalesce(new.raw_app_meta_data->>'app_role', 'pending')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- The old trigger that copied plaintext worker passwords is removed.
drop trigger if exists on_worker_created on public.workers;
drop function if exists public.handle_new_worker();
drop function if exists public.login_worker(text, text);

-- 9.3 Login page: does an admin already exist? (hides the create-admin button)
create or replace function public.admin_exists()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where role = 'admin');
$$;

-- 9.4 Login page: create the FIRST admin account. Refused once an admin exists.
create or replace function public.create_first_admin(
  p_email text, p_password text, p_full_name text, p_username text
) returns jsonb
language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  v_uid uuid;
begin
  perform pg_advisory_xact_lock(hashtext('create_first_admin'));
  if public.admin_exists() then
    raise exception 'ADMIN_ALREADY_EXISTS';
  end if;

  v_uid := public._create_auth_user(p_email, p_password, 'admin', btrim(p_full_name), btrim(p_username));

  update public.profiles
     set role = 'admin', full_name = btrim(p_full_name), username = btrim(p_username),
         email = lower(btrim(p_email)), is_active = true, updated_at = now()
   where id = v_uid;

  return jsonb_build_object('success', true, 'user_id', v_uid);
end;
$$;

-- 9.5 Login page: accept "email OR username" → returns the email to sign in with.
create or replace function public.get_login_email(p_identifier text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when position('@' in coalesce(p_identifier, '')) > 0 then lower(btrim(p_identifier))
    else coalesce(
      (select lower(email) from public.workers  where lower(username) = lower(btrim(p_identifier)) and email is not null limit 1),
      (select lower(email) from public.profiles where lower(username) = lower(btrim(p_identifier)) and email is not null limit 1)
    )
  end;
$$;

-- 9.6 After login: who am I, what is my role, what may I see/do?
create or replace function public.get_my_access()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles%rowtype;
  w public.workers%rowtype;
begin
  if auth.uid() is null then
    return null;
  end if;

  select * into p from public.profiles where id = auth.uid();
  select * into w from public.workers  where auth_user_id = auth.uid() limit 1;

  if p.id is not null and p.role = 'admin' and p.is_active then
    return jsonb_build_object(
      'user_id', p.id, 'email', p.email, 'role', 'admin',
      'full_name', coalesce(nullif(p.full_name, ''), p.username, p.email),
      'username', p.username, 'avatar', coalesce(p.profile_photo, w.profile_photo, ''),
      'worker_id', w.id, 'is_active', true, 'permissions', '{}'::jsonb
    );
  end if;

  if w.id is not null then
    return jsonb_build_object(
      'user_id', auth.uid(), 'email', w.email, 'role', w.type,
      'full_name', w.full_name, 'username', w.username,
      'avatar', coalesce(w.profile_photo, ''), 'worker_id', w.id,
      'is_active', w.is_active, 'permissions', coalesce(w.permissions, '{}'::jsonb)
    );
  end if;

  return jsonb_build_object('user_id', auth.uid(), 'role', coalesce(p.role, 'pending'), 'is_active', false);
end;
$$;

-- 9.7 Team interface: create a worker + his Supabase Authentication account.
create or replace function public.admin_create_worker(p_worker jsonb, p_password text)
returns jsonb
language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  v_uid       uuid;
  v_id        uuid;
  v_type      text := coalesce(nullif(p_worker->>'type', ''), 'worker');
  v_email     text := lower(btrim(p_worker->>'email'));
  v_username  text := nullif(btrim(p_worker->>'username'), '');
begin
  if not public.has_permission('team', 'create') then
    raise exception 'PERMISSION_DENIED';
  end if;
  if v_type = 'admin' and not public.is_admin() then
    raise exception 'PERMISSION_DENIED';
  end if;
  if v_username is not null and exists (
       select 1 from public.workers where lower(username) = lower(v_username)
       union all
       select 1 from public.profiles where lower(username) = lower(v_username)) then
    raise exception 'USERNAME_TAKEN';
  end if;

  v_uid := public._create_auth_user(v_email, p_password, v_type, p_worker->>'full_name', v_username);

  update public.profiles
     set role = v_type, full_name = p_worker->>'full_name', username = v_username,
         profile_photo = nullif(p_worker->>'profile_photo', ''), updated_at = now()
   where id = v_uid;

  insert into public.workers (
    auth_user_id, full_name, date_of_birth, phone, email, address, profile_photo,
    type, payment_type, base_salary, username, permissions, is_active
  ) values (
    v_uid,
    p_worker->>'full_name',
    nullif(p_worker->>'date_of_birth', '')::date,
    nullif(p_worker->>'phone', ''),
    v_email,
    nullif(p_worker->>'address', ''),
    nullif(p_worker->>'profile_photo', ''),
    v_type,
    nullif(p_worker->>'payment_type', ''),
    coalesce(nullif(p_worker->>'base_salary', '')::numeric, 0),
    v_username,
    -- only the admin decides permissions
    case when public.is_admin() then coalesce(p_worker->'permissions', '{}'::jsonb) else '{}'::jsonb end,
    coalesce((p_worker->>'is_active')::boolean, true)
  ) returning id into v_id;

  return (select to_jsonb(w) from public.workers w where w.id = v_id);
end;
$$;

-- 9.8 Team interface: update a worker (+ his auth email / password).
create or replace function public.admin_update_worker(p_id uuid, p_worker jsonb, p_password text default null)
returns jsonb
language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  w          public.workers%rowtype;
  v_email    text;
  v_username text;
  v_type     text;
begin
  if not public.has_permission('team', 'edit') then
    raise exception 'PERMISSION_DENIED';
  end if;
  select * into w from public.workers where id = p_id;
  if not found then
    raise exception 'WORKER_NOT_FOUND';
  end if;

  v_email    := coalesce(nullif(lower(btrim(p_worker->>'email')), ''), w.email);
  v_username := case when p_worker ? 'username' then nullif(btrim(p_worker->>'username'), '') else w.username end;
  v_type     := coalesce(nullif(p_worker->>'type', ''), w.type);

  if not public.is_admin() and (w.type = 'admin' or v_type = 'admin') then
    raise exception 'PERMISSION_DENIED';
  end if;
  if v_email is distinct from w.email and exists (
       select 1 from auth.users where lower(email) = v_email and id is distinct from w.auth_user_id) then
    raise exception 'EMAIL_TAKEN';
  end if;
  if v_username is not null and lower(v_username) is distinct from lower(coalesce(w.username, '')) and exists (
       select 1 from public.workers where lower(username) = lower(v_username) and id <> w.id) then
    raise exception 'USERNAME_TAKEN';
  end if;
  if p_password is not null and p_password <> '' and length(p_password) < 6 then
    raise exception 'PASSWORD_TOO_SHORT';
  end if;

  -- Worker created before auth accounts existed: create it now.
  if w.auth_user_id is null then
    if p_password is null or p_password = '' then
      raise exception 'PASSWORD_REQUIRED';
    end if;
    w.auth_user_id := public._create_auth_user(v_email, p_password, v_type, coalesce(p_worker->>'full_name', w.full_name), v_username);
  else
    update auth.users set
      email              = v_email,
      encrypted_password = case when p_password is not null and p_password <> ''
                                then extensions.crypt(p_password, extensions.gen_salt('bf'))
                                else encrypted_password end,
      raw_app_meta_data  = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('app_role', v_type),
      raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
                           || jsonb_build_object('full_name', coalesce(p_worker->>'full_name', w.full_name),
                                                 'username', v_username, 'role', v_type),
      updated_at         = now()
    where id = w.auth_user_id;

    update auth.identities
       set identity_data = coalesce(identity_data, '{}'::jsonb) || jsonb_build_object('email', v_email),
           updated_at = now()
     where user_id = w.auth_user_id and provider = 'email';
  end if;

  update public.workers set
    auth_user_id  = w.auth_user_id,
    full_name     = coalesce(nullif(p_worker->>'full_name', ''), full_name),
    date_of_birth = case when p_worker ? 'date_of_birth' then nullif(p_worker->>'date_of_birth', '')::date else date_of_birth end,
    phone         = case when p_worker ? 'phone' then nullif(p_worker->>'phone', '') else phone end,
    email         = v_email,
    address       = case when p_worker ? 'address' then nullif(p_worker->>'address', '') else address end,
    profile_photo = case when p_worker ? 'profile_photo' then nullif(p_worker->>'profile_photo', '') else profile_photo end,
    type          = v_type,
    payment_type  = case when p_worker ? 'payment_type' then nullif(p_worker->>'payment_type', '') else payment_type end,
    base_salary   = case when p_worker ? 'base_salary' then coalesce(nullif(p_worker->>'base_salary', '')::numeric, 0) else base_salary end,
    username      = v_username,
    permissions   = case when public.is_admin() and p_worker ? 'permissions' then coalesce(p_worker->'permissions', '{}'::jsonb) else permissions end,
    is_active     = case when public.is_admin() and p_worker ? 'is_active' then coalesce((p_worker->>'is_active')::boolean, true) else is_active end
  where id = p_id;

  update public.profiles p set
    role = v_type, full_name = w2.full_name, username = w2.username, email = w2.email,
    profile_photo = w2.profile_photo, is_active = w2.is_active, updated_at = now()
  from public.workers w2
  where w2.id = p_id and p.id = w2.auth_user_id;

  return (select to_jsonb(x) from public.workers x where x.id = p_id);
end;
$$;

-- 9.9 Team interface: delete a worker AND his authentication account.
create or replace function public.admin_delete_worker(p_id uuid)
returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  w public.workers%rowtype;
begin
  if not public.has_permission('team', 'delete') then
    raise exception 'PERMISSION_DENIED';
  end if;
  select * into w from public.workers where id = p_id;
  if not found then
    return;
  end if;
  if w.type = 'admin' and not public.is_admin() then
    raise exception 'PERMISSION_DENIED';
  end if;
  if w.auth_user_id = auth.uid() then
    raise exception 'CANNOT_DELETE_SELF';
  end if;
  delete from public.workers where id = p_id;
  if w.auth_user_id is not null then
    delete from auth.users where id = w.auth_user_id;   -- cascades identities + profile
  end if;
end;
$$;

-- 9.10 Settings page (worker): update MY OWN account after checking my password.
create or replace function public.update_worker_account(
  p_email            text,
  p_current_password text,
  p_full_name        text default null,
  p_username         text default null,
  p_new_email        text default null,
  p_new_password     text default null,
  p_profile_photo    text default null
) returns jsonb
language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  u       auth.users%rowtype;
  w       public.workers%rowtype;
  v_email text := lower(btrim(coalesce(p_new_email, '')));
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  select * into u from auth.users where id = auth.uid();
  select * into w from public.workers where auth_user_id = auth.uid();
  if w.id is null then
    raise exception 'WORKER_NOT_FOUND';
  end if;
  if p_current_password is null
     or u.encrypted_password <> extensions.crypt(p_current_password, u.encrypted_password) then
    raise exception 'WRONG_PASSWORD';
  end if;
  if v_email <> '' and v_email <> lower(u.email)
     and exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'EMAIL_TAKEN';
  end if;
  if nullif(btrim(p_username), '') is not null and exists (
       select 1 from public.workers where lower(username) = lower(btrim(p_username)) and id <> w.id) then
    raise exception 'USERNAME_TAKEN';
  end if;
  if nullif(p_new_password, '') is not null and length(p_new_password) < 6 then
    raise exception 'PASSWORD_TOO_SHORT';
  end if;

  update public.workers set
    full_name     = coalesce(nullif(btrim(p_full_name), ''), full_name),
    username      = coalesce(nullif(btrim(p_username), ''), username),
    email         = coalesce(nullif(v_email, ''), email),
    profile_photo = coalesce(nullif(btrim(p_profile_photo), ''), profile_photo)
  where id = w.id
  returning * into w;

  update auth.users set
    email              = coalesce(nullif(v_email, ''), email),
    encrypted_password = case when nullif(p_new_password, '') is not null
                              then extensions.crypt(p_new_password, extensions.gen_salt('bf'))
                              else encrypted_password end,
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
                         || jsonb_build_object('full_name', w.full_name, 'username', w.username),
    updated_at         = now()
  where id = u.id;

  if v_email <> '' then
    update auth.identities
       set identity_data = coalesce(identity_data, '{}'::jsonb) || jsonb_build_object('email', v_email)
     where user_id = u.id and provider = 'email';
  end if;

  update public.profiles
     set full_name = w.full_name, username = w.username, email = w.email,
         profile_photo = w.profile_photo, updated_at = now()
   where id = u.id;

  return jsonb_build_object('success', true, 'id', w.id);
end;
$$;

-- 9.11 Settings page (worker): read my own account (password check).
create or replace function public.get_worker_account(p_email text, p_current_password text)
returns jsonb
language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  u auth.users%rowtype;
  w public.workers%rowtype;
begin
  select * into u from auth.users where id = auth.uid();
  select * into w from public.workers where auth_user_id = auth.uid();
  if u.id is null or w.id is null
     or u.encrypted_password <> extensions.crypt(p_current_password, u.encrypted_password) then
    return jsonb_build_object('success', false);
  end if;
  return jsonb_build_object('success', true, 'id', w.id, 'full_name', w.full_name,
    'username', w.username, 'email', w.email, 'profile_photo', w.profile_photo);
end;
$$;

-- 9.12 Workers may not change their own permissions / role / status.
create or replace function public.protect_worker_columns()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.permissions  is distinct from old.permissions
       or new.type         is distinct from old.type
       or new.is_active    is distinct from old.is_active
       or new.auth_user_id is distinct from old.auth_user_id then
      raise exception 'PERMISSION_DENIED';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_workers_protect on public.workers;
create trigger trg_workers_protect
  before update on public.workers
  for each row execute function public.protect_worker_columns();


-- ============================================================================
-- 10. BUSINESS TRIGGERS
-- ============================================================================

-- 10.1 car_owners : référence interne VH-001, VH-002… (préfixe neutre ; la
--      numérotation continue après les références déjà attribuées, quel que soit
--      leur préfixe)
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
drop trigger if exists trg_car_owners_internal_ref on public.car_owners;
create trigger trg_car_owners_internal_ref
  before insert on public.car_owners
  for each row execute function public.set_car_owner_internal_ref();

create or replace function public.touch_car_owner_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists trg_car_owners_touch on public.car_owners;
create trigger trg_car_owners_touch
  before update on public.car_owners
  for each row execute function public.touch_car_owner_updated_at();

-- 10.2 reservations : who pays the delivery fee (owner from N days)
create or replace function public.set_delivery_fee_payer()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_threshold int := 10;
begin
  if coalesce(new.delivery_fee, 0) > 0 then
    select coalesce(o.delivery_threshold_days, 10) into v_threshold
      from public.car_owners o join public.cars c on c.id = o.car_id
     where o.car_id = new.car_id and c.ownership_type = 'consignment' limit 1;
    if v_threshold is null then v_threshold := 10; end if;
    new.delivery_fee_payer := case when coalesce(new.total_days, 0) >= v_threshold then 'owner' else 'client' end;
  else
    new.delivery_fee_payer := null;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_reservations_delivery_fee_payer on public.reservations;
create trigger trg_reservations_delivery_fee_payer
  before insert or update of delivery_fee, total_days on public.reservations
  for each row execute function public.set_delivery_fee_payer();

-- 10.3 reservations : snapshot of the consignment commission when completed
create or replace function public.snapshot_reservation_commission()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_owner public.car_owners%rowtype;
begin
  if new.status = 'completed'
     and (tg_op = 'INSERT' or old.status is distinct from 'completed')
     and new.commission_amount is null then
    select o.* into v_owner
      from public.car_owners o join public.cars c on c.id = o.car_id
     where o.car_id = new.car_id and c.ownership_type = 'consignment' limit 1;
    if found then
      new.commission_type  := v_owner.commission_type;
      new.commission_value := v_owner.commission_value;
      new.commission_amount := case
        when v_owner.commission_type = 'percentage'
          then round(coalesce(new.total_price, 0) * v_owner.commission_value / 100.0, 2)
        when v_owner.commission_type = 'per_day'
          then round(v_owner.commission_value * greatest(coalesce(new.total_days, 1), 1), 2)
        else round(v_owner.commission_value, 2)
      end;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_reservations_commission_snapshot on public.reservations;
create trigger trg_reservations_commission_snapshot
  before insert or update of status on public.reservations
  for each row execute function public.snapshot_reservation_commission();

-- 10.4 reservations : long-duration fee only from 10 days
create or replace function public.reset_long_duration_fee()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.total_days, 0) < 10 then
    new.long_duration_fee := 0;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_reservations_long_duration_fee on public.reservations;
create trigger trg_reservations_long_duration_fee
  before insert or update of total_days, long_duration_fee on public.reservations
  for each row execute function public.reset_long_duration_fee();

-- 10.5 website_settings → agency_settings (branding used on printed documents)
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

-- 10.6 reservations : une commande du site arrive sans aucun encaissement, son
--      reste à payer est donc son total (sinon « Reste à payer : 0 DA » et le
--      bouton « Encaisser » restait masqué après acceptation).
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


-- ============================================================================
-- 11. PUBLIC WEBSITE RPC FUNCTIONS (callable without login)
-- ============================================================================
create or replace function public.get_reserved_periods(p_car_id uuid)
returns table (departure_date date, return_date date)
language sql stable security definer set search_path = public as $$
  select departure_date, return_date from public.reservations
  where car_id = p_car_id
    and status in ('website_reservation', 'pending', 'accepted', 'confirmed', 'active');
$$;

create or replace function public.get_unavailable_car_ids(p_from date, p_to date)
returns table (id uuid)
language sql stable security definer set search_path = public as $$
  select distinct car_id from public.reservations
  where car_id is not null
    and status in ('website_reservation', 'pending', 'accepted', 'confirmed', 'active')
    and departure_date <= p_to and return_date >= p_from;
$$;

create or replace function public.verify_promo_code(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pc public.promo_codes%rowtype;
begin
  select * into pc from public.promo_codes where upper(code) = upper(btrim(p_code)) limit 1;
  if not found then return jsonb_build_object('valid', false, 'reason', 'not_found'); end if;
  if not pc.is_active then return jsonb_build_object('valid', false, 'reason', 'inactive'); end if;
  if pc.is_used then return jsonb_build_object('valid', false, 'reason', 'already_used'); end if;
  return jsonb_build_object('valid', true, 'discount_percentage', pc.discount_percentage);
end;
$$;

-- Single-transaction booking from the public website: client + reservation +
-- services + promo code, with age (18+) and double-booking guards.
create or replace function public.create_website_reservation(
  p_client jsonb, p_reservation jsonb, p_services jsonb default '[]'::jsonb, p_promo_code text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_client_id uuid;
  v_res_id    uuid;
  v_car_id    uuid := (p_reservation->>'car_id')::uuid;
  v_from      date := (p_reservation->>'departure_date')::date;
  v_to        date := (p_reservation->>'return_date')::date;
  v_svc       jsonb;
  v_pc        public.promo_codes%rowtype;
  v_currency  text := case when upper(coalesce(p_reservation->>'payment_currency', 'DZD')) = 'EUR' then 'EUR' else 'DZD' end;
  v_eur_rate  numeric := nullif(p_reservation->>'euro_rate', '')::numeric;
  v_dob       date := nullif(p_client->>'date_of_birth', '')::date;
begin
  if v_dob is null then raise exception 'CLIENT_BIRTHDATE_REQUIRED'; end if;
  if age(v_from, v_dob) < interval '18 years' then raise exception 'CLIENT_UNDERAGE'; end if;

  if exists (
    select 1 from public.reservations
    where car_id = v_car_id
      and status in ('website_reservation', 'pending', 'accepted', 'confirmed', 'active')
      and departure_date <= v_to and return_date >= v_from
  ) then
    raise exception 'CAR_UNAVAILABLE';
  end if;

  if p_promo_code is not null and btrim(p_promo_code) <> '' then
    select * into v_pc from public.promo_codes where upper(code) = upper(btrim(p_promo_code)) limit 1;
    if not found or not v_pc.is_active or v_pc.is_used then
      raise exception 'PROMO_CODE_INVALID';
    end if;
  end if;

  insert into public.clients (
    first_name, last_name, phone, email, date_of_birth, place_of_birth, id_card_number,
    license_number, license_expiration_date, license_delivery_date, license_delivery_place,
    document_type, document_number, document_delivery_date, document_expiration_date,
    document_delivery_address, wilaya, complete_address, profile_photo, scanned_documents
  ) values (
    coalesce(p_client->>'first_name', ''), coalesce(p_client->>'last_name', ''),
    nullif(p_client->>'phone', ''), nullif(p_client->>'email', ''), v_dob,
    nullif(p_client->>'place_of_birth', ''), nullif(p_client->>'id_card_number', ''),
    nullif(p_client->>'license_number', ''),
    nullif(p_client->>'license_expiration_date', '')::date,
    nullif(p_client->>'license_delivery_date', '')::date,
    nullif(p_client->>'license_delivery_place', ''),
    nullif(p_client->>'document_type', ''), nullif(p_client->>'document_number', ''),
    nullif(p_client->>'document_delivery_date', '')::date,
    nullif(p_client->>'document_expiration_date', '')::date,
    nullif(p_client->>'document_delivery_address', ''),
    nullif(p_client->>'wilaya', ''), nullif(p_client->>'complete_address', ''),
    nullif(p_client->>'profile_photo', ''),
    coalesce(p_client->'scanned_documents', '[]'::jsonb)
  ) returning id into v_client_id;

  insert into public.reservations (
    client_id, car_id, departure_date, departure_time, departure_agency_id,
    return_date, return_time, return_agency_id, price_per_day, price_week, price_month,
    total_days, total_price, deposit, discount_amount, discount_type, notes,
    additional_fees, protection_assurance_id, protection_assurance_name,
    protection_assurance_price, status, source, payment_currency, total_price_eur, euro_rate
  ) values (
    v_client_id, v_car_id,
    v_from, p_reservation->>'departure_time', nullif(p_reservation->>'departure_agency_id', '')::uuid,
    v_to,   p_reservation->>'return_time',    nullif(p_reservation->>'return_agency_id', '')::uuid,
    coalesce(nullif(p_reservation->>'price_per_day', '')::numeric, 0),
    nullif(p_reservation->>'price_week', '')::numeric,
    nullif(p_reservation->>'price_month', '')::numeric,
    coalesce((p_reservation->>'total_days')::int, 0),
    coalesce((p_reservation->>'total_price')::numeric, 0),
    coalesce(nullif(p_reservation->>'deposit', '')::numeric, 0),
    coalesce(nullif(p_reservation->>'discount_amount', '')::numeric, 0),
    nullif(p_reservation->>'discount_type', ''),
    nullif(p_reservation->>'notes', ''),
    coalesce((p_reservation->>'additional_fees')::numeric, 0),
    nullif(p_reservation->>'protection_assurance_id', '')::uuid,
    p_reservation->>'protection_assurance_name',
    coalesce((p_reservation->>'protection_assurance_price')::numeric, 0),
    'website_reservation', 'website', v_currency,
    case when v_currency = 'EUR' then nullif(p_reservation->>'total_price_eur', '')::numeric else null end,
    coalesce(v_eur_rate, 145)
  ) returning id into v_res_id;

  if p_services is not null then
    for v_svc in select * from jsonb_array_elements(p_services) loop
      insert into public.reservation_services (reservation_id, category, service_name, description, price)
      values (v_res_id, v_svc->>'category', v_svc->>'service_name', v_svc->>'description',
              coalesce((v_svc->>'price')::numeric, 0));
    end loop;
  end if;

  if v_pc.id is not null then
    update public.promo_codes set is_used = true, used_at = now(), reservation_id = v_res_id where id = v_pc.id;
  end if;

  return jsonb_build_object('reservation_id', v_res_id, 'client_id', v_client_id);
end;
$$;

-- Old session-audit RPCs are no longer used (Supabase Auth manages sessions).
drop function if exists public.create_admin_session(text, text, bigint, text, text);
drop function if exists public.validate_session(text);
drop function if exists public.invalidate_session(text);
drop table if exists public.admin_sessions;


-- ============================================================================
-- 12. FUNCTION GRANTS
-- ============================================================================
-- Functions reserved to logged-in users (they also check auth.uid() inside).
do $$
declare f text;
begin
  foreach f in array array[
    'public.is_admin()', 'public.is_staff()', 'public.current_worker_id()',
    'public.has_permission(text, text)', 'public.has_any_permission(text[], text)',
    'public.get_my_access()', 'public.admin_create_worker(jsonb, text)',
    'public.admin_update_worker(uuid, jsonb, text)', 'public.admin_delete_worker(uuid)',
    'public.update_worker_account(text, text, text, text, text, text, text)',
    'public.get_worker_account(text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
  end loop;
end $$;
revoke execute on function public._create_auth_user(text, text, text, text, text) from public, anon, authenticated;

grant execute on function public.admin_exists()                                     to anon, authenticated;
grant execute on function public.create_first_admin(text, text, text, text)         to anon, authenticated;
grant execute on function public.get_login_email(text)                              to anon, authenticated;
grant execute on function public.get_reserved_periods(uuid)                         to anon, authenticated;
grant execute on function public.get_unavailable_car_ids(date, date)                to anon, authenticated;
grant execute on function public.verify_promo_code(text)                            to anon, authenticated;
grant execute on function public.create_website_reservation(jsonb, jsonb, jsonb, text) to anon, authenticated;

grant execute on function public.is_admin()                                         to authenticated;
grant execute on function public.is_staff()                                         to authenticated;
grant execute on function public.current_worker_id()                                to authenticated;
grant execute on function public.has_permission(text, text)                         to authenticated;
grant execute on function public.has_any_permission(text[], text)                   to authenticated;
grant execute on function public.get_my_access()                                    to authenticated;
grant execute on function public.admin_create_worker(jsonb, text)                   to authenticated;
grant execute on function public.admin_update_worker(uuid, jsonb, text)             to authenticated;
grant execute on function public.admin_delete_worker(uuid)                          to authenticated;
grant execute on function public.update_worker_account(text, text, text, text, text, text, text) to authenticated;
grant execute on function public.get_worker_account(text, text)                     to authenticated;

-- Trigger functions must stay executable by the roles that write the tables.
grant execute on function public.handle_new_user()                 to anon, authenticated;
grant execute on function public.protect_worker_columns()          to authenticated;
grant execute on function public.set_car_owner_internal_ref()      to authenticated;
grant execute on function public.touch_car_owner_updated_at()      to authenticated;
grant execute on function public.set_delivery_fee_payer()          to anon, authenticated;
grant execute on function public.snapshot_reservation_commission() to anon, authenticated;
grant execute on function public.reset_long_duration_fee()         to anon, authenticated;
grant execute on function public.sync_agency_settings_branding()   to authenticated;


-- ============================================================================
-- 13. ROW LEVEL SECURITY
--   anon (public website) : read-only on what the website shows.
--   staff (admin + active workers) : read the business data.
--   writes : checked against the worker's permissions where the table belongs
--            to one interface; shared tables (reservations, clients, cars…)
--            are writable by any staff member, and the app hides the buttons
--            the worker was not given.
--   admin : everything.
-- ============================================================================
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','agencies','cars','car_owners','clients','workers','worker_advances',
    'worker_absences','worker_payments','store_expenses','vehicle_expenses',
    'maintenance_alerts','services','protection_assurances','protection_assurance_items',
    'protection_assurance_item_links','reservations','reservation_services','payments',
    'inspection_checklist_items','vehicle_inspections','inspection_responses',
    'special_offers','offers','promo_codes','website_contacts','website_settings',
    'agency_settings','document_templates'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename = any (array[
      'profiles','agencies','cars','car_owners','clients','workers','worker_advances',
      'worker_absences','worker_payments','store_expenses','vehicle_expenses',
      'maintenance_alerts','services','protection_assurances','protection_assurance_items',
      'protection_assurance_item_links','reservations','reservation_services','payments',
      'inspection_checklist_items','vehicle_inspections','inspection_responses',
      'special_offers','offers','promo_codes','website_contacts','website_settings',
      'agency_settings','document_templates'])
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- 13.1 Generic policy builder ------------------------------------------------
--   p_select / p_insert / p_update / p_delete are SQL boolean expressions.
create or replace function public._set_policies(
  p_table text, p_select text, p_insert text, p_update text, p_delete text
) returns void language plpgsql as $$
begin
  execute format('create policy %I on public.%I for select to authenticated using (%s)',
                 p_table || '_select', p_table, p_select);
  execute format('create policy %I on public.%I for insert to authenticated with check (%s)',
                 p_table || '_insert', p_table, p_insert);
  execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)',
                 p_table || '_update', p_table, p_update, p_update);
  execute format('create policy %I on public.%I for delete to authenticated using (%s)',
                 p_table || '_delete', p_table, p_delete);
end;
$$;

-- 13.2 Shared business tables (used by several interfaces): any staff member.
do $$
declare t text;
begin
  foreach t in array array[
    'reservation_services','payments','vehicle_inspections','inspection_responses',
    'inspection_checklist_items','vehicle_expenses','maintenance_alerts','services',
    'document_templates','car_owners'
  ] loop
    perform public._set_policies(t, 'public.is_staff()', 'public.is_staff()', 'public.is_staff()', 'public.is_staff()');
  end loop;
end $$;

-- 13.3 Tables with an owner interface for creation / deletion
select public._set_policies('cars',
  'public.is_staff()',
  $$public.has_permission('vehicles','create')$$,
  'public.is_staff()',
  $$public.has_permission('vehicles','delete')$$);

select public._set_policies('clients',
  'public.is_staff()',
  'public.is_staff()',
  'public.is_staff()',
  $$public.has_permission('clients','delete')$$);

select public._set_policies('reservations',
  'public.is_staff()',
  'public.is_staff()',
  'public.is_staff()',
  $$public.has_any_permission(array['reservations','planner','web-orders'],'delete')$$);

select public._set_policies('agencies',
  'public.is_staff()',
  $$public.has_permission('agencies','create')$$,
  $$public.has_permission('agencies','edit')$$,
  $$public.has_permission('agencies','delete')$$);

select public._set_policies('store_expenses',
  $$public.has_any_permission(array['expenses','car-gains','reports','dashboard'],'view')$$,
  $$public.has_permission('expenses','create')$$,
  $$public.has_permission('expenses','edit')$$,
  $$public.has_permission('expenses','delete')$$);

-- 13.4 Protection / insurance packages
do $$
declare t text;
begin
  foreach t in array array['protection_assurances','protection_assurance_items','protection_assurance_item_links'] loop
    perform public._set_policies(t,
      'public.is_staff()',
      $q$public.has_permission('protection-services','create') or public.has_permission('protection-services','edit')$q$,
      $q$public.has_permission('protection-services','edit')$q$,
      $q$public.has_permission('protection-services','delete') or public.has_permission('protection-services','edit')$q$);
  end loop;
end $$;

-- 13.5 Website management
do $$
declare t text;
begin
  foreach t in array array['special_offers','offers','promo_codes','website_contacts'] loop
    perform public._set_policies(t,
      'public.is_staff()',
      $q$public.has_any_permission(array['web-mgmt'],'create') or public.has_permission('web-mgmt','edit')$q$,
      $q$public.has_permission('web-mgmt','edit')$q$,
      $q$public.has_permission('web-mgmt','delete') or public.has_permission('web-mgmt','edit')$q$);
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array['website_settings','agency_settings'] loop
    perform public._set_policies(t,
      'public.is_staff()',
      $q$public.has_any_permission(array['config','web-mgmt'],'edit')$q$,
      $q$public.has_any_permission(array['config','web-mgmt'],'edit')$q$,
      'public.is_admin()');
  end loop;
end $$;

-- 13.6 Team
select public._set_policies('workers',
  $$auth_user_id = auth.uid() or (type = 'driver' and public.is_staff()) or public.has_permission('team','view')$$,
  $$public.has_permission('team','create')$$,
  $$public.has_permission('team','edit')$$,
  $$public.has_permission('team','delete')$$);

do $$
declare t text;
begin
  foreach t in array array['worker_advances','worker_absences','worker_payments'] loop
    perform public._set_policies(t,
      $q$public.has_permission('team','view') or worker_id = public.current_worker_id()$q$,
      $q$public.has_permission('team','payments')$q$,
      $q$public.has_permission('team','payments')$q$,
      $q$public.has_permission('team','payments')$q$);
  end loop;
end $$;

-- 13.7 Profiles: everyone sees his own row, the admin sees all.
--      Only the admin can change roles (column privileges below).
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());
create policy profiles_delete on public.profiles for delete to authenticated
  using (public.is_admin());
revoke insert, update on public.profiles from anon, authenticated;
grant update (full_name, username, email, profile_photo, agency_id, updated_at) on public.profiles to authenticated;

-- 13.8 Public website (anon) : read-only
do $$
declare t text;
begin
  foreach t in array array[
    'cars','agencies','services','special_offers','offers','protection_assurances',
    'protection_assurance_items','protection_assurance_item_links','website_contacts','website_settings'
  ] loop
    execute format('create policy %I on public.%I for select to anon using (true)', t || '_public_read', t);
  end loop;
end $$;

-- car owner data never leaves the back-office
revoke all on public.car_owners from anon;
revoke all on public.consignment_earnings from anon;
grant select on public.consignment_earnings to authenticated;
grant select on public.admin_count to anon, authenticated;

drop function public._set_policies(text, text, text, text, text);


-- ============================================================================
-- 14. STORAGE BUCKETS (images saved by the app and displayed from their URL)
--   cars       → cars.image_url                        (public)
--   clients    → clients.profile_photo / scanned_documents (public; the public
--                website uploads the customer's documents while booking)
--   worker     → workers.profile_photo  (Team interface)          (public)
--   workers    → profiles/workers photo (Settings page)           (public)
--   inspection → vehicle_inspections.*_photo / other_photos       (public)
--   website    → website_settings.logo / navbar_logo / landing_background (public)
--   contracts  → car_owners.contract_url (scanned consignment contracts, PRIVATE)
-- ============================================================================
insert into storage.buckets (id, name, public)
values
  ('cars',       'cars',       true),
  ('clients',    'clients',    true),
  ('worker',     'worker',     true),
  ('workers',    'workers',    true),
  ('inspection', 'inspection', true),
  ('website',    'website',    true),
  ('contracts',  'contracts',  false)
on conflict (id) do update set public = excluded.public;

do $$
declare
  b text;
  r record;
begin
  -- drop older policies created by previous scripts
  for r in select policyname from pg_policies
           where schemaname = 'storage' and tablename = 'objects'
             and (policyname like 'cars_%' or policyname like 'clients_%' or policyname like 'worker_%'
                  or policyname like 'workers_%' or policyname like 'inspection_%'
                  or policyname like 'website_%' or policyname like 'contracts_%')
  loop
    execute format('drop policy if exists %I on storage.objects', r.policyname);
  end loop;

  -- public buckets: anyone can display the images, staff can upload/replace/delete
  foreach b in array array['cars','clients','worker','workers','inspection','website'] loop
    execute format('create policy %I on storage.objects for select to anon, authenticated using (bucket_id = %L)', b || '_read', b);
    execute format('create policy %I on storage.objects for insert to authenticated with check (bucket_id = %L and public.is_staff())', b || '_insert', b);
    execute format('create policy %I on storage.objects for update to authenticated using (bucket_id = %L and public.is_staff()) with check (bucket_id = %L and public.is_staff())', b || '_update', b, b);
    execute format('create policy %I on storage.objects for delete to authenticated using (bucket_id = %L and public.is_staff())', b || '_delete', b);
  end loop;

  -- public website booking: a visitor uploads his photo / documents
  create policy clients_anon_insert on storage.objects for insert to anon
    with check (bucket_id = 'clients');

  -- private consignment contracts: staff only
  create policy contracts_read   on storage.objects for select to authenticated using (bucket_id = 'contracts' and public.is_staff());
  create policy contracts_insert on storage.objects for insert to authenticated with check (bucket_id = 'contracts' and public.is_staff());
  create policy contracts_update on storage.objects for update to authenticated using (bucket_id = 'contracts' and public.is_staff()) with check (bucket_id = 'contracts' and public.is_staff());
  create policy contracts_delete on storage.objects for delete to authenticated using (bucket_id = 'contracts' and public.is_staff());
end $$;


-- ============================================================================
-- 15. DEFAULT DATA (only inserted when the tables are empty)
-- ============================================================================
insert into public.inspection_checklist_items (category, item_name, display_order)
select * from (values
  ('securite',    'Roue de secours',        1),
  ('securite',    'Cric',                   2),
  ('securite',    'Triangle de signalisation', 3),
  ('securite',    'Gilet de sécurité',      4),
  ('securite',    'Extincteur',             5),
  ('equipements', 'Carte grise',            6),
  ('equipements', 'Assurance',              7),
  ('equipements', 'Autoradio',              8),
  ('confort',     'Climatisation',          9),
  ('confort',     'Tapis',                 10),
  ('confort',     'Intérieur propre',      11),
  ('confort',     'Extérieur propre',      12)
) v(category, item_name, display_order)
where not exists (select 1 from public.inspection_checklist_items);

-- L'application groupe la check-list sous des clés françaises (securite,
-- equipements, confort). Une version précédente de ce script semait des clés
-- anglaises : l'étape « Inspection départ » s'affichait alors vide.
update public.inspection_checklist_items
   set category = case category
                    when 'security'    then 'securite'
                    when 'equipment'   then 'equipements'
                    when 'comfort'     then 'confort'
                    when 'cleanliness' then 'confort'
                  end
 where category in ('security', 'equipment', 'comfort', 'cleanliness');

insert into public.website_contacts (phone)
select '' where not exists (select 1 from public.website_contacts);


-- PostgREST caches the schema: reload it so the new tables / functions are served.
notify pgrst, 'reload schema';

-- ============================================================================
--  DONE.
--  1. Open the app → /login → "Créer un compte administrateur" → fill the form.
--     The account appears in Authentication → Users, you are logged in, and
--     the button disappears for good (admin_exists() = true).
--  2. Team (Équipe) → add workers with email + password and tick, per
--     interface, what they can open and which buttons they can use.
--     Each worker appears in Authentication → Users and logs in on the same
--     login page with his email (or username) + password.
-- ============================================================================
