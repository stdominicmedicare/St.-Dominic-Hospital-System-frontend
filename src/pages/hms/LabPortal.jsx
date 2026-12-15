/**
 * Screen 03 — Laboratory (Phase 2).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import KpiTile from '../../components/common/KpiTile';
import StatusChip from '../../components/common/StatusChip';
import WorkflowStepper from '../../components/common/WorkflowStepper';
import ExportExcel from '../../components/common/ExportExcel';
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
} from '../../components/common';
import { apiGet, apiPost, apiPatch } from '../../services/api';
import { useAuthContext } from '../../auth/AuthContext';
import DualIdConfirmModal from '../../components/hms/DualIdConfirmModal';
import SentReceivedPanel from '../../components/hms/SentReceivedPanel';
import { canAccessHiv, neutralLabTestLabel } from '../../utils/hivPrivacy';
import { formatPatientSecondary } from '../../utils/patientDisplay';

const STEPS = [
  'Requested',
  'Sample collected',
  'In progress',
  'Result entered',
  'Verified',
  'Sent',
];

const STATUS_STEP = {
  requested: 0,
  ordered: 0,
  sample_collected: 1,
  collected: 1,
  in_progress: 2,
  result_entered: 3,
  resulted: 3,
  verified: 4,
  sent: 5,
  completed: 4,
};

function mapStatusChip(status) {
  if (['verified', 'sent', 'completed'].includes(status)) return 'done';
  if (status === 'result_entered' || status === 'resulted' || status === 'Unverified') return 'urgent';
  if (status === 'in_progress') return 'in-progress';
  if (status === 'requested' || status === 'sample_collected') return 'waiting';
  return 'waiting';
}

function orderStatusLabel(o) {
  if (o.display_status) return o.display_status;
  if (['result_entered', 'resulted'].includes(o.status)) return 'Unverified';
  return o.status;
}

export default function LabPortal() {
  const { profile } = useAuthContext();
  const canVerify = Boolean(profile?.can_verify_lab) || profile?.role === 'Admin';
  const hivOk = canAccessHiv(profile, profile?.role);
  const testLabel = (test) => neutralLabTestLabel(test?.name, hivOk, test?.code) || 'Test';

  const [worklist, setWorklist] = useState([]);
  const [catalogue, setCatalogue] = useState([]);
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState('pending');
  const [resultValue, setResultValue] = useState('');
  const [activeItemId, setActiveItemId] = useState('');
  const [walkInPatient, setWalkInPatient] = useState('');
  const [walkInTests, setWalkInTests] = useState([]);
  const [showCatalogue, setShowCatalogue] = useState(false);
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const [busy, setBusy] = useState(false);
  const [criticalForm, setCriticalForm] = useState({
    notified_name: '',
    channel: 'phone',
    read_back_confirmed: false,
    notes: '',
  });
  const [criticalComms, setCriticalComms] = useState([]);
  const [dualIdOpen, setDualIdOpen] = useState(false);
  const [dualIdAction, setDualIdAction] = useState(null); // 'sample_collected' | 'sent'
  const [sampleBook, setSampleBook] = useState({
    patient_id: '',
    scheduled_at: '',
    preparation_instructions: 'Fasting 8–12 hours if chemistry panel',
    reminder_phone: '',
    reminder_sms: true,
    reason: 'Lab sample',
  });

  const notify = (message, type = 'success') => setToast({ show: true, message, type });

  const load = useCallback(async () => {
    try {
      const [w, c] = await Promise.all([
        apiGet(filter === 'all' ? '/api/hms/lab/worklist?all=1' : '/api/hms/lab/worklist'),
        apiGet('/api/hms/lab/catalogue'),
      ]);
      setWorklist(w || []);
      setCatalogue(c || []);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!toast.show) return undefined;
    const t = setTimeout(() => setToast((p) => ({ ...p, show: false })), 3200);
    return () => clearTimeout(t);
  }, [toast.show]);

  const kpis = useMemo(() => {
    const pending = worklist.filter((o) => !['verified', 'sent', 'completed', 'cancelled'].includes(o.status));
    return {
      today: worklist.length,
      pending: pending.length,
      urgent: pending.filter((o) => o.priority === 'urgent' || o.priority === 'stat').length,
      critical: worklist.filter((o) =>
        (o.items || []).some((i) => {
          const r = Array.isArray(i.result) ? i.result[0] : i.result;
          return r?.is_critical;
        })
      ).length,
    };
  }, [worklist]);

  const loadCriticalComms = async (orderId) => {
    if (!orderId) {
      setCriticalComms([]);
      return;
    }
    try {
      const list = await apiGet(`/api/hms/lab/orders/${orderId}/critical-comms`);
      setCriticalComms(Array.isArray(list) ? list : []);
    } catch {
      setCriticalComms([]);
    }
  };

  const openOrder = (row) => {
    setSelected(row);
    const item =
      (row.items || []).find((i) => ['pending', 'result_entered', 'resulted'].includes(i.status)) ||
      (row.items || [])[0];
    setActiveItemId(item?.id || '');
    const r = item?.result;
    const result = Array.isArray(r) ? r[0] : r;
    setResultValue(result?.value || '');
    setCriticalForm({
      notified_name: '',
      channel: 'phone',
      read_back_confirmed: false,
      notes: '',
    });
    loadCriticalComms(row.id);
  };

  const advance = async (status, dualId = null) => {
    if (!selected) return;
    if (['sample_collected', 'sent'].includes(status) && !dualId) {
      setDualIdAction(status);
      setDualIdOpen(true);
      return;
    }
    setBusy(true);
    try {
      await apiPatch(`/api/hms/lab/orders/${selected.id}`, {
        status,
        dual_id: dualId || undefined,
      });
      setDualIdOpen(false);
      setDualIdAction(null);
      notify(`Moved to ${status}`);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveResult = async () => {
    if (!activeItemId) return;
    setBusy(true);
    try {
      await apiPost(`/api/hms/lab/items/${activeItemId}/result`, { value: resultValue });
      notify('Result saved');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (!activeItemId) return;
    setBusy(true);
    try {
      await apiPost(`/api/hms/lab/items/${activeItemId}/verify`, {});
      notify('Result verified & locked');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const sendOrder = async (dualId = null) => {
    if (!selected) return;
    if (!dualId) {
      setDualIdAction('sent');
      setDualIdOpen(true);
      return;
    }
    setBusy(true);
    try {
      await apiPost(`/api/hms/lab/orders/${selected.id}/send`, { dual_id: dualId });
      setDualIdOpen(false);
      setDualIdAction(null);
      notify('Sent to requester (in-app notified)');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onDualIdConfirm = (dualId) => {
    if (dualIdAction === 'sent') return sendOrder(dualId);
    return advance(dualIdAction || 'sample_collected', dualId);
  };

  const activeItem = (selected?.items || []).find((i) => i.id === activeItemId);
  const activeResult = (() => {
    const r = activeItem?.result;
    return Array.isArray(r) ? r[0] : r;
  })();
  const isCriticalActive = Boolean(activeResult?.is_critical);
  // REQ-42: hide/disable Verify when current user entered the result.
  const isSelfEnterer = Boolean(
    activeResult?.entered_by && profile?.id && activeResult.entered_by === profile.id
  );
  const canVerifyThis = canVerify && !isSelfEnterer;

  const saveCriticalNotify = async () => {
    if (!activeItemId) return;
    if (!criticalForm.notified_name.trim()) return notify('Who was notified?', 'error');
    if (!criticalForm.read_back_confirmed) return notify('Confirm read-back', 'error');
    setBusy(true);
    try {
      await apiPost(`/api/hms/lab/items/${activeItemId}/critical-notify`, {
        notified_name: criticalForm.notified_name.trim(),
        channel: criticalForm.channel,
        read_back_confirmed: true,
        notes: criticalForm.notes || null,
      });
      notify('Critical notification recorded');
      setCriticalForm({
        notified_name: '',
        channel: 'phone',
        read_back_confirmed: false,
        notes: '',
      });
      if (selected?.id) await loadCriticalComms(selected.id);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const bookSample = async (e) => {
    e.preventDefault();
    if (!sampleBook.patient_id || !sampleBook.scheduled_at) {
      return notify('Patient + sample time required', 'error');
    }
    setBusy(true);
    try {
      const appt = await apiPost('/api/hms/lab/book-sample', {
        ...sampleBook,
        reminder_sms: Boolean(sampleBook.reminder_sms),
        lab_order_id: selected?.id || null,
      });
      notify(`Sample time booked${appt.reminder_sms ? ' · SMS queued' : ''}`);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const createWalkIn = async (e) => {
    e.preventDefault();
    if (!walkInPatient || !walkInTests.length) return notify('Patient + tests required', 'error');
    setBusy(true);
    try {
      await apiPost('/api/hms/lab/orders', {
        patient_id: walkInPatient.trim(),
        test_ids: walkInTests,
        source: 'walk-in',
      });
      notify('Walk-in request created (charged to billing)');
      setWalkInPatient('');
      setWalkInTests([]);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const sortedWorklist = useMemo(() => {
    const urgencyRank = (o) => {
      const p = String(o.priority || '').toLowerCase();
      if (p === 'stat') return 0;
      if (p === 'urgent') return 1;
      return 2;
    };
    return [...worklist].sort((a, b) => urgencyRank(a) - urgencyRank(b));
  }, [worklist]);

  const truncateNotes = (notes, max = 48) => {
    const s = String(notes || '').trim();
    if (!s) return '—';
    return s.length > max ? `${s.slice(0, max)}…` : s;
  };

  const exportRows = worklist.map((o) => [
    o.request_no || o.id?.slice(0, 8),
    o.patient?.full_name || o.patient_id,
    o.source || '',
    (o.items || []).map((i) => testLabel(i.test)).join(', '),
    o.priority,
    o.notes || '',
    o.status,
  ]);

  const currentStep = selected ? STATUS_STEP[selected.status] ?? 0 : 0;

  return (
    <div className="space-y-6">
      <DualIdConfirmModal
        open={dualIdOpen}
        onClose={() => {
          setDualIdOpen(false);
          setDualIdAction(null);
        }}
        onConfirm={onDualIdConfirm}
        patient={selected?.patient}
        actionLabel={dualIdAction === 'sent' ? 'Confirm & send' : 'Confirm & collect'}
        busy={busy}
      />
      <Toast show={toast.show} message={toast.message} type={toast.type} />
      <PageHeader
        title="Laboratory"
        purpose="Receive test requests from every portal, collect samples, enter and verify results. Laboratory role has full portal rights; Verify requires can_verify_lab (coordinator approve pattern — Phase 5 expands staff/coordinator matrix)."
        actions={
          <>
            <Button type="button" variant="secondary" onClick={() => setShowCatalogue((v) => !v)}>
              Test catalogue & prices
            </Button>
            <ExportExcel
              headers={['Request', 'Patient', 'From', 'Test', 'Priority', 'Notes', 'Status']}
              rows={exportRows}
              filename="lab-worklist.xlsx"
              sheetName="Lab"
            />
          </>
        }
      />

      <WorkflowStepper steps={STEPS} current={currentStep} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Requests loaded" value={kpis.today} />
        <KpiTile label="Pending (not verified)" value={kpis.pending} />
        <KpiTile label="Urgent" value={kpis.urgent} />
        <KpiTile label="Critical results" value={kpis.critical} />
      </div>

      {showCatalogue && (
        <Card className="space-y-3 p-4">
          <h2 className="text-lg font-semibold">Test catalogue</h2>
          <Table>
            <TableHead>
              <TableRow>
                <Th>Code</Th>
                <Th>Name</Th>
                <Th>Unit</Th>
                <Th>Range</Th>
                <Th>Price</Th>
              </TableRow>
            </TableHead>
            <TableBody>
              {catalogue.map((t) => (
                <TableRow key={t.id}>
                  <Td>{t.code}</Td>
                  <Td>{t.name}</Td>
                  <Td>{t.unit || '—'}</Td>
                  <Td>
                    {t.ref_low != null || t.ref_high != null
                      ? `${t.ref_low ?? '—'} – ${t.ref_high ?? '—'}`
                      : '—'}
                  </Td>
                  <Td>{t.price}</Td>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Card className="space-y-3 p-4">
        <h2 className="text-lg font-semibold">Walk-in request</h2>
        <form className="grid gap-3 md:grid-cols-3" onSubmit={createWalkIn}>
          <Input
            label="Patient UUID"
            value={walkInPatient}
            onChange={(e) => setWalkInPatient(e.target.value)}
          />
          <Select
            label="Add test"
            value=""
            onChange={(e) => {
              const id = e.target.value;
              if (id && !walkInTests.includes(id)) setWalkInTests((p) => [...p, id]);
            }}
            options={[
              { value: '', label: 'Select…' },
              ...catalogue.map((t) => ({ value: t.id, label: `${t.name} (${t.price})` })),
            ]}
          />
          <div className="flex items-end">
            <Button type="submit" variant="primary" disabled={busy}>
              + Walk-in request
            </Button>
          </div>
        </form>
        {walkInTests.length > 0 && (
          <p className="text-sm text-text-secondary">
            Selected: {walkInTests.length} test(s) —{' '}
            <button type="button" className="text-primary underline" onClick={() => setWalkInTests([])}>
              clear
            </button>
          </p>
        )}
      </Card>

      <Card className="space-y-3 p-4">
        <h2 className="text-lg font-semibold">Book sample time (Appointments + prep notes)</h2>
        <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" onSubmit={bookSample}>
          <Input
            label="Patient UUID"
            value={sampleBook.patient_id}
            onChange={(e) => setSampleBook((p) => ({ ...p, patient_id: e.target.value }))}
            required
          />
          <Input
            label="Sample date/time"
            type="datetime-local"
            value={sampleBook.scheduled_at}
            onChange={(e) => setSampleBook((p) => ({ ...p, scheduled_at: e.target.value }))}
            required
          />
          <Input
            label="Reminder phone"
            value={sampleBook.reminder_phone}
            onChange={(e) => setSampleBook((p) => ({ ...p, reminder_phone: e.target.value }))}
          />
          <Input
            label="Preparation instructions"
            value={sampleBook.preparation_instructions}
            onChange={(e) => setSampleBook((p) => ({ ...p, preparation_instructions: e.target.value }))}
          />
          <label className="flex items-end gap-2 text-sm pb-2">
            <input
              type="checkbox"
              checked={Boolean(sampleBook.reminder_sms)}
              onChange={(e) => setSampleBook((p) => ({ ...p, reminder_sms: e.target.checked }))}
            />
            SMS reminder
          </label>
          <div className="flex items-end">
            <Button type="submit" variant="secondary" disabled={busy}>
              Book sample appointment
            </Button>
          </div>
        </form>
      </Card>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="space-y-3 p-4 xl:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Work list</h2>
            <Select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              options={[
                { value: 'pending', label: 'All pending' },
                { value: 'all', label: 'Include verified/sent' },
              ]}
            />
          </div>
          <Table>
            <TableHead>
              <TableRow>
                <Th>Request</Th>
                <Th>Patient</Th>
                <Th>From</Th>
                <Th>Test</Th>
                <Th>Priority</Th>
                <Th>Notes</Th>
                <Th>Status</Th>
              </TableRow>
            </TableHead>
            <TableBody>
              {sortedWorklist.map((o) => {
                const isStat = String(o.priority || '').toLowerCase() === 'stat';
                const isUrgent = isStat || String(o.priority || '').toLowerCase() === 'urgent';
                return (
                  <TableRow
                    key={o.id}
                    className={selected?.id === o.id ? 'bg-primary/5' : 'cursor-pointer'}
                    onClick={() => openOrder(o)}
                  >
                    <Td className={isStat ? 'font-bold' : ''}>{o.request_no || o.id?.slice(0, 8)}</Td>
                    <Td>
                      <div className={isStat ? 'font-bold' : ''}>{o.patient?.full_name || '—'}</div>
                      <div className="text-xs text-text-muted">
                        {o.patient
                          ? formatPatientSecondary(o.patient)
                          : o.patient_id?.slice(0, 8) || '—'}
                      </div>
                    </Td>
                    <Td>{o.source || '—'}</Td>
                    <Td>{(o.items || []).map((i) => testLabel(i.test)).filter(Boolean).join(', ') || '—'}</Td>
                    <Td>
                      <StatusChip
                        status={isUrgent ? 'urgent' : 'waiting'}
                        label={isStat ? 'STAT' : o.priority || 'routine'}
                        className={isStat ? '!font-bold ring-1 ring-[#A3162E]/50' : ''}
                      />
                    </Td>
                    <Td className="max-w-[10rem] text-xs text-text-secondary" title={o.notes || ''}>
                      {truncateNotes(o.notes)}
                    </Td>
                    <Td>
                      <StatusChip status={mapStatusChip(orderStatusLabel(o))} label={orderStatusLabel(o)} />
                    </Td>
                  </TableRow>
                );
              })}
              {!sortedWorklist.length && (
                <TableRow>
                  <Td colSpan={7}>No lab requests in worklist.</Td>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>

        <Card className="space-y-4 p-4 xl:col-span-2">
          <h2 className="text-lg font-semibold">Result entry</h2>
          {!selected ? (
            <p className="text-sm text-text-secondary">Select a request from the work list.</p>
          ) : (
            <>
              <p className="text-sm">
                <span className="font-semibold">{selected.request_no}</span>{' '}
                <StatusChip status={mapStatusChip(orderStatusLabel(selected))} label={orderStatusLabel(selected)} />
                {String(selected.priority || '').toLowerCase() === 'stat' ||
                String(selected.priority || '').toLowerCase() === 'urgent' ? (
                  <>
                    {' '}
                    <StatusChip
                      status="urgent"
                      label={String(selected.priority).toLowerCase() === 'stat' ? 'STAT' : selected.priority}
                      className="!font-bold"
                    />
                  </>
                ) : null}
              </p>
              {selected.notes ? (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                  <div className="text-xs font-semibold uppercase tracking-wide">Clinical notes</div>
                  <p className="mt-1 whitespace-pre-wrap">{selected.notes}</p>
                </div>
              ) : (
                <p className="text-xs text-text-muted">No clinical notes on this request.</p>
              )}
              {selected.payment?.status === 'payment_required' ? (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                  <StatusChip status="urgent" label="Payment required" />
                  <p className="mt-1">
                    OPD cash: collect in Billing before sample collection (urgent/STAT, ANC, inpatient, and insured are
                    exceptions).
                  </p>
                </div>
              ) : selected.payment?.label ? (
                <StatusChip status="done" label={selected.payment.label} />
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" disabled={busy} onClick={() => advance('sample_collected')}>
                  Sample collected
                </Button>
                <Button type="button" variant="secondary" disabled={busy} onClick={() => advance('in_progress')}>
                  In progress
                </Button>
                <Button type="button" variant="secondary" disabled={busy} onClick={sendOrder}>
                  Send
                </Button>
              </div>
              <Select
                label="Item"
                value={activeItemId}
                onChange={(e) => {
                  setActiveItemId(e.target.value);
                  const item = (selected.items || []).find((i) => i.id === e.target.value);
                  const r = item?.result;
                  const result = Array.isArray(r) ? r[0] : r;
                  setResultValue(result?.value || '');
                }}
                options={(selected.items || []).map((i) => ({
                  value: i.id,
                  label: `${testLabel(i.test)} (${i.status})`,
                }))}
              />
              <Input
                label="Result value"
                value={resultValue}
                onChange={(e) => setResultValue(e.target.value)}
              />
              {activeResult?.value != null && !activeResult?.locked ? (
                <StatusChip status="urgent" label="Unverified — not clinically final" />
              ) : null}
              {activeResult?.locked ? <StatusChip status="done" label="Verified" /> : null}
              {isCriticalActive ? (
                <div className="space-y-2 rounded-lg border border-[#A3162E]/40 bg-[#FDE7EA] p-3">
                  <p className="text-sm font-semibold text-[#A3162E]">Critical result — notify clinician</p>
                  <Input
                    label="Who was notified"
                    value={criticalForm.notified_name}
                    onChange={(e) => setCriticalForm({ ...criticalForm, notified_name: e.target.value })}
                    placeholder="Doctor / midwife name"
                  />
                  <Select
                    label="Channel"
                    value={criticalForm.channel}
                    onChange={(e) => setCriticalForm({ ...criticalForm, channel: e.target.value })}
                    options={[
                      { value: 'phone', label: 'Phone' },
                      { value: 'in_person', label: 'In person' },
                      { value: 'in_app', label: 'In-app' },
                      { value: 'other', label: 'Other' },
                    ]}
                  />
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={criticalForm.read_back_confirmed}
                      onChange={(e) =>
                        setCriticalForm({ ...criticalForm, read_back_confirmed: e.target.checked })
                      }
                    />
                    Read-back confirmed
                  </label>
                  <Input
                    label="Notes (optional)"
                    value={criticalForm.notes}
                    onChange={(e) => setCriticalForm({ ...criticalForm, notes: e.target.value })}
                  />
                  <Button type="button" disabled={busy} onClick={saveCriticalNotify}>
                    Record critical notification
                  </Button>
                  {criticalComms.length ? (
                    <ul className="space-y-1 text-xs text-[#7A1224]">
                      {criticalComms.map((c) => (
                        <li key={c.id}>
                          {c.notified_name} via {c.channel} · read-back{' '}
                          {c.read_back_confirmed ? 'yes' : 'no'} ·{' '}
                          {c.notified_at ? new Date(c.notified_at).toLocaleString() : ''}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-[#7A1224]">No critical notifications recorded yet — required before Send.</p>
                  )}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" disabled={busy} onClick={saveResult}>
                  Save draft
                </Button>
                {canVerifyThis ? (
                  <Button type="button" variant="primary" disabled={busy} onClick={verify}>
                    Verify (supervisor)
                  </Button>
                ) : null}
              </div>
              {!canVerify && (
                <p className="text-xs text-amber-700">Your account lacks the “can verify lab” flag.</p>
              )}
              {canVerify && isSelfEnterer ? (
                <p className="text-xs text-amber-700">
                  You entered this result — another authorized user must verify it.
                </p>
              ) : null}
            </>
          )}
        </Card>
      </div>
      <SentReceivedPanel portalKey="lab" canEdit />
    </div>
  );
}
