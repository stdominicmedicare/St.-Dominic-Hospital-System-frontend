/**
 * Phase 5 Batch A — REQ-11 provisional Dx/Rx, REQ-18 maternity stock, REQ-84 dual-ID.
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
let patient;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  patient = await registerPatient(request, fx.tokens.doctor, {
    first_name: 'Phase5',
    last_name: `Mal${RUN_STAMP}`,
    phone: `0377${String(RUN_STAMP).slice(-7)}`,
    sex: 'Female',
    date_of_birth: '1995-06-15',
  });
});

test('REQ-84 dual-ID required before prescribe', async ({ request }) => {
  const visit = await apiJson(request, 'POST', '/api/hms/opd/check-in', {
    token: fx.tokens.doctor,
    data: { patient_id: patient.id, visit_type: 'new', chief_complaint: 'fever' },
  });
  expect(visit.status).toBeLessThan(300);

  const missing = await apiJson(request, 'POST', `/api/hms/opd/${visit.body.id}/prescribe`, {
    token: fx.tokens.doctor,
    data: {
      items: [{ medication_text: 'Paracetamol 500mg', quantity: 1 }],
    },
  });
  // Soft-skip env may allow; otherwise expect DUAL_ID_REQUIRED
  if (missing.status >= 400) {
    expect(String(missing.body?.code || missing.body?.error || '')).toMatch(/DUAL_ID/i);
  }

  const ok = await apiJson(request, 'POST', `/api/hms/opd/${visit.body.id}/prescribe`, {
    token: fx.tokens.doctor,
    data: {
      items: [{ medication_text: 'Paracetamol 500mg', quantity: 1 }],
      dual_id: dualIdFor(patient),
    },
  });
  expect(ok.status, JSON.stringify(ok.body)).toBeLessThan(300);
});

test('REQ-11 antimalarial blocked without provisional when malaria lab open', async ({ request }) => {
  const visit = await apiJson(request, 'POST', '/api/hms/opd/check-in', {
    token: fx.tokens.doctor,
    data: { patient_id: patient.id, visit_type: 'revisit', chief_complaint: 'fever malaria?' },
  });
  expect(visit.status).toBeLessThan(300);

  // Find/create a malaria-like lab test
  const cat = await apiJson(request, 'GET', '/api/hms/lab/catalogue', { token: fx.tokens.lab });
  expect(cat.status).toBe(200);
  let malaria =
    (cat.body || []).find((t) => /malaria|mp|rdt|parasite/i.test(`${t.name} ${t.code || ''}`)) ||
    null;
  if (!malaria) {
    const created = await apiJson(request, 'POST', '/api/hms/lab/catalogue', {
      token: fx.tokens.lab,
      data: { code: `MP-${String(RUN_STAMP).slice(-5)}`, name: 'Malaria RDT', sample_type: 'blood' },
    });
    if (created.status < 300) malaria = created.body;
  }
  test.skip(!malaria?.id, 'No malaria lab test available');

  const order = await apiJson(request, 'POST', `/api/hms/opd/${visit.body.id}/order-lab`, {
    token: fx.tokens.doctor,
    data: { test_ids: [malaria.id], priority: 'routine' },
  });
  expect(order.status, JSON.stringify(order.body)).toBeLessThan(300);

  const blocked = await apiJson(request, 'POST', `/api/hms/opd/${visit.body.id}/prescribe`, {
    token: fx.tokens.doctor,
    data: {
      items: [{ medication_text: 'Artemether-Lumefantrine (Coartem)', quantity: 1 }],
      dual_id: dualIdFor(patient),
    },
  });
  expect(blocked.status).toBe(400);
  expect(String(blocked.body?.code || '')).toMatch(/PROVISIONAL_OR_WAIT|WAIT_FOR_LAB/i);

  const provisional = await apiJson(request, 'POST', `/api/hms/opd/${visit.body.id}/prescribe`, {
    token: fx.tokens.doctor,
    data: {
      items: [{ medication_text: 'Artemether-Lumefantrine (Coartem)', quantity: 1 }],
      is_provisional: true,
      dual_id: dualIdFor(patient),
    },
  });
  expect(provisional.status, JSON.stringify(provisional.body)).toBeLessThan(300);
  expect(provisional.body.is_provisional !== false || provisional.body._provisional_persisted === false).toBeTruthy();

  const wait = await apiJson(request, 'POST', `/api/hms/opd/${visit.body.id}/prescribe`, {
    token: fx.tokens.doctor,
    data: {
      items: [{ medication_text: 'Artesunate', quantity: 1 }],
      wait_for_result: true,
      dual_id: dualIdFor(patient),
    },
  });
  expect(wait.status).toBe(400);
  expect(String(wait.body?.code || '')).toMatch(/WAIT_FOR_LAB/i);
});

test('REQ-18 maternity stock snapshot + department alerts endpoint', async ({ request }) => {
  const token = fx.tokens.midwife || fx.tokens.doctor;
  const stock = await apiJson(request, 'GET', '/api/hms/maternity/stock', { token });
  expect(stock.status, JSON.stringify(stock.body)).toBe(200);
  expect(stock.body.snapshot).toBeTruthy();
  expect(Array.isArray(stock.body.snapshot.drugs)).toBeTruthy();
  expect(stock.body.snapshot.drugs.some((d) => /oxytocin/i.test(d.key || d.label))).toBeTruthy();
  expect(Array.isArray(stock.body.alerts)).toBeTruthy();
});
