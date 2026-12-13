/**
 * ══════════════════════════════════════════════════════════════════════════
 * PERMISSIONS — what a worker may OPEN (interfaces) and DO (action buttons)
 * ──────────────────────────────────────────────────────────────────────────
 * The admin ticks them per worker in Team (Équipe) → worker form. They are
 * stored in `workers.permissions` as
 *     { "<interface id>": ["view", "create", "edit", …], … }
 * read back after login through the `get_my_access()` RPC, and enforced:
 *   • here, in the UI (sidebar entries, routes, action buttons);
 *   • again in the database (RLS policies of supabase_full_setup.sql).
 * The admin always has every permission.
 * ══════════════════════════════════════════════════════════════════════════
 */
import React, { createContext, useContext, useMemo } from 'react';
import type { User } from './types';

export type PermissionAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'activate'
  | 'complete'
  | 'payments'
  | 'print'
  | 'accept';

export type Permissions = Record<string, string[]>;

type Label = { fr: string; ar: string };

export interface PermissionInterface {
  /** Same id as the sidebar entry / active tab. */
  id: string;
  label: Label;
  actions: PermissionAction[];
}

export const ACTION_LABELS: Record<PermissionAction, Label> = {
  view:     { fr: 'Voir l\'interface',          ar: 'عرض الواجهة' },
  create:   { fr: 'Ajouter / Créer',            ar: 'إضافة / إنشاء' },
  edit:     { fr: 'Modifier',                   ar: 'تعديل' },
  delete:   { fr: 'Supprimer',                  ar: 'حذف' },
  activate: { fr: 'Démarrer (départ)',          ar: 'بدء (الانطلاق)' },
  complete: { fr: 'Clôturer (retour)',          ar: 'إنهاء (الإرجاع)' },
  payments: { fr: 'Paiements / Salaires',       ar: 'الدفعات / الرواتب' },
  print:    { fr: 'Imprimer / Envoyer',         ar: 'طباعة / إرسال' },
  accept:   { fr: 'Accepter / Refuser',         ar: 'قبول / رفض' },
};

/** Every interface of the back-office and the buttons it contains. */
export const PERMISSION_INTERFACES: PermissionInterface[] = [
  { id: 'dashboard',           label: { fr: 'Tableau de bord',          ar: 'لوحة القيادة' },   actions: ['view'] },
  { id: 'planner',             label: { fr: 'Planificateur',            ar: 'المخطط' },         actions: ['view', 'create', 'edit', 'delete', 'activate', 'complete', 'payments', 'print'] },
  { id: 'reservations',        label: { fr: 'Contrats',                 ar: 'العقود' },         actions: ['view', 'create', 'edit', 'delete', 'activate', 'complete', 'payments', 'print'] },
  { id: 'vehicles',            label: { fr: 'Véhicules',                ar: 'المركبات' },       actions: ['view', 'create', 'edit', 'delete'] },
  { id: 'maintenance',         label: { fr: 'Maintenance',              ar: 'الصيانة' },        actions: ['view', 'create', 'edit', 'delete'] },
  { id: 'clients',             label: { fr: 'Clients',                  ar: 'العملاء' },        actions: ['view', 'create', 'edit', 'delete'] },
  { id: 'agencies',            label: { fr: 'Agences',                  ar: 'الوكالات' },       actions: ['view', 'create', 'edit', 'delete'] },
  { id: 'team',                label: { fr: 'Équipe',                   ar: 'الفريق' },         actions: ['view', 'create', 'edit', 'delete', 'payments'] },
  { id: 'expenses',            label: { fr: 'Dépenses',                 ar: 'المصاريف' },       actions: ['view', 'create', 'edit', 'delete'] },
  { id: 'car-gains',           label: { fr: 'Bénéfices par véhicule',   ar: 'أرباح المركبات' }, actions: ['view', 'print'] },
  { id: 'reports',             label: { fr: 'Rapports',                 ar: 'التقارير' },       actions: ['view', 'print'] },
  { id: 'web-mgmt',            label: { fr: 'Gestion du site',          ar: 'إدارة الموقع' },   actions: ['view', 'create', 'edit', 'delete'] },
  { id: 'web-orders',          label: { fr: 'Commandes site',           ar: 'طلبات الموقع' },   actions: ['view', 'accept', 'delete'] },
  { id: 'protection-services', label: { fr: 'Protections & services',   ar: 'الحماية والخدمات' }, actions: ['view', 'create', 'edit', 'delete'] },
  { id: 'config',              label: { fr: 'Paramètres de l\'agence',  ar: 'إعدادات الوكالة' }, actions: ['view', 'edit'] },
];

/** Interfaces every logged-in account can open (its own profile/password). */
const ALWAYS_VISIBLE = new Set(['config']);

export const isAdminUser = (user: User | null | undefined): boolean => user?.role === 'admin';

/** Core check: may `user` do `action` in `iface`? */
export const hasPermission = (
  user: User | null | undefined,
  iface: string,
  action: PermissionAction = 'view',
): boolean => {
  if (!user) return false;
  if (isAdminUser(user)) return true;
  const granted = user.permissions?.[iface] || [];
  if (action === 'view') {
    // Being allowed any button of an interface implies being able to open it.
    return granted.length > 0 || ALWAYS_VISIBLE.has(iface);
  }
  return granted.includes(action);
};

/** Interfaces (tab ids) the user may open, in sidebar order. */
export const allowedTabs = (user: User | null | undefined): string[] =>
  PERMISSION_INTERFACES.map((i) => i.id).filter((id) => hasPermission(user, id, 'view'));

/** A full permission set (used by the "Tout cocher" button). */
export const allPermissions = (): Permissions =>
  Object.fromEntries(PERMISSION_INTERFACES.map((i) => [i.id, [...i.actions]]));

/** Normalises whatever came from the database into a clean Permissions map. */
export const normalizePermissions = (raw: unknown): Permissions => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Permissions = {};
  for (const iface of PERMISSION_INTERFACES) {
    const v = (raw as Record<string, unknown>)[iface.id];
    if (Array.isArray(v)) {
      const actions = v.filter((a): a is PermissionAction => iface.actions.includes(a as PermissionAction));
      if (actions.length) out[iface.id] = Array.from(new Set(actions));
    }
  }
  return out;
};

// ─── React context ────────────────────────────────────────────────────────────

interface PermissionsContextValue {
  user: User | null;
  isAdmin: boolean;
  can: (iface: string, action?: PermissionAction) => boolean;
}

const PermissionsContext = createContext<PermissionsContextValue>({
  user: null,
  isAdmin: false,
  // Outside a provider (public website, tests) nothing is restricted.
  can: () => true,
});

export const PermissionsProvider: React.FC<{ user: User | null; children: React.ReactNode }> = ({
  user,
  children,
}) => {
  const value = useMemo<PermissionsContextValue>(
    () => ({
      user,
      isAdmin: isAdminUser(user),
      can: (iface, action = 'view') => hasPermission(user, iface, action),
    }),
    [user],
  );
  return <PermissionsContext.Provider value={value}>{children}</PermissionsContext.Provider>;
};

export const usePermissions = () => useContext(PermissionsContext);

/**
 * Renders its children only when the current user has the permission.
 *   <Can on="vehicles" action="delete"><button …/></Can>
 */
export const Can: React.FC<{
  on: string;
  action?: PermissionAction;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}> = ({ on, action = 'view', children, fallback = null }) => {
  const { can } = usePermissions();
  return <>{can(on, action) ? children : fallback}</>;
};
