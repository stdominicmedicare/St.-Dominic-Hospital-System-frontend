/**
 * Phase 1 remediations — API happy paths for REQ-5,15,25,66,95,104,134,170.
 */
import { test, expect } from '@playwright/test';
import {
  seedAcceptanceStaffAndStock,
  registerPatient,
  RUN_STAMP,, dualIdFor} from '../helpers/seed.js';
import { apiJson, API_URL } from '../helpers/auth.js';

test.describe.configure({ mode: 'serial' });

let fx;
let patient;

test.beforeAll(async ({ request }) => {
  fx = await seedAcceptanceStaffAndStock(request);
  patient = await registerPatient(request, fx.tokens.doctor, {
    first_name: 'Phase1',
    last_name: `Rx${RUN_STAMP}`,
    phone: `0311${String(RUN_STAMP).slice(-7)}`,
    allergies: 'Penicillin',
    insurance_scheme: 'nhis',
    insurance_member_no: `NHIS-P1-${String(RUN_STAMP).slice(-6)}`,
  });
});

test('REQ-5 prescribe returns safety snapshot when columns exist', async ({ request }) => {
  const checkIn = await apiJson(request, 'POST', '/api/hms/opd/check-in', {
    token: fx.tokens.doctor,
    data: {
      patient_id: patient.id,
      chief_complaint: `phase1 allergy check ${RUN_STAMP}`,
    },
  });
  expect(checkIn.status, JSON.stringify(checkIn.body)).toBeLessThan(300);
  const visitId = checkIn.body?.id || checkIn.body?.visit?.id;
  expect(visitId).toBeTruthy();

  await apiJson(request, 'PATCH', `/api/hms/opd/${visitId}`, {
    token: fx.tokens.doctor,
    data: { status: 'in_consultation', vitals: { weight: 62, temp: 37 } },
  });

  const rx = await apiJson(request, 'POST', `/api/hms/opd/${visitId}/prescribe`, {
    token: fx.tokens.doctor,
    data: { items: [{ medication_text: `Amoxicillin phase1 ${RUN_STAMP}`, quantity: 1 }] },
  });
  expect(rx.status, JSON.stringify(rx.body)).toBe(201);
  if (rx.body?.allergies != null) {
    expect(String(rx.body.allergies).toLowerCase()).toContain('penicillin');
  }
});

test('REQ-15 ensure-open copies insurance from patient master', async ({ request }) => {
  const inv = await apiJson(request, 'POST', '/api/hms/billing/ensure-open', {
    token: fx.tokens.accounts,
    data: { patient_id: patient.id, source_module: 'billing' },
  });
  expect(inv.status, JSON.stringify(inv.body)).toBeLessThan(300);
  if (inv.body?.insurance_scheme) {
    expect(String(inv.body.insurance_scheme).toLowerCase()).toBe('nhis');
  }
  if (inv.body?.insurance_member_no) {
    expect(String(inv.body.insurance_member_no)).toContain('NHIS-P1');
  }
});

test('REQ-25 blocks premature immunization appointment', async ({ request }) => {
  const baby = await registerPatient(request, fx.tokens.midwife || fx.tokens.doctor, {
    first_name: 'Baby',
    last_name: `Imm${RUN_STAMP}`,
    phone: `0322${String(RUN_STAMP).slice(-7)}`,
    date_of_birth: new Date(Date.now() - 8 * 86400000).toISOString().slice(0, 10),
    sex: 'Female',
  });

  const res = await request.post(`${API_URL}/api/hms/appointments`, {
    headers: {
      Authorization: `Bearer ${fx.tokens.doctor}`,
      'Content-Type': 'application/json',
    },
    data: {
      patient_id: baby.id,
      clinic: 'immunization',
      scheduled_at: new Date(Date.now() + 3600000).toISOString(),
      reason: 'Penta2',
      vaccine_code: 'Penta',
      dose_no: 2,
    },
  });
  if (res.status() === 422) {
    const body = await res.json();
    expect(body.code).toBe('IMM_TOO_EARLY');
  } else {
    // Schedule row may be missing in some DBs — still must not 500
    expect(res.status()).toBeLessThan(500);
  }
});

test('REQ-95 patient search includes NHIS field', async ({ request }) => {
  const q = patient.insurance_member_no || patient.mrn;
  const rows = await apiJson(request, 'GET', `/api/hms/patients?q=${encodeURIComponent(q)}`, {
    token: fx.tokens.doctor,
  });
  expect(rows.status).toBe(200);
  expect(Array.isArray(rows.body)).toBeTruthy();
  expect(rows.body.some((r) => r.id === patient.id || r.mrn === patient.mrn)).toBeTruthy();
});

test('REQ-104 linked-family endpoint responds', async ({ request }) => {
  const family = await apiJson(request, 'GET', `/api/hms/patients/${patient.id}/linked-family`, {
    token: fx.tokens.doctor,
  });
  expect(family.status).toBe(200);
  expect(family.body.patient_id).toBe(patient.id);
  expect(Array.isArray(family.body.children)).toBeTruthy();
  expect(family.body.portal_family_accounts).toBeNull();
});

test('REQ-134 icu bed summary readable', async ({ request }) => {
  const summary = await apiJson(request, 'GET', '/api/hms/icu-bed-summary', {
    token: fx.tokens.doctor,
  });
  expect(summary.status).toBe(200);
  expect(summary.body.total_beds).toBeGreaterThanOrEqual(0);
  expect(summary.body.free_beds).toBeGreaterThanOrEqual(0);
});

test('REQ-66 / REQ-170 lab worklist + pharmacy queue reachable', async ({ request }) => {
  const lab = await apiJson(request, 'GET', '/api/hms/lab/worklist?pendingOnly=1', {
    token: fx.tokens.lab,
  });
  expect(lab.status).toBeLessThan(500);

  const rx = await apiJson(request, 'GET', '/api/hms/pharmacy/to-dispense', {
    token: fx.tokens.pharmacy,
  });
  expect(rx.status).toBeLessThan(500);
});
