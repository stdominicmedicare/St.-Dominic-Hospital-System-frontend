# St Dominic HMS — Feature completion vs HTML spec

**Source HTML:** `muneeb bhai/St-Dominic-HMS (1).html` (byte-identical to `St-Dominic-HMS-Code/St-Dominic-HMS.html`)  
**Evidence:** [`AUTHORITY_EVIDENCE.md`](AUTHORITY_EVIDENCE.md) · Playwright acceptance `frontend/e2e/acceptance/`  
**Date:** 2026-11-07

Status key: **Done** = implemented + acceptance evidence · **Partial** = core works with known gap · **Remaining** = not ready for production claim.

---

## Global / cross-cutting

| Item | Status | Notes |
|------|--------|-------|
| Shared patient MRN across portals | Done | Register + timeline APIs |
| Encounter model + Home counts | Done | `/api/hms/home-counts` |
| Eight HMS roles + matrix | Done | Clerk · Nurse · Doctor replace Clinical staff |
| Export Excel/PDF (flag-gated) | Done | Patients, reports, audit, users |
| Audit append-only | Done | PATCH/DELETE → 405 |
| SMS end-to-end | Done | MessageBird + mock; send-reminders API/UI; day-before cron |
| Clerk/Nurse/Doctor fine roles | Done | Schema + OPD gates + acceptance (`clinical-roles.spec.js`); apply `20261107_clinical_role_split.sql` for enum `Clerk` |
| Doctors / ICU / Ambulance / Blood bank | Out of HTML design | Existing modules elsewhere |

---

## By screen (HTML 00–15)

| Screen | Module | Status | Remaining / Partial highlights |
|--------|--------|--------|--------------------------------|
| 00 | Home dashboard | **Done** | Full tile parity vs every report still Partial |
| 01 | OPD | **Done** | Height/BMI, lab/rx/complete proven |
| 02 | Appointments | **Done** | SMS send-reminders + EOD + auto Arrived |
| 03 | Laboratory | **Done** | Sample ID UX thinner than HTML |
| 04 | Pharmacy | **Done** | FEFO dispense, GRN, adjust, expiry |
| 05 | ANC | **Done** | |
| 06 | Maternity | **Done** | Partograph alerts Done; chart art N/A |
| 07 | PNC | **Partial** | Core visits Done; full HTML field set / defaulter automation thinner |
| 08 | Immunization | **Done** | Td/ANC link Partial |
| 09 | Family planning | **Done** | Status wording lighter than HTML |
| 10 | HIV | **Partial** | ACL Done; **DB tables for HTS/ART writes Remaining** until migration |
| 11 | Billing | **Done** | |
| 12 | Reports | **Partial** | Catalog Done; some SQL column mismatches Fail until schema fix |
| 13 | Patients | **Done** | Photo needs storage bucket; print/QR Done in UI |
| 14 | Users & roles | **Partial** | 8-role matrix + OPD gates + Admin TOTP Done; MFA enforcement is env-gated |
| 15 | Security & backups | **Partial** | Audit/backup + TOTP Done; HTTPS/off-site Remaining |

---

## Feature ID checklist (summary)

Use with `AUTHORITY_EVIDENCE.md` screenshots named `NNN-<id>-<slug>.png`.

- **0.1–0.7** Done (UI tour + home specs)  
- **1.1–1.11** Done (API); UI check-in Partial if patient not in dropdown  
- **2.1–2.9** Done (incl. 2.2 SMS send-reminders; live Bird needs keys)  
- **3.1–3.11** Done (API)  
- **4.1–4.8** Done  
- **5.1–5.10** Done (API)  
- **6.1–6.9** Done (API)  
- **7.1–7.8** Partial/Done  
- **8.1–8.7** Done (API)  
- **9.1–9.8** Done (API)  
- **10.1** ACL Done; **10.3–10.7 writes Remaining** without schema  
- **11.1–11.9** Done (API)  
- **12.1–12.5** Partial  
- **13.1–13.7** Done (API + UI register)  
- **14.1–14.5, 14.7–14.9** Done (Admin TOTP; set `ENABLE_MFA_ENFORCEMENT` after enroll)  
- **15.1–15.2, 15.4 TOTP** Done; **15.3 HTTPS/off-site** Remaining

---

## Recommended ops before claiming production-ready

1. Apply missing Supabase migrations (HIV tables, report columns, `patient-photos` bucket).  
2. Fix PortalGuard to redirect denied portals (UI Partial today; API already 403).  
3. Apply Brevo API key (or keep `SMS_PROVIDER=mock`) per `MANUAL_STEPS.md`.  
4. Enable Supabase TOTP + `ENABLE_SUPABASE_MFA` / `ENABLE_MFA_ENFORCEMENT` per `MANUAL_STEPS.md`.  
5. Confirm HTTPS / off-site backup with infrastructure owner.  
6. Re-run `npm run test:hms:acceptance` and attach fresh `AUTHORITY_EVIDENCE.md` + screenshot zip.
