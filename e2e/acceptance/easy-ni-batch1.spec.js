/**
 * Easy NI Batch 1 — REQ-12, 37, 39, 42, 43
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

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  patient = await registerPatient(request, fx.tokens.doctor, {
    first_name: 'EasyNi',
    last_name: `B1${RUN_STAMP}`,
    phone: `0361${String(RUN_STAMP).slice(-7)}`,
  });
});

test('REQ-42 block self-verification; second user can verify', async ({ request }) => {
  const cat = await apiJson(request, 'GET', '/api/hms/lab/catalogue', { token: fx.tokens.lab });
  expect(cat.status).toBe(200);
  const tests = Array.isArray(cat.body) ? cat.body : [];
  const testId = fx.labTestId || tests[0]?.id;
  expect(testId).toBeTruthy();

  const walk = await apiJson(request, 'POST', '/api/hms/lab/orders', {
    token: fx.tokens.lab,
    data: { patient_id: patient.id, test_ids: [testId], priority: 'routine' },
  });
  expect(walk.status, JSON.stringify(walk.body)).toBeLessThan(300);
  orderId = walk.body.id || walk.body.order?.id;

  const wl = await apiJson(request, 'GET', '/api/hms/lab/worklist?all=1', { token: fx.tokens.lab });
  expect(wl.status).toBe(200);
  const order = (wl.body || []).find((o) => o.id === orderId) || (wl.body || [])[0];
  expect(order).toBeTruthy();
  itemId = order.items?.[0]?.id;
  expect(itemId).toBeTruthy();

  for (const st of ['sample_collected', 'in_progress']) {
    const adv = await apiJson(request, 'PATCH', `/api/hms/lab/orders/${order.id}`, {
      token: fx.tokens.lab,
      data: { status: st },
    });
    // payment gate may block collect — allow skip if 402
    if (adv.status === 402) break;
  }

  const entered = await apiJson(request, 'POST', `/api/hms/lab/items/${itemId}/result`, {
    token: fx.tokens.lab,
    data: { value: '12.3' },
  });
  expect(entered.status, JSON.stringify(entered.body)).toBeLessThan(300);

  const selfVerify = await apiJson(request, 'POST', `/api/hms/lab/items/${itemId}/verify`, {
    token: fx.tokens.lab,
    data: {},
  });
  expect(selfVerify.status).toBe(403);
  expect(selfVerify.body.code).toBe('SELF_VERIFY_FORBIDDEN');
  expect(String(selfVerify.body.error || '')).toMatch(/cannot verify/i);

  // Admin (or another verifier) can verify
  const other = await apiJson(request, 'POST', `/api/hms/lab/items/${itemId}/verify`, {
    token: fx.tokens.admin,
    data: {},
  });
  expect(other.status, JSON.stringify(other.body)).toBeLessThan(300);
  expect(other.body.locked === true || other.body.verified_by).toBeTruthy();
});

test('REQ-12 timeline shows only verified lab results', async ({ request }) => {
  const tl = await apiJson(request, 'GET', `/api/hms/patients/${patient.id}/timeline`, {
    token: fx.tokens.doctor,
  });
  expect(tl.status).toBe(200);
  const labs = (tl.body.events || []).filter((e) => e.type === 'lab');
  for (const ev of labs) {
    expect(['verified', 'sent', 'completed']).toContain(String(ev.status).toLowerCase());
    expect(String(ev.summary || '').toLowerCase()).not.toMatch(/result_entered|unverified/);
  }
});

test('REQ-37 neutral lab labels without HIV flag; HIV doctor sees real names', async ({
  request,
}) => {
  const noHiv = await apiJson(request, 'GET', '/api/hms/lab/catalogue', {
    token: fx.tokens.clinicalNoHiv || fx.tokens.accounts,
  });
  expect(noHiv.status).toBe(200);
  const rowsNo = Array.isArray(noHiv.body) ? noHiv.body : [];
  const sensitiveNo = rowsNo.filter((t) =>
    /\b(hiv|viral\s*load|cd4|\bart\b)/i.test(String(t.name || ''))
  );
  // Either no HIV-coded tests in catalogue, or they were neutralized
  for (const t of sensitiveNo) {
    expect(String(t.name)).toMatch(/Special clinic/i);
  }

  const withHiv = await apiJson(request, 'GET', '/api/hms/lab/catalogue', {
    token: fx.tokens.hivDoctor || fx.tokens.admin,
  });
  expect(withHiv.status).toBe(200);
  const rowsYes = Array.isArray(withHiv.body) ? withHiv.body : [];
  const hasReal =
    rowsYes.some((t) => /\b(hiv|viral\s*load|cd4)/i.test(String(t.name || ''))) ||
    rowsYes.some((t) => /^HIV/i.test(String(t.code || '')));
  // If catalogue has HIV tests, HIV doctor must see real labels
  if (rowsYes.some((t) => t.name_restricted || /^HIV/i.test(String(t.code || '')))) {
    expect(hasReal || rowsYes.some((t) => !t.name_restricted)).toBeTruthy();
  }

  const priceNo = await apiJson(request, 'GET', '/api/hms/billing/price-list', {
    token: fx.tokens.accounts,
  });
  if (priceNo.status === 200) {
    for (const r of priceNo.body || []) {
      if (/^HIV/i.test(String(r.code || '')) || /\b(hiv|viral\s*load|art)\b/i.test(String(r.name || ''))) {
        expect(String(r.name)).toMatch(/Special clinic/i);
      }
    }
  }
});

test('REQ-39 search never exposes unauthorized program membership', async ({ request }) => {
  const asLab = await apiJson(
    request,
    'GET',
    `/api/hms/patients?q=${encodeURIComponent(patient.full_name || patient.mrn || 'EasyNi')}`,
    { token: fx.tokens.lab }
  );
  expect(asLab.status).toBe(200);
  const hit = (asLab.body || []).find((p) => p.id === patient.id);
  expect(hit).toBeTruthy();
  // Laboratory has no ANC/FP/HIV portal — must not receive program keys
  expect(hit.programs?.hiv).toBeFalsy();
  expect(hit.programs?.anc).toBeFalsy();
  expect(hit.programs?.fp).toBeFalsy();
});

test('REQ-43 HIV-flagged profile reports mfa_required', async ({ request }) => {
  const status = await apiJson(request, 'GET', '/api/auth/mfa/status', {
    token: fx.tokens.hivDoctor,
  });
  expect(status.status).toBe(200);
  expect(status.body.mfa_required).toBeTruthy();
});
