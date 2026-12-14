/**
 * Phase 4 REQ-3 — Unverified label, critical notify trail, requester in-app notify.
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
let patient;
let orderId;
let itemId;
let criticalLow;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  patient = await registerPatient(request, fx.tokens.doctor, {
    first_name: 'Phase4',
    last_name: `Lab${RUN_STAMP}`,
    phone: `0355${String(RUN_STAMP).slice(-7)}`,
  });

  const cat = await apiJson(request, 'GET', '/api/hms/lab/catalogue', { token: fx.tokens.lab });
  const tests = Array.isArray(cat.body) ? cat.body : [];
  let testRow = tests.find((t) => t.critical_low != null || t.critical_high != null) || tests[0];
  expect(testRow?.id).toBeTruthy();
  criticalLow = testRow.critical_low != null ? Number(testRow.critical_low) : 0;

  // Ensure critical thresholds exist for the test
  if (testRow.critical_low == null && testRow.critical_high == null) {
    const upsert = await apiJson(request, 'POST', '/api/hms/lab/catalogue', {
      token: fx.tokens.lab,
      data: {
        code: testRow.code || `CRIT${RUN_STAMP}`,
        name: testRow.name || 'Critical demo',
        critical_low: 2,
        critical_high: 20,
        ref_low: 4,
        ref_high: 12,
        price: 10,
      },
    });
    expect(upsert.status).toBeLessThan(300);
    testRow = upsert.body;
    criticalLow = 2;
  }

  const order = await apiJson(request, 'POST', '/api/hms/lab/orders', {
    token: fx.tokens.doctor,
    data: {
      patient_id: patient.id,
      test_ids: [testRow.id],
      source: 'opd',
      priority: 'urgent',
    },
  });
  expect(order.status, JSON.stringify(order.body)).toBeLessThan(300);
  orderId = order.body.id;
  itemId = order.body.items?.[0]?.id;
  expect(itemId).toBeTruthy();
});

test('REQ-3 enter critical result shows Unverified; notify trail required before send', async ({
  request,
}) => {
  const lab = fx.tokens.lab;
  const value = criticalLow != null ? Number(criticalLow) - 1 : 1;

  const entered = await apiJson(request, 'POST', `/api/hms/lab/items/${itemId}/result`, {
    token: lab,
    data: { value },
  });
  expect(entered.status, JSON.stringify(entered.body)).toBeLessThan(300);
  expect(entered.body.is_critical).toBeTruthy();
  expect(entered.body.locked).toBeFalsy();

  const work = await apiJson(request, 'GET', '/api/hms/lab/worklist?all=1', { token: lab });
  expect(work.status).toBe(200);
  const row = (work.body || []).find((o) => o.id === orderId);
  expect(row).toBeTruthy();
  expect(row.display_status || row.status).toMatch(/Unverified|result_entered/i);

  const sendBlocked = await apiJson(request, 'POST', `/api/hms/lab/orders/${orderId}/send`, {
    token: lab,
    data: {},
  });
  expect([400, 503]).toContain(sendBlocked.status);
  expect(String(sendBlocked.body?.code || sendBlocked.body?.error || '')).toMatch(
    /CRITICAL_NOTIFY|MIGRATION|critical/i
  );
});

test('REQ-3 critical notify + verify notifies requester in-app', async ({ request }) => {
  const lab = fx.tokens.lab;
  const doctor = fx.tokens.doctor;

  const notify = await apiJson(request, 'POST', `/api/hms/lab/items/${itemId}/critical-notify`, {
    token: lab,
    data: {
      notified_name: 'Acceptance Doctor',
      channel: 'phone',
      read_back_confirmed: true,
      notes: 'Read back haemoglobin critical',
    },
  });
  expect(notify.status, JSON.stringify(notify.body)).toBeLessThan(300);
  expect(notify.body.read_back_confirmed).toBeTruthy();

  const verify = await apiJson(request, 'POST', `/api/hms/lab/items/${itemId}/verify`, {
    token: lab,
    data: {},
  });
  expect(verify.status, JSON.stringify(verify.body)).toBeLessThan(300);
  expect(verify.body.locked).toBeTruthy();

  const send = await apiJson(request, 'POST', `/api/hms/lab/orders/${orderId}/send`, {
    token: lab,
    data: {},
  });
  expect(send.status, JSON.stringify(send.body)).toBeLessThan(300);

  const notes = await apiJson(request, 'GET', '/api/hms/notifications', { token: doctor });
  expect(notes.status).toBe(200);
  const list = notes.body || [];
  expect(list.some((n) => String(n.type || '').includes('lab'))).toBeTruthy();
});
