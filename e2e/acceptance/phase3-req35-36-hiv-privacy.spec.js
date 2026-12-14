/**
 * Phase 3 / REQ-35 + REQ-36 — HIV field masking & appointment privacy.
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
let hivPatient;
let pregnancyId;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  mother = await registerPatient(request, fx.tokens.midwife || fx.tokens.doctor, {
    first_name: 'HivMask',
    last_name: `Anc${RUN_STAMP}`,
    phone: `0355${String(RUN_STAMP).slice(-7)}`,
    sex: 'Female',
    date_of_birth: '1992-06-01',
  });
  hivPatient = await registerPatient(request, fx.tokens.hivDoctor || fx.tokens.doctor, {
    first_name: 'Special',
    last_name: `Clinic${RUN_STAMP}`,
    phone: `0356${String(RUN_STAMP).slice(-7)}`,
    sex: 'Male',
    date_of_birth: '1988-03-20',
  });
});

test('REQ-35 ANC masks HIV status without can_access_hiv', async ({ request }) => {
  const tokenWith = fx.tokens.hivDoctor || fx.tokens.admin;
  const tokenWithout = fx.tokens.clinicalNoHiv || fx.tokens.accounts;

  const lmp = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
  const reg = await apiJson(request, 'POST', '/api/hms/anc/pregnancies', {
    token: fx.tokens.midwife || fx.tokens.doctor,
    data: {
      patient_id: mother.id,
      lmp,
      gravida: 1,
      para: 0,
      blood_group: 'A+',
      hb_g_dl: 11,
      hiv_status: 'negative',
    },
  });
  expect(reg.status, JSON.stringify(reg.body)).toBeLessThan(300);
  pregnancyId = reg.body.id;

  const noHiv = await apiJson(request, 'GET', `/api/hms/anc/pregnancies?patient_id=${mother.id}`, {
    token: tokenWithout,
  });
  expect(noHiv.status).toBe(200);
  const rowNo = (noHiv.body || []).find((r) => r.id === pregnancyId);
  expect(rowNo).toBeTruthy();
  expect(rowNo.hiv_status).toBeNull();
  expect(rowNo.hiv_restricted).toBeTruthy();

  const withHiv = await apiJson(request, 'GET', `/api/hms/anc/pregnancies?patient_id=${mother.id}`, {
    token: tokenWith,
  });
  expect(withHiv.status).toBe(200);
  const rowYes = (withHiv.body || []).find((r) => r.id === pregnancyId);
  expect(rowYes).toBeTruthy();
  expect(String(rowYes.hiv_status || '').toLowerCase()).toContain('neg');
});

test('REQ-36 appointments: Special clinic label; phone hidden without HIV flag', async ({
  request,
}) => {
  const slot = new Date(Date.now() + 2 * 86400000);
  slot.setHours(10, 0, 0, 0);

  const book = await apiJson(request, 'POST', '/api/hms/appointments', {
    token: fx.tokens.hivDoctor || fx.tokens.clerk || fx.tokens.doctor,
    data: {
      patient_id: hivPatient.id,
      clinic: 'hiv',
      slot_start: slot.toISOString(),
      scheduled_at: slot.toISOString(),
      reason: 'ART refill',
      reminder_phone: hivPatient.phone || '0300111222',
      reminder_sms: false,
    },
  });
  expect(book.status, JSON.stringify(book.body)).toBeLessThan(300);
  const apptId = book.body.id;

  const date = slot.toISOString().slice(0, 10);
  const asAccounts = await apiJson(
    request,
    'GET',
    `/api/hms/appointments?date=${date}&clinic=hiv`,
    { token: fx.tokens.accounts }
  );
  expect(asAccounts.status).toBe(200);
  const row = (asAccounts.body || []).find((r) => r.id === apptId);
  expect(row).toBeTruthy();
  expect(row.clinic_label).toBe('Special clinic');
  expect(row.patient?.phone).toBeFalsy();
  expect(row.reminder_phone).toBeFalsy();
  expect(String(row.patient?.full_name || '')).not.toMatch(/Special Clinic/i);

  const asHiv = await apiJson(request, 'GET', `/api/hms/appointments?date=${date}&clinic=hiv`, {
    token: fx.tokens.hivDoctor,
  });
  expect(asHiv.status).toBe(200);
  const full = (asHiv.body || []).find((r) => r.id === apptId);
  expect(full).toBeTruthy();
  expect(full.clinic_label).toBe('Special clinic');
  expect(full.patient?.phone || full.reminder_phone).toBeTruthy();
  expect(String(full.patient?.full_name || '')).toMatch(/Special/i);
});
