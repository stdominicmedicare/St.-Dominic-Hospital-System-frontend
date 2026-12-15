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

const HIV_LABEL_RE =
  /\b(hiv|hts|art\b|viral\s*load|\bvl\b|cd4|antiretroviral|serology\s*hiv)\b/i;
const HIV_CHARGE_CODE_RE = /^(HIV[-_]|ART[-_]|HTS[-_]|VL[-_]|CD4[-_])/i;

/** REQ-37 — detect HIV-coded lab/billing wording. */
export function isHivSensitiveLabel(text, code = null) {
  if (code && HIV_CHARGE_CODE_RE.test(String(code))) return true;
  return HIV_LABEL_RE.test(String(text || ''));
}

export function neutralLabTestLabel(name, allowed, code = null) {
  if (allowed || !name) return name;
  if (!isHivSensitiveLabel(name, code)) return name;
  return 'Special clinic laboratory test';
}

export function neutralChargeLabel(descriptionOrName, allowed, code = null) {
  if (allowed || !descriptionOrName) return descriptionOrName;
  if (!isHivSensitiveLabel(descriptionOrName, code)) return descriptionOrName;
  return 'Special clinic charge';
}
