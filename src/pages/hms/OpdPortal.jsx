/**
 * Screen 01 — OPD outpatient workflow (Phase 1).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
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
import { canOpdAction, getPortalAccess } from '../../permissions/hmsPermissions';
import PatientSafetyBanner from '../../components/hms/PatientSafetyBanner';
import DualIdConfirmModal from '../../components/hms/DualIdConfirmModal';
import SentReceivedPanel from '../../components/hms/SentReceivedPanel';
import IcuBedSummary from '../../components/hms/IcuBedSummary';
import { formatPatientSecondary } from '../../utils/patientDisplay';

const STEPS = [
  'Check-in',
  'Triage / vitals',
  'Waiting',
  'Consultation',
  'Lab / Pharmacy',
  'Billing',
  'Done',
];

const STAGE_FILTERS = [
  { value: '', label: 'All stages' },
  { value: 'triage', label: 'Waiting for triage' },
  { value: 'waiting_doctor', label: 'Waiting for doctor' },
  { value: 'in_consultation', label: 'In consultation' },
  { value: 'lab_pharmacy', label: 'At lab / pharmacy' },
  { value: 'billing', label: 'Billing' },
  { value: 'completed', label: 'Done' },
];

function chipFor(row) {
  if (row.is_urgent) return 'urgent';
  if (row.status === 'completed') return 'done';
  if (['in_consultation', 'in_consult', 'lab_pharmacy', 'billing', 'triage'].includes(row.status)) {
    return 'in-progress';
  }
  return 'waiting';
}

function stageLabel(row) {
  if (row.referral_status_label && row.status !== 'completed') {
    return row.referral_status_label;
  }
  if (row.is_urgent && row.status !== 'completed') return `Urgent`;
  const map = {
    check_in: 'Check-in',
    waiting: 'Waiting for triage',
    triage: 'Triage / vitals',
    triaged: 'Waiting for doctor',
    waiting_doctor: 'Waiting for doctor',
    in_consult: 'In consultation',
    in_consultation: 'In consultation',
    lab_pharmacy: 'At lab',
    billing: 'Billing',
    completed: 'Done',
  };
  return map[row.status] || row.status;
}

function chipForReferral(status) {
  if (status === 'completed') return 'done';
  if (status === 'cancelled') return 'waiting';
  return 'urgent';
}

export default function OpdPortal() {
  const { role } = useAuthContext();
  const access = getPortalAccess(role, 'opd');
  const canEdit = ['edit', 'full'].includes(access);
  const canCheckIn = canOpdAction(role, 'check_in');
  const canTriage = canOpdAction(role, 'triage');
  const canConsult = canOpdAction(role, 'consult');

  const [queue, setQueue] = useState([]);
  const [kpis, setKpis] = useState(null);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(null);
  const [patients, setPatients] = useState([]);
  const [providers, setProviders] = useState([]);
  const [catalogue, setCatalogue] = useState([]);
  const [icdHits, setIcdHits] = useState([]);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkIn, setCheckIn] = useState({
    patient_id: '',
    visit_type: 'new',
    chief_complaint: '',
    doctor_id: '',
    appointment_id: '',
  });
  const [patientSearch, setPatientSearch] = useState('');
  const [patientHits, setPatientHits] = useState([]);
  const [searchDone, setSearchDone] = useState(false);
  const [todayAppts, setTodayAppts] = useState([]);
  const [linkedPregnancy, setLinkedPregnancy] = useState(null);
  const [form, setForm] = useState({
    bp: '',
    temp: '',
    pulse: '',
    spo2: '',
    weight: '',
    height: '',
    resp_rate: '',
    chief_complaint: '',
    history: '',
    diagnosis: '',
    diagnosis_icd10: '',
    plan: '',
    doctor_id: '',
  });
  const [labIds, setLabIds] = useState([]);
  const [rxText, setRxText] = useState('');
  const [rxProvisional, setRxProvisional] = useState(false);
  const [rxWaitForResult, setRxWaitForResult] = useState(false);
  const [dxProvisional, setDxProvisional] = useState(false);
  const [dxAwaitingLab, setDxAwaitingLab] = useState(false);
  const [dualIdOpen, setDualIdOpen] = useState(false);
  const [followUpAt, setFollowUpAt] = useState('');
  const [toast, setToast] = useState({ visible: false, message: '', type: 'success' });
  const [busy, setBusy] = useState(false);
  const [referrals, setReferrals] = useState([]);
  const [selectedReferral, setSelectedReferral] = useState(null);
  const [referralOutcome, setReferralOutcome] = useState('');
  const [emergencyStatus, setEmergencyStatus] = useState(null);
  const [icuOpen, setIcuOpen] = useState(false);
  const [ambOpen, setAmbOpen] = useState(false);
  const [icuForm, setIcuForm] = useState({ priority_level: 'critical', request_notes: '' });
  const [ambForm, setAmbForm] = useState({
    from_address: '',
    to_address: 'St Dominic Hospital',
    priority: 'High',
    pickup_landmark: '',
    contact_phone: '',
    patient_condition: '',
    condition_category: 'medical',
  });
  const [pregnancyTestPositive, setPregnancyTestPositive] = useState(false);

  const notify = (message, type = 'success') => setToast({ visible: true, message, type });

  const loadReferrals = useCallback(async () => {
    try {
      const list = await apiGet('/api/hms/referrals/inbox');
      setReferrals(Array.isArray(list) ? list : []);
    } catch {
      setReferrals([]);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const [q, k] = await Promise.all([
        apiGet('/api/hms/opd/queue'),
        apiGet('/api/hms/opd/kpis'),
      ]);
      setQueue(q || []);
      setKpis(k);
      await loadReferrals();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [loadReferrals]);

  useEffect(() => {
    load();
    (async () => {
      try {
        const [plist, prov] = await Promise.all([
          apiGet('/api/hms/patients?limit=100'),
          apiGet('/api/hms/providers'),
        ]);
        setPatients(plist || []);
        setProviders(prov || []);
      } catch {
        /* ignore */
      }
      try {
        const cat = await apiGet('/api/hms/lab/catalogue');
        setCatalogue(cat || []);
      } catch {
        /* lab catalogue optional until Phase 2 migration */
      }
    })();
  }, [load]);

  useEffect(() => {
    if (!toast.visible) return undefined;
    const t = setTimeout(() => setToast((p) => ({ ...p, visible: false })), 3200);
    return () => clearTimeout(t);
  }, [toast.visible]);

  const filtered = useMemo(() => {
    if (!filter) return queue;
    return queue.filter((r) => r.status === filter || r.stage === filter);
  }, [queue, filter]);

  const loadEmergencyStatus = async (visitId) => {
    if (!visitId) {
      setEmergencyStatus(null);
      return;
    }
    try {
      setEmergencyStatus(await apiGet(`/api/hms/opd/${visitId}/emergency-status`));
    } catch {
      setEmergencyStatus(null);
    }
  };

  const openVisit = async (row) => {
    setSelected(row);
    setLinkedPregnancy(null);
    setPregnancyTestPositive(false);
    const v = row.vitals || {};
    setForm({
      bp: v.bp || '',
      temp: v.temp || '',
      pulse: v.pulse || '',
      spo2: v.spo2 || '',
      weight: v.weight || '',
      height: v.height || '',
      resp_rate: v.resp_rate || '',
      chief_complaint: row.chief_complaint || '',
      history: row.history || '',
      diagnosis: row.diagnosis || '',
      diagnosis_icd10: row.diagnosis_icd10 || '',
      plan: row.plan || '',
      doctor_id: row.doctor_id || '',
    });
    setLabIds([]);
    setRxText('');
    setRxProvisional(Boolean(row.diagnosis_provisional));
    setRxWaitForResult(false);
    setDxProvisional(Boolean(row.diagnosis_provisional));
    setDxAwaitingLab(Boolean(row.diagnosis_awaiting_lab));
    setFollowUpAt('');
    setIcuForm({ priority_level: row.is_urgent ? 'critical' : 'high', request_notes: '' });
    setAmbForm((f) => ({
      ...f,
      patient_condition: row.chief_complaint || '',
      contact_phone: row.patient?.phone || '',
    }));
    loadEmergencyStatus(row.id);
    // REQ-19: if ANC pregnancy exists for this patient, surface a direct open link
    const pid = row.patient_id || row.patient?.id;
    if (!pid) return;
    try {
      const list = await apiGet(`/api/hms/anc/pregnancies?status=active&patient_id=${encodeURIComponent(pid)}`);
      const rows = Array.isArray(list) ? list : [];
      setLinkedPregnancy(rows[0] || null);
    } catch {
      setLinkedPregnancy(null);
    }
  };

  const submitIcu = async () => {
    if (!selected) return;
    if (!icuForm.request_notes.trim()) return notify('ICU transfer notes required', 'error');
    setBusy(true);
    try {
      const res = await apiPost(`/api/hms/opd/${selected.id}/request-icu`, icuForm);
      notify(res.confirmation || 'ICU transfer requested');
      setIcuOpen(false);
      await loadEmergencyStatus(selected.id);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const submitAmbulance = async () => {
    if (!selected) return;
    if (!ambForm.from_address.trim() || !ambForm.to_address.trim()) {
      return notify('From and to addresses are required', 'error');
    }
    setBusy(true);
    try {
      const res = await apiPost(`/api/hms/opd/${selected.id}/request-ambulance`, ambForm);
      notify(res.confirmation || 'Ambulance requested');
      if (res.none_free) notify(res.none_free_message || 'No ambulance free', 'error');
      setAmbOpen(false);
      await loadEmergencyStatus(selected.id);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const runPatientSearch = async () => {
    const q = patientSearch.trim();
    if (q.length < 2) {
      notify('Search by name, MRN or phone (min 2 characters)', 'error');
      return;
    }
    try {
      const list = await apiGet(`/api/hms/patients?q=${encodeURIComponent(q)}&limit=25`);
      setPatientHits(Array.isArray(list) ? list : []);
      setSearchDone(true);
      if (!(list || []).length) notify('No patients found — register first if needed', 'error');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const loadTodayAppts = async (patientId) => {
    if (!patientId) {
      setTodayAppts([]);
      return;
    }
    try {
      const today = new Date().toISOString().slice(0, 10);
      const list = await apiGet(
        `/api/hms/appointments?date=${today}&patient_id=${encodeURIComponent(patientId)}`
      );
      const rows = Array.isArray(list) ? list : list?.data || [];
      setTodayAppts(
        rows.filter((a) => ['booked', 'reminded', 'arrived'].includes(a.hms_status || a.status))
      );
    } catch {
      setTodayAppts([]);
    }
  };

  const doCheckIn = async () => {
    if (!canEdit) return notify('Not allowed to check in', 'error');
    setBusy(true);
    try {
      const payload = {
        patient_id: checkIn.patient_id,
        visit_type: checkIn.visit_type,
        chief_complaint: checkIn.chief_complaint,
        doctor_id: checkIn.doctor_id || undefined,
        appointment_id: checkIn.appointment_id || undefined,
      };
      const visit = await apiPost('/api/hms/opd/check-in', payload);
      notify(
        visit.appointment_id
          ? `Checked in · token ${visit.token_no} · appointment Arrived`
          : `Checked in · token ${visit.token_no}`
      );
      setCheckInOpen(false);
      setCheckIn({ patient_id: '', visit_type: 'new', chief_complaint: '', doctor_id: '', appointment_id: '' });
      await load();
      openVisit(visit);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveVitalsOrConsult = async (nextStatus = null) => {
    if (!selected || !canEdit) return;
    setBusy(true);
    try {
      const patch = {
        chief_complaint: form.chief_complaint,
        history: form.history,
        diagnosis: form.diagnosis,
        diagnosis_icd10: form.diagnosis_icd10,
        plan: form.plan,
        doctor_id: form.doctor_id || null,
        vitals: {
          bp: form.bp,
          temp: form.temp,
          pulse: form.pulse,
          spo2: form.spo2,
          weight: form.weight,
          height: form.height,
          resp_rate: form.resp_rate,
        },
      };
      if (nextStatus) patch.status = nextStatus;
      const updated = await apiPatch(`/api/hms/opd/${selected.id}`, patch);
      notify(updated.is_urgent ? 'Saved · flagged URGENT' : 'Visit updated');
      await load();
      openVisit(updated);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const searchIcd = async (q) => {
    setForm((f) => ({ ...f, diagnosis: q }));
    if (!q || q.length < 2) {
      setIcdHits([]);
      return;
    }
    try {
      const hits = await apiGet(`/api/hms/icd10?q=${encodeURIComponent(q)}`);
      setIcdHits(hits || []);
    } catch {
      setIcdHits([]);
    }
  };

  const orderLab = async () => {
    if (!selected || !canEdit) return;
    if (!labIds.length) return notify('Select at least one lab test', 'error');
    setBusy(true);
    try {
      await apiPost(`/api/hms/opd/${selected.id}/order-lab`, { test_ids: labIds });
      await apiPatch(`/api/hms/opd/${selected.id}`, { status: 'lab_pharmacy' });
      notify('Lab order created');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const prescribe = () => {
    if (!selected || !canEdit) return;
    if (!rxText.trim()) return notify('Enter medication text', 'error');
    if (rxWaitForResult) {
      return notify('Waiting for lab result — prescription not sent. Uncheck wait or mark provisional.', 'error');
    }
    setDualIdOpen(true);
  };

  const prescribeAfterDualId = async (dualId) => {
    if (!selected || !canEdit) return;
    setBusy(true);
    try {
      // Persist provisional diagnosis flags with prescribe
      await apiPatch(`/api/hms/opd/${selected.id}`, {
        diagnosis: form.diagnosis,
        diagnosis_icd10: form.diagnosis_icd10,
        diagnosis_provisional: dxProvisional || rxProvisional,
        diagnosis_awaiting_lab: dxAwaitingLab || rxWaitForResult,
      });
      await apiPost(`/api/hms/opd/${selected.id}/prescribe`, {
        items: [{ medication_text: rxText.trim(), quantity: 1 }],
        is_provisional: rxProvisional || dxProvisional,
        wait_for_result: rxWaitForResult,
        dual_id: dualId,
      });
      await apiPatch(`/api/hms/opd/${selected.id}`, { status: 'lab_pharmacy' });
      setDualIdOpen(false);
      notify(rxProvisional || dxProvisional ? 'Provisional prescription sent to pharmacy' : 'Prescription sent to pharmacy');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const bookFollowUp = async () => {
    if (!selected || !canEdit) return;
    if (!followUpAt) return notify('Pick follow-up date/time', 'error');
    setBusy(true);
    try {
      await apiPost(`/api/hms/opd/${selected.id}/follow-up`, {
        scheduled_at: new Date(followUpAt).toISOString(),
        doctor_id: form.doctor_id || selected.doctor_id,
        reason: 'OPD follow-up',
      });
      notify('Follow-up appointment booked');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const completeVisit = async () => {
    if (!selected || !canEdit) return;
    setBusy(true);
    try {
      await apiPatch(`/api/hms/opd/${selected.id}`, {
        chief_complaint: form.chief_complaint,
        history: form.history,
        diagnosis: form.diagnosis,
        diagnosis_icd10: form.diagnosis_icd10,
        plan: form.plan,
        doctor_id: form.doctor_id || null,
        vitals: {
          bp: form.bp,
          temp: form.temp,
          pulse: form.pulse,
          spo2: form.spo2,
          weight: form.weight,
          height: form.height,
          resp_rate: form.resp_rate,
        },
        status: 'billing',
      });
      await apiPost(`/api/hms/opd/${selected.id}/complete`, {});
      notify('Visit completed → billing charge');
      await load();
      setSelected(null);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const currentStep = selected?.step_index ?? 0;

  const advanceReferral = async (status) => {
    if (!selectedReferral) return;
    if (status === 'completed' && !String(referralOutcome || '').trim()) {
      return notify('Enter an outcome before completing', 'error');
    }
    if (!canConsult) return notify('Doctor consult permission required', 'error');
    setBusy(true);
    try {
      await apiPatch(`/api/hms/referrals/${selectedReferral.id}`, {
        status,
        outcome: referralOutcome || undefined,
      });
      notify(
        status === 'completed'
          ? 'Referral completed — outcome sent back to referrer'
          : `Referral marked ${status.replace('_', ' ')}`
      );
      setReferralOutcome('');
      setSelectedReferral(null);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openReferrals = referrals.filter((r) =>
    ['pending', 'accepted', 'in_review'].includes(r.status)
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="OPD — Outpatient"
        purpose="Check in walk-ins, record vitals, consult, then send to lab, pharmacy and billing."
        actions={
          canCheckIn ? (
            <>
              <Button type="button" onClick={() => setCheckInOpen(true)}>
                + Check in patient
              </Button>
              <Link to="/hms/patients" className="inline-flex">
                <Button type="button" variant="secondary">
                  Register new patient
                </Button>
              </Link>
            </>
          ) : canEdit || canTriage || canConsult ? (
            <StatusChip status="waiting" label="OPD actions limited by your role" />
          ) : (
            <StatusChip status="waiting" label="View only — no OPD edit actions" />
          )
        }
      />

      <WorkflowStepper steps={STEPS} current={currentStep} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Visits today" value={kpis?.visits_today ?? '—'} />
        <KpiTile label="Waiting for triage" value={kpis?.waiting_triage ?? '—'} />
        <KpiTile label="Waiting for doctor" value={kpis?.waiting_doctor ?? '—'} />
        <KpiTile label="Referral inbox" value={openReferrals.length} />
      </div>

      <IcuBedSummary />

      <Card title="Doctor referral inbox">
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <Table>
              <TableHead>
                <TableRow>
                  <Th>Patient</Th>
                  <Th>From</Th>
                  <Th>Urgency</Th>
                  <Th>Reason</Th>
                  <Th>Status</Th>
                </TableRow>
              </TableHead>
              <TableBody>
                {referrals.map((r) => (
                  <TableRow
                    key={r.id}
                    className={`cursor-pointer ${selectedReferral?.id === r.id ? 'bg-primary/5' : ''}`}
                    onClick={() => {
                      setSelectedReferral(r);
                      setReferralOutcome(r.outcome || '');
                    }}
                  >
                    <Td>
                      <div>{r.patient?.full_name || '—'}</div>
                      <div className="text-xs text-text-muted">{r.patient?.mrn || ''}</div>
                    </Td>
                    <Td>
                      <div className="uppercase text-xs">{r.source_module}</div>
                      <div className="text-xs text-text-muted">{r.sender?.full_name || r.sender_role || '—'}</div>
                    </Td>
                    <Td className="capitalize">{r.urgency}</Td>
                    <Td className="max-w-[14rem] truncate">{r.reason}</Td>
                    <Td>
                      <StatusChip status={chipForReferral(r.status)} label={r.status_label || r.status} />
                    </Td>
                  </TableRow>
                ))}
                {!referrals.length ? (
                  <TableRow>
                    <Td colSpan={5} className="text-text-muted">
                      No clinical referrals
                    </Td>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
          <div className="space-y-3 lg:col-span-2">
            {selectedReferral ? (
              <>
                <h3 className="font-semibold text-text-primary">
                  {selectedReferral.patient?.full_name || 'Patient'} · {selectedReferral.source_module?.toUpperCase()}
                </h3>
                <p className="text-sm text-text-secondary">{selectedReferral.reason}</p>
                <p className="text-xs text-text-muted">
                  Sender: {selectedReferral.sender?.full_name || selectedReferral.sender_role || '—'} ·{' '}
                  {selectedReferral.created_at
                    ? new Date(selectedReferral.created_at).toLocaleString()
                    : ''}
                </p>
                {canConsult && ['pending', 'accepted', 'in_review'].includes(selectedReferral.status) ? (
                  <>
                    <Input
                      label="Outcome (required to complete)"
                      value={referralOutcome}
                      onChange={(e) => setReferralOutcome(e.target.value)}
                      placeholder="Assessment / plan returned to referrer"
                    />
                    <div className="flex flex-wrap gap-2">
                      {selectedReferral.status === 'pending' ? (
                        <Button type="button" disabled={busy} onClick={() => advanceReferral('accepted')}>
                          Accept
                        </Button>
                      ) : null}
                      {selectedReferral.status !== 'in_review' ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => advanceReferral('in_review')}
                        >
                          In review
                        </Button>
                      ) : null}
                      <Button type="button" disabled={busy} onClick={() => advanceReferral('completed')}>
                        Complete with outcome
                      </Button>
                    </div>
                  </>
                ) : selectedReferral.outcome ? (
                  <p className="text-sm">
                    <span className="font-medium">Outcome:</span> {selectedReferral.outcome}
                  </p>
                ) : (
                  <p className="text-sm text-text-muted">Select a referral to review.</p>
                )}
              </>
            ) : (
              <p className="text-sm text-text-secondary">Select a referral from the inbox.</p>
            )}
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="space-y-3 lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-text-primary">Today&apos;s queue</h2>
            <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="w-auto">
              {STAGE_FILTERS.map((f) => (
                <option key={f.value || 'all'} value={f.value}>
                  {f.label}
                </option>
              ))}
            </Select>
          </div>
          <Table>
            <TableHead>
              <TableRow>
                <Th>Token</Th>
                <Th>Patient</Th>
                <Th>Complaint</Th>
                <Th>Stage</Th>
                <Th>Wait</Th>
              </TableRow>
            </TableHead>
            <TableBody>
              {filtered.map((row) => (
                <TableRow
                  key={row.id}
                  className={`cursor-pointer ${selected?.id === row.id ? 'bg-primary/5' : ''}`}
                  onClick={() => openVisit(row)}
                >
                  <Td className="font-mono">{String(row.token_no || 0).padStart(3, '0')}</Td>
                  <Td>
                    <div>{row.patient?.full_name || '—'}</div>
                    <div className="text-xs text-text-muted">
                      {formatPatientSecondary(row.patient, [
                        row.patient?.anc_no || row.anc_no,
                        row.patient?.art_no || row.art_no,
                      ])}
                    </div>
                  </Td>
                  <Td>{row.chief_complaint || '—'}</Td>
                  <Td>
                    <StatusChip status={chipFor(row)} label={stageLabel(row)} />
                  </Td>
                  <Td>{row.wait_min != null ? `${row.wait_min} min` : '—'}</Td>
                </TableRow>
              ))}
              {!filtered.length ? (
                <TableRow>
                  <Td colSpan={5} className="text-text-muted">
                    No visits in queue
                  </Td>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </Card>

        <Card className="space-y-3 lg:col-span-2">
          {selected ? (
            <>
              <h2 className="text-lg font-semibold text-text-primary">
                Consultation · {selected.patient?.full_name || 'Patient'} · Token{' '}
                {String(selected.token_no || 0).padStart(3, '0')}
              </h2>
              <p className="text-xs text-text-muted">
                {[selected.patient?.mrn, linkedPregnancy?.anc_no].filter(Boolean).join(' · ') ||
                  selected.patient?.mrn ||
                  '—'}
              </p>
              {linkedPregnancy ? (
                <p className="text-sm">
                  Active ANC on file ({linkedPregnancy.anc_no || 'pregnancy'}).{' '}
                  <Link
                    className="text-primary underline"
                    to={`/hms/anc?patient=${encodeURIComponent(selected.patient_id || selected.patient?.id || '')}&pregnancy=${encodeURIComponent(linkedPregnancy.id)}`}
                  >
                    Open ANC record
                  </Link>
                </p>
              ) : (
                <div className="rounded-md border border-border bg-surface-muted/30 px-3 py-2 text-sm space-y-2">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={pregnancyTestPositive}
                      disabled={!canEdit}
                      onChange={(e) => setPregnancyTestPositive(e.target.checked)}
                    />
                    Pregnancy test positive (same patient record)
                  </label>
                  {pregnancyTestPositive ? (
                    <p>
                      Start ANC on this MRN —{' '}
                      <Link
                        className="text-primary underline font-medium"
                        to={`/hms/anc?patient=${encodeURIComponent(selected.patient_id || selected.patient?.id || '')}&register=1`}
                      >
                        Register ANC on this patient
                      </Link>
                    </p>
                  ) : null}
                </div>
              )}
              {emergencyStatus?.icu || emergencyStatus?.ambulance ? (
                <div className="rounded-md border border-border bg-surface-muted/40 px-3 py-2 text-sm">
                  <p className="text-xs font-semibold uppercase text-text-muted">Emergency status</p>
                  {emergencyStatus.icu ? (
                    <p>
                      ICU: <StatusChip status="urgent" label={emergencyStatus.icu.request_status} />{' '}
                      <span className="text-text-secondary">{emergencyStatus.icu.priority_level}</span>
                    </p>
                  ) : null}
                  {emergencyStatus.ambulance ? (
                    <p>
                      Ambulance: <StatusChip status="urgent" label={emergencyStatus.ambulance.status} />{' '}
                      <span className="text-text-secondary">{emergencyStatus.ambulance.priority}</span>
                    </p>
                  ) : null}
                </div>
              ) : null}
              <PatientSafetyBanner
                allergies={selected.patient?.allergies}
                weightKg={form.weight || selected.patient?.weight_kg}
                pregnancyStatus={
                  linkedPregnancy
                    ? 'pregnant'
                    : selected.patient?.pregnancy_status || selected.patient?.pregnancy
                }
                keyLabs={selected.patient?.key_labs}
              />
              {!canEdit ? (
                <p className="text-sm text-text-secondary">Your role can view the queue but cannot edit OPD.</p>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                {[
                  ['bp', 'BP'],
                  ['temp', 'Temp °C'],
                  ['pulse', 'Pulse'],
                  ['spo2', 'SpO2 %'],
                  ['weight', 'Weight kg'],
                  ['height', 'Height cm'],
                  ['resp_rate', 'Resp. rate'],
                ].map(([key, label]) => (
                  <label key={key} className="text-sm">
                    <span className="mb-1 block text-text-secondary">{label}</span>
                    <Input
                      disabled={!canEdit}
                      value={form[key]}
                      onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                    />
                  </label>
                ))}
              </div>
              {form.weight && form.height ? (
                <p className="text-xs text-text-secondary">
                  BMI:{' '}
                  {(
                    Number(form.weight) /
                    ((Number(form.height) / 100) * (Number(form.height) / 100))
                  ).toFixed(1)}
                </p>
              ) : null}
              <label className="block text-sm">
                <span className="mb-1 block text-text-secondary">Complaint & history</span>
                <Input
                  disabled={!canEdit}
                  value={form.chief_complaint}
                  onChange={(e) => setForm((f) => ({ ...f, chief_complaint: e.target.value }))}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-text-secondary">Diagnosis (ICD-10 search)</span>
                <Input disabled={!canEdit} value={form.diagnosis} onChange={(e) => searchIcd(e.target.value)} />
                {icdHits.length ? (
                  <ul className="mt-1 max-h-28 overflow-y-auto rounded border border-border bg-surface text-xs">
                    {icdHits.map((h) => (
                      <li key={h.code}>
                        <button
                          type="button"
                          className="w-full px-2 py-1 text-left hover:bg-surface-muted"
                          onClick={() => {
                            setForm((f) => ({
                              ...f,
                              diagnosis: h.label,
                              diagnosis_icd10: h.code,
                            }));
                            setIcdHits([]);
                          }}
                        >
                          {h.code} — {h.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </label>
              <div className="flex flex-wrap gap-4 text-xs text-text-secondary">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={dxProvisional}
                    onChange={(e) => {
                      setDxProvisional(e.target.checked);
                      if (e.target.checked) setDxAwaitingLab(false);
                    }}
                  />
                  Provisional diagnosis (lab pending)
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={dxAwaitingLab}
                    onChange={(e) => {
                      setDxAwaitingLab(e.target.checked);
                      if (e.target.checked) setDxProvisional(false);
                    }}
                  />
                  Wait for lab result
                </label>
              </div>
              <label className="block text-sm">
                <span className="mb-1 block text-text-secondary">Plan / notes</span>
                <Input
                  disabled={!canEdit}
                  value={form.plan}
                  onChange={(e) => setForm((f) => ({ ...f, plan: e.target.value }))}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-text-secondary">Doctor</span>
                <Select
                  disabled={!canEdit}
                  value={form.doctor_id}
                  onChange={(e) => setForm((f) => ({ ...f, doctor_id: e.target.value }))}
                >
                  <option value="">—</option>
                  {providers
                    .filter((p) => p.role === 'Doctor')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                </Select>
              </label>

              {canTriage ? (
                <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => saveVitalsOrConsult('triage')}>
                    Save vitals
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => saveVitalsOrConsult('waiting_doctor')}
                  >
                    Send to waiting
                  </Button>
                  {canConsult ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => saveVitalsOrConsult('in_consultation')}
                    >
                      Start consult
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {canConsult ? (
                <div className="space-y-2 border-t border-border pt-3">
                  <div className="text-sm font-medium">Emergency route</div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => setIcuOpen(true)}>
                      Request ICU transfer
                    </Button>
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => setAmbOpen(true)}>
                      Request ambulance
                    </Button>
                  </div>
                  <div className="text-sm font-medium">Order lab</div>
                  <Select
                    multiple
                    value={labIds}
                    onChange={(e) =>
                      setLabIds(Array.from(e.target.selectedOptions).map((o) => o.value))
                    }
                    className="min-h-[5rem]"
                  >
                    {(catalogue || []).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.code || t.name} — {t.name}
                      </option>
                    ))}
                  </Select>
                  <Button type="button" variant="secondary" disabled={busy} onClick={orderLab}>
                    Order lab
                  </Button>
                  <PatientSafetyBanner
                    allergies={selected.patient?.allergies}
                    weightKg={form.weight || selected.patient?.weight_kg}
                    pregnancyStatus={
                      selected.patient?.pregnancy_status || selected.patient?.pregnancy
                    }
                    keyLabs={selected.patient?.key_labs}
                  />
                  <Input
                    placeholder="Prescribe (medication text)"
                    value={rxText}
                    onChange={(e) => setRxText(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-4 text-xs text-text-secondary">
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={rxProvisional}
                        onChange={(e) => {
                          setRxProvisional(e.target.checked);
                          if (e.target.checked) setRxWaitForResult(false);
                        }}
                      />
                      Provisional Rx (pending lab)
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={rxWaitForResult}
                        onChange={(e) => {
                          setRxWaitForResult(e.target.checked);
                          if (e.target.checked) setRxProvisional(false);
                        }}
                      />
                      Wait for result (do not prescribe)
                    </label>
                  </div>
                  <Button type="button" variant="secondary" disabled={busy} onClick={prescribe}>
                    Prescribe
                  </Button>
                  <Input
                    type="datetime-local"
                    value={followUpAt}
                    onChange={(e) => setFollowUpAt(e.target.value)}
                  />
                  <Button type="button" variant="secondary" disabled={busy} onClick={bookFollowUp}>
                    Book follow-up
                  </Button>
                  <Button type="button" disabled={busy} onClick={completeVisit}>
                    Complete visit → Billing
                  </Button>
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-text-secondary">Select a visit from the queue.</p>
          )}
        </Card>
      </div>

      <Modal
        open={checkInOpen}
        onClose={() => {
          setCheckInOpen(false);
          setPatientSearch('');
          setPatientHits([]);
          setSearchDone(false);
        }}
        title="Check in patient"
      >
        <div className="space-y-3">
          <p className="text-xs text-text-secondary">
            Search and select a registered patient before charting — no anonymous check-in.
          </p>
          <label className="block text-sm">
            <span className="mb-1 block">Search patient (name / MRN / phone)</span>
            <div className="flex gap-2">
              <Input
                value={patientSearch}
                onChange={(e) => {
                  setPatientSearch(e.target.value);
                  setSearchDone(false);
                }}
                placeholder="Type at least 2 characters"
              />
              <Button type="button" variant="secondary" onClick={runPatientSearch}>
                Search
              </Button>
            </div>
          </label>
          <Select
            label={
              searchDone
                ? `Patient (${patientHits.length} result${patientHits.length === 1 ? '' : 's'})`
                : 'Patient'
            }
            value={checkIn.patient_id}
            onChange={(e) => {
              const patient_id = e.target.value;
              setCheckIn((c) => ({ ...c, patient_id, appointment_id: '' }));
              loadTodayAppts(patient_id);
            }}
            disabled={!searchDone}
            options={[
              {
                value: '',
                label: searchDone
                  ? patientHits.length
                    ? 'Select from results…'
                    : 'No matches — register first'
                  : 'Search first…',
              },
              ...patientHits.map((p) => ({
                value: p.id,
                label: `${p.mrn || '—'} — ${p.full_name || ''}`,
              })),
            ]}
          />
          <p className="text-xs text-text-muted">
            New patient?{' '}
            <Link className="text-primary underline" to="/hms/patients">
              Register in Patients
            </Link>{' '}
            first.
          </p>
          {todayAppts.length ? (
            <label className="block text-sm">
              <span className="mb-1 block">Linked appointment (optional)</span>
              <Select
                value={checkIn.appointment_id}
                onChange={(e) => setCheckIn((c) => ({ ...c, appointment_id: e.target.value }))}
              >
                <option value="">Auto-match today&apos;s booked slot</option>
                {todayAppts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {(a.clinic || 'opd').toUpperCase()} ·{' '}
                    {a.slot_start || a.scheduled_at
                      ? new Date(a.slot_start || a.scheduled_at).toLocaleTimeString()
                      : '—'}{' '}
                    · {a.hms_status}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          <label className="block text-sm">
            <span className="mb-1 block">Visit type</span>
            <Select
              value={checkIn.visit_type}
              onChange={(e) => setCheckIn((c) => ({ ...c, visit_type: e.target.value }))}
            >
              <option value="new">New</option>
              <option value="revisit">Revisit</option>
            </Select>
          </label>
          <Input
            placeholder="Chief complaint"
            value={checkIn.chief_complaint}
            onChange={(e) => setCheckIn((c) => ({ ...c, chief_complaint: e.target.value }))}
          />
          <Button type="button" disabled={busy || !checkIn.patient_id} onClick={doCheckIn}>
            Check in
          </Button>
        </div>
      </Modal>

      <Modal open={icuOpen} onClose={() => setIcuOpen(false)} title="Request ICU transfer">
        <div className="space-y-3">
          <p className="text-sm text-text-secondary">
            {selected?.patient?.full_name || 'Patient'} — creates a pending ICU admission request.
          </p>
          <Select
            label="Priority"
            value={icuForm.priority_level}
            onChange={(e) => setIcuForm({ ...icuForm, priority_level: e.target.value })}
            options={[
              { value: 'critical', label: 'Critical' },
              { value: 'high', label: 'High' },
              { value: 'medium', label: 'Medium' },
              { value: 'low', label: 'Low' },
            ]}
          />
          <Input
            label="Clinical notes (required)"
            value={icuForm.request_notes}
            onChange={(e) => setIcuForm({ ...icuForm, request_notes: e.target.value })}
            placeholder="Reason for ICU transfer"
          />
          <Button type="button" disabled={busy} onClick={submitIcu}>
            Confirm ICU request
          </Button>
        </div>
      </Modal>

      <Modal open={ambOpen} onClose={() => setAmbOpen(false)} title="Request ambulance">
        <div className="space-y-3">
          <Input
            label="From address (required)"
            value={ambForm.from_address}
            onChange={(e) => setAmbForm({ ...ambForm, from_address: e.target.value })}
          />
          <Input
            label="To address (required)"
            value={ambForm.to_address}
            onChange={(e) => setAmbForm({ ...ambForm, to_address: e.target.value })}
          />
          <Select
            label="Priority"
            value={ambForm.priority}
            onChange={(e) => setAmbForm({ ...ambForm, priority: e.target.value })}
            options={[
              { value: 'High', label: 'High' },
              { value: 'Medium', label: 'Medium' },
              { value: 'Low', label: 'Low' },
            ]}
          />
          <Input
            label="Pickup landmark"
            value={ambForm.pickup_landmark}
            onChange={(e) => setAmbForm({ ...ambForm, pickup_landmark: e.target.value })}
          />
          <Input
            label="Contact phone"
            value={ambForm.contact_phone}
            onChange={(e) => setAmbForm({ ...ambForm, contact_phone: e.target.value })}
          />
          <Select
            label="Condition category (driver-visible)"
            value={ambForm.condition_category}
            onChange={(e) => setAmbForm({ ...ambForm, condition_category: e.target.value })}
            options={[
              { value: 'trauma', label: 'Trauma' },
              { value: 'obstetric', label: 'Obstetric' },
              { value: 'medical', label: 'Medical' },
              { value: 'pediatric', label: 'Pediatric' },
              { value: 'other', label: 'Other' },
            ]}
          />
          <Input
            label="Patient condition (clinical — not shown to driver)"
            value={ambForm.patient_condition}
            onChange={(e) => setAmbForm({ ...ambForm, patient_condition: e.target.value })}
          />
          <Button type="button" disabled={busy} onClick={submitAmbulance}>
            Confirm ambulance request
          </Button>
        </div>
      </Modal>

      <DualIdConfirmModal
        open={dualIdOpen}
        onClose={() => setDualIdOpen(false)}
        onConfirm={prescribeAfterDualId}
        patient={selected?.patient}
        actionLabel="Confirm & prescribe"
        busy={busy}
      />

      <SentReceivedPanel portalKey="opd" canEdit={canConsult} />

      <Toast visible={toast.visible} message={toast.message} type={toast.type} />
    </div>
  );
}
