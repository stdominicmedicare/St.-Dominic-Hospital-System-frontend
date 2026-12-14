/**
 * Phase 5 Batches C–F — API smoke (doctor inbox, portal OTP, handoffs, linkage).
 */
import { test, expect } from '@playwright/test';
import { seedAcceptanceStaffAndStock, registerPatient, dualIdFor, RUN_STAMP } from '../helpers/seed.js';
import { apiJson } from '../helpers/auth.js';

test.describe.configure({ mode: 'serial' });

let fx;
let patient;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  patient = await registerPatient(request, fx.tokens.doctor, {
    first_name: 'P5CF',
    last_name: `Bch${RUN_STAMP}`,
    phone: `0399${String(RUN_STAMP).slice(-7)}`,
    sex: 'Female',
    date_of_birth: '1992-03-10',
  });
});

test('REQ-98 doctor inbox list', async ({ request }) => {
  const r = await apiJson(request, 'GET', '/api/hms/doctor/inbox', { token: fx.tokens.doctor });
  expect(r.status).toBeLessThan(300);
  expect(Array.isArray(r.body)).toBe(true);
});

test('REQ-100 portal activation issue', async ({ request }) => {
  const r = await apiJson(request, 'POST', `/api/hms/patients/${patient.id}/portal-activation`, {
    token: fx.tokens.clerk || fx.tokens.doctor,
    data: {},
  });
  expect(r.status).toBeLessThan(300);
  expect(r.body.activation_code).toBeTruthy();
});

test('REQ-101 OTP request (synthetic)', async ({ request }) => {
  const r = await apiJson(request, 'POST', '/api/auth/portal/otp/request', {
    data: { phone: patient.phone || '2330000000', channel: 'sms' },
  });
  expect(r.status).toBeLessThan(300);
  expect(r.body.synthetic_otp).toBeTruthy();
});

test('REQ-181 handoff create/list', async ({ request }) => {
  const created = await apiJson(request, 'POST', '/api/hms/handoffs', {
    token: fx.tokens.doctor,
    data: {
      sender_portal: 'opd',
      receiver_portal: 'lab',
      subject: `Handoff ${RUN_STAMP}`,
      body: 'phase5 cdef',
      urgency: 'routine',
    },
  });
  expect(created.status).toBeLessThan(300);
  const list = await apiJson(request, 'GET', '/api/hms/handoffs?portal=lab&direction=received', {
    token: fx.tokens.lab,
  });
  expect(list.status).toBeLessThan(300);
});

test('REQ-145 HIV linkage queue', async ({ request }) => {
  const list = await apiJson(request, 'GET', '/api/hms/hiv/linkage-queue', { token: fx.tokens.hiv });
  if (list.status === 403) test.skip(true, 'HIV token not in seed');
  expect(list.status).toBeLessThan(300);
});

test('REQ-176 specialist clinics', async ({ request }) => {
  const r = await apiJson(request, 'GET', '/api/hms/specialist/clinics', { token: fx.tokens.doctor });
  expect(r.status).toBeLessThan(300);
});

test('REQ-76 back-entry', async ({ request }) => {
  const r = await apiJson(request, 'POST', '/api/hms/back-entries', {
    token: fx.tokens.nurse || fx.tokens.doctor,
    data: {
      patient_id: patient.id,
      module: 'opd',
      event_occurred_at: new Date().toISOString(),
      summary: 'Downtime paper form',
      payload: { note: 'phase5' },
    },
  });
  expect(r.status).toBeLessThan(300);
});