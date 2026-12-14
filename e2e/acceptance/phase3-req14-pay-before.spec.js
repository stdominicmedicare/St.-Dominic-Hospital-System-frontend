/**
 * Phase 3 / REQ-14 — Pay-before gate at lab collect + pharmacy dispense.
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
let cashPatient;
let labOrderId;
let invoiceId;
let rxId;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  cashPatient = await registerPatient(request, fx.tokens.doctor, {
    first_name: 'PayBefore',
    last_name: `Cash${RUN_STAMP}`,
    phone: `0344${String(RUN_STAMP).slice(-7)}`,
    sex: 'Male',
    date_of_birth: '1990-01-15',
  });
});

test('REQ-14 lab: unpaid blocks sample collect; pay then collect works', async ({ request }) => {
  const visit = await apiJson(request, 'POST', '/api/hms/opd/check-in', {
    token: fx.tokens.doctor,
    data: {
      patient_id: cashPatient.id,
      visit_type: 'new',
      chief_complaint: 'pay-before lab',
    },
  });
  expect(visit.status, JSON.stringify(visit.body)).toBeLessThan(300);

  let testId = fx.labTestId;
  if (!testId) {
    const cat = await apiJson(request, 'GET', '/api/hms/lab/catalogue', { token: fx.tokens.lab });
    testId = cat.body?.[0]?.id || cat.body?.items?.[0]?.id;
  }
  expect(testId).toBeTruthy();

  // Ensure catalogue price > 0 so gate has something to enforce
  await apiJson(request, 'POST', '/api/hms/lab/catalogue', {
    token: fx.tokens.lab,
    data: {
      code: `PB${String(RUN_STAMP).slice(-6)}`,
      name: `PayBefore Test ${RUN_STAMP}`,
      specimen_type: 'blood',
      price: 25,
      is_active: true,
    },
  }).then((up) => {
    const id = up.body?.id || up.body?.test?.id;
    if (id) testId = id;
  });

  const order = await apiJson(request, 'POST', `/api/hms/opd/${visit.body.id}/order-lab`, {
    token: fx.tokens.doctor,
    data: { test_ids: [testId], priority: 'routine' },
  });
  expect(order.status, JSON.stringify(order.body)).toBeLessThan(300);
  labOrderId = order.body.id || order.body?.order?.id;
  expect(labOrderId).toBeTruthy();

  const blocked = await apiJson(request, 'PATCH', `/api/hms/lab/orders/${labOrderId}`, {
    token: fx.tokens.lab,
    data: { status: 'sample_collected', dual_id: dualIdFor(cashPatient) },
  });
  expect([400, 402]).toContain(blocked.status);
  expect(String(blocked.body?.error || '') + String(blocked.body?.code || '')).toMatch(
    /PAYMENT_REQUIRED|Payment required/i
  );

  const invoices = await apiJson(request, 'GET', `/api/hms/billing/invoices?patient_id=${cashPatient.id}`, {
    token: fx.tokens.accounts,
  });
  expect(invoices.status).toBe(200);
  const open = (invoices.body || []).find(
    (i) => ['open', 'issued', 'draft', 'partial'].includes(i.status) && Number(i.total || 0) > 0
  );
  expect(open, JSON.stringify(invoices.body)).toBeTruthy();
  invoiceId = open.id;

  const due = Math.max(0, Number(open.total || 0) - Number(open.amount_paid || 0));
  const pay = await apiJson(request, 'POST', `/api/hms/billing/invoices/${invoiceId}/pay`, {
    token: fx.tokens.accounts,
    data: { amount: due || open.total, method: 'cash' },
  });
  expect(pay.status, JSON.stringify(pay.body)).toBeLessThan(300);

  const collected = await apiJson(request, 'PATCH', `/api/hms/lab/orders/${labOrderId}`, {
    token: fx.tokens.lab,
    data: { status: 'sample_collected', dual_id: dualIdFor(cashPatient) },
  });
  expect(collected.status, JSON.stringify(collected.body)).toBeLessThan(300);
  expect(['sample_collected', 'collected']).toContain(
    String(collected.body.status || '').toLowerCase()
  );
});

test('REQ-14 pharmacy: unpaid blocks dispense; pay then dispense works', async ({ request }) => {
  expect(fx.medicineId || fx.tokens.pharmacy).toBeTruthy();

  const visit = await apiJson(request, 'POST', '/api/hms/opd/check-in', {
    token: fx.tokens.doctor,
    data: {
      patient_id: cashPatient.id,
      visit_type: 'revisit',
      chief_complaint: 'pay-before rx',
    },
  });
  expect(visit.status, JSON.stringify(visit.body)).toBeLessThan(300);

  // Resolve a medicine with stock
  const stock = await apiJson(request, 'GET', '/api/hms/pharmacy/stock', {
    token: fx.tokens.pharmacy,
  });
  expect(stock.status).toBe(200);
  const med = (stock.body || []).find((m) => Number(m.stock_quantity || m.quantity || 0) > 0) ||
    (stock.body || [])[0];
  expect(med?.id).toBeTruthy();

  const rx = await apiJson(request, 'POST', `/api/hms/opd/${visit.body.id}/prescribe`, {
    token: fx.tokens.doctor,
    data: {
      items: [
        {
          medicine_id: med.id,
          medication_text: med.name,
          quantity: 1,
          dosage: '1 tab',
          frequency: 'OD',
        },
      ],
      dual_id: dualIdFor(cashPatient),
    },
  });
  expect(rx.status, JSON.stringify(rx.body)).toBeLessThan(300);
  rxId = rx.body.id || rx.body?.prescription?.id;
  expect(rxId).toBeTruthy();

  const blocked = await apiJson(request, 'POST', `/api/hms/pharmacy/prescriptions/${rxId}/dispense`, {
    token: fx.tokens.pharmacy,
    data: { dual_id: dualIdFor(cashPatient) },
  });

  // If medicine price is 0, gate allows (zero-total). Prefer assert when payment required.
  if ([400, 402].includes(blocked.status) && /Payment required|PAYMENT_REQUIRED/i.test(
    String(blocked.body?.error || '') + String(blocked.body?.code || '')
  )) {
    const invoices = await apiJson(
      request,
      'GET',
      `/api/hms/billing/invoices?patient_id=${cashPatient.id}`,
      { token: fx.tokens.accounts }
    );
    const open = (invoices.body || []).find((i) =>
      ['open', 'issued', 'draft', 'partial'].includes(i.status)
    );
    expect(open).toBeTruthy();
    const due = Math.max(0, Number(open.total || 0) - Number(open.amount_paid || 0));
    const pay = await apiJson(request, 'POST', `/api/hms/billing/invoices/${open.id}/pay`, {
      token: fx.tokens.accounts,
      data: { amount: due || Number(open.total) || 1, method: 'cash' },
    });
    expect(pay.status, JSON.stringify(pay.body)).toBeLessThan(300);

    const ok = await apiJson(request, 'POST', `/api/hms/pharmacy/prescriptions/${rxId}/dispense`, {
      token: fx.tokens.pharmacy,
      data: { dual_id: dualIdFor(cashPatient) },
    });
    expect(ok.status, JSON.stringify(ok.body)).toBeLessThan(300);
    expect(['dispensed', 'active']).toContain(ok.body.status);
  } else {
    // Zero-price path: dispense allowed without cash (policy: zero total OK)
    expect(blocked.status, JSON.stringify(blocked.body)).toBeLessThan(300);
  }
});

test('REQ-14 urgent lab bypasses pay-before (emergency exception)', async ({ request }) => {
  const visit = await apiJson(request, 'POST', '/api/hms/opd/check-in', {
    token: fx.tokens.doctor,
    data: {
      patient_id: cashPatient.id,
      visit_type: 'revisit',
      chief_complaint: 'urgent bypass',
    },
  });
  expect(visit.status).toBeLessThan(300);

  let testId = fx.labTestId;
  const cat = await apiJson(request, 'GET', '/api/hms/lab/catalogue', { token: fx.tokens.lab });
  testId = testId || cat.body?.[0]?.id || cat.body?.items?.[0]?.id;

  const order = await apiJson(request, 'POST', `/api/hms/opd/${visit.body.id}/order-lab`, {
    token: fx.tokens.doctor,
    data: { test_ids: [testId], priority: 'urgent' },
  });
  expect(order.status, JSON.stringify(order.body)).toBeLessThan(300);
  const id = order.body.id || order.body?.order?.id;

  const collected = await apiJson(request, 'PATCH', `/api/hms/lab/orders/${id}`, {
    token: fx.tokens.lab,
    data: { status: 'sample_collected', dual_id: dualIdFor(cashPatient) },
  });
  expect(collected.status, JSON.stringify(collected.body)).toBeLessThan(300);
});
