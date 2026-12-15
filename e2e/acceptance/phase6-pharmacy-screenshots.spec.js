/**
 * Phase 6 Pharmacy — capture audit screenshots for REQ 9/10/32/33/68/69/168.
 * Saves to audit/screenshots/REQ-<id>_AC*.png
 */
import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  seedAcceptanceStaffAndStock,
  registerPatient,
  dualIdFor,
  RUN_STAMP,
  STAFF,
} from '../helpers/seed.js';
import { apiJson } from '../helpers/auth.js';
import { loginAs, logout, gotoHms } from '../helpers/loginUi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../../../audit/screenshots');

test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);

let fx;
let patient;
let medId;
let rxId;

async function saveShot(page, name) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

function localDateTime(offsetMs = 86400000) {
  const d = new Date(Date.now() + offsetMs);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  fx = await seedAcceptanceStaffAndStock(request);
  patient = await registerPatient(request, fx.tokens.doctor, {
    first_name: 'ShotPharm',
    last_name: `P6${RUN_STAMP}`,
    phone: `0366${String(RUN_STAMP).slice(-7)}`,
    sex: 'Female',
    date_of_birth: '1991-06-12',
  });

  const stock = await apiJson(request, 'GET', '/api/hms/pharmacy/stock', {
    token: fx.tokens.pharmacy,
  });
  medId = fx.medicineId || stock.body?.[0]?.id;

  await apiJson(request, 'POST', '/api/hms/pharmacy/cold-chain', {
    token: fx.tokens.pharmacy,
    data: { temperature_c: 5.0, notes: 'screenshot seed' },
  }).catch(() => null);

  await apiJson(request, 'POST', '/api/hms/pharmacy/controlled', {
    token: fx.tokens.pharmacy,
    data: {
      medicine_id: medId,
      movement_type: 'receive',
      quantity: 5,
      witness_name: 'Witness A',
      reason: 'screenshot seed',
    },
  }).catch(() => null);

  await apiJson(request, 'POST', '/api/hms/pharmacy/requisitions', {
    token: fx.tokens.pharmacy,
    data: { from_unit: 'OPD', medicine_id: medId, quantity_requested: 4, notes: 'screenshot' },
  }).catch(() => null);

  const visit = await apiJson(request, 'POST', '/api/hms/opd/check-in', {
    token: fx.tokens.doctor,
    data: { patient_id: patient.id, visit_type: 'new', chief_complaint: 'phase6 shots' },
  });
  expect(visit.status).toBeLessThan(300);

  const rx = await apiJson(request, 'POST', `/api/hms/opd/${visit.body.id}/prescribe`, {
    token: fx.tokens.doctor,
    data: {
      items: [
        {
          medicine_id: medId,
          medication_text: 'Dolutegravir DTG 50mg',
          quantity: 30,
          dosage: '50mg',
        },
        {
          medication_text: 'Iron folate tablets',
          quantity: 30,
          dosage: '1 tab',
        },
      ],
      dual_id: dualIdFor(patient),
    },
  });
  expect(rx.status, JSON.stringify(rx.body)).toBeLessThan(300);
  rxId = rx.body.id || rx.body?.prescription?.id;

  const invList = await apiJson(request, 'GET', `/api/hms/billing/invoices?patient_id=${patient.id}`, {
    token: fx.tokens.accounts || fx.tokens.doctor,
  });
  const invoices = Array.isArray(invList.body) ? invList.body : [];
  const open = invoices.find((i) => ['open', 'issued', 'partial', 'draft'].includes(i.status));
  if (open?.id) {
    await apiJson(request, 'POST', `/api/hms/billing/invoices/${open.id}/pay`, {
      token: fx.tokens.accounts || fx.tokens.doctor,
      data: { amount: open.balance_due || open.total || 1, method: 'cash' },
    });
  }

  // Pre-review so interaction warnings persist on the Rx for UI
  await apiJson(request, 'POST', `/api/hms/pharmacy/prescriptions/${rxId}/review`, {
    token: fx.tokens.pharmacy,
    data: {
      notes: 'Reviewed for screenshot',
      acknowledge_interactions: true,
      dtg_iron_counselled: true,
      dtg_iron_notes: 'Take DTG 2h before or 6h after iron',
    },
  }).catch(() => null);

  // Seed ART regimen for ANC counselling screenshots (service role via seed helper path)
  try {
    const { createClient } = await import('@supabase/supabase-js');
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (url && key) {
      const sb = createClient(url, key, { auth: { persistSession: false } });
      await sb.from('hiv_enrollments').upsert(
        {
          patient_id: patient.id,
          regimen: 'TDF/3TC/DTG',
          status: 'active',
          art_started: true,
          art_start_date: '2025-01-01',
          enrollment_date: '2025-01-01',
        },
        { onConflict: 'patient_id' }
      ).then(() => null).catch(async () => {
        await sb.from('hiv_enrollments').insert({
          patient_id: patient.id,
          regimen: 'TDF/3TC/DTG',
          status: 'active',
          art_started: true,
          art_start_date: '2025-01-01',
          enrollment_date: '2025-01-01',
        });
      });
    }
  } catch {
    /* optional */
  }
});

test('REQ-9/10 pharmacy review panel', async ({ page }) => {
  await loginAs(page, STAFF.pharmacy.email, STAFF.pharmacy.password);
  await gotoHms(page, '/hms/pharmacy');
  await expect(page.getByRole('heading', { name: /Pharmacy/i })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /To dispense/i }).click();
  // Wait until queue actually loads (API can take a few seconds)
  await expect(page.getByRole('button', { name: /To dispense \(\d+\)/i })).toBeVisible({ timeout: 45_000 });
  await expect
    .poll(async () => page.getByRole('button', { name: /^Open$/i }).count(), { timeout: 45_000 })
    .toBeGreaterThan(0);

  const shotRow = page.locator('tbody tr').filter({ hasText: /ShotPharm|Dolutegravir|Iron folate/i }).first();
  await expect(shotRow).toBeVisible({ timeout: 30_000 });
  await shotRow.getByRole('button', { name: /^Open$/i }).click();
  await expect(page.getByRole('heading', { name: /Pharmacist review/i })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Interaction warning|DTG \+ iron|Dose check/i).first()).toBeVisible({
    timeout: 15_000,
  });
  await page.waitForTimeout(400);
  await saveShot(page, 'REQ-9_AC1.png');
  await saveShot(page, 'REQ-9_full.png');

  await page.getByLabel(/Query \/ return message/i).fill('Please confirm dose for weight');
  await saveShot(page, 'REQ-9_AC2.png');
  await saveShot(page, 'REQ-10_AC1.png');
  await saveShot(page, 'REQ-10_full.png');
  await logout(page);
});

test('REQ-68 owed + REQ-33 stock + REQ-69 ops + REQ-168 refill', async ({ page, request }) => {
  // Create partial dispense for owed evidence
  const queue = await apiJson(request, 'GET', '/api/hms/pharmacy/to-dispense', {
    token: fx.tokens.pharmacy,
  });
  const row = (Array.isArray(queue.body) ? queue.body : []).find((r) => r.id === rxId) ||
    (Array.isArray(queue.body) ? queue.body : [])[0];
  if (row?.id) {
    await apiJson(request, 'POST', `/api/hms/pharmacy/prescriptions/${row.id}/review`, {
      token: fx.tokens.pharmacy,
      data: { notes: 'owed shot', acknowledge_interactions: true },
    }).catch(() => null);
    const partial = {};
    for (const it of row.items || []) partial[it.id] = 5;
    if (Object.keys(partial).length) {
      await apiJson(request, 'POST', `/api/hms/pharmacy/prescriptions/${row.id}/dispense`, {
        token: fx.tokens.pharmacy,
        data: { dual_id: dualIdFor(patient), partial_quantities: partial },
      }).catch(() => null);
    }
  }

  await loginAs(page, STAFF.pharmacy.email, STAFF.pharmacy.password);
  await gotoHms(page, '/hms/pharmacy');
  await expect(page.getByRole('heading', { name: /Pharmacy/i })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000);

  await page.getByRole('button', { name: /^Owed/i }).click();
  await expect
    .poll(async () => {
      const label = await page.getByRole('button', { name: /^Owed/i }).innerText();
      const m = label.match(/Owed\s*\((\d+)\)/i);
      return m ? Number(m[1]) : 0;
    }, { timeout: 45_000 })
    .toBeGreaterThan(0);
  await expect(page.getByText(/No owed items/i)).toHaveCount(0, { timeout: 15_000 });
  await saveShot(page, 'REQ-68_AC1.png');
  await saveShot(page, 'REQ-68_full.png');

  await page.getByRole('button', { name: /Stock list/i }).click();
  await page.waitForTimeout(700);
  await expect(page.getByText(/Base unit/i).first()).toBeVisible({ timeout: 10_000 });
  await saveShot(page, 'REQ-33_AC1.png');
  await saveShot(page, 'REQ-33_full.png');

  await page.getByRole('button', { name: /^Controlled$/i }).click();
  await page.waitForTimeout(500);
  await saveShot(page, 'REQ-69_AC1.png');

  await page.getByRole('button', { name: /Cold chain/i }).click();
  await page.waitForTimeout(500);
  await saveShot(page, 'REQ-69_AC2.png');

  await page.getByRole('button', { name: /^Disposal$/i }).click();
  await page.waitForTimeout(400);
  await saveShot(page, 'REQ-69_AC3.png');

  await page.getByRole('button', { name: /^Requisitions$/i }).click();
  await page.waitForTimeout(500);
  await saveShot(page, 'REQ-69_AC4.png');
  await saveShot(page, 'REQ-69_full.png');

  await page.locator('button.min-h-\\[44px\\]', { hasText: /^Book refill$/i }).click();
  await page.waitForTimeout(400);
  await page.getByLabel(/Patient ID/i).fill(patient.id);
  await page.getByLabel(/Pick-up date/i).fill(localDateTime());
  await page.getByLabel(/Reminder phone/i).fill(patient.phone || '03001234567');
  await saveShot(page, 'REQ-168_AC1.png');
  await saveShot(page, 'REQ-168_full.png');
  await logout(page);
});

test('REQ-32 FP catalogue + REQ-10 ANC + REQ-168 lab', async ({ page, request }) => {
  await loginAs(page, STAFF.midwife.email, STAFF.midwife.password);
  await gotoHms(page, '/hms/fp');
  await expect(page.getByText(/Family planning|FP/i).first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /\+ New FP client|New FP/i }).click();
  const dialog = page.getByRole('dialog').or(page.locator('[role="dialog"], .fixed').filter({ hasText: /New FP client/i }));
  await expect(page.getByText(/New FP client/i).first()).toBeVisible({ timeout: 10_000 });
  const patientSelect = page.getByLabel(/^Patient$/i).last();
  const opts = await patientSelect.locator('option').allTextContents().catch(() => []);
  const pick = opts.find((o) => /ShotPharm|Acc |Ayesha/i.test(o));
  if (pick) await patientSelect.selectOption({ label: pick });
  else await patientSelect.selectOption({ index: 1 });
  await expect(page.getByText(/New FP client/i)).toHaveCount(0, { timeout: 10_000 }).catch(async () => {
    await page.keyboard.press('Escape');
  });
  await expect(page.getByLabel(/Medicine \(shared Pharmacy catalogue\)/i)).toBeVisible({ timeout: 15_000 });
  await page.getByLabel(/Medicine \(shared Pharmacy catalogue\)/i).click();
  await page.waitForTimeout(400);
  await saveShot(page, 'REQ-32_AC1.png');
  await saveShot(page, 'REQ-32_full.png');

  // ANC DTG+iron — pregnancy + existing DTG Rx (from beforeAll) should fire counselling
  await apiJson(request, 'POST', '/api/hms/anc/pregnancies', {
    token: fx.tokens.midwife || fx.tokens.doctor,
    data: { patient_id: patient.id, lmp: '2026-06-01', gravida: 1, para: 0 },
  }).catch(() => null);

  await gotoHms(page, '/hms/anc');
  await expect(page.getByText(/Antenatal|ANC/i).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  const ancRow = page.locator('tbody tr').filter({ hasText: /ShotPharm/i }).first();
  await expect(ancRow).toBeVisible({ timeout: 20_000 });
  await ancRow.click();
  await page.waitForTimeout(600);
  const ironLabel = page.locator('label').filter({ hasText: /Iron\s*\/\s*folate/i });
  await ironLabel.locator('input[type=checkbox]').check();
  await expect(page.getByText(/DTG \+ iron counselling/i)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/2 hours before or 6 hours after/i)).toBeVisible();
  await saveShot(page, 'REQ-10_AC2.png');
  await logout(page);

  await loginAs(page, STAFF.lab.email, STAFF.lab.password);
  await gotoHms(page, '/hms/lab');
  await expect(page.getByText(/Book sample time|Laboratory|Work list/i).first()).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole('heading', { name: /Book sample time/i }).scrollIntoViewIfNeeded().catch(() => {});
  const patientFields = page.getByLabel(/Patient UUID|Patient ID/i);
  const n = await patientFields.count();
  if (n >= 2) await patientFields.nth(1).fill(patient.id);
  else if (n === 1) await patientFields.first().fill(patient.id);
  await page.getByLabel(/Sample date/i).fill(localDateTime(2 * 86400000)).catch(() => {});
  await page.getByLabel(/Preparation/i).fill('Fasting 8–12 hours').catch(() => {});
  await page.waitForTimeout(400);
  await saveShot(page, 'REQ-168_AC2.png');
  await logout(page);
});
