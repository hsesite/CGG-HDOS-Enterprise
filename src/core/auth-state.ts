import { hseApi } from './api';
import type { ApiUser } from './api';

export class AuthState {
  static saveUser(user: ApiUser): void {
    localStorage.setItem('hdos_current_user', JSON.stringify(user));
    sessionStorage.removeItem('hdos_current_user');
  }

  static getUser(): ApiUser | null {
    try {
      const stored = localStorage.getItem('hdos_current_user') ?? sessionStorage.getItem('hdos_current_user');
      if (stored && !localStorage.getItem('hdos_current_user')) {
        localStorage.setItem('hdos_current_user', stored);
        sessionStorage.removeItem('hdos_current_user');
      }
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  }

  static clear(): void {
    localStorage.removeItem('hdos_current_user');
    sessionStorage.removeItem('hdos_current_user');
  }

  static hasPermission(permission: string): boolean {
    const user = this.getUser();
    if (!user) return false;

    // Elevated permissions must remain unavailable until the server has
    // verified the user's assigned position. Navigation/module guards are
    // not a substitute for the GAS authorization checks, but the client
    // must not advertise permissions that the backend will reject.
    const verificationRequiredRoles = [
      'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent',
      'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO',
    ];
    if (
      user.roleVerified !== true &&
      user.roles.some((role) => verificationRequiredRoles.includes(role))
    ) {
      return false;
    }

    const rolePermissions: Record<string, string[]> = {
      KTT: ['admin.permissions.read', 'inspection.read', 'inspection.create', 'inspection.update', 'hazard.read', 'hazard.create', 'hazard.update', 'incident.read', 'incident.create', 'incident.update'],
      'SPV HSE': ['inspection.read', 'inspection.create', 'inspection.update', 'hazard.read', 'hazard.create', 'hazard.update', 'pica.read', 'pica.create', 'pica.update', 'incident.read', 'incident.create'],
      'Foreman Safety': ['inspection.read', 'inspection.create', 'hazard.read', 'hazard.create', 'pica.read'],
      'Safety Officer': ['inspection.read', 'inspection.create', 'hazard.read', 'hazard.create'],
      'Contractor PIC': ['hazard.read', 'hazard.create', 'pica.read'],
      Employee: ['hazard.read', 'hazard.create'],
    };
    return user.roles.some((role) => rolePermissions[role]?.includes(permission) || false);
  }
}
