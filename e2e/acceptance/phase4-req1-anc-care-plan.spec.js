/**
 * Phase 4 REQ-1 — Block high-risk ANC auto-book; require care plan + shorter interval.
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

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  mother = await registerPatient(request, fx.tokens.midwife || fx.tokens.doctor, {
    first_name: 'Phase4',
    last_name: `Hr${RUN_STAMP}`,
    phone: `0366${String(RUN_STAMP).slice(-7)}`,
    sex: 'Female',
    date_of_birth: '1998-01-15',
  });
  const token = fx.tokens.midwife || fx.tokens.doctor;
  const lmp = new Date(Date.now() - 180 * 86400000).toISOString().slice(0, 10);
  const reg = await apiJson(request, 'POST', '/api/hms/anc/pregnancies', {
    token,
    data: {
      patient_id: mother.id,
      lmp,
      gravida: 1,
      para: 0,
      blood_group: 'O+',
      hb_g_dl: 11,
      hiv_status: 'negative',
    },
  });
  expect(reg.status, JSON.stringify(reg.body)).toBeLessThan(300);
  pregnancyId = reg.body.id;
});

test('REQ-1 high-risk without care plan is blocked', async ({ request }) => {
  const token = fx.tokens.midwife || fx.tokens.doctor;
  const blocked = await apiJson(request, 'POST', '/api/hms/anc/visits', {
    token,
    data: {
      pregnancy_id: pregnancyId,
      bp_systolic: 120,
      bp_diastolic: 80,
      hb_g_dl: 6.8,
    },
  });
  expect(blocked.status).toBe(400);
  expect(blocked.body?.code || '').toMatch(/CARE_PLAN/);
});

test('REQ-1 care plan with 7-day interval books shorter follow-up', async ({ request }) => {
  const token = fx.tokens.midwife || fx.tokens.doctor;
  const today = new Date().toISOString().slice(0, 10);
  const saved = await apiJson(request, 'POST', '/api/hms/anc/visits', {
    token,
    data: {
      pregnancy_id: pregnancyId,
      visit_date: today,
      bp_systolic: 120,
      bp_diastolic: 80,
      hb_g_dl: 6.8,
      care_plan_actions: 'Iron infusion review; repeat Hb',
      care_plan_interval_days: 7,
    },
  });
  expect(saved.status, JSON.stringify(saved.body)).toBeLessThan(300);
  expect(saved.body.high_risk?.high_risk).toBeTruthy();
  const next = saved.body.visit?.next_visit_date;
  expect(next).toBeTruthy();
  const span = Math.round(
    (new Date(`${next}T00:00:00Z`) - new Date(`${today}T00:00:00Z`)) / 86400000
  );
  expect(span).toBeLessThanOrEqual(14);
  expect(span).toBe(7);
  expect(saved.body.visit?.appointment_id || saved.body.appointment).toBeTruthy();
});

test('REQ-1 routine visit still auto-books ~28 days without care plan', async ({ request }) => {
  const token = fx.tokens.midwife || fx.tokens.doctor;
  // New low-risk pregnancy (normal Hb, no prior high_risk_reasons)
  const mom2 = await registerPatient(request, token, {
    first_name: 'Phase4',
    last_name: `Ok${RUN_STAMP}`,
    phone: `0377${String(RUN_STAMP).slice(-7)}`,
    sex: 'Female',
    date_of_birth: '1996-06-01',
  });
  const lmp = new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10);
  const reg = await apiJson(request, 'POST', '/api/hms/anc/pregnancies', {
    token,
    data: {
      patient_id: mom2.id,
      lmp,
      gravida: 1,
      para: 0,
      blood_group: 'B+',
      hb_g_dl: 12,
      hiv_status: 'negative',
    },
  });
  expect(reg.status).toBeLessThan(300);
  const today = new Date().toISOString().slice(0, 10);
  const saved = await apiJson(request, 'POST', '/api/hms/anc/visits', {
    token,
    data: {
      pregnancy_id: reg.body.id,
      visit_date: today,
      bp_systolic: 110,
      bp_diastolic: 70,
      hb_g_dl: 12,
    },
  });
  expect(saved.status, JSON.stringify(saved.body)).toBeLessThan(300);
  expect(saved.body.high_risk?.high_risk).toBeFalsy();
  const next = saved.body.visit?.next_visit_date;
  const span = Math.round(
    (new Date(`${next}T00:00:00Z`) - new Date(`${today}T00:00:00Z`)) / 86400000
  );
  expect(span).toBe(28);
});
