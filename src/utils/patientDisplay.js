/**
 * Shared patient name / DOB / age display helpers (REQ-85).
 * Keep list secondary lines consistent across HMS portals.
 */

export function ageFromDob(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age;
}

/** Prefer server-provided age when present. */
export function patientAge(patient) {
  if (!patient) return null;
  if (patient.age != null && patient.age !== '') {
    const n = Number(patient.age);
    return Number.isNaN(n) ? null : n;
  }
  return ageFromDob(patient.date_of_birth);
}

/** "DOB 2019-03-12 · 6y" (parts omitted when missing). */
export function formatDobAge(patient) {
  if (!patient) return '';
  const dob = patient.date_of_birth ? String(patient.date_of_birth).slice(0, 10) : '';
  const age = patientAge(patient);
  const parts = [];
  if (dob) parts.push(`DOB ${dob}`);
  if (age != null) parts.push(`${age}y`);
  return parts.join(' · ');
}

/**
 * Secondary line under a patient name in clinical lists.
 * @param {object} patient
 * @param {Array<string|null|undefined>} extra — e.g. anc_no, art_no, phone
 */
export function formatPatientSecondary(patient, extra = []) {
  const parts = [
    patient?.mrn || null,
    formatDobAge(patient) || null,
    ...extra.filter(Boolean),
  ].filter(Boolean);
  return parts.join(' · ') || '—';
}

/** Known-as display fragment for headers. */
export function formatKnownAs(patient) {
  const ka = patient?.known_as && String(patient.known_as).trim();
  return ka ? `known as ${ka}` : '';
}
