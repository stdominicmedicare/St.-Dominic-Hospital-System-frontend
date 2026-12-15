/**
 * Screen 02 — Appointments & follow-up (Phase 1).
 * Missed/defaulter: Run EOD button + optional host cron (scripts/eod-mark-missed.js).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { appointmentClinicLabel, canAccessHiv } from '../../utils/hivPrivacy';
import { formatPatientSecondary } from '../../utils/patientDisplay';

const STEPS = ['Booked', 'Reminded', 'Arrived', 'Seen', 'Missed → follow-up'];

const CLINICS = [
  { value: '', label: 'All clinics' },
  { value: 'opd', label: 'OPD' },
  { value: 'anc', label: 'ANC' },
  { value: 'pnc', label: 'PNC' },
  { value: 'immunization', label: 'Immunization' },
  { value: 'fp', label: 'Family planning' },
  { value: 'hiv', label: 'Special clinic' },
  { value: 'pharmacy', label: 'Pharmacy' },
  { value: 'lab', label: 'Laboratory' },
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

function chipFor(status) {
  if (status === 'seen') return 'done';
  if (status === 'missed') return 'urgent';
  if (status === 'arrived' || status === 'reminded') return 'in-progress';
  return 'waiting';
}

function stepIndex(status) {
  const map = { booked: 0, reminded: 1, arrived: 2, seen: 3, missed: 4 };
  return map[status] ?? 0;
}

export default function AppointmentsPortal() {
  const { role, profile } = useAuthContext();
  const access = getPortalAccess(role, 'appointments');
  const canEdit = ['edit', 'full'].includes(access);
  const hivOk = canAccessHiv(profile, role);

  const today = new Date().toISOString().slice(0, 10);
  const [tab, setTab] = useState('day'); // day | week | defaulters
  const [date, setDate] = useState(today);
  const [clinic, setClinic] = useState('');
  const [rows, setRows] = useState([]);
  const [kpis, setKpis] = useState(null);
  const [patients, setPatients] = useState([]);
  const [providers, setProviders] = useState([]);
  const [selected, setSelected] = useState(null);
  const [bookOpen, setBookOpen] = useState(false);
  const [form, setForm] = useState({
    patient_id: '',
    clinic: 'opd',
    doctor_id: '',
    slot_start: '',
    reason: '',
    reminder_phone: '',
    reminder_sms: true,
  });
  const [toast, setToast] = useState({ visible: false, message: '', type: 'success' });
  const [busy, setBusy] = useState(false);
  const [immEarlyError, setImmEarlyError] = useState(null);
  const [callOutcome, setCallOutcome] = useState('');
  const [callNotes, setCallNotes] = useState('');

  const notify = (message, type = 'success') => setToast({ visible: true, message, type });

  const reasonLooksLikeVaccine = (reason) => {
    const r = String(reason || '').toLowerCase();
    if (!r.trim()) return false;
    return /vacc|imm|penta|opv|bcg|measles|yellow|rota|pcv|hep|dtp|ipv|hpv|dose|antigen/.test(r);
  };

  const load = useCallback(async () => {
    try {
      let url = '/api/hms/appointments?';
      if (tab === 'defaulters') {
        url += 'defaulters=1';
      } else if (tab === 'week') {
        const start = new Date(date);
        const end = new Date(date);
        end.setDate(end.getDate() + 6);
        url += `from=${start.toISOString()}&to=${end.toISOString()}`;
      } else {
        url += `date=${date}`;
      }
      if (clinic) url += `&clinic=${clinic}`;
      const [list, kpi] = await Promise.all([
        apiGet(url),
        apiGet(`/api/hms/appointments/kpis?date=${date}`),
      ]);
      setRows(list || []);
      setKpis(kpi);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [tab, date, clinic]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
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
    })();
  }, []);

  useEffect(() => {
    if (!toast.visible) return undefined;
    const t = setTimeout(() => setToast((p) => ({ ...p, visible: false })), 3200);
    return () => clearTimeout(t);
  }, [toast.visible]);

  const book = async ({ allowEarly = false } = {}) => {
    if (!canEdit) return;
    setBusy(true);
    setImmEarlyError(null);
    try {
      await apiPost('/api/hms/appointments', {
        ...form,
        scheduled_at: form.slot_start ? new Date(form.slot_start).toISOString() : null,
        slot_start: form.slot_start ? new Date(form.slot_start).toISOString() : null,
        ...(allowEarly ? { allow_early: true } : {}),
      });
      notify(allowEarly ? 'Appointment booked (early-dose override)' : 'Appointment booked');
      setBookOpen(false);
      setImmEarlyError(null);
      await load();
    } catch (err) {
      const code = err.data?.code || err.data?.error_code;
      if (err.status === 422 || code === 'IMM_TOO_EARLY') {
        setImmEarlyError(err.message || 'Dose is too early for this child’s schedule');
        notify(err.message || 'Immunization dose too early', 'error');
      } else {
        notify(err.message, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (id, hms_status) => {
    if (!canEdit) return;
    setBusy(true);
    try {
      await apiPatch(`/api/hms/appointments/${id}`, { hms_status });
      notify(`Marked ${hms_status}`);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const selectRow = (row) => {
    setSelected(row);
    setCallOutcome(row?.call_outcome || '');
    setCallNotes(row?.call_outcome_notes || '');
  };

  const saveCallOutcome = async () => {
    if (!selected || !canEdit) return;
    if (!callOutcome) return notify('Select a call outcome', 'error');
    setBusy(true);
    try {
      const updated = await apiPatch(`/api/hms/appointments/${selected.id}`, {
        call_outcome: callOutcome,
        call_outcome_notes: callNotes || undefined,
      });
      notify('Call outcome saved');
      setSelected(updated);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const reschedule = async () => {
    if (!selected || !canEdit || !form.slot_start) return;
    setBusy(true);
    try {
      await apiPatch(`/api/hms/appointments/${selected.id}`, {
        reschedule: true,
        slot_start: new Date(form.slot_start).toISOString(),
        doctor_id: form.doctor_id || selected.doctor_id,
      });
      notify('Rescheduled');
      setSelected(null);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const markMissedEod = async () => {
    if (!canEdit) return;
    if (!window.confirm(`Mark all booked/reminded appointments on or before ${date} as missed?`)) return;
    setBusy(true);
    try {
      const res = await apiPost('/api/hms/appointments/mark-missed', { date });
      notify(`EOD: marked ${res.marked} appointment(s) missed for ${res.date || date}`);
      setTab('defaulters');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  /** HTML 2.2 — send day-before SMS (defaults to tomorrow; pass viewed date if needed). */
  const sendSmsReminders = async () => {
    if (!canEdit) return;
    const tomorrow = new Date();
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const target = tomorrow.toISOString().slice(0, 10);
    if (
      !window.confirm(
        `Send SMS reminders for appointments on ${target} (reminder_sms + phone)?`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await apiPost('/api/hms/appointments/send-reminders', { date: target });
      notify(
        `SMS ${res.date}: sent ${res.sent}, skipped ${res.skipped}, failed ${res.failed} (${res.provider})`,
        res.failed ? 'error' : 'success'
      );
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const groupedWeek = useMemo(() => {
    if (tab !== 'week') return null;
    const map = {};
    for (const r of rows) {
      const d = (r.slot_start || r.scheduled_at || '').slice(0, 10);
      if (!map[d]) map[d] = [];
      map[d].push(r);
    }
    return map;
  }, [rows, tab]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Appointments & follow-up"
        purpose="One booking list for every clinic. Missed visits become follow-up calls."
        actions={
          canEdit ? (
            <>
              <Button
                type="button"
                onClick={() => {
                  setImmEarlyError(null);
                  setBookOpen(true);
                }}
              >
                + Book appointment
              </Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={sendSmsReminders}>
                Send SMS reminders
              </Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={markMissedEod}>
                Run EOD · mark missed
              </Button>
            </>
          ) : null
        }
      />

      <WorkflowStepper steps={STEPS} current={selected ? stepIndex(selected.hms_status) : 0} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Booked today" value={kpis?.booked_today ?? '—'} />
        <KpiTile label="Arrived" value={kpis?.arrived ?? '—'} />
        <KpiTile label="Missed today" value={kpis?.missed_today ?? '—'} />
        <KpiTile label="Defaulters to call" value={kpis?.defaulters_to_call ?? '—'} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {[
          ['day', 'Day list'],
          ['week', 'Week calendar'],
          ['defaulters', 'Missed / defaulters'], // REQ-21 shared label (missed appointments)
        ].map(([id, label]) => (
          <Button
            key={id}
            type="button"
            variant={tab === id ? 'primary' : 'secondary'}
            onClick={() => setTab(id)}
          >
            {label}
          </Button>
        ))}
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-auto" />
        <Select value={clinic} onChange={(e) => setClinic(e.target.value)} className="w-auto">
          {CLINICS.map((c) => (
            <option key={c.value || 'all'} value={c.value}>
              {c.label}
            </option>
          ))}
        </Select>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="space-y-3 lg:col-span-3">
          {tab === 'week' && groupedWeek ? (
            Object.keys(groupedWeek)
              .sort()
              .map((d) => (
                <div key={d} className="space-y-1">
                  <h3 className="text-sm font-semibold text-text-primary">{d}</h3>
                  <AppointmentTable
                    rows={groupedWeek[d]}
                    selected={selected}
                    onSelect={selectRow}
                    canEdit={canEdit}
                    busy={busy}
                    onStatus={setStatus}
                    hivOk={hivOk}
                  />
                </div>
              ))
          ) : (
            <AppointmentTable
              rows={rows}
              selected={selected}
              onSelect={selectRow}
              canEdit={canEdit}
              busy={busy}
              onStatus={setStatus}
              hivOk={hivOk}
            />
          )}
          <p className="text-xs text-text-muted">
            End-of-day: use <strong>Run EOD · mark missed</strong> (or host cron{' '}
            <code>node scripts/eod-mark-missed.js</code>). OPD check-in auto-sets matching
            appointments to <strong>Arrived</strong>. Missed / defaulters ={' '}
            <code>hms_status=missed</code> (distinct from ANC next-visit defaulters).
          </p>
        </Card>

        <Card className="space-y-3 lg:col-span-2">
          {selected ? (
            <>
              <h2 className="text-lg font-semibold">
                {selected.patient?.full_name || 'Patient'} ·{' '}
                {selected.clinic_label || appointmentClinicLabel(selected.clinic)}
              </h2>
              <p className="text-xs text-text-muted">
                {[selected.patient?.mrn, hivOk ? selected.patient?.phone || selected.reminder_phone : null]
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </p>
              <StatusChip status={chipFor(selected.hms_status)} label={selected.hms_status} />
              <p className="text-sm text-text-secondary">
                {selected.slot_start || selected.scheduled_at
                  ? new Date(selected.slot_start || selected.scheduled_at).toLocaleString()
                  : '—'}
                <br />
                With: {selected.provider?.full_name || '—'}
                <br />
                Reason: {selected.reason || '—'}
                {selected.ga_label || selected.ga_weeks != null ? (
                  <>
                    <br />
                    Gestational age: {selected.ga_label || `${selected.ga_weeks} weeks`}
                    {selected.edd ? ` · EDD ${selected.edd}` : ''}
                  </>
                ) : null}
              </p>
              {selected.hms_status === 'missed' && canEdit ? (
                <div className="space-y-2 rounded border border-border p-2">
                  <p className="text-xs font-medium text-text-secondary">Tracing call outcome</p>
                  <Select value={callOutcome} onChange={(e) => setCallOutcome(e.target.value)}>
                    {CALL_OUTCOMES.map((o) => (
                      <option key={o.value || 'blank'} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                  <Input
                    placeholder="Notes (optional)"
                    value={callNotes}
                    onChange={(e) => setCallNotes(e.target.value)}
                  />
                  <Button type="button" disabled={busy} onClick={saveCallOutcome}>
                    Save call outcome
                  </Button>
                  {selected.call_outcome ? (
                    <p className="text-xs text-text-muted">
                      Last: {selected.call_outcome}
                      {selected.call_outcome_at
                        ? ` · ${new Date(selected.call_outcome_at).toLocaleString()}`
                        : ''}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {canEdit ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {['reminded', 'arrived', 'seen', 'missed'].map((s) => (
                      <Button
                        key={s}
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => setStatus(selected.id, s)}
                      >
                        {s}
                      </Button>
                    ))}
                  </div>
                  <Input
                    type="datetime-local"
                    value={form.slot_start}
                    onChange={(e) => setForm((f) => ({ ...f, slot_start: e.target.value }))}
                  />
                  <Select
                    value={form.doctor_id || selected.doctor_id || ''}
                    onChange={(e) => setForm((f) => ({ ...f, doctor_id: e.target.value }))}
                  >
                    <option value="">Provider</option>
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name} ({p.role})
                      </option>
                    ))}
                  </Select>
                  <Button type="button" disabled={busy} onClick={reschedule}>
                    Reschedule
                  </Button>
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-text-secondary">
              Select an appointment. Other modules create next visits here via the shared booking API.
            </p>
          )}
        </Card>
      </div>

      <Modal
        open={bookOpen}
        onClose={() => {
          setBookOpen(false);
          setImmEarlyError(null);
        }}
        title="Book appointment"
      >
        <div className="space-y-3">
          <Select
            value={form.patient_id}
            onChange={(e) => setForm((f) => ({ ...f, patient_id: e.target.value }))}
          >
            <option value="">Patient</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.mrn} — {p.full_name}
              </option>
            ))}
          </Select>
          <Select value={form.clinic} onChange={(e) => setForm((f) => ({ ...f, clinic: e.target.value }))}>
            {CLINICS.filter((c) => c.value).map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
          <Select
            value={form.doctor_id}
            onChange={(e) => setForm((f) => ({ ...f, doctor_id: e.target.value }))}
          >
            <option value="">Doctor / nurse</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name} ({p.role})
              </option>
            ))}
          </Select>
          <Input
            type="datetime-local"
            value={form.slot_start}
            onChange={(e) => setForm((f) => ({ ...f, slot_start: e.target.value }))}
          />
          <Input
            placeholder="Reason"
            value={form.reason}
            onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
          />
          {form.clinic === 'immunization' && reasonLooksLikeVaccine(form.reason) ? (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              Early vaccine doses are blocked by the API when the child is not yet due per schedule.
              Use override only with clinical justification.
            </p>
          ) : null}
          {immEarlyError ? (
            <div className="space-y-2 rounded-md border border-[#A3162E]/40 bg-[#FDE7EA] px-3 py-2 text-sm text-[#A3162E]">
              <p>{immEarlyError}</p>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => book({ allowEarly: true })}
              >
                Book anyway (override)
              </Button>
            </div>
          ) : null}
          <Input
            placeholder="Phone for reminder"
            value={form.reminder_phone}
            onChange={(e) => setForm((f) => ({ ...f, reminder_phone: e.target.value }))}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.reminder_sms}
              onChange={(e) => setForm((f) => ({ ...f, reminder_sms: e.target.checked }))}
            />
            Send SMS reminder the day before
          </label>
          <Button
            type="button"
            disabled={busy || !form.patient_id || !form.slot_start}
            onClick={() => book()}
          >
            Save appointment
          </Button>
        </div>
      </Modal>

      <Toast visible={toast.visible} message={toast.message} type={toast.type} />
    </div>
  );
}

function AppointmentTable({ rows, selected, onSelect, canEdit, busy, onStatus, hivOk = false }) {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <Th>Time</Th>
          <Th>Patient</Th>
          <Th>Clinic</Th>
          <Th>With</Th>
          <Th>Reason</Th>
          <Th>GA (live)</Th>
          <Th>Status</Th>
          {canEdit ? <Th>Actions</Th> : null}
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((r) => (
          <TableRow
            key={r.id}
            className={`cursor-pointer ${selected?.id === r.id ? 'bg-primary/5' : ''}`}
            onClick={() => onSelect(r)}
          >
            <Td className="whitespace-nowrap text-xs">
              {r.slot_start || r.scheduled_at
                ? new Date(r.slot_start || r.scheduled_at).toLocaleString()
                : '—'}
            </Td>
            <Td>
              <div>{r.patient?.full_name || '—'}</div>
              <div className="text-xs text-text-muted">
                {formatPatientSecondary(r.patient, [
                  r.clinic === 'hiv' && !hivOk ? null : r.patient?.phone || r.reminder_phone,
                ])}
              </div>
              {r.call_outcome ? (
                <div className="text-xs text-text-secondary">Call: {r.call_outcome}</div>
              ) : null}
            </Td>
            <Td>{r.clinic_label || appointmentClinicLabel(r.clinic)}</Td>
            <Td>{r.provider?.full_name || '—'}</Td>
            <Td>{r.reason || '—'}</Td>
            <Td className="whitespace-nowrap text-xs text-text-secondary">
              {r.ga_weeks != null ? `${r.ga_weeks}w` : r.ga_label || '—'}
            </Td>
            <Td>
              <StatusChip status={chipFor(r.hms_status)} label={r.hms_status || 'booked'} />
            </Td>
            {canEdit ? (
              <Td>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || r.hms_status === 'missed'}
                  onClick={(e) => {
                    e.stopPropagation();
                    onStatus(r.id, 'missed');
                  }}
                >
                  Missed
                </Button>
              </Td>
            ) : null}
          </TableRow>
        ))}
        {!rows.length ? (
          <TableRow>
            <Td colSpan={canEdit ? 8 : 7} className="text-text-muted">
              No appointments
            </Td>
          </TableRow>
        ) : null}
      </TableBody>
    </Table>
  );
}
