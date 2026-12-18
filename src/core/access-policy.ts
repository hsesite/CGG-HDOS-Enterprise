import type { ApiUser } from './api';

export const CREW_BASE_MODULES = ['dashboard', 'repository', 'inspection', 'hazard'] as const;

export const ROLES_REQUIRING_VERIFICATION = [
  'KTT',
  'SPT',
  'SPV',
  'Project Manager',
  'Superintendent',
  'Supervisor',
  'Foreman',
  'SPV HSE',
  'Foreman Safety',
  'PJO',
] as const;

export type HDOSModule =
  | 'dashboard' | 'inspection' | 'hazard' | 'pica' | 'incident'
  | 'repository' | 'contractor' | 'hse-statistics' | 'map' | 'ai' | 'sync' | 'settings';

export function isCggAdmin(user: ApiUser | null | undefined): boolean {
  return Boolean(user?.roles?.includes('Admin CGG'));
}

export function requiresRoleVerification(user: ApiUser | null | undefined): boolean {
  return Boolean(user?.roles?.some((role) =>
    (ROLES_REQUIRING_VERIFICATION as readonly string[]).includes(role)
  ));
}

/** Senior roles fail closed until the server confirms role verification. */
export function canAccessModule(user: ApiUser | null | undefined, module: HDOSModule): boolean {
  if (!user) return false;
  if (isCggAdmin(user)) return true;
  // The HSE register is a management database: only tenant Admins and Admin CGG may access it.
  if (module === 'hse-statistics') return Boolean(user.roles?.includes('Company Admin'));

  if (requiresRoleVerification(user) && user.roleVerified !== true) {
    return (CREW_BASE_MODULES as readonly string[]).includes(module);
  }

  const roles = user.roles || [];
  if (['KTT', 'SPT', 'SPV'].some((role) => roles.includes(role))) {
    return ['dashboard', 'repository', 'inspection', 'hazard', 'pica', 'incident', 'map', 'ai', 'sync'].includes(module);
  }
  if (roles.includes('Company Admin')) return ['dashboard', 'hse-statistics', 'repository', 'contractor', 'inspection', 'hazard', 'pica', 'incident', 'map', 'ai', 'sync', 'settings'].includes(module);
  if (['PJO', 'SPV HSE', 'Foreman Safety'].some((role) => roles.includes(role))) {
    return ['dashboard', 'repository', 'contractor', 'inspection', 'hazard', 'pica', 'incident', 'map', 'ai', 'sync'].includes(module);
  }
  if (roles.includes('Contractor')) {
    return ['dashboard', 'repository', 'contractor', 'inspection', 'hazard', 'pica', 'incident', 'map'].includes(module);
  }
  if (roles.includes('Subkon')) {
    return ['dashboard', 'repository', 'inspection', 'hazard', 'pica', 'incident', 'map'].includes(module);
  }
  if (roles.includes('Employee')) {
    return ['dashboard', 'repository', 'inspection', 'hazard', 'pica'].includes(module);
  }

  if (roles.includes('Project Manager')) return true;
  switch (module) {
    case 'dashboard': return true;
    case 'inspection': return ['KTT', 'SPT', 'SPV', 'Project Manager', 'Safety Officer'].some((role) => roles.includes(role));
    case 'hazard': return true;
    case 'pica': return ['KTT', 'Project Manager', 'Contractor PIC'].some((role) => roles.includes(role));
    case 'incident': return ['KTT', 'Project Manager', 'Paramedis', 'Safety Officer'].some((role) => roles.includes(role));
    case 'repository': return ['KTT', 'Project Manager'].some((role) => roles.includes(role));
    case 'contractor': return ['KTT', 'Project Manager', 'Contractor PIC'].some((role) => roles.includes(role));
    case 'hse-statistics': return false;
    case 'map': return true;
    case 'ai': return true;
    case 'sync': return true;
    case 'settings': return false;
    default: return false;
  }
}

export function canDownloadDocuments(user: ApiUser | null | undefined): boolean {
  return Boolean(user && (isCggAdmin(user) || user.companyCode?.trim().toUpperCase() === 'CGG'));
}

export function canManagePersonnel(user: ApiUser | null | undefined): boolean {
  return isCggAdmin(user);
}
