/**
 * 14.5 / 15.4 — Admin TOTP MFA status + enforcement gate.
 * Live enroll/verify against a real authenticator is manual (see MANUAL_STEPS.md).
 */
import { test, expect } from '@playwright/test';
import { seedAcceptanceStaffAndStock, STAFF } from '../helpers/seed.js';
import { loginAs, logout, gotoHms } from '../helpers/loginUi.js';
import { shot, resetShotCounters } from '../helpers/screenshot.js';
import { apiJson, ADMIN_EMAIL, ADMIN_PASS, supabaseLogin } from '../helpers/auth.js';

test.describe.configure({ mode: 'serial' });

let fx;
let adminToken;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  fx = await seedAcceptanceStaffAndStock(request);
  adminToken = fx.tokens.admin || (await supabaseLogin(ADMIN_EMAIL, ADMIN_PASS)).accessToken;
});

test('14.5 MFA status endpoint reports supabase_totp provider shape', async ({ request }) => {
  const res = await apiJson(request, 'GET', '/api/auth/mfa/status', { token: adminToken });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body).toHaveProperty('mfa_required');
  expect(res.body).toHaveProperty('aal');
  expect(res.body).toHaveProperty('provider_configured');
  expect(res.body).toHaveProperty('enforcement');
  // When ENABLE_SUPABASE_MFA is not set, provider is off; enroll returns 503
  if (!res.body.provider_configured) {
    const enroll = await apiJson(request, 'POST', '/api/auth/mfa/enroll', {
      token: adminToken,
      data: { friendly_name: 'Acceptance' },
    });
    expect(enroll.status).toBe(503);
    expect(enroll.body.code).toBe('MFA_NOT_CONFIGURED');
  } else {
    expect(res.body.provider).toBe('supabase_totp');
  }
});

test('REQ-43 HIV-flagged user has mfa_required like Admin', async ({ request }) => {
  const hivToken = fx.tokens.hivDoctor;
  expect(hivToken).toBeTruthy();
  const res = await apiJson(request, 'GET', '/api/auth/mfa/status', { token: hivToken });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body.mfa_required).toBe(true);
});

test('14.5 MFA enforcement: aal1 Admin blocked when ENABLE_MFA_ENFORCEMENT=true', async ({
  request,
}) => {
  // Document current process env via status; cannot flip server env from the test.
  const status = await apiJson(request, 'GET', '/api/auth/mfa/status', { token: adminToken });
  expect(status.status).toBe(200);
  if (!status.body.enforcement) {
    test.info().annotations.push({
      type: 'note',
      description:
        'ENABLE_MFA_ENFORCEMENT is false — soft mode. Set true after Admin TOTP enroll to hard-gate HMS.',
    });
    // Soft mode: HMS still reachable at aal1
    const users = await apiJson(request, 'GET', '/api/hms/users', { token: adminToken });
    expect(users.status).toBeLessThan(400);
    return;
  }
  // Hard mode: aal1 must get MFA_REQUIRED on HMS
  const users = await apiJson(request, 'GET', '/api/hms/users', { token: adminToken });
  if (status.body.aal === 'aal2') {
    expect(users.status).toBeLessThan(400);
  } else {
    expect(users.status).toBe(403);
    expect(users.body.code).toBe('MFA_REQUIRED');
  }
});

test('15.4 Security policy shows MFA provider label (not TODO)', async ({ page, request }) => {
  resetShotCounters();
  const pol = await apiJson(request, 'GET', '/api/hms/security/policy', { token: adminToken });
  expect(pol.status).toBe(200);
  expect(String(pol.body.mfa_provider_label || pol.body.mfa_provider || '')).not.toMatch(
    /provider TODO/i
  );

  await loginAs(page, STAFF.admin.email, STAFF.admin.password);
  // If soft MFA redirect kicks in (ENABLE_SUPABASE_MFA), land on /mfa
  if (page.url().includes('/mfa')) {
    await expect(page.getByText(/2-step verification/i).first()).toBeVisible({ timeout: 20_000 });
    await shot(page, '15-security', '15.4', 'mfa-challenge-page');
    await logout(page);
    return;
  }
  await gotoHms(page, '/hms/security');
  await expect(page.getByText(/Security|Audit|2-step/i).first()).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText(/provider TODO/i)).toHaveCount(0);
  await shot(page, '15-security', '15.4', 'mfa-policy-row');
  await logout(page);
});
