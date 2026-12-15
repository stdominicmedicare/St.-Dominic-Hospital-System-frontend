/**
 * Easy NI Batch 2 — REQ-51, 52, 55, 56
 * ANC booking-test checklist + urine protein; maternity newborn care + third-stage/vitals.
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
let mom;
let pregnancyId;
let admissionId;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  mom = await registerPatient(request, fx.tokens.midwife, {
    first_name: 'EasyNi',
    last_name: `B2${RUN_STAMP}`,
    phone: `0362${String(RUN_STAMP).slice(-7)}`,
    date_of_birth: '1994-04-04',
  });
});

test('REQ-51 booking-test checklist pending/done on pregnancy', async ({ request }) => {
  const preg = await apiJson(request, 'POST', '/api/hms/anc/pregnancies', {
    token: fx.tokens.midwife,
    data: {
      patient_id: mom.id,
      lmp: '2026-03-01',
      gravida: 1,
      para: 0,
      blood_group: 'O+',
      hb_g_dl: 11.2,
    },
  });
  expect(preg.status, JSON.stringify(preg.body)).toBeLessThan(300);
  pregnancyId = preg.body.id || preg.body.pregnancy?.id;
  expect(pregnancyId).toBeTruthy();

  const tests = preg.body.booking_tests || {};
  expect(tests.blood_group).toBe('done');
  expect(tests.hb).toBe('done');
  expect(tests.syphilis === 'pending' || tests.syphilis == null || tests.syphilis === 'pending').toBeTruthy();

  const patched = await apiJson(request, 'PATCH', `/api/hms/anc/pregnancies/${pregnancyId}`, {
    token: fx.tokens.midwife,
    data: {
      booking_tests: {
        syphilis: 'done',
        hep_b: 'done',
        hiv: 'done',
        urine: 'done',
      },
    },
  });
  expect(patched.status, JSON.stringify(patched.body)).toBeLessThan(300);
  const bt = patched.body.booking_tests || {};
  expect(bt.syphilis).toBe('done');
  expect(bt.hep_b).toBe('done');
  expect(bt.hiv).toBe('done');
  expect(bt.urine).toBe('done');
  expect(bt.blood_group).toBe('done');
});

test('REQ-52 urine protein on ANC visit', async ({ request }) => {
  expect(pregnancyId).toBeTruthy();
  const visit = await apiJson(request, 'POST', '/api/hms/anc/visits', {
    token: fx.tokens.midwife,
    data: {
      pregnancy_id: pregnancyId,
      bp_systolic: 118,
      bp_diastolic: 76,
      weight_kg: 62,
      urine_protein: '1+',
      next_visit_date: '2026-12-30',
    },
  });
  expect(visit.status, JSON.stringify(visit.body)).toBeLessThan(300);
  expect(visit.body.visit?.urine_protein || visit.body.urine_protein).toBe('1+');

  const history = await apiJson(request, 'GET', `/api/hms/anc/pregnancies/${pregnancyId}/visits`, {
    token: fx.tokens.midwife,
  });
  expect(history.status).toBe(200);
  const rows = Array.isArray(history.body) ? history.body : [];
  expect(rows.some((v) => v.urine_protein === '1+')).toBeTruthy();
});

test('REQ-55/56 delivery newborn care + third-stage + maternal vitals', async ({ request }) => {
  const admit = await apiJson(request, 'POST', '/api/hms/maternity/admit', {
    token: fx.tokens.midwife,
    data: {
      patient_id: mom.id,
      pregnancy_id: pregnancyId,
      bed: 'L-B2',
      cervix_cm: 4,
      fhr: 140,
    },
  });
  expect(admit.status, JSON.stringify(admit.body)).toBeLessThan(300);
  admissionId = admit.body.id || admit.body.admission?.id;
  expect(admissionId).toBeTruthy();

  const del = await apiJson(request, 'POST', '/api/hms/maternity/deliveries', {
    token: fx.tokens.midwife,
    data: {
      admission_id: admissionId,
      mode: 'svd',
      outcome: 'live_birth',
      attendant: 'acc-midwife',
      blood_loss_ml: 250,
      placenta_complete: true,
      third_stage_oxytocin: true,
      third_stage_cct: true,
      third_stage_uterine_massage: true,
      third_stage_notes: 'AMTSL complete',
      mother_post_bp_systolic: 110,
      mother_post_bp_diastolic: 70,
      mother_post_pulse: 88,
      mother_post_temp_c: 36.8,
      skip_dual_id: true,
      newborn: {
        sex: 'female',
        weight_kg: 3.1,
        apgar_1: 8,
        apgar_5: 9,
        bcg_given: true,
        opv0_given: true,
        vitamin_k_given: true,
        eye_care_given: true,
        breastfeeding_initiated: true,
        kangaroo_care: true,
      },
    },
  });
  expect(del.status, JSON.stringify(del.body)).toBeLessThan(300);

  const delivery = del.body.delivery || {};
  expect(delivery.third_stage_oxytocin).toBe(true);
  expect(delivery.third_stage_cct).toBe(true);
  expect(delivery.third_stage_uterine_massage).toBe(true);
  expect(delivery.mother_post_bp_systolic).toBe(110);
  expect(delivery.mother_post_pulse).toBe(88);

  const nb = del.body.newborn || {};
  expect(nb.vitamin_k_given).toBe(true);
  expect(nb.eye_care_given).toBe(true);
  expect(nb.breastfeeding_initiated).toBe(true);
  expect(nb.kangaroo_care).toBe(true);
  expect(nb.bcg_given).toBe(true);
  expect(nb.opv0_given).toBe(true);
  expect(del.body.baby_patient?.id || nb.linked_patient_id).toBeTruthy();
});
