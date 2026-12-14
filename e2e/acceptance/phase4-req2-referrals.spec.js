/**
 * Phase 4 REQ-2 — ANC/PNC doctor referral → OPD inbox → outcome back.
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
let referralId;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  mother = await registerPatient(request, fx.tokens.midwife || fx.tokens.doctor, {
    first_name: 'Phase4',
    last_name: `Ref${RUN_STAMP}`,
    phone: `0344${String(RUN_STAMP).slice(-7)}`,
    sex: 'Female',
    date_of_birth: '1994-08-20',
  });
});

test('REQ-2 ANC refer-doctor creates priority inbox entry', async ({ request }) => {
  const token = fx.tokens.midwife || fx.tokens.doctor;
  const lmp = new Date(Date.now() - 200 * 86400000).toISOString().slice(0, 10);
  const reg = await apiJson(request, 'POST', '/api/hms/anc/pregnancies', {
    token,
    data: {
      patient_id: mother.id,
      lmp,
      gravida: 1,
      para: 0,
      blood_group: 'A+',
      hb_g_dl: 10.5,
      hiv_status: 'negative',
    },
  });
  expect(reg.status, JSON.stringify(reg.body)).toBeLessThan(300);
  pregnancyId = reg.body.id;

  const created = await apiJson(request, 'POST', `/api/hms/anc/pregnancies/${pregnancyId}/refer-doctor`, {
    token,
    data: {
      reason: 'High BP / suspected pre-eclampsia',
      urgency: 'urgent',
    },
  });
  expect(created.status, JSON.stringify(created.body)).toBeLessThan(300);
  referralId = created.body.id;
  expect(referralId).toBeTruthy();
  expect(created.body.status).toBe('pending');
  expect(created.body.status_label).toMatch(/pending review/i);
  expect(created.body.source_module).toBe('anc');
  expect(created.body.patient_id).toBe(mother.id);

  const inbox = await apiJson(request, 'GET', '/api/hms/referrals/inbox', {
    token: fx.tokens.doctor,
  });
  expect(inbox.status).toBe(200);
  const hit = (inbox.body || []).find((r) => r.id === referralId);
  expect(hit).toBeTruthy();
  expect(hit.urgency).toBe('urgent');
  expect(hit.reason).toMatch(/pre-eclampsia/i);
  expect(hit.sender_id || hit.sender).toBeTruthy();
});

test('REQ-2 doctor accepts then completes; outcome visible to ANC', async ({ request }) => {
  const doctor = fx.tokens.doctor;
  const midwife = fx.tokens.midwife || doctor;

  const accepted = await apiJson(request, 'PATCH', `/api/hms/referrals/${referralId}`, {
    token: doctor,
    data: { status: 'accepted' },
  });
  expect(accepted.status, JSON.stringify(accepted.body)).toBeLessThan(300);
  expect(accepted.body.status).toBe('accepted');

  const reviewing = await apiJson(request, 'PATCH', `/api/hms/referrals/${referralId}`, {
    token: doctor,
    data: { status: 'in_review' },
  });
  expect(reviewing.status, JSON.stringify(reviewing.body)).toBeLessThan(300);
  expect(reviewing.body.status).toBe('in_review');

  const done = await apiJson(request, 'PATCH', `/api/hms/referrals/${referralId}`, {
    token: doctor,
    data: {
      status: 'completed',
      outcome: 'Seen in OPD — start antihypertensives; follow up in 3 days',
    },
  });
  expect(done.status, JSON.stringify(done.body)).toBeLessThan(300);
  expect(done.body.status).toBe('completed');
  expect(done.body.outcome).toMatch(/antihypertensives/i);

  const ancList = await apiJson(
    request,
    'GET',
    `/api/hms/anc/referrals?patient_id=${mother.id}&source_module=anc`,
    { token: midwife }
  );
  expect(ancList.status).toBe(200);
  const row = (ancList.body || []).find((r) => r.id === referralId);
  expect(row).toBeTruthy();
  expect(row.outcome).toMatch(/antihypertensives/i);
  expect(row.status_label).toMatch(/completed/i);
});

test('REQ-2 PNC refer-doctor creates inbox entry with referred status', async ({ request }) => {
  const token = fx.tokens.midwife || fx.tokens.doctor;
  const created = await apiJson(request, 'POST', '/api/hms/pnc/refer-doctor', {
    token,
    data: {
      patient_id: mother.id,
      mother_id: mother.id,
      reason: 'Heavy bleeding / fever',
      urgency: 'emergency',
    },
  });
  expect(created.status, JSON.stringify(created.body)).toBeLessThan(300);
  expect(created.body.source_module).toBe('pnc');
  expect(created.body.status_label).toMatch(/pending review/i);
  expect(created.body.urgency).toBe('emergency');

  const inbox = await apiJson(request, 'GET', '/api/hms/referrals/inbox', {
    token: fx.tokens.doctor,
  });
  expect(inbox.status).toBe(200);
  expect((inbox.body || []).some((r) => r.id === created.body.id)).toBeTruthy();
});
