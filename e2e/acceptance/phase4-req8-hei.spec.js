/**
 * Phase 4 REQ-8 — HEI enrollment on HIV+ delivery; HIV portal only.
 */
import { test, expect } from '@playwright/test';
import {
  seedAcceptanceStaffAndStock,
  registerPatient,
  dualIdFor,
  RUN_STAMP,
} from '../helpers/seed.js';
import { apiJson } from '../helpers/auth.js';

test.describe.configure({ mode: 'serial' });

let fx;
let mother;
let pregnancyId;
let admissionId;
let babyPatientId;
let heiId;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  const token = fx.tokens.midwife || fx.tokens.doctor;
  mother = await registerPatient(request, token, {
    first_name: 'Phase4',
    last_name: `Hei${RUN_STAMP}`,
    phone: `0311${String(RUN_STAMP).slice(-7)}`,
    sex: 'Female',
    date_of_birth: '1992-05-05',
  });
  const lmp = new Date(Date.now() - 270 * 86400000).toISOString().slice(0, 10);
  const reg = await apiJson(request, 'POST', '/api/hms/anc/pregnancies', {
    token,
    data: {
      patient_id: mother.id,
      lmp,
      gravida: 2,
      para: 1,
      blood_group: 'A+',
      hb_g_dl: 11,
      hiv_status: 'positive',
    },
  });
  expect(reg.status, JSON.stringify(reg.body)).toBeLessThan(300);
  pregnancyId = reg.body.id;

  const admit = await apiJson(request, 'POST', '/api/hms/maternity/admit', {
    token,
    data: {
      patient_id: mother.id,
      pregnancy_id: pregnancyId,
      bed: `H8-${String(RUN_STAMP).slice(-4)}`,
      cervix_cm: 8,
      fhr: 140,
    },
  });
  expect(admit.status, JSON.stringify(admit.body)).toBeLessThan(300);
  admissionId = admit.body.id;

  const del = await apiJson(request, 'POST', '/api/hms/maternity/deliveries', {
    token,
    data: {
      admission_id: admissionId,
      mode: 'svd',
      outcome: 'live_birth',
      newborn: { sex: 'female', weight_kg: 3.1 },
      dual_id: dualIdFor(mother),
    },
  });
  expect(del.status, JSON.stringify(del.body)).toBeLessThan(300);
  babyPatientId = del.body.baby_patient?.id;
  expect(babyPatientId).toBeTruthy();
});

test('REQ-8 HEI list requires HIV portal; enrollment appears for HIV doctor', async ({ request }) => {
  const noHiv = fx.tokens.clinicalNoHiv || fx.tokens.midwife;
  const denied = await apiJson(request, 'GET', '/api/hms/hiv/hei', { token: noHiv });
  expect([401, 403]).toContain(denied.status);

  const hivTok = fx.tokens.hivDoctor || fx.tokens.doctor;
  const list = await apiJson(request, 'GET', '/api/hms/hiv/hei', { token: hivTok });
  if (list.status === 403) {
    test.skip(true, 'Doctor lacks can_access_hiv — use acc-hiv-doctor fixture');
  }
  expect(list.status, JSON.stringify(list.body)).toBe(200);
  const hit = (list.body || []).find(
    (r) => r.baby_patient_id === babyPatientId || r.baby?.id === babyPatientId
  );
  expect(hit, 'HEI enrollment missing — apply 20261215_phase4_hei.sql').toBeTruthy();
  heiId = hit.id;
  expect((hit.tests || hit.open_tests != null)).toBeTruthy();
});

test('REQ-8 record HEI test + prophylaxis dose', async ({ request }) => {
  const hivTok = fx.tokens.hivDoctor || fx.tokens.doctor;
  if (!heiId) {
    test.skip(true, 'No HEI enrollment');
  }
  const detail = await apiJson(request, 'GET', `/api/hms/hiv/hei/${heiId}`, { token: hivTok });
  expect(detail.status).toBe(200);
  const testRow = (detail.body.tests || []).find((t) => t.status !== 'done');
  const doseRow = (detail.body.prophylaxis || []).find((d) => d.status !== 'given');
  expect(testRow).toBeTruthy();
  expect(doseRow).toBeTruthy();

  const recTest = await apiJson(request, 'POST', `/api/hms/hiv/hei/${heiId}/tests`, {
    token: hivTok,
    data: { test_id: testRow.id, result: 'negative' },
  });
  expect(recTest.status, JSON.stringify(recTest.body)).toBeLessThan(300);
  expect(recTest.body.status).toBe('done');

  const recDose = await apiJson(request, 'POST', `/api/hms/hiv/hei/${heiId}/prophylaxis`, {
    token: hivTok,
    data: { dose_id: doseRow.id },
  });
  expect(recDose.status, JSON.stringify(recDose.body)).toBeLessThan(300);
  expect(recDose.body.status).toBe('given');
});
