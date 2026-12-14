/**
 * REQ-35 / REQ-36 — client-side HIV display helpers (API also redacts).
 */
import { getFlags } from '../permissions/hmsPermissions';

export function canAccessHiv(profile, role) {
  return (
    Boolean(getFlags(profile).can_access_hiv) ||
    role === 'Administrator' ||
    role === 'Admin'
  );
}

export function appointmentClinicLabel(clinic) {
  const key = String(clinic || '').toLowerCase().trim();
  if (key === 'hiv' || key === 'hts' || key === 'art') return 'Special clinic';
  return (clinic || 'opd').toUpperCase();
}

export function displayHivStatus(value, { canAccessHiv: allowed, restricted } = {}) {
  if (!allowed || restricted) return 'Restricted';
  return value || '—';
}
