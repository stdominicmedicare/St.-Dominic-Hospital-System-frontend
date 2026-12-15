/**
 * Screen 05 — Antenatal care (ANC) Phase 3.
 */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader';
import KpiTile from '../../components/common/KpiTile';
import StatusChip from '../../components/common/StatusChip';
import WorkflowStepper from '../../components/common/WorkflowStepper';
import {
  Button,
  Card,
  Input,
  Select,
  Table,
  TableHead,
  TableBody,
  TableRow,
  Th,
  Td,
  Toast,
  Modal,
} from '../../components/common';
import { apiGet, apiPost, apiPatch } from '../../services/api';
import { useAuthContext } from '../../auth/AuthContext';
import { getPortalAccess } from '../../permissions/hmsPermissions';
import { canAccessHiv, displayHivStatus } from '../../utils/hivPrivacy';
import { formatPatientSecondary } from '../../utils/patientDisplay';

const STEPS = ['REG', 'ANC 1', 'ANC 2–5', 'ANC 6–8', '→ Maternity'];

/** REQ-51: booking-test checklist items (pending|done). HIV label gated in UI. */
const BOOKING_TEST_ITEMS = [
  { key: 'hb', label: 'Hb' },
  { key: 'blood_group', label: 'Blood group' },
  { key: 'hiv', label: 'HIV', hivSensitive: true },
  { key: 'syphilis', label: 'Syphilis' },
  { key: 'hep_b', label: 'Hep B' },
  { key: 'urine', label: 'Urine' },
];

const CALL_OUTCOMES = [
  { value: '', label: 'Call outcome…' },
  { value: 'reached', label: 'Reached' },
  { value: 'no_answer', label: 'No answer' },
  { value: 'wrong_number', label: 'Wrong number' },
  { value: 'rescheduled', label: 'Rescheduled' },
  { value: 'refused', label: 'Refused' },
  { value: 'other', label: 'Other' },
];

function defaultBookingTests(raw = {}) {
  const out = {};
  for (const { key } of BOOKING_TEST_ITEMS) {
    out[key] = raw?.[key] === 'done' ? 'done' : 'pending';
  }
  return out;
}

export default function AncPortal() {
  const { role, profile } = useAuthContext();
  const canEdit = ['edit', 'full'].includes(getPortalAccess(role, 'anc'));
  const hivOk = canAccessHiv(profile, role);
  const [searchParams] = useSearchParams();

  const [kpis, setKpis] = useState(null);
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState(null);
  const [visits, setVisits] = useState([]);
  const [patients, setPatients] = useState([]);
  const [showReg, setShowReg] = useState(false);
  const [showDefaulters, setShowDefaulters] = useState(false);
  const [defaulters, setDefaulters] = useState([]);
  const [callDraft, setCallDraft] = useState({});
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const [busy, setBusy] = useState(false);
  const [reg, setReg] = useState({
    patient_id: '',
    lmp: '',
    gravida: '',
    para: '',
    blood_group: '',
    hiv_status: '',
    hb_g_dl: '',
    previous_cs: false,
    multiple_pregnancy: false,
  });
  const [form, setForm] = useState({
    bp_systolic: '',
    bp_diastolic: '',
    weight_kg: '',
    fundal_height_cm: '',
    fetal_heart_rate: '',
    presentation: '',
    oedema: '',
    iptp_given: false,
    iron_folate_given: false,
    td_given: false,
    td_dose_no: '1',
    bed_net_given: false,
    danger_signs: '',
    next_visit_date: '',
    hb_g_dl: '',
    care_plan_actions: '',
    care_plan_interval_days: '7',
    birth_plan_facility: '',
    birth_plan_transport: '',
    birth_plan_companion: '',
    birth_plan_emergency_funds: '',
    urine_protein: '',
  });
  const [datingScan, setDatingScan] = useState({ edd: '', dating_scan_date: '', dating_scan_ga_weeks: '' });
  const [doctorRef, setDoctorRef] = useState({ reason: '', urgency: 'urgent' });
  const [referralHistory, setReferralHistory] = useState([]);
  const [dtgIron, setDtgIron] = useState(null);
  const [bookingTests, setBookingTests] = useState(defaultBookingTests());
  const [checklistBusy, setChecklistBusy] = useState(false);

  const notify = (message, type = 'success') => setToast({ show: true, message, type });

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!selected?.patient_id || !form.iron_folate_given) {
        setDtgIron(null);
        return;
      }
      try {
        const res = await apiGet(
          `/api/hms/anc/dtg-iron-check?patient_id=${encodeURIComponent(selected.patient_id)}&iron_folate_given=1`
        );
        if (!cancelled) setDtgIron(res);
        // Keep counselling visible when API confirms the interaction
        if (!cancelled && res?.fires && res?.counselling) {
          setDtgIron(res);
        }
      } catch {
        if (!cancelled) setDtgIron(null);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [selected?.patient_id, form.iron_folate_given]);

  const load = useCallback(async () => {
    try {
      const [k, list, pts] = await Promise.all([
        apiGet('/api/hms/anc/kpis'),
        apiGet('/api/hms/anc/pregnancies?status=active'),
        apiGet('/api/hms/patients?limit=100').catch(() => []),
      ]);
      setKpis(k);
      setRows(list || []);
      setPatients(pts || []);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!toast.show) return undefined;
    const t = setTimeout(() => setToast((p) => ({ ...p, show: false })), 3200);
    return () => clearTimeout(t);
  }, [toast.show]);

  const open = useCallback(async (row) => {
    setSelected(row);
    setDoctorRef({ reason: '', urgency: 'urgent' });
    setBookingTests(defaultBookingTests(row.booking_tests));
    setDatingScan({
      edd: row.edd || '',
      dating_scan_date: row.dating_scan_date || '',
      dating_scan_ga_weeks: row.dating_scan_ga_weeks != null ? String(row.dating_scan_ga_weeks) : '',
    });
    setForm((f) => ({
      ...f,
      birth_plan_facility: row.birth_plan_facility || '',
      birth_plan_transport: row.birth_plan_transport || '',
      birth_plan_companion: row.birth_plan_companion || '',
      birth_plan_emergency_funds: row.birth_plan_emergency_funds || '',
      urine_protein: '',
      td_dose_no: Array.isArray(row.td_history) && row.td_history.length
        ? String(Math.max(...row.td_history.map((d) => Number(d.dose_no) || 0)) + 1)
        : '1',
    }));
    try {
      const v = await apiGet(`/api/hms/anc/pregnancies/${row.id}/visits`);
      setVisits(v || []);
    } catch {
      setVisits([]);
    }
    try {
      const list = await apiGet(
        `/api/hms/anc/referrals?patient_id=${encodeURIComponent(row.patient_id)}&source_module=anc`
      );
      setReferralHistory(Array.isArray(list) ? list : []);
    } catch {
      setReferralHistory([]);
    }
  }, []);

  // REQ-19: deep-link from OPD via ?patient=&pregnancy= or ?patient=&register=1 (same MRN, no duplicate)
  useEffect(() => {
    const pregnancyId = searchParams.get('pregnancy');
    const patientId = searchParams.get('patient');
    const wantRegister = searchParams.get('register') === '1';
    if (wantRegister && patientId) {
      setReg((r) => ({ ...r, patient_id: patientId }));
      setShowReg(true);
      // Ensure deep-linked patient is in the register dropdown (not only first page of /patients)
      let cancelled = false;
      (async () => {
        try {
          const p = await apiGet(`/api/hms/patients/${encodeURIComponent(patientId)}`);
          if (cancelled || !p?.id) return;
          setPatients((prev) => (prev.some((x) => x.id === p.id) ? prev : [p, ...prev]));
        } catch {
          /* keep modal open with patient_id even if lookup fails */
        }
      })();
      if (!rows.length) return () => { cancelled = true; };
      const hit = rows.find((r) => r.patient_id === patientId || r.patient?.id === patientId);
      if (hit) open(hit);
      return () => { cancelled = true; };
    }
    if (!rows.length) return;
    if (pregnancyId) {
      const hit = rows.find((r) => r.id === pregnancyId);
      if (hit) open(hit);
      return;
    }
    if (patientId) {
      const hit = rows.find((r) => r.patient_id === patientId || r.patient?.id === patientId);
      if (hit) open(hit);
    }
  }, [searchParams, rows, open]);

  const register = async () => {
    setBusy(true);
    try {
      await apiPost('/api/hms/anc/pregnancies', {
        ...reg,
        gravida: reg.gravida ? Number(reg.gravida) : null,
        para: reg.para ? Number(reg.para) : null,
        hb_g_dl: reg.hb_g_dl ? Number(reg.hb_g_dl) : null,
      });
      notify('Pregnancy registered');
      setShowReg(false);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveDatingScan = async () => {
    if (!selected || !datingScan.edd) return notify('Enter EDD from dating scan', 'error');
    setBusy(true);
    try {
      const updated = await apiPatch(`/api/hms/anc/pregnancies/${selected.id}`, {
        edd: datingScan.edd,
        edd_source: 'dating_scan',
        dating_scan_date: datingScan.dating_scan_date || null,
        dating_scan_ga_weeks: datingScan.dating_scan_ga_weeks
          ? Number(datingScan.dating_scan_ga_weeks)
          : null,
      });
      notify('EDD updated from dating scan');
      setSelected(updated);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  /** REQ-51: toggle booking-test pending/done and persist on pregnancy. */
  const toggleBookingTest = async (key) => {
    if (!selected || !canEdit || checklistBusy) return;
    const nextStatus = bookingTests[key] === 'done' ? 'pending' : 'done';
    const next = { ...bookingTests, [key]: nextStatus };
    setBookingTests(next);
    setChecklistBusy(true);
    try {
      const updated = await apiPatch(`/api/hms/anc/pregnancies/${selected.id}`, {
        booking_tests: next,
      });
      setSelected(updated);
      setBookingTests(defaultBookingTests(updated.booking_tests || next));
      notify(`${key.replace('_', ' ')} marked ${nextStatus}`);
      await load();
    } catch (err) {
      setBookingTests(defaultBookingTests(selected.booking_tests));
      notify(err.message, 'error');
    } finally {
      setChecklistBusy(false);
    }
  };

  const likelyHighRisk =
    Boolean(selected?.high_risk) ||
    (form.hb_g_dl !== '' && Number(form.hb_g_dl) < 10) ||
    (form.bp_systolic !== '' && Number(form.bp_systolic) >= 140) ||
    (form.bp_diastolic !== '' && Number(form.bp_diastolic) >= 90);

  const saveVisit = async () => {
    if (!selected) return;
    if (likelyHighRisk && !String(form.care_plan_actions || '').trim()) {
      return notify('High-risk: enter a care plan before booking the next visit', 'error');
    }
    setBusy(true);
    try {
      const res = await apiPost('/api/hms/anc/visits', {
        pregnancy_id: selected.id,
        ...form,
        td_dose_no: form.td_given && form.td_dose_no ? Number(form.td_dose_no) : undefined,
        bp_systolic: form.bp_systolic ? Number(form.bp_systolic) : null,
        bp_diastolic: form.bp_diastolic ? Number(form.bp_diastolic) : null,
        weight_kg: form.weight_kg ? Number(form.weight_kg) : null,
        fundal_height_cm: form.fundal_height_cm ? Number(form.fundal_height_cm) : null,
        fetal_heart_rate: form.fetal_heart_rate ? Number(form.fetal_heart_rate) : null,
        hb_g_dl: form.hb_g_dl !== '' ? Number(form.hb_g_dl) : null,
        care_plan_interval_days: form.care_plan_interval_days
          ? Number(form.care_plan_interval_days)
          : null,
        next_visit_date: likelyHighRisk ? undefined : form.next_visit_date || undefined,
      });
      notify(
        res.high_risk?.high_risk
          ? `Visit saved · HIGH RISK care plan · next visit ${res.visit?.next_visit_date || ''}`
          : 'Visit saved · next appointment booked'
      );
      await load();
      if (selected) await open(selected);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const refer = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await apiPost(`/api/hms/anc/pregnancies/${selected.id}/refer-maternity`, {});
      notify('Referred to maternity');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const referDoctor = async () => {
    if (!selected) return;
    const reason = (doctorRef.reason || form.danger_signs || '').trim();
    if (!reason) return notify('Enter a referral reason', 'error');
    setBusy(true);
    try {
      await apiPost(`/api/hms/anc/pregnancies/${selected.id}/refer-doctor`, {
        reason,
        urgency: doctorRef.urgency || 'urgent',
      });
      notify('Referred to doctor — pending review in OPD inbox');
      setDoctorRef({ reason: '', urgency: 'urgent' });
      await load();
      await open(selected);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const loadDefaulters = async () => {
    setShowDefaulters(true);
    setCallDraft({});
    try {
      setDefaulters(await apiGet('/api/hms/anc/defaulters'));
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const saveDefaulterCall = async (pregnancyId) => {
    const outcome = callDraft[pregnancyId];
    if (!outcome) return notify('Select a call outcome', 'error');
    setBusy(true);
    try {
      await apiPost(`/api/hms/anc/pregnancies/${pregnancyId}/defaulter-call`, {
        call_outcome: outcome,
      });
      notify('Call outcome saved');
      setDefaulters(await apiGet('/api/hms/anc/defaulters'));
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const stepIndex = Math.min(visits.length, 4);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Antenatal care (ANC)"
        purpose="Register pregnancies, record every ANC contact and flag high-risk mothers early."
        actions={
          canEdit ? (
            <>
              <Button type="button" onClick={() => setShowReg(true)}>
                + Register pregnancy
              </Button>
              <Button type="button" variant="secondary" onClick={loadDefaulters}>
                Defaulter list
              </Button>
            </>
          ) : null
        }
      />

      <WorkflowStepper steps={STEPS} currentStep={selected ? stepIndex : 0} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Active pregnancies" value={kpis?.active ?? '—'} />
        <KpiTile label="Visits today" value={kpis?.visits_today ?? '—'} />
        <KpiTile label="High-risk" value={kpis?.high_risk ?? '—'} />
        <KpiTile label="Due to deliver in 2 weeks" value={kpis?.due_2w ?? '—'} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="Today's ANC clients">
          <Table>
            <TableHead>
              <TableRow>
                <Th>Mother</Th>
                <Th>G/P</Th>
                <Th>GA</Th>
                <Th>EDD</Th>
                <Th>Risk</Th>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} className="cursor-pointer" onClick={() => open(r)}>
                  <Td>
                    <div className="font-medium">{r.patient?.full_name || '—'}</div>
                    <div className="text-xs text-text-muted">
                      {formatPatientSecondary(r.patient, [r.anc_no])}
                    </div>
                  </Td>
                  <Td>
                    G{r.gravida ?? '—'} / P{r.para ?? '—'}
                  </Td>
                  <Td>{r.ga_weeks != null ? `${r.ga_weeks}w` : '—'}</Td>
                  <Td>{r.edd || '—'}</Td>
                  <Td>
                    <div className="flex flex-col gap-1">
                      <StatusChip
                        status={r.high_risk ? 'urgent' : 'done'}
                        label={r.high_risk ? `High · ${(r.high_risk_reasons || []).slice(0, 2).join(', ')}` : 'Normal'}
                      />
                      {r.referral_status_label ? (
                        <StatusChip status="urgent" label={r.referral_status_label} />
                      ) : null}
                    </div>
                  </Td>
                </TableRow>
              ))}
              {!rows.length ? (
                <TableRow>
                  <Td colSpan={5}>No active pregnancies</Td>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </Card>

        <Card
          title={
            selected
              ? `ANC · ${selected.patient?.full_name || 'Mother'} (${selected.anc_no || ''})`
              : 'Select a client'
          }
        >
          {selected ? (
            <div className="space-y-3">
              <p className="text-sm text-text-secondary">
                LMP {selected.lmp || '—'} → EDD {selected.edd || '—'}
                {selected.edd_source ? ` (${selected.edd_source})` : ''} · BG {selected.blood_group || '—'} · HIV{' '}
                {displayHivStatus(selected.hiv_status, {
                  canAccessHiv: hivOk,
                  restricted: selected.hiv_restricted,
                })}
                {selected.hb_g_dl != null ? ` · Hb ${selected.hb_g_dl}` : ''}
              </p>
              <p className="text-xs text-text-muted">
                Registration BG / HIV / Hb are not verified lab results — treat Lab portal values as Unverified until
                Verified.
              </p>
              <div className="space-y-2 rounded-md border border-border p-3">
                <p className="text-xs font-semibold uppercase text-text-muted">Booking-test checklist</p>
                <p className="text-xs text-text-muted">Mark each registration test pending or done.</p>
                <div className="flex flex-wrap gap-2">
                  {BOOKING_TEST_ITEMS.map(({ key, label, hivSensitive }) => {
                    const displayLabel =
                      hivSensitive && !hivOk
                        ? 'Special clinic test'
                        : label;
                    const done = bookingTests[key] === 'done';
                    return (
                      <button
                        key={key}
                        type="button"
                        disabled={!canEdit || checklistBusy}
                        onClick={() => toggleBookingTest(key)}
                        className={`rounded-md border px-2.5 py-1 text-sm ${
                          done
                            ? 'border-emerald-600/40 bg-emerald-50 text-emerald-900'
                            : 'border-border bg-surface text-text-secondary'
                        }`}
                        title={canEdit ? `Toggle ${displayLabel}` : displayLabel}
                      >
                        {displayLabel}: {done ? 'done' : 'pending'}
                      </button>
                    );
                  })}
                </div>
              </div>
              {canEdit ? (
                <div className="space-y-2 rounded-md border border-border p-3">
                  <p className="text-xs font-semibold uppercase text-text-muted">Update EDD from dating scan</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      label="Scan date"
                      type="date"
                      value={datingScan.dating_scan_date}
                      onChange={(e) => setDatingScan({ ...datingScan, dating_scan_date: e.target.value })}
                    />
                    <Input
                      label="GA at scan (weeks)"
                      value={datingScan.dating_scan_ga_weeks}
                      onChange={(e) => setDatingScan({ ...datingScan, dating_scan_ga_weeks: e.target.value })}
                    />
                    <Input
                      label="New EDD"
                      type="date"
                      value={datingScan.edd}
                      onChange={(e) => setDatingScan({ ...datingScan, edd: e.target.value })}
                    />
                  </div>
                  <Button type="button" variant="secondary" disabled={busy} onClick={saveDatingScan}>
                    Save EDD from scan
                  </Button>
                </div>
              ) : null}
              <div className="space-y-2 rounded-md border border-border p-3">
                <p className="text-xs font-semibold uppercase text-text-muted">Birth plan</p>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    label="Preferred facility"
                    value={form.birth_plan_facility}
                    onChange={(e) => setForm({ ...form, birth_plan_facility: e.target.value })}
                  />
                  <Input
                    label="Transport plan"
                    value={form.birth_plan_transport}
                    onChange={(e) => setForm({ ...form, birth_plan_transport: e.target.value })}
                  />
                  <Input
                    label="Birth companion"
                    value={form.birth_plan_companion}
                    onChange={(e) => setForm({ ...form, birth_plan_companion: e.target.value })}
                  />
                  <Input
                    label="Emergency funds"
                    value={form.birth_plan_emergency_funds}
                    onChange={(e) => setForm({ ...form, birth_plan_emergency_funds: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-2 rounded-md border border-border p-3">
                <p className="text-xs font-semibold uppercase text-text-muted">Td history</p>
                {Array.isArray(selected.td_history) && selected.td_history.length ? (
                  <ul className="text-sm text-text-secondary">
                    {selected.td_history.map((d) => (
                      <li key={`${d.dose_no}-${d.given_date}`}>
                        Dose {d.dose_no}: {d.given_date || '—'}
                        {d.notes ? ` · ${d.notes}` : ''}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-text-muted">No prior Td doses recorded.</p>
                )}
                {canEdit ? (
                  <Input
                    label="Td dose no. if giving today"
                    value={form.td_dose_no}
                    onChange={(e) => setForm({ ...form, td_dose_no: e.target.value })}
                  />
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input label="BP systolic" value={form.bp_systolic} onChange={(e) => setForm({ ...form, bp_systolic: e.target.value })} />
                <Input label="BP diastolic" value={form.bp_diastolic} onChange={(e) => setForm({ ...form, bp_diastolic: e.target.value })} />
                <Input label="Weight kg" value={form.weight_kg} onChange={(e) => setForm({ ...form, weight_kg: e.target.value })} />
                <Input label="Fundal ht cm" value={form.fundal_height_cm} onChange={(e) => setForm({ ...form, fundal_height_cm: e.target.value })} />
                <Input label="Fetal HR" value={form.fetal_heart_rate} onChange={(e) => setForm({ ...form, fetal_heart_rate: e.target.value })} />
                <Input label="Hb g/dL" value={form.hb_g_dl} onChange={(e) => setForm({ ...form, hb_g_dl: e.target.value })} />
                <Input label="Presentation" value={form.presentation} onChange={(e) => setForm({ ...form, presentation: e.target.value })} />
                <Input label="Oedema" value={form.oedema} onChange={(e) => setForm({ ...form, oedema: e.target.value })} />
                <Select
                  label="Urine protein (optional)"
                  value={form.urine_protein}
                  onChange={(e) => setForm({ ...form, urine_protein: e.target.value })}
                  options={[
                    { value: '', label: 'Not recorded' },
                    { value: 'negative', label: 'Negative' },
                    { value: 'trace', label: 'Trace' },
                    { value: '1+', label: '1+' },
                    { value: '2+', label: '2+' },
                    { value: '3+', label: '3+' },
                    { value: '4+', label: '4+' },
                  ]}
                />
                {!likelyHighRisk ? (
                  <Input
                    label="Next visit"
                    type="date"
                    value={form.next_visit_date}
                    onChange={(e) => setForm({ ...form, next_visit_date: e.target.value })}
                  />
                ) : null}
              </div>
              {visits.length ? (
                <div className="space-y-1 rounded-md border border-border p-3">
                  <p className="text-xs font-semibold uppercase text-text-muted">Visit history</p>
                  <ul className="space-y-1 text-sm text-text-secondary">
                    {visits.map((v) => (
                      <li key={v.id}>
                        #{v.visit_no || '—'} · {v.visit_date || '—'}
                        {v.bp_systolic != null
                          ? ` · BP ${v.bp_systolic}/${v.bp_diastolic ?? '—'}`
                          : ''}
                        {v.urine_protein ? ` · Urine protein ${v.urine_protein}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {likelyHighRisk ? (
                <div className="space-y-2 rounded-md border border-[#A3162E]/40 bg-[#FDE7EA] p-3">
                  <p className="text-sm font-semibold text-[#A3162E]">
                    High-risk — care plan required (blocks routine 4-week auto-book)
                  </p>
                  <Input
                    label="Care plan actions"
                    value={form.care_plan_actions}
                    onChange={(e) => setForm({ ...form, care_plan_actions: e.target.value })}
                    placeholder="e.g. FeSO4, review BP, ultrasound"
                  />
                  <Select
                    label="Follow-up interval (days, max 14)"
                    value={form.care_plan_interval_days}
                    onChange={(e) => setForm({ ...form, care_plan_interval_days: e.target.value })}
                    options={[
                      { value: '3', label: '3 days' },
                      { value: '7', label: '7 days' },
                      { value: '10', label: '10 days' },
                      { value: '14', label: '14 days' },
                    ]}
                  />
                </div>
              ) : null}
              <div className="flex flex-wrap gap-3 text-sm">
                {[
                  ['iptp_given', 'IPTp'],
                  ['iron_folate_given', 'Iron / folate'],
                  ['td_given', 'Td'],
                  ['bed_net_given', 'Bed net'],
                ].map(([k, label]) => (
                  <label key={k} className="flex items-center gap-1">
                    <input type="checkbox" checked={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.checked })} />
                    {label}
                  </label>
                ))}
              </div>
              {dtgIron?.fires ? (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                  <p className="font-semibold">DTG + iron counselling</p>
                  <p>{dtgIron.counselling}</p>
                </div>
              ) : null}
              <Input label="Danger signs / notes" value={form.danger_signs} onChange={(e) => setForm({ ...form, danger_signs: e.target.value })} />
              {canEdit ? (
                <div className="space-y-2 rounded-md border border-border p-3">
                  <p className="text-xs font-semibold uppercase text-text-muted">Refer to doctor (OPD inbox)</p>
                  <Input
                    label="Referral reason"
                    value={doctorRef.reason}
                    onChange={(e) => setDoctorRef({ ...doctorRef, reason: e.target.value })}
                    placeholder={form.danger_signs || 'Why does this mother need a doctor?'}
                  />
                  <Select
                    label="Urgency"
                    value={doctorRef.urgency}
                    onChange={(e) => setDoctorRef({ ...doctorRef, urgency: e.target.value })}
                    options={[
                      { value: 'routine', label: 'Routine' },
                      { value: 'urgent', label: 'Urgent' },
                      { value: 'emergency', label: 'Emergency' },
                    ]}
                  />
                </div>
              ) : null}
              {referralHistory.length ? (
                <div className="space-y-1 text-sm">
                  <p className="text-xs font-semibold uppercase text-text-muted">Doctor referral trail</p>
                  {referralHistory.slice(0, 5).map((ref) => (
                    <div key={ref.id} className="rounded border border-border px-2 py-1">
                      <StatusChip status={ref.status === 'completed' ? 'done' : 'urgent'} label={ref.status_label || ref.status} />
                      <span className="ml-2 text-text-secondary">{ref.reason}</span>
                      {ref.outcome ? (
                        <div className="text-xs text-text-muted">Outcome: {ref.outcome}</div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
              {canEdit ? (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" disabled={busy} onClick={saveVisit}>
                    Save visit
                  </Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={referDoctor}>
                    Refer to doctor
                  </Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={refer}>
                    Refer to maternity
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-text-secondary">Select a mother from the list.</p>
          )}
        </Card>
      </div>

      <Modal open={showReg} onClose={() => setShowReg(false)} title="Register pregnancy">
        <div className="space-y-3">
          <Select
            label="Patient"
            value={reg.patient_id}
            onChange={(e) => setReg({ ...reg, patient_id: e.target.value })}
            options={[
              { value: '', label: 'Select…' },
              ...patients.map((p) => ({ value: p.id, label: `${p.full_name} (${p.mrn || ''})` })),
            ]}
          />
          <div className="grid grid-cols-2 gap-2">
            <Input label="LMP" type="date" value={reg.lmp} onChange={(e) => setReg({ ...reg, lmp: e.target.value })} />
            <Input label="Gravida" value={reg.gravida} onChange={(e) => setReg({ ...reg, gravida: e.target.value })} />
            <Input label="Para" value={reg.para} onChange={(e) => setReg({ ...reg, para: e.target.value })} />
            <Input label="Blood group" value={reg.blood_group} onChange={(e) => setReg({ ...reg, blood_group: e.target.value })} />
            {hivOk ? (
              <Input
                label="HIV status"
                value={reg.hiv_status}
                onChange={(e) => setReg({ ...reg, hiv_status: e.target.value })}
              />
            ) : (
              <p className="col-span-2 text-xs text-text-muted">HIV status: Restricted (requires HIV access flag)</p>
            )}
            <Input label="Hb g/dL" value={reg.hb_g_dl} onChange={(e) => setReg({ ...reg, hb_g_dl: e.target.value })} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={reg.previous_cs} onChange={(e) => setReg({ ...reg, previous_cs: e.target.checked })} />
            Previous C-section
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={reg.multiple_pregnancy} onChange={(e) => setReg({ ...reg, multiple_pregnancy: e.target.checked })} />
            Multiple pregnancy
          </label>
          <Button type="button" disabled={busy || !reg.patient_id} onClick={register}>
            Save registration
          </Button>
        </div>
      </Modal>

      <Modal open={showDefaulters} onClose={() => setShowDefaulters(false)} title="Missed / defaulters (ANC next visit)">
        <p className="mb-2 text-xs text-text-secondary">
          Definition: active ANC clients (not in maternity) whose next visit date is before today. Call
          outcomes are recorded here.
        </p>
        <Table>
          <TableHead>
            <TableRow>
              <Th>Mother</Th>
              <Th>Missed</Th>
              <Th>Days late</Th>
              <Th>Call outcome</Th>
            </TableRow>
          </TableHead>
          <TableBody>
            {defaulters.map((d) => (
              <TableRow key={d.id}>
                <Td>
                  <div>{d.patient?.full_name}</div>
                  <div className="text-xs text-text-muted">
                    {formatPatientSecondary(d.patient, [d.anc_no])}
                  </div>
                </Td>
                <Td>{d.missed_date}</Td>
                <Td>
                  <StatusChip status="urgent" label={`${d.days_late} days`} />
                </Td>
                <Td>
                  {d.defaulter_call_outcome ? (
                    <span className="text-xs">{d.defaulter_call_outcome}</span>
                  ) : canEdit ? (
                    <div className="flex gap-1">
                      <Select
                        value={callDraft[d.id] || ''}
                        onChange={(e) => setCallDraft((c) => ({ ...c, [d.id]: e.target.value }))}
                        options={CALL_OUTCOMES}
                      />
                      <Button type="button" variant="secondary" disabled={busy} onClick={() => saveDefaulterCall(d.id)}>
                        Save
                      </Button>
                    </div>
                  ) : (
                    '—'
                  )}
                </Td>
              </TableRow>
            ))}
            {!defaulters.length ? (
              <TableRow>
                <Td colSpan={4}>No defaulters</Td>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </Modal>

      <Toast show={toast.show} message={toast.message} type={toast.type} />
    </div>
  );
}
