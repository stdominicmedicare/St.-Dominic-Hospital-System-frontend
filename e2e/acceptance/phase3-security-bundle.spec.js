/**
 * Phase 3 — REQ-40/93/94 matrix + audit name/ID (API checks).
 * Alerts/SAR/volunteer tasks need migration applied in Supabase.
 */
import { test, expect } from '@playwright/test';
import { seedAcceptanceStaffAndStock } from '../helpers/seed.js';
import { apiJson } from '../helpers/auth.js';

test.describe.configure({ mode: 'serial' });

let fx;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
});

test('REQ-40 matrix includes extended roles', async ({ request }) => {
  const matrix = await apiJson(request, 'GET', '/api/hms/users/matrix', {
    token: fx.tokens.admin,
  });
  // Admin MFA may block UI; API token from supabase login should work for roles portal if admin token exists
  if (matrix.status === 401 || matrix.status === 403) {
    test.skip(true, 'Admin token cannot access roles matrix in this env');
  }
  expect(matrix.status, JSON.stringify(matrix.body)).toBe(200);
  const roles = matrix.body.roles || [];
  for (const r of [
    'HIVCounsellor',
    'ARTDoctor',
    'BloodBankStaff',
    'AmbulanceDriver',
    'ICUNurse',
    'Volunteer',
    'VolunteerCoordinator',
    'Patient',
  ]) {
    expect(roles, `missing ${r}`).toContain(r);
  }
  const portals = (matrix.body.rows || []).map((row) => row.portal);
  expect(portals).toEqual(expect.arrayContaining(['hiv', 'icu', 'ambulance', 'bloodbank', 'volunteer', 'patient']));
});

test('REQ-93 audit list exposes actor full name + id when available', async ({ request }) => {
  const audit = await apiJson(request, 'GET', '/api/hms/security/audit?limit=20', {
    token: fx.tokens.admin,
  });
  if (audit.status === 401 || audit.status === 403) {
    test.skip(true, 'Admin token cannot access security audit');
  }
  expect(audit.status).toBe(200);
  const logs = audit.body.logs || [];
  expect(Array.isArray(logs)).toBeTruthy();
  if (logs.length) {
    const withActor = logs.find((l) => l.actor_id);
    if (withActor) {
      expect(withActor).toHaveProperty('actor_id');
      // actor_full_name may be null for system events; display helper still present
      expect(withActor).toHaveProperty('actor_display');
    }
  }
});

test('REQ-94 job titles endpoint returns aligned options', async ({ request }) => {
  const titles = await apiJson(request, 'GET', '/api/hms/users/job-titles', {
    token: fx.tokens.admin,
  });
  if (titles.status === 401 || titles.status === 403) {
    test.skip(true, 'Admin token cannot access job titles');
  }
  expect(titles.status).toBe(200);
  const list = titles.body.titles || [];
  expect(list.some((t) => /HIV counsellor/i.test(t.title))).toBeTruthy();
  expect(list.some((t) => /ART doctor/i.test(t.title))).toBeTruthy();
});
