/**
 * Vocabulaire des catégories de la check-list d'inspection.
 *
 * L'interface groupe les points sous trois clés françaises (securite,
 * equipements, confort). Une version précédente du script SQL semait des clés
 * anglaises (security, equipment, comfort, cleanliness) : la check-list de
 * départ s'affichait alors vide. Les deux vocabulaires sont donc acceptés.
 */
export type ChecklistGroup = 'securite' | 'equipements' | 'confort';
export type InspectionCategory = 'security' | 'equipment' | 'comfort' | 'cleanliness';

const GROUPS: Record<string, ChecklistGroup> = {
  securite: 'securite',
  'sécurité': 'securite',
  security: 'securite',
  equipements: 'equipements',
  equipement: 'equipements',
  'équipements': 'equipements',
  equipment: 'equipements',
  confort: 'confort',
  comfort: 'confort',
  proprete: 'confort',
  'propreté': 'confort',
  cleanliness: 'confort',
};

const norm = (category?: string | null) => (category || '').trim().toLowerCase();

/** Groupe d'affichage d'un point de contrôle (inconnu ⇒ « confort »). */
export const checklistGroup = (category?: string | null): ChecklistGroup =>
  GROUPS[norm(category)] ?? 'confort';

/** Catégorie du type `InspectionItem` à partir de la valeur stockée en base. */
export const inspectionCategory = (category?: string | null): InspectionCategory => {
  const c = norm(category);
  if (c === 'cleanliness' || c === 'proprete' || c === 'propreté') return 'cleanliness';
  const g = GROUPS[c];
  if (g === 'securite') return 'security';
  if (g === 'equipements') return 'equipment';
  if (g === 'confort') return 'comfort';
  return 'cleanliness';
};
