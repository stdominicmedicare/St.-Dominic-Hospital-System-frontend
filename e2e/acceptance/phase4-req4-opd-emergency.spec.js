/**
 * Phase 4 REQ-4 — OPD emergency route to ICU & Ambulance.
 */
import { test, expect } from '@playwright/test';
import {
  seedAcceptanceStaffAndStock,
  registerPatient,
  RUN_STAMP,
} from '../helpers/seed.js';
import { apiJson } from '../helpers/auth.js';

test.describe.configure({ mode: 'serial' });

let fx;
let patient;
let visitId;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  patient = await registerPatient(request, fx.tokens.doctor, {
    first_name: 'Phase4',
    last_name: `Em${RUN_STAMP}`,
    phone: `0388${String(RUN_STAMP).slice(-7)}`,
  });
  const checkIn = await apiJson(request, 'POST', '/api/hms/opd/check-in', {
    token: fx.tokens.doctor,
    data: {
      patient_id: patient.id,
      visit_type: 'new',
      chief_complaint: 'Chest pain / collapse',
      doctor_id: fx.ids?.doctor || undefined,
    },
  });
  expect(checkIn.status, JSON.stringify(checkIn.body)).toBeLessThan(300);
  visitId = checkIn.body.id;
  // Mark urgent so sorting + emergency defaults apply
  await apiJson(request, 'PATCH', `/api/hms/opd/${visitId}`, {
    token: fx.tokens.doctor,
    data: { is_urgent: true, status: 'waiting_doctor', doctor_id: fx.ids?.doctor },
  });
});

test('REQ-4 ICU transfer from OPD creates pending request + status', async ({ request }) => {
  const doctor = fx.tokens.doctor;
  const icu = await apiJson(request, 'POST', `/api/hms/opd/${visitId}/request-icu`, {
    token: doctor,
    data: {
      priority_level: 'critical',
      request_notes: 'Unstable vitals — needs ICU',
    },
  });
  expect(icu.status, JSON.stringify(icu.body)).toBeLessThan(300);
  expect(icu.body.request_status).toBe('pending');
  expect(icu.body.confirmation).toMatch(/ICU/i);

  const status = await apiJson(request, 'GET', `/api/hms/opd/${visitId}/emergency-status`, {
    token: doctor,
  });
  expect(status.status).toBe(200);
  expect(status.body.icu?.id).toBe(icu.body.id);
  expect(status.body.icu?.request_status).toBe('pending');
});

test('REQ-4 ambulance from OPD requires addresses and returns confirmation', async ({ request }) => {
  const doctor = fx.tokens.doctor;
  const bad = await apiJson(request, 'POST', `/api/hms/opd/${visitId}/request-ambulance`, {
    token: doctor,
    data: { from_address: '', to_address: '' },
  });
  expect(bad.status).toBe(400);

  const amb = await apiJson(request, 'POST', `/api/hms/opd/${visitId}/request-ambulance`, {
    token: doctor,
    data: {
      from_address: 'OPD triage bay',
      to_address: 'St Dominic Hospital ED',
      priority: 'High',
      pickup_landmark: 'Main gate',
      contact_phone: '03001234567',
      patient_condition: 'Chest pain',
    },
  });
  expect(amb.status, JSON.stringify(amb.body)).toBeLessThan(300);
  expect(amb.body.status).toBe('pending');
  expect(amb.body.confirmation).toMatch(/Ambulance/i);

  const status = await apiJson(request, 'GET', `/api/hms/opd/${visitId}/emergency-status`, {
    token: doctor,
  });
  expect(status.body.ambulance?.id).toBe(amb.body.id);
});
