/**
 * Screen 04 — Pharmacy & medicine inventory (Phase 2 + Phase 6 Medium).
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
import PatientSafetyBanner from '../../components/hms/PatientSafetyBanner';
import DualIdConfirmModal from '../../components/hms/DualIdConfirmModal';

const TABS = [
  { id: 'dispense', label: 'To dispense' },
  { id: 'owed', label: 'Owed' },
  { id: 'stock', label: 'Stock list' },
  { id: 'receive', label: 'Receive stock (GRN)' },
  { id: 'adjust', label: 'Adjustments' },
  { id: 'expiring', label: 'Expiring soon' },
  { id: 'controlled', label: 'Controlled' },
  { id: 'cold', label: 'Cold chain' },
  { id: 'disposal', label: 'Disposal' },
  { id: 'requisitions', label: 'Requisitions' },
  { id: 'refill', label: 'Book refill' },
];

function statusChip(status) {
  if (status === 'expired' || status === 'out_of_stock' || status === 'rejected') return 'urgent';
  if (status === 'low_stock' || status === 'expiring' || status === 'partial') return 'waiting';
  if (status === 'ok' || status === 'dispensed' || status === 'issued') return 'done';
  return 'in-progress';
}

export default function PharmacyPortal() {
  const [tab, setTab] = useState('dispense');
  const [queue, setQueue] = useState([]);
  const [owed, setOwed] = useState([]);
  const [stock, setStock] = useState([]);
  const [expiring, setExpiring] = useState([]);
  const [controlled, setControlled] = useState([]);
  const [coldLogs, setColdLogs] = useState([]);
  const [disposals, setDisposals] = useState([]);
  const [requisitions, setRequisitions] = useState([]);
  const [selectedRx, setSelectedRx] = useState(null);
  const [partialQty, setPartialQty] = useState({});
  const [queryMsg, setQueryMsg] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [dualIdOpen, setDualIdOpen] = useState(false);
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const [busy, setBusy] = useState(false);

  const [grn, setGrn] = useState({
    medicine_id: '',
    batch_no: '',
    expiry_date: '',
    quantity: '',
    unit_cost: '',
    supplier: '',
  });
  const [adj, setAdj] = useState({
    medicine_id: '',
    batch_id: '',
    quantity_delta: '',
    reason: '',
    movement_type: 'adjust',
  });
  const [ctrlForm, setCtrlForm] = useState({
    medicine_id: '',
    movement_type: 'receive',
    quantity: '',
    witness_name: '',
    reason: '',
  });
  const [coldForm, setColdForm] = useState({ temperature_c: '', notes: '', location: 'pharmacy_fridge' });
  const [dispForm, setDispForm] = useState({
    medicine_id: '',
    batch_id: '',
    quantity: '',
    reason: '',
    method: 'incinerate',
    witnessed_by: '',
  });
  const [reqForm, setReqForm] = useState({
    from_unit: 'OPD',
    medicine_id: '',
    quantity_requested: '',
    notes: '',
  });
  const [refillForm, setRefillForm] = useState({
    patient_id: '',
    scheduled_at: '',
    reminder_phone: '',
    reminder_sms: true,
    reason: 'Pharmacy refill pick-up',
    notes: '',
  });

  const notify = (message, type = 'success') => setToast({ show: true, message, type });

  const load = useCallback(async () => {
    const settled = await Promise.allSettled([
      apiGet('/api/hms/pharmacy/to-dispense'),
      apiGet('/api/hms/pharmacy/stock'),
      apiGet('/api/hms/pharmacy/expiring'),
      apiGet('/api/hms/pharmacy/owed'),
      apiGet('/api/hms/pharmacy/controlled'),
      apiGet('/api/hms/pharmacy/cold-chain'),
      apiGet('/api/hms/pharmacy/disposals'),
      apiGet('/api/hms/pharmacy/requisitions'),
    ]);
    const val = (i, fallback = []) => {
      const r = settled[i];
      if (r.status === 'fulfilled') {
        const v = r.value;
        return Array.isArray(v) ? v : v?.data || fallback;
      }
      return fallback;
    };
    const firstErr = settled.find((r) => r.status === 'rejected');
    if (firstErr) notify(firstErr.reason?.message || String(firstErr.reason), 'error');
    setQueue(val(0));
    setStock(val(1));
    setExpiring(val(2));
    setOwed(val(3));
    setControlled(val(4));
    setColdLogs(val(5));
    setDisposals(val(6));
    setRequisitions(val(7));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      await load();
      if (cancelled) return;
      // Session can lag after portal navigation — retry briefly if queue still empty
      for (const delay of [400, 1200]) {
        await new Promise((r) => setTimeout(r, delay));
        if (cancelled) return;
        let need = false;
        setQueue((current) => {
          need = !current?.length;
          return current;
        });
        if (need) await load();
        else break;
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [load]);

  useEffect(() => {
    if (!toast.show) return undefined;
    const t = setTimeout(() => setToast((p) => ({ ...p, show: false })), 3200);
    return () => clearTimeout(t);
  }, [toast.show]);

  useEffect(() => {
    if (!selectedRx) {
      setPartialQty({});
      setQueryMsg('');
      setReviewNotes('');
      return;
    }
    const init = {};
    for (const it of selectedRx.items || []) {
      const ordered = Number(it.quantity) || 0;
      const done = Number(it.qty_dispensed) || 0;
      init[it.id] = Math.max(0, ordered - done);
    }
    setPartialQty(init);
  }, [selectedRx]);

  const kpis = useMemo(
    () => ({
      waiting: queue.length,
      owed: owed.length,
      low: stock.filter(
        (m) =>
          m.status === 'low_stock' ||
          (Number(m.stock_quantity) || 0) <= (Number(m.reorder_level) || Number(m.low_stock_threshold) || 10) ||
          (m.batches || []).some((b) => b.status === 'low_stock')
      ).length,
      expiring: expiring.length,
    }),
    [queue, owed, stock, expiring]
  );

  const medicineOptions = stock.map((m) => ({
    value: m.id,
    label: `${m.name}${m.base_unit || m.unit ? ` (${m.base_unit || m.unit})` : ''}`,
  }));

  const controlledMedOptions = stock
    .filter((m) => m.is_controlled)
    .map((m) => ({ value: m.id, label: m.name }));

  const batchesForMed = useMemo(() => {
    const medId = adj.medicine_id || dispForm.medicine_id;
    const med = stock.find((m) => m.id === medId);
    return (med?.batches || []).map((b) => ({
      value: b.id,
      label: `${b.batch_no} · exp ${b.expiry_date} · qty ${b.quantity}`,
    }));
  }, [stock, adj.medicine_id, dispForm.medicine_id]);

  const review = selectedRx?.review;
  const reviewed = Boolean(selectedRx?.pharmacist_reviewed_at || review?.reviewed);

  const openRx = (rx) => {
    setSelectedRx(rx);
    setTab('dispense');
  };

  const doReview = async () => {
    if (!selectedRx) return;
    setBusy(true);
    try {
      const result = await apiPost(`/api/hms/pharmacy/prescriptions/${selectedRx.id}/review`, {
        notes: reviewNotes || undefined,
        acknowledge_interactions: true,
        dtg_iron_counselled: Boolean(review?.dtg_iron?.fires),
        dtg_iron_notes: review?.dtg_iron?.counselling || undefined,
      });
      notify('Pharmacist review recorded (warnings acknowledged)');
      setSelectedRx({ ...selectedRx, ...result, review: result.review || review });
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const doQuery = async () => {
    if (!selectedRx || !queryMsg.trim()) {
      notify('Enter a message for the prescriber', 'error');
      return;
    }
    setBusy(true);
    try {
      await apiPost(`/api/hms/pharmacy/prescriptions/${selectedRx.id}/query`, {
        message: queryMsg.trim(),
        mode: 'query',
      });
      notify('Prescription returned to prescriber with message');
      setSelectedRx(null);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const dispense = () => {
    if (!selectedRx) return;
    if (!reviewed) {
      notify('Complete pharmacist review first', 'error');
      return;
    }
    setDualIdOpen(true);
  };

  const dispenseAfterDualId = async (dualId) => {
    if (!selectedRx) return;
    setBusy(true);
    try {
      const result = await apiPost(`/api/hms/pharmacy/prescriptions/${selectedRx.id}/dispense`, {
        dual_id: dualId,
        partial_quantities: partialQty,
      });
      setDualIdOpen(false);
      notify(`Dispensed (${result.status}) — FEFO batches applied`);
      setSelectedRx(null);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const receive = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const result = await apiPost('/api/hms/pharmacy/receive', {
        ...grn,
        quantity: Number(grn.quantity),
        unit_cost: Number(grn.unit_cost) || 0,
      });
      notify(`GRN ${result.grn_no} received`);
      setGrn({ medicine_id: '', batch_no: '', expiry_date: '', quantity: '', unit_cost: '', supplier: '' });
      await load();
      setTab('stock');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const adjust = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/api/hms/pharmacy/adjust', {
        ...adj,
        quantity_delta: Number(adj.quantity_delta),
      });
      notify('Stock adjustment recorded (movement row)');
      setAdj({ medicine_id: '', batch_id: '', quantity_delta: '', reason: '', movement_type: 'adjust' });
      await load();
      setTab('stock');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveControlled = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/api/hms/pharmacy/controlled', {
        ...ctrlForm,
        quantity: Number(ctrlForm.quantity),
      });
      notify('Controlled-drug register entry saved');
      setCtrlForm({ medicine_id: '', movement_type: 'receive', quantity: '', witness_name: '', reason: '' });
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveCold = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const row = await apiPost('/api/hms/pharmacy/cold-chain', {
        ...coldForm,
        temperature_c: Number(coldForm.temperature_c),
      });
      notify(row.in_range ? 'Cold-chain log recorded (in range)' : 'Cold-chain log recorded — OUT OF RANGE');
      setColdForm({ temperature_c: '', notes: '', location: 'pharmacy_fridge' });
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveDisposal = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/api/hms/pharmacy/disposals', {
        ...dispForm,
        quantity: Number(dispForm.quantity),
      });
      notify('Disposal recorded');
      setDispForm({
        medicine_id: '',
        batch_id: '',
        quantity: '',
        reason: '',
        method: 'incinerate',
        witnessed_by: '',
      });
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveRequisition = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/api/hms/pharmacy/requisitions', {
        ...reqForm,
        quantity_requested: Number(reqForm.quantity_requested),
      });
      notify('Requisition created');
      setReqForm({ from_unit: 'OPD', medicine_id: '', quantity_requested: '', notes: '' });
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const updateReq = async (id, status) => {
    setBusy(true);
    try {
      await apiPatch(`/api/hms/pharmacy/requisitions/${id}`, { status });
      notify(`Requisition ${status}`);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const bookRefill = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const appt = await apiPost('/api/hms/pharmacy/book-refill', {
        ...refillForm,
        reminder_sms: Boolean(refillForm.reminder_sms),
      });
      notify(`Refill pick-up booked${appt.reminder_sms ? ' · SMS queued' : ''}`);
      setRefillForm({
        patient_id: '',
        scheduled_at: '',
        reminder_phone: '',
        reminder_sms: true,
        reason: 'Pharmacy refill pick-up',
        notes: '',
      });
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const flatStockRows = stock.flatMap((m) =>
    (m.batches?.length
      ? m.batches
      : [{ batch_no: '—', expiry_date: '—', quantity: m.stock_quantity, status: m.status }]
    ).map((b) => [
      m.name,
      m.base_unit || m.unit || '',
      b.batch_no,
      b.expiry_date,
      String(b.quantity),
      String(m.reorder_level ?? ''),
      b.status || m.status,
    ])
  );

  return (
    <div className="space-y-6">
      <DualIdConfirmModal
        open={dualIdOpen}
        onClose={() => setDualIdOpen(false)}
        onConfirm={dispenseAfterDualId}
        patient={selectedRx?.patient}
        actionLabel="Confirm & dispense"
        busy={busy}
      />
      <Toast show={toast.show} message={toast.message} type={toast.type} />
      <PageHeader
        title="Pharmacy & medicine inventory"
        purpose="Pharmacist review, FEFO dispense, owed tracking, controlled/cold-chain registers, and refill booking into Appointments."
        actions={
          <>
            <Button type="button" variant="primary" onClick={() => setTab('receive')}>
              + Receive stock
            </Button>
            <Button type="button" variant="secondary" onClick={() => setTab('refill')}>
              Book refill
            </Button>
            <ExportExcel
              headers={['Medicine', 'Base unit', 'Batch', 'Expiry', 'In stock', 'Reorder at', 'Status']}
              rows={flatStockRows}
              filename="pharmacy-stock.xlsx"
              sheetName="Stock"
            />
          </>
        }
      />

      <WorkflowStepper
        steps={['Prescribed', 'Pharmacist review', 'Dispensed / owed']}
        current={selectedRx ? (reviewed ? 2 : 1) : 0}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Prescriptions waiting" value={kpis.waiting} />
        <KpiTile label="Owed lines" value={kpis.owed} />
        <KpiTile label="Low stock items" value={kpis.low} />
        <KpiTile label="Expiring in 90 days" value={kpis.expiring} />
      </div>

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`min-h-[44px] rounded-lg px-3.5 text-sm font-semibold ${
              tab === t.id ? 'bg-primary/10 text-primary' : 'text-text-secondary'
            }`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.id === 'dispense' ? ` (${queue.length})` : ''}
            {t.id === 'owed' ? ` (${owed.length})` : ''}
          </button>
        ))}
      </div>

      {tab === 'dispense' && (
        <div className="grid gap-4 xl:grid-cols-5">
          <Card className="space-y-3 p-4 xl:col-span-3">
            <h2 className="text-lg font-semibold">Prescriptions to dispense</h2>
            <Table>
              <TableHead>
                <TableRow>
                  <Th>Patient</Th>
                  <Th>Items</Th>
                  <Th>Status</Th>
                  <Th />
                </TableRow>
              </TableHead>
              <TableBody>
                {queue.map((rx) => (
                  <TableRow key={rx.id}>
                    <Td>
                      <div>{rx.patient?.full_name || '—'}</div>
                      <div className="text-xs text-text-muted">{rx.patient?.mrn || rx.patient_id?.slice(0, 8)}</div>
                    </Td>
                    <Td>
                      {(rx.items || [])
                        .map((i) => `${i.medicine?.name || i.medication_text || '?'} ×${i.quantity}`)
                        .join(', ') || rx.medication}
                    </Td>
                    <Td>
                      <StatusChip status={statusChip(rx.status)} label={rx.status} />
                      {rx.pharmacist_reviewed_at || rx.review?.reviewed ? (
                        <div className="mt-1 text-xs text-text-muted">Reviewed</div>
                      ) : (
                        <div className="mt-1 text-xs text-amber-700">Review needed</div>
                      )}
                    </Td>
                    <Td>
                      <Button type="button" variant="secondary" onClick={() => openRx(rx)}>
                        Open
                      </Button>
                    </Td>
                  </TableRow>
                ))}
                {!queue.length && (
                  <TableRow>
                    <Td colSpan={4}>No prescriptions waiting.</Td>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
          <Card className="space-y-3 p-4 xl:col-span-2">
            <h2 className="text-lg font-semibold">Pharmacist review & dispense</h2>
            {!selectedRx ? (
              <p className="text-sm text-text-secondary">
                Select a prescription. Review dose/interactions (warn + acknowledge), then FEFO dispense.
              </p>
            ) : (
              <>
                <p className="text-sm font-medium">{selectedRx.patient?.full_name}</p>
                <PatientSafetyBanner
                  allergies={selectedRx.allergies || selectedRx.patient?.allergies}
                  weightKg={selectedRx.weight_kg}
                  pregnancyStatus={selectedRx.pregnancy_status}
                  keyLabs={selectedRx.key_labs}
                />

                {(review?.interactions || []).length > 0 && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                    <p className="font-semibold">Interaction warnings</p>
                    <ul className="mt-1 list-disc pl-4">
                      {review.interactions.map((w, idx) => (
                        <li key={idx}>
                          {w.message}
                          {w.counselling ? ` — ${w.counselling}` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {(review?.dose_notes || []).length > 0 && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                    <p className="font-semibold">Dose checks</p>
                    <ul className="mt-1 list-disc pl-4">
                      {review.dose_notes.map((n, idx) => (
                        <li key={idx}>{n.message}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {review?.dtg_iron?.fires && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                    <p className="font-semibold">DTG + iron (pregnancy)</p>
                    <p>{review.dtg_iron.counselling}</p>
                  </div>
                )}

                <ul className="space-y-2 text-sm">
                  {(selectedRx.items || []).map((i) => {
                    const ordered = Number(i.quantity) || 0;
                    const done = Number(i.qty_dispensed) || 0;
                    const remaining = Math.max(0, ordered - done);
                    return (
                      <li key={i.id} className="rounded border border-border px-2 py-1.5">
                        <div>
                          {i.medicine?.name || i.medication_text} · ordered {ordered}
                          {done ? ` · dispensed ${done}` : ''}
                          {i.medicine?.base_unit || i.medicine?.unit
                            ? ` · ${i.medicine.base_unit || i.medicine.unit}`
                            : ''}
                        </div>
                        {i.status === 'out_of_stock' || (i.suggested_substitutes || []).length ? (
                          <div className="mt-1 text-xs text-amber-800">
                            Out of stock / low — substitutes:{' '}
                            {(i.suggested_substitutes || []).map((s) => s.name).join(', ') || 'none'}
                          </div>
                        ) : null}
                        <Input
                          label={`Dispense qty (owed ${remaining})`}
                          type="number"
                          value={partialQty[i.id] ?? remaining}
                          onChange={(e) =>
                            setPartialQty((p) => ({ ...p, [i.id]: Number(e.target.value) }))
                          }
                        />
                      </li>
                    );
                  })}
                </ul>

                {selectedRx.payment?.status === 'payment_required' ? (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                    <StatusChip status="urgent" label="Payment required" />
                    <p className="mt-1">Collect payment in Billing before dispensing.</p>
                  </div>
                ) : selectedRx.payment?.label ? (
                  <StatusChip status="done" label={selectedRx.payment.label} />
                ) : null}

                <Input
                  label="Review notes"
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                />
                <Button type="button" variant="secondary" disabled={busy} onClick={doReview}>
                  {reviewed ? 'Re-review / acknowledge' : 'Complete pharmacist review'}
                </Button>

                <Input
                  label="Query / return message"
                  value={queryMsg}
                  onChange={(e) => setQueryMsg(e.target.value)}
                />
                <Button type="button" variant="secondary" disabled={busy} onClick={doQuery}>
                  Return to prescriber
                </Button>

                <Button type="button" variant="primary" disabled={busy || !reviewed} onClick={dispense}>
                  Dispense (FEFO)
                </Button>
              </>
            )}
          </Card>
        </div>
      )}

      {tab === 'owed' && (
        <Card className="space-y-3 p-4">
          <h2 className="text-lg font-semibold">Owed items (partial / unpaid balance of Rx)</h2>
          <Table>
            <TableHead>
              <TableRow>
                <Th>Patient</Th>
                <Th>Medicine</Th>
                <Th>Owed</Th>
                <Th>Status</Th>
                <Th />
              </TableRow>
            </TableHead>
            <TableBody>
              {owed.map((it) => (
                <TableRow key={it.id}>
                  <Td>
                    <div>{it.patient?.full_name || '—'}</div>
                    <div className="text-xs text-text-muted">{it.patient?.mrn || ''}</div>
                  </Td>
                  <Td>{it.medicine?.name || it.medication_text}</Td>
                  <Td>
                    {it.owed_qty} {it.medicine?.base_unit || it.medicine?.unit || ''}
                  </Td>
                  <Td>
                    <StatusChip status={statusChip(it.status)} label={it.status} />
                    {(it.suggested_substitutes || []).length ? (
                      <div className="text-xs text-amber-800">
                        Sub: {it.suggested_substitutes.map((s) => s.name).join(', ')}
                      </div>
                    ) : null}
                  </Td>
                  <Td>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        const rx = queue.find((r) => r.id === it.prescription_id) || {
                          id: it.prescription_id,
                          patient: it.patient,
                          items: [it],
                          status: it.prescription?.status,
                        };
                        openRx(rx);
                      }}
                    >
                      Open Rx
                    </Button>
                  </Td>
                </TableRow>
              ))}
              {!owed.length && (
                <TableRow>
                  <Td colSpan={5}>No owed items.</Td>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {tab === 'stock' && (
        <Card className="space-y-3 p-4">
          <h2 className="text-lg font-semibold">Stock list (shared catalogue · fixed base units)</h2>
          <Table>
            <TableHead>
              <TableRow>
                <Th>Medicine</Th>
                <Th>Base unit</Th>
                <Th>Batch</Th>
                <Th>Expiry</Th>
                <Th>In stock</Th>
                <Th>Flags</Th>
                <Th>Status</Th>
              </TableRow>
            </TableHead>
            <TableBody>
              {stock.flatMap((m) =>
                (m.batches?.length
                  ? m.batches
                  : [{ id: 'none', batch_no: '—', expiry_date: '—', quantity: m.stock_quantity, status: m.status }]
                ).map((b) => (
                  <TableRow key={`${m.id}-${b.id}`}>
                    <Td>
                      <div className="font-medium">{m.name}</div>
                      <div className="text-xs text-text-muted">
                        {[m.form, m.strength, m.units_per_pack ? `${m.units_per_pack}/pack` : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </Td>
                    <Td>{m.base_unit || m.unit || '—'}</Td>
                    <Td>{b.batch_no}</Td>
                    <Td>{b.expiry_date}</Td>
                    <Td>{b.quantity}</Td>
                    <Td className="text-xs">
                      {m.is_controlled ? 'Controlled · ' : ''}
                      {m.requires_cold_chain ? 'Cold chain' : ''}
                      {!m.is_controlled && !m.requires_cold_chain ? '—' : ''}
                    </Td>
                    <Td>
                      <StatusChip status={statusChip(b.status || m.status)} label={b.status || m.status} />
                    </Td>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {tab === 'receive' && (
        <Card className="max-w-xl space-y-3 p-4">
          <h2 className="text-lg font-semibold">Receive stock (GRN)</h2>
          <form className="space-y-3" onSubmit={receive}>
            <Select
              label="Medicine"
              value={grn.medicine_id}
              onChange={(e) => setGrn((p) => ({ ...p, medicine_id: e.target.value }))}
              options={[{ value: '', label: 'Select…' }, ...medicineOptions]}
              required
            />
            <Input label="Batch no." value={grn.batch_no} onChange={(e) => setGrn((p) => ({ ...p, batch_no: e.target.value }))} required />
            <Input
              label="Expiry date"
              type="date"
              value={grn.expiry_date}
              onChange={(e) => setGrn((p) => ({ ...p, expiry_date: e.target.value }))}
              required
            />
            <Input
              label="Quantity (base units)"
              type="number"
              value={grn.quantity}
              onChange={(e) => setGrn((p) => ({ ...p, quantity: e.target.value }))}
              required
            />
            <Input
              label="Unit cost"
              type="number"
              value={grn.unit_cost}
              onChange={(e) => setGrn((p) => ({ ...p, unit_cost: e.target.value }))}
            />
            <Input label="Supplier" value={grn.supplier} onChange={(e) => setGrn((p) => ({ ...p, supplier: e.target.value }))} />
            <Button type="submit" variant="primary" disabled={busy}>
              Post GRN (stock_movements)
            </Button>
          </form>
        </Card>
      )}

      {tab === 'adjust' && (
        <Card className="max-w-xl space-y-3 p-4">
          <h2 className="text-lg font-semibold">Stock adjustments</h2>
          <p className="text-sm text-text-secondary">Never edit quantity directly — every change is a stock_movements row.</p>
          <form className="space-y-3" onSubmit={adjust}>
            <Select
              label="Medicine"
              value={adj.medicine_id}
              onChange={(e) => setAdj((p) => ({ ...p, medicine_id: e.target.value, batch_id: '' }))}
              options={[{ value: '', label: 'Select…' }, ...medicineOptions]}
              required
            />
            <Select
              label="Batch"
              value={adj.batch_id}
              onChange={(e) => setAdj((p) => ({ ...p, batch_id: e.target.value }))}
              options={[{ value: '', label: 'Select…' }, ...batchesForMed]}
              required
            />
            <Select
              label="Type"
              value={adj.movement_type}
              onChange={(e) => setAdj((p) => ({ ...p, movement_type: e.target.value }))}
              options={[
                { value: 'adjust', label: 'Adjust' },
                { value: 'expire', label: 'Expire / write-off' },
              ]}
            />
            <Input
              label="Quantity delta (+/-)"
              type="number"
              value={adj.quantity_delta}
              onChange={(e) => setAdj((p) => ({ ...p, quantity_delta: e.target.value }))}
              required
            />
            <Input
              label="Reason"
              value={adj.reason}
              onChange={(e) => setAdj((p) => ({ ...p, reason: e.target.value }))}
              required
            />
            <Button type="submit" variant="primary" disabled={busy}>
              Post adjustment
            </Button>
          </form>
        </Card>
      )}

      {tab === 'expiring' && (
        <Card className="space-y-3 p-4">
          <h2 className="text-lg font-semibold">Expiring within 90 days</h2>
          <Table>
            <TableHead>
              <TableRow>
                <Th>Medicine</Th>
                <Th>Batch</Th>
                <Th>Expiry</Th>
                <Th>Qty</Th>
                <Th>Status</Th>
              </TableRow>
            </TableHead>
            <TableBody>
              {expiring.map((b) => (
                <TableRow key={b.id}>
                  <Td>{b.medicine?.name || b.medicine_id}</Td>
                  <Td>{b.batch_no}</Td>
                  <Td>{b.expiry_date}</Td>
                  <Td>{b.quantity}</Td>
                  <Td>
                    <StatusChip status={statusChip(b.status)} label={b.status} />
                  </Td>
                </TableRow>
              ))}
              {!expiring.length && (
                <TableRow>
                  <Td colSpan={5}>No batches expiring soon.</Td>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {tab === 'controlled' && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="space-y-3 p-4">
            <h2 className="text-lg font-semibold">Controlled-drug register</h2>
            <form className="space-y-3" onSubmit={saveControlled}>
              <Select
                label="Medicine (controlled)"
                value={ctrlForm.medicine_id}
                onChange={(e) => setCtrlForm((p) => ({ ...p, medicine_id: e.target.value }))}
                options={[
                  { value: '', label: 'Select…' },
                  ...(controlledMedOptions.length ? controlledMedOptions : medicineOptions),
                ]}
                required
              />
              <Select
                label="Movement"
                value={ctrlForm.movement_type}
                onChange={(e) => setCtrlForm((p) => ({ ...p, movement_type: e.target.value }))}
                options={[
                  { value: 'receive', label: 'Receive' },
                  { value: 'dispense', label: 'Dispense' },
                  { value: 'adjust', label: 'Adjust' },
                  { value: 'dispose', label: 'Dispose' },
                ]}
              />
              <Input
                label="Quantity (+ in / − out)"
                type="number"
                value={ctrlForm.quantity}
                onChange={(e) => setCtrlForm((p) => ({ ...p, quantity: e.target.value }))}
                required
              />
              <Input
                label="Witness"
                value={ctrlForm.witness_name}
                onChange={(e) => setCtrlForm((p) => ({ ...p, witness_name: e.target.value }))}
              />
              <Input
                label="Reason"
                value={ctrlForm.reason}
                onChange={(e) => setCtrlForm((p) => ({ ...p, reason: e.target.value }))}
              />
              <Button type="submit" variant="primary" disabled={busy}>
                Add register entry
              </Button>
            </form>
          </Card>
          <Card className="space-y-3 p-4">
            <h2 className="text-lg font-semibold">Recent entries</h2>
            <Table>
              <TableHead>
                <TableRow>
                  <Th>When</Th>
                  <Th>Medicine</Th>
                  <Th>Type</Th>
                  <Th>Qty</Th>
                </TableRow>
              </TableHead>
              <TableBody>
                {controlled.map((r) => (
                  <TableRow key={r.id}>
                    <Td className="text-xs">{String(r.created_at || '').slice(0, 16)}</Td>
                    <Td>{r.medicine?.name || r.medicine_id}</Td>
                    <Td>{r.movement_type}</Td>
                    <Td>{r.quantity}</Td>
                  </TableRow>
                ))}
                {!controlled.length && (
                  <TableRow>
                    <Td colSpan={4}>No controlled entries yet.</Td>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </div>
      )}

      {tab === 'cold' && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="space-y-3 p-4">
            <h2 className="text-lg font-semibold">Cold-chain log</h2>
            <form className="space-y-3" onSubmit={saveCold}>
              <Input
                label="Temperature °C"
                type="number"
                step="0.1"
                value={coldForm.temperature_c}
                onChange={(e) => setColdForm((p) => ({ ...p, temperature_c: e.target.value }))}
                required
              />
              <Input
                label="Location"
                value={coldForm.location}
                onChange={(e) => setColdForm((p) => ({ ...p, location: e.target.value }))}
              />
              <Input
                label="Notes"
                value={coldForm.notes}
                onChange={(e) => setColdForm((p) => ({ ...p, notes: e.target.value }))}
              />
              <Button type="submit" variant="primary" disabled={busy}>
                Log temperature
              </Button>
            </form>
          </Card>
          <Card className="space-y-3 p-4">
            <h2 className="text-lg font-semibold">Recent readings</h2>
            <Table>
              <TableHead>
                <TableRow>
                  <Th>When</Th>
                  <Th>Temp</Th>
                  <Th>In range</Th>
                </TableRow>
              </TableHead>
              <TableBody>
                {coldLogs.map((r) => (
                  <TableRow key={r.id}>
                    <Td className="text-xs">{String(r.recorded_at || '').slice(0, 16)}</Td>
                    <Td>{r.temperature_c}°C</Td>
                    <Td>
                      <StatusChip status={r.in_range ? 'done' : 'urgent'} label={r.in_range ? 'OK' : 'Out'} />
                    </Td>
                  </TableRow>
                ))}
                {!coldLogs.length && (
                  <TableRow>
                    <Td colSpan={3}>No readings yet.</Td>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </div>
      )}

      {tab === 'disposal' && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="space-y-3 p-4">
            <h2 className="text-lg font-semibold">Expiry disposal</h2>
            <form className="space-y-3" onSubmit={saveDisposal}>
              <Select
                label="Medicine"
                value={dispForm.medicine_id}
                onChange={(e) => setDispForm((p) => ({ ...p, medicine_id: e.target.value, batch_id: '' }))}
                options={[{ value: '', label: 'Select…' }, ...medicineOptions]}
                required
              />
              <Select
                label="Batch"
                value={dispForm.batch_id}
                onChange={(e) => setDispForm((p) => ({ ...p, batch_id: e.target.value }))}
                options={[{ value: '', label: 'Select…' }, ...batchesForMed]}
                required
              />
              <Input
                label="Quantity"
                type="number"
                value={dispForm.quantity}
                onChange={(e) => setDispForm((p) => ({ ...p, quantity: e.target.value }))}
                required
              />
              <Input
                label="Reason"
                value={dispForm.reason}
                onChange={(e) => setDispForm((p) => ({ ...p, reason: e.target.value }))}
                required
              />
              <Input
                label="Witness"
                value={dispForm.witnessed_by}
                onChange={(e) => setDispForm((p) => ({ ...p, witnessed_by: e.target.value }))}
              />
              <Button type="submit" variant="primary" disabled={busy}>
                Record disposal
              </Button>
            </form>
          </Card>
          <Card className="space-y-3 p-4">
            <h2 className="text-lg font-semibold">Disposal register</h2>
            <Table>
              <TableHead>
                <TableRow>
                  <Th>When</Th>
                  <Th>Medicine</Th>
                  <Th>Qty</Th>
                  <Th>Reason</Th>
                </TableRow>
              </TableHead>
              <TableBody>
                {disposals.map((r) => (
                  <TableRow key={r.id}>
                    <Td className="text-xs">{String(r.disposed_at || '').slice(0, 16)}</Td>
                    <Td>{r.medicine?.name || r.medicine_id}</Td>
                    <Td>{r.quantity}</Td>
                    <Td>{r.reason}</Td>
                  </TableRow>
                ))}
                {!disposals.length && (
                  <TableRow>
                    <Td colSpan={4}>No disposals yet.</Td>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </div>
      )}

      {tab === 'requisitions' && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="space-y-3 p-4">
            <h2 className="text-lg font-semibold">New requisition</h2>
            <form className="space-y-3" onSubmit={saveRequisition}>
              <Input
                label="From unit"
                value={reqForm.from_unit}
                onChange={(e) => setReqForm((p) => ({ ...p, from_unit: e.target.value }))}
                required
              />
              <Select
                label="Medicine"
                value={reqForm.medicine_id}
                onChange={(e) => setReqForm((p) => ({ ...p, medicine_id: e.target.value }))}
                options={[{ value: '', label: 'Select…' }, ...medicineOptions]}
                required
              />
              <Input
                label="Quantity requested"
                type="number"
                value={reqForm.quantity_requested}
                onChange={(e) => setReqForm((p) => ({ ...p, quantity_requested: e.target.value }))}
                required
              />
              <Input
                label="Notes"
                value={reqForm.notes}
                onChange={(e) => setReqForm((p) => ({ ...p, notes: e.target.value }))}
              />
              <Button type="submit" variant="primary" disabled={busy}>
                Submit requisition
              </Button>
            </form>
          </Card>
          <Card className="space-y-3 p-4">
            <h2 className="text-lg font-semibold">Requisition queue</h2>
            <Table>
              <TableHead>
                <TableRow>
                  <Th>Unit</Th>
                  <Th>Medicine</Th>
                  <Th>Qty</Th>
                  <Th>Status</Th>
                  <Th />
                </TableRow>
              </TableHead>
              <TableBody>
                {requisitions.map((r) => (
                  <TableRow key={r.id}>
                    <Td>{r.from_unit}</Td>
                    <Td>{r.medicine?.name || r.medicine_id}</Td>
                    <Td>{r.quantity_requested}</Td>
                    <Td>
                      <StatusChip status={statusChip(r.status)} label={r.status} />
                    </Td>
                    <Td className="space-x-1">
                      {r.status === 'requested' && (
                        <Button type="button" variant="secondary" disabled={busy} onClick={() => updateReq(r.id, 'approved')}>
                          Approve
                        </Button>
                      )}
                      {r.status === 'approved' && (
                        <Button type="button" variant="primary" disabled={busy} onClick={() => updateReq(r.id, 'issued')}>
                          Issue
                        </Button>
                      )}
                    </Td>
                  </TableRow>
                ))}
                {!requisitions.length && (
                  <TableRow>
                    <Td colSpan={5}>No requisitions.</Td>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </div>
      )}

      {tab === 'refill' && (
        <Card className="max-w-xl space-y-3 p-4">
          <h2 className="text-lg font-semibold">Book refill pick-up (Appointments + SMS)</h2>
          <form className="space-y-3" onSubmit={bookRefill}>
            <Input
              label="Patient ID"
              value={refillForm.patient_id}
              onChange={(e) => setRefillForm((p) => ({ ...p, patient_id: e.target.value }))}
              required
            />
            <Input
              label="Pick-up date/time"
              type="datetime-local"
              value={refillForm.scheduled_at}
              onChange={(e) => setRefillForm((p) => ({ ...p, scheduled_at: e.target.value }))}
              required
            />
            <Input
              label="Reminder phone"
              value={refillForm.reminder_phone}
              onChange={(e) => setRefillForm((p) => ({ ...p, reminder_phone: e.target.value }))}
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={Boolean(refillForm.reminder_sms)}
                onChange={(e) => setRefillForm((p) => ({ ...p, reminder_sms: e.target.checked }))}
              />
              Send SMS reminder
            </label>
            <Input
              label="Reason"
              value={refillForm.reason}
              onChange={(e) => setRefillForm((p) => ({ ...p, reason: e.target.value }))}
            />
            <Button type="submit" variant="primary" disabled={busy}>
              Book into Appointments
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
