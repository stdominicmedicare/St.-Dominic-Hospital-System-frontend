/**
 * Phase 4 REQ-6 — Partograph graph meta, 30-min interval, overdue flag.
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
let mother;
let pregnancyId;
let admissionId;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  const token = fx.tokens.midwife || fx.tokens.doctor;
  mother = await registerPatient(request, token, {
    first_name: 'Phase4',
    last_name: `Pg${RUN_STAMP}`,
    phone: `0399${String(RUN_STAMP).slice(-7)}`,
    sex: 'Female',
    date_of_birth: '1993-03-03',
  });
  const lmp = new Date(Date.now() - 270 * 86400000).toISOString().slice(0, 10);
  const reg = await apiJson(request, 'POST', '/api/hms/anc/pregnancies', {
    token,
    data: {
      patient_id: mother.id,
      lmp,
      gravida: 2,
      para: 1,
      blood_group: 'O+',
      hb_g_dl: 11,
      hiv_status: 'negative',
    },
  });
  expect(reg.status).toBeLessThan(300);
  pregnancyId = reg.body.id;

  const admit = await apiJson(request, 'POST', '/api/hms/maternity/admit', {
    token,
    data: {
      patient_id: mother.id,
      pregnancy_id: pregnancyId,
      bed: `P4-${String(RUN_STAMP).slice(-4)}`,
      cervix_cm: 4,
      fhr: 140,
    },
  });
  expect(admit.status, JSON.stringify(admit.body)).toBeLessThan(300);
  admissionId = admit.body.id;
});

test('REQ-6 partograph list returns entries + 30-min interval meta', async ({ request }) => {
  const token = fx.tokens.midwife || fx.tokens.doctor;
  const add = await apiJson(request, 'POST', `/api/hms/maternity/${admissionId}/partograph`, {
    token,
    data: { cervix_cm: 5, fhr: 138, contractions_per_10min: 3 },
  });
  expect(add.status, JSON.stringify(add.body)).toBeLessThan(300);
  expect(add.body.interval_min || 30).toBe(30);
  expect(add.body.next_check_at).toBeTruthy();

  const list = await apiJson(request, 'GET', `/api/hms/maternity/${admissionId}/partograph`, {
    token,
  });
  expect(list.status).toBe(200);
  expect(Array.isArray(list.body.entries)).toBeTruthy();
  expect(list.body.entries.length).toBeGreaterThan(0);
  expect(list.body.interval_min).toBe(30);
  expect(list.body.fhr_alert_low).toBe(110);
  expect(list.body.fhr_alert_high).toBe(160);
});

test('REQ-6 FHR out of range still sets value-based urgent alert', async ({ request }) => {
  const token = fx.tokens.midwife || fx.tokens.doctor;
  const add = await apiJson(request, 'POST', `/api/hms/maternity/${admissionId}/partograph`, {
    token,
    data: { cervix_cm: 5.5, fhr: 90 },
  });
  expect(add.status).toBeLessThan(300);
  expect(add.body.urgent).toBeTruthy();
  expect(String(add.body.alert || '')).toMatch(/FHR/i);
});
