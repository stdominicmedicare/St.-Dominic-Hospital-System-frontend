/**
 * Screen 06 — Maternity & delivery (Phase 3).
 */
import { useCallback, useEffect, useState } from 'react';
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
import { getFlags, getPortalAccess } from '../../permissions/hmsPermissions';
import IcuBedSummary from '../../components/hms/IcuBedSummary';
import PartographChart from '../../components/hms/PartographChart';
import DualIdConfirmModal from '../../components/hms/DualIdConfirmModal';
import { formatPatientSecondary } from '../../utils/patientDisplay';

/** Default matches backend PARTOGRAPH_FHR_INTERVAL_MIN */
const FHR_INTERVAL_MIN = 30;

function normalizePartographPayload(payload) {
  if (Array.isArray(payload)) {
    return { entries: payload, overdue: false, minutes_overdue: 0, next_check_at: null, interval_min: FHR_INTERVAL_MIN };
  }
  return {
    entries: payload?.entries || [],
    overdue: Boolean(payload?.overdue),
    minutes_overdue: payload?.minutes_overdue || 0,
    next_check_at: payload?.next_check_at || null,
    interval_min: payload?.interval_min || FHR_INTERVAL_MIN,
  };
}

const STEPS = ['Admitted', 'In labour · partograph', 'Delivered', '→ Postnatal', 'Discharged'];

function formatAncSummary(pregnancy, { canAccessHiv }) {
  if (!pregnancy) return null;
  const risk = pregnancy.high_risk ? 'High risk' : 'Normal risk';
  const bg = pregnancy.blood_group || '—';
  const hb = pregnancy.hb_g_dl != null ? `${pregnancy.hb_g_dl} g/dL` : '—';
  const hiv =
    canAccessHiv && !pregnancy.hiv_restricted
      ? pregnancy.hiv_status || '—'
      : 'restricted';
  return { risk, bg, hb, hiv, highRisk: Boolean(pregnancy.high_risk) };
}

export default function MaternityPortal() {
  const { role, profile } = useAuthContext();
  const canEdit = ['edit', 'full'].includes(getPortalAccess(role, 'maternity'));
  const canAccessHiv = Boolean(getFlags(profile).can_access_hiv) || role === 'Administrator';

  const [kpis, setKpis] = useState(null);
  const [board, setBoard] = useState([]);
  const [selected, setSelected] = useState(null);
  const [partograph, setPartograph] = useState([]);
  const [pgMeta, setPgMeta] = useState({
    overdue: false,
    minutes_overdue: 0,
    next_check_at: null,
    interval_min: FHR_INTERVAL_MIN,
  });
  const [patients, setPatients] = useState([]);
  const [showAdmit, setShowAdmit] = useState(false);
  const [showDelivery, setShowDelivery] = useState(false);
  const [dualIdOpen, setDualIdOpen] = useState(false);
  const [stockPanel, setStockPanel] = useState({ snapshot: null, alerts: [] });
  const [expected, setExpected] = useState({ expected_anc: [], referral_ins: [] });
  const [refIn, setRefIn] = useState({
    mother_name: '',
    phone: '',
    referring_facility: '',
    reason: '',
    edd: '',
    blood_group: '',
  });
  const [showRefIn, setShowRefIn] = useState(false);
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const [busy, setBusy] = useState(false);
  const [admit, setAdmit] = useState({ patient_id: '', bed: 'L1', cervix_cm: '', fhr: '', membranes: '' });
  const [pg, setPg] = useState({
    cervix_cm: '',
    fhr: '',
    contractions_per_10min: '',
    bp_systolic: '',
    bp_diastolic: '',
    pulse: '',
  });
  const [lastAlert, setLastAlert] = useState(null);
  const [del, setDel] = useState({
    mode: 'svd',
    outcome: 'live_birth',
    attendant: '',
    blood_loss_ml: '',
    complications: 'None',
    placenta_complete: true,
    third_stage_oxytocin: true,
    third_stage_cct: true,
    third_stage_uterine_massage: true,
    third_stage_notes: '',
    mother_post_bp_systolic: '',
    mother_post_bp_diastolic: '',
    mother_post_pulse: '',
    mother_post_temp_c: '',
    sex: 'female',
    weight_kg: '',
    apgar_1: '',
    apgar_5: '',
    first_name: '',
    last_name: '',
    twin_index: '',
    bcg_given: true,
    opv0_given: true,
    vitamin_k_given: true,
    eye_care_given: true,
    breastfeeding_initiated: true,
    kangaroo_care: false,
  });
  const [lastDeliveryReadback, setLastDeliveryReadback] = useState(null);
  const [nameBaby, setNameBaby] = useState(null); // { id, mrn, first_name, last_name, twin_index }
  const [nameForm, setNameForm] = useState({ first_name: '', last_name: '' });

  const notify = (message, type = 'success') => setToast({ show: true, message, type });

  const load = useCallback(async () => {
    const [k, b, pts, stock, exp] = await Promise.all([
      apiGet('/api/hms/maternity/kpis').catch((e) => {
        notify(e.message, 'error');
        return null;
      }),
      apiGet('/api/hms/maternity/board').catch((e) => {
        notify(e.message, 'error');
        return [];
      }),
      apiGet('/api/hms/patients?limit=100').catch(() => []),
      apiGet('/api/hms/maternity/stock').catch(() => ({ snapshot: null, alerts: [] })),
      apiGet('/api/hms/maternity/expected').catch(() => ({ expected_anc: [], referral_ins: [] })),
    ]);
    if (k) setKpis(k);
    setBoard(b || []);
    setPatients(Array.isArray(pts) ? pts : pts?.data || pts?.patients || []);
    setStockPanel(stock || { snapshot: null, alerts: [] });
    setExpected(exp || { expected_anc: [], referral_ins: [] });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!toast.show) return undefined;
    const t = setTimeout(() => setToast((p) => ({ ...p, show: false })), 3500);
    return () => clearTimeout(t);
  }, [toast.show]);

  const loadPartograph = async (admissionId) => {
    const payload = await apiGet(`/api/hms/maternity/${admissionId}/partograph`);
    const norm = normalizePartographPayload(payload);
    setPartograph(norm.entries);
    setPgMeta(norm);
    const urgent = [...norm.entries].reverse().find((p) => p.alert && p.alert !== 'On track');
    if (urgent) setLastAlert({ alert: urgent.alert, urgent: true });
    return norm;
  };

  const openBed = async (row) => {
    if (!row?.id) return;
    setSelected(row);
    setLastAlert(null);
    try {
      await loadPartograph(row.id);
    } catch {
      setPartograph([]);
      setPgMeta({
        overdue: false,
        minutes_overdue: 0,
        next_check_at: null,
        interval_min: FHR_INTERVAL_MIN,
      });
    }
  };

  // REQ-6: poll overdue status while a bed is open
  useEffect(() => {
    if (!selected?.id) return undefined;
    const id = setInterval(() => {
      loadPartograph(selected.id).catch(() => {});
    }, 60000);
    return () => clearInterval(id);
  }, [selected?.id]);

  const doAdmit = async () => {
    setBusy(true);
    try {
      const row = await apiPost('/api/hms/maternity/admit', {
        ...admit,
        cervix_cm: admit.cervix_cm ? Number(admit.cervix_cm) : null,
        fhr: admit.fhr ? Number(admit.fhr) : null,
      });
      notify(`Admitted to ${row.bed || 'labour ward'} · ANC linked`);
      setShowAdmit(false);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const addPartograph = async () => {
    if (!selected?.id) return;
    setBusy(true);
    try {
      const entry = await apiPost(`/api/hms/maternity/${selected.id}/partograph`, {
        cervix_cm: pg.cervix_cm ? Number(pg.cervix_cm) : null,
        fhr: pg.fhr ? Number(pg.fhr) : null,
        contractions_per_10min: pg.contractions_per_10min ? Number(pg.contractions_per_10min) : null,
        bp_systolic: pg.bp_systolic ? Number(pg.bp_systolic) : null,
        bp_diastolic: pg.bp_diastolic ? Number(pg.bp_diastolic) : null,
        pulse: pg.pulse ? Number(pg.pulse) : null,
      });
      setLastAlert({
        urgent: Boolean(entry.urgent),
        alert: entry.alert || 'On track',
        hours: entry.hours_in_labour,
        expected: entry.expected_cervix_cm,
      });
      notify(entry.urgent ? `Alert: ${entry.alert}` : entry.alert || 'On track', entry.urgent ? 'error' : 'success');
      await loadPartograph(selected.id);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const hoursInLabour =
    selected?.admitted_at != null
      ? Math.round(((Date.now() - new Date(selected.admitted_at).getTime()) / 3600000) * 10) / 10
      : null;
  const latestPg = partograph.length ? partograph[partograph.length - 1] : null;
  const boardUrgent = Boolean(
    lastAlert?.urgent || (latestPg && latestPg.alert && latestPg.alert !== 'On track')
  );

  const saveDelivery = () => {
    if (!selected?.id) return;
    setDualIdOpen(true);
  };

  const saveDeliveryAfterDualId = async (dualId) => {
    if (!selected?.id) return;
    setBusy(true);
    try {
      const res = await apiPost('/api/hms/maternity/deliveries', {
        admission_id: selected.id,
        mode: del.mode,
        outcome: del.outcome,
        attendant: del.attendant,
        blood_loss_ml: del.blood_loss_ml ? Number(del.blood_loss_ml) : null,
        complications: del.complications,
        placenta_complete: del.placenta_complete,
        third_stage_oxytocin: del.third_stage_oxytocin,
        third_stage_cct: del.third_stage_cct,
        third_stage_uterine_massage: del.third_stage_uterine_massage,
        third_stage_notes: del.third_stage_notes || null,
        mother_post_bp_systolic: del.mother_post_bp_systolic
          ? Number(del.mother_post_bp_systolic)
          : null,
        mother_post_bp_diastolic: del.mother_post_bp_diastolic
          ? Number(del.mother_post_bp_diastolic)
          : null,
        mother_post_pulse: del.mother_post_pulse ? Number(del.mother_post_pulse) : null,
        mother_post_temp_c: del.mother_post_temp_c ? Number(del.mother_post_temp_c) : null,
        dual_id: dualId,
        newborn: {
          sex: del.sex,
          weight_kg: del.weight_kg ? Number(del.weight_kg) : null,
          apgar_1: del.apgar_1 ? Number(del.apgar_1) : null,
          apgar_5: del.apgar_5 ? Number(del.apgar_5) : null,
          first_name: del.first_name || undefined,
          last_name: del.last_name || undefined,
          twin_index: del.twin_index ? Number(del.twin_index) : null,
          bcg_given: del.bcg_given,
          opv0_given: del.opv0_given,
          vitamin_k_given: del.vitamin_k_given,
          eye_care_given: del.eye_care_given,
          breastfeeding_initiated: del.breastfeeding_initiated,
          kangaroo_care: del.kangaroo_care,
        },
      });
      const baby = res.baby_patient;
      const mrn = baby?.mrn || baby?.id?.slice(0, 8);
      setLastDeliveryReadback({
        delivery: res.delivery,
        newborn: res.newborn,
        baby_mrn: mrn,
        baby_name: baby?.full_name,
      });
      notify(`Delivery saved · baby MRN ${mrn} · PNC + vaccines created`);
      setDualIdOpen(false);
      setShowDelivery(false);
      setSelected(null);
      // REQ-90: naming step keeps same CH/MRN / immunization card patient_id
      if (baby?.id && del.outcome === 'live_birth') {
        setNameBaby({
          id: baby.id,
          mrn: baby.mrn,
          first_name: baby.first_name || '',
          last_name: baby.last_name || '',
          twin_index: res.newborn?.twin_index ?? null,
        });
        setNameForm({
          first_name: baby.first_name || '',
          last_name: baby.last_name || '',
        });
      }
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveBabyName = async () => {
    if (!nameBaby?.id) return;
    if (!nameForm.first_name?.trim() && !nameForm.last_name?.trim()) {
      return notify('Enter at least a first or last name', 'error');
    }
    setBusy(true);
    try {
      const updated = await apiPatch(`/api/hms/patients/${nameBaby.id}`, {
        first_name: nameForm.first_name.trim() || null,
        last_name: nameForm.last_name.trim() || null,
      });
      setLastDeliveryReadback((prev) =>
        prev
          ? {
              ...prev,
              baby_name: updated.full_name,
              baby_mrn: updated.mrn || prev.baby_mrn,
            }
          : prev
      );
      notify(`Baby named ${updated.full_name} · MRN ${updated.mrn || nameBaby.mrn} unchanged`);
      setNameBaby(null);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const ackStockAlert = async (id) => {
    try {
      await apiPost(`/api/hms/maternity/stock-alerts/${id}/ack`, {});
      await load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Maternity & delivery"
        purpose="Labour ward board, partograph and delivery record. The ANC record loads automatically."
        actions={
          canEdit ? (
            <>
              <Button type="button" onClick={() => setShowAdmit(true)}>
                + Admit to labour ward
              </Button>
              <Button type="button" variant="secondary" disabled={!selected} onClick={() => setShowDelivery(true)}>
                Record delivery
              </Button>
              <Button type="button" variant="secondary" onClick={() => setShowRefIn(true)}>
                + Referral-in
              </Button>
            </>
          ) : null
        }
      />

      <WorkflowStepper steps={STEPS} currentStep={selected ? 1 : 0} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="In labour" value={kpis?.in_labour ?? '—'} />
        <KpiTile label="Deliveries today" value={kpis?.deliveries_today ?? '—'} />
        <KpiTile label="Deliveries MTD" value={kpis?.deliveries_mtd ?? '—'} />
        <KpiTile label="Beds free" value={kpis?.beds_free ?? '—'} subtitle="labour / PNC" />
      </div>

      <Card className="space-y-3 p-4">
        <h2 className="text-lg font-semibold">Expected arrivals (ANC due ≤ 2 weeks)</h2>
        <ul className="space-y-1 text-sm">
          {(expected.expected_anc || []).map((r) => (
            <li key={r.id} className="flex flex-wrap justify-between gap-2">
              <span>
                {r.patient?.full_name || r.patient_id} · EDD {r.edd}
                {r.high_risk ? ' · High risk' : ''}
              </span>
              <StatusChip status={r.high_risk ? 'urgent' : 'waiting'} label={r.blood_group || 'ANC'} />
            </li>
          ))}
          {!expected.expected_anc?.length ? (
            <li className="text-text-secondary">No ANC clients due within 2 weeks</li>
          ) : null}
        </ul>
        <h3 className="pt-2 text-sm font-medium">External referral-in</h3>
        <ul className="space-y-1 text-sm">
          {(expected.referral_ins || []).map((r) => (
            <li key={r.id}>
              {r.mother_name} · {r.referring_facility || 'facility?'} · {r.status}
            </li>
          ))}
          {!expected.referral_ins?.length ? (
            <li className="text-text-secondary">No external referral-ins queued</li>
          ) : null}
        </ul>
      </Card>

      <Card className="space-y-3 p-4">
        <h2 className="text-lg font-semibold">Labour board stock (blood & key drugs)</h2>
        <p className="text-xs text-text-secondary">
          Live view for maternity — low stock alerts are routed to this department.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <h3 className="mb-1 text-sm font-medium">Blood bank</h3>
            <ul className="space-y-1 text-sm">
              {(stockPanel.snapshot?.blood || []).map((b) => (
                <li key={b.key} className="flex items-center justify-between gap-2">
                  <span>{b.label}</span>
                  <StatusChip
                    status={b.status === 'ok' ? 'done' : 'urgent'}
                    label={`${b.quantity} · ${b.status}`}
                  />
                </li>
              ))}
              {!stockPanel.snapshot?.blood?.length ? (
                <li className="text-text-secondary">No available units listed</li>
              ) : null}
            </ul>
          </div>
          <div>
            <h3 className="mb-1 text-sm font-medium">Key drugs</h3>
            <ul className="space-y-1 text-sm">
              {(stockPanel.snapshot?.drugs?.length
                ? stockPanel.snapshot.drugs
                : [
                    { key: 'oxytocin', label: 'oxytocin', quantity: 0, status: 'critical' },
                    { key: 'misoprostol', label: 'misoprostol', quantity: 0, status: 'critical' },
                    { key: 'magnesium sulfate', label: 'magnesium sulfate', quantity: 0, status: 'critical' },
                    { key: 'tranexamic acid', label: 'tranexamic acid', quantity: 0, status: 'critical' },
                  ]
              ).map((d) => (
                <li key={d.key} className="flex items-center justify-between gap-2">
                  <span>{d.label}</span>
                  <StatusChip
                    status={d.status === 'ok' ? 'done' : 'urgent'}
                    label={`${d.quantity} · ${d.status}`}
                  />
                </li>
              ))}
            </ul>
          </div>
        </div>
        {(stockPanel.alerts || []).length ? (
          <div className="space-y-2 border-t border-border pt-3">
            <h3 className="text-sm font-medium">Department stock alerts</h3>
            {(stockPanel.alerts || []).map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  <StatusChip status={a.severity === 'critical' ? 'urgent' : 'waiting'} label={a.severity} />{' '}
                  {a.message || a.item_label}
                </span>
                {canEdit ? (
                  <Button type="button" variant="secondary" onClick={() => ackStockAlert(a.id)}>
                    Acknowledge
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </Card>

      <IcuBedSummary />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {board
          .filter((b) => b.bed && (/^L[1-4]$/.test(b.bed) || b.status !== 'free'))
          .map((b) => (
            <button
              key={b.id || b.bed}
              type="button"
              className="rounded-lg border border-border bg-surface p-4 text-left hover:border-primary"
              onClick={() => openBed(b)}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold">Bed {b.bed}</span>
                <StatusChip status={b.status === 'free' ? 'done' : 'in-progress'} label={b.status === 'free' ? 'Free' : 'Active labour'} />
              </div>
              {b.status !== 'free' ? (
                <div className="mt-2 text-sm text-text-secondary">
                  <div>{b.patient?.full_name}</div>
                  <div className="text-xs text-text-muted">
                    {formatPatientSecondary(b.patient, [b.pregnancy?.anc_no])}
                  </div>
                  <div>
                    {b.ga_weeks != null ? `${b.ga_weeks}w` : '—'} · Cervix {b.cervix_cm ?? '—'} cm · FHR {b.fhr ?? '—'}
                  </div>
                  {(() => {
                    const anc = formatAncSummary(b.pregnancy, { canAccessHiv });
                    if (!anc) return null;
                    return (
                      <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
                        <StatusChip status={anc.highRisk ? 'urgent' : 'done'} label={anc.risk} />
                        <span>BG {anc.bg}</span>
                        <span>· Hb {anc.hb}</span>
                        <span>· HIV {anc.hiv}</span>
                      </div>
                    );
                  })()}
                </div>
              ) : null}
            </button>
          ))}
      </div>

      {selected?.id ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card title={`Partograph · ${selected.patient?.full_name || ''}`}>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-text-secondary">
              <span>
                Hours in labour: <strong className="text-text-primary">{hoursInLabour ?? '—'}</strong>
              </span>
              <span>·</span>
              <span>
                FHR / cervix every {pgMeta.interval_min || FHR_INTERVAL_MIN} min · Action line ~1 cm/h after 4 cm ·
                FHR alert &lt;110 or &gt;160
              </span>
              {boardUrgent ? <StatusChip status="urgent" label="Action / FHR alert" /> : null}
              {pgMeta.overdue ? (
                <StatusChip status="urgent" label={`OVERDUE · ${pgMeta.minutes_overdue}m`} />
              ) : null}
            </div>
            {pgMeta.overdue ? (
              <div className="mb-3 rounded-lg border border-red-400 bg-red-50 px-3 py-2 text-sm font-semibold text-red-900">
                Observation overdue — last FHR/cervix check exceeded {pgMeta.interval_min || FHR_INTERVAL_MIN}{' '}
                minutes
                {pgMeta.next_check_at
                  ? ` (due ${new Date(pgMeta.next_check_at).toLocaleTimeString()})`
                  : ''}
                . Record a new entry now.
              </div>
            ) : pgMeta.next_check_at ? (
              <p className="mb-2 text-xs text-text-muted">
                Next check due {new Date(pgMeta.next_check_at).toLocaleTimeString()}
              </p>
            ) : null}
            {lastAlert ? (
              <div
                className={`mb-3 rounded-lg border px-3 py-2 text-sm ${
                  lastAlert.urgent
                    ? 'border-red-300 bg-red-50 text-red-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                }`}
              >
                <strong>{lastAlert.urgent ? 'Alert' : 'Status'}:</strong> {lastAlert.alert}
                {lastAlert.hours != null ? ` · ${lastAlert.hours} h` : ''}
                {lastAlert.expected != null ? ` · expected cervix ~${Number(lastAlert.expected).toFixed(1)} cm` : ''}
              </div>
            ) : null}
            <PartographChart
              className="mb-3"
              entries={partograph}
              admittedAt={selected.admitted_at}
            />
            <Table>
              <TableHead>
                <TableRow>
                  <Th>Time</Th>
                  <Th>Cervix</Th>
                  <Th>FHR</Th>
                  <Th>Contr.</Th>
                  <Th>BP / Pulse</Th>
                  <Th>Alert</Th>
                </TableRow>
              </TableHead>
              <TableBody>
                {partograph.map((p) => (
                  <TableRow key={p.id} className={p.alert && p.alert !== 'On track' ? 'bg-red-50/60' : ''}>
                    <Td>{new Date(p.recorded_at).toLocaleTimeString()}</Td>
                    <Td>{p.cervix_cm ?? '—'}</Td>
                    <Td>{p.fhr ?? '—'}</Td>
                    <Td>{p.contractions_per_10min ?? '—'}</Td>
                    <Td>
                      {p.bp_systolic || p.bp_diastolic
                        ? `${p.bp_systolic ?? '—'}/${p.bp_diastolic ?? '—'}`
                        : '—'}
                      {p.pulse != null ? ` · ${p.pulse}` : ''}
                    </Td>
                    <Td>
                      <StatusChip status={p.alert === 'On track' ? 'done' : 'urgent'} label={p.alert || '—'} />
                    </Td>
                  </TableRow>
                ))}
                {!partograph.length ? (
                  <TableRow>
                    <Td colSpan={6} className="text-text-muted">
                      No entries yet — record cervix, FHR and contractions every {FHR_INTERVAL_MIN} minutes.
                    </Td>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
            {canEdit ? (
              <div className="mt-3 grid grid-cols-3 gap-2">
                <Input label="Cervix cm" value={pg.cervix_cm} onChange={(e) => setPg({ ...pg, cervix_cm: e.target.value })} />
                <Input label="FHR" value={pg.fhr} onChange={(e) => setPg({ ...pg, fhr: e.target.value })} />
                <Input label="Contr /10" value={pg.contractions_per_10min} onChange={(e) => setPg({ ...pg, contractions_per_10min: e.target.value })} />
                <Input label="BP sys" value={pg.bp_systolic} onChange={(e) => setPg({ ...pg, bp_systolic: e.target.value })} />
                <Input label="BP dia" value={pg.bp_diastolic} onChange={(e) => setPg({ ...pg, bp_diastolic: e.target.value })} />
                <Input label="Pulse" value={pg.pulse} onChange={(e) => setPg({ ...pg, pulse: e.target.value })} />
                <div className="col-span-3">
                  <Button type="button" disabled={busy} onClick={addPartograph}>
                    Add partograph entry
                  </Button>
                </div>
              </div>
            ) : null}
          </Card>

          <Card title="ANC on file">
            {selected.pregnancy ? (
              <div className="space-y-1 text-sm">
                <div>
                  {[selected.patient?.mrn, selected.pregnancy.anc_no].filter(Boolean).join(' · ') ||
                    `ANC ${selected.pregnancy.anc_no || '—'}`}
                </div>
                <div>
                  G{selected.pregnancy.gravida} / P{selected.pregnancy.para} · EDD {selected.pregnancy.edd}
                </div>
                {(() => {
                  const anc = formatAncSummary(selected.pregnancy, { canAccessHiv });
                  return (
                    <>
                      <StatusChip
                        status={anc.highRisk ? 'urgent' : 'done'}
                        label={anc.risk}
                      />
                      <div className="text-text-secondary">
                        BG {anc.bg} · Hb {anc.hb} · HIV {anc.hiv}
                      </div>
                    </>
                  );
                })()}
              </div>
            ) : (
              <p className="text-sm text-text-secondary">No linked ANC — admit still works.</p>
            )}
            {canEdit ? (
              <Button type="button" className="mt-4" onClick={() => setShowDelivery(true)}>
                Save delivery → create PNC & vaccine schedule
              </Button>
            ) : null}
          </Card>
        </div>
      ) : null}

      <Modal open={showAdmit} onClose={() => setShowAdmit(false)} title="Admit to labour ward">
        <div className="space-y-3">
          <Select
            label="Patient"
            value={admit.patient_id}
            onChange={(e) => setAdmit({ ...admit, patient_id: e.target.value })}
            options={[
              { value: '', label: 'Select…' },
              ...patients.map((p) => ({ value: p.id, label: `${p.full_name} (${p.mrn || ''})` })),
            ]}
          />
          <Select
            label="Bed"
            value={admit.bed}
            onChange={(e) => setAdmit({ ...admit, bed: e.target.value })}
            options={['L1', 'L2', 'L3', 'L4'].map((b) => ({ value: b, label: b }))}
          />
          <div className="grid grid-cols-2 gap-2">
            <Input label="Cervix cm" value={admit.cervix_cm} onChange={(e) => setAdmit({ ...admit, cervix_cm: e.target.value })} />
            <Input label="FHR" value={admit.fhr} onChange={(e) => setAdmit({ ...admit, fhr: e.target.value })} />
            <Input label="Membranes" value={admit.membranes} onChange={(e) => setAdmit({ ...admit, membranes: e.target.value })} />
          </div>
          <Button type="button" disabled={busy || !admit.patient_id} onClick={doAdmit}>
            Admit
          </Button>
        </div>
      </Modal>

      <Modal open={showDelivery} onClose={() => setShowDelivery(false)} title="Record delivery" size="lg">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Select
              label="Mode"
              value={del.mode}
              onChange={(e) => setDel({ ...del, mode: e.target.value })}
              options={[
                { value: 'svd', label: 'SVD' },
                { value: 'assisted', label: 'Assisted' },
                { value: 'cs', label: 'C-section' },
              ]}
            />
            <Select
              label="Outcome"
              value={del.outcome}
              onChange={(e) => setDel({ ...del, outcome: e.target.value })}
              options={[
                { value: 'live_birth', label: 'Live birth' },
                { value: 'stillbirth', label: 'Stillbirth' },
              ]}
            />
            <Input label="Attendant" value={del.attendant} onChange={(e) => setDel({ ...del, attendant: e.target.value })} />
            <Input label="Blood loss ml" value={del.blood_loss_ml} onChange={(e) => setDel({ ...del, blood_loss_ml: e.target.value })} />
          </div>
          <div className="space-y-2 rounded-md border border-border p-3">
            <p className="text-xs font-semibold uppercase text-text-muted">Third-stage management</p>
            <div className="flex flex-wrap gap-3 text-sm">
              {[
                ['third_stage_oxytocin', 'Oxytocin'],
                ['third_stage_cct', 'Controlled cord traction'],
                ['third_stage_uterine_massage', 'Uterine massage'],
                ['placenta_complete', 'Placenta complete'],
              ].map(([k, label]) => (
                <label key={k} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={Boolean(del[k])}
                    onChange={(e) => setDel({ ...del, [k]: e.target.checked })}
                  />
                  {label}
                </label>
              ))}
            </div>
            <Input
              label="Third-stage notes"
              value={del.third_stage_notes}
              onChange={(e) => setDel({ ...del, third_stage_notes: e.target.value })}
            />
          </div>
          <div className="space-y-2 rounded-md border border-border p-3">
            <p className="text-xs font-semibold uppercase text-text-muted">Mother post-birth vitals</p>
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="BP systolic"
                value={del.mother_post_bp_systolic}
                onChange={(e) => setDel({ ...del, mother_post_bp_systolic: e.target.value })}
              />
              <Input
                label="BP diastolic"
                value={del.mother_post_bp_diastolic}
                onChange={(e) => setDel({ ...del, mother_post_bp_diastolic: e.target.value })}
              />
              <Input
                label="Pulse"
                value={del.mother_post_pulse}
                onChange={(e) => setDel({ ...del, mother_post_pulse: e.target.value })}
              />
              <Input
                label="Temp °C"
                value={del.mother_post_temp_c}
                onChange={(e) => setDel({ ...del, mother_post_temp_c: e.target.value })}
              />
            </div>
          </div>
          <p className="text-xs font-semibold uppercase text-text-muted">Baby (own patient record)</p>
          <div className="grid grid-cols-2 gap-2">
            <Select
              label="Sex"
              value={del.sex}
              onChange={(e) => setDel({ ...del, sex: e.target.value })}
              options={[
                { value: 'female', label: 'Female' },
                { value: 'male', label: 'Male' },
              ]}
            />
            <Select
              label="Twin"
              value={del.twin_index}
              onChange={(e) => setDel({ ...del, twin_index: e.target.value })}
              options={[
                { value: '', label: 'Singleton (not a twin)' },
                { value: '1', label: 'Twin 1' },
                { value: '2', label: 'Twin 2' },
              ]}
            />
            <Input
              label="Baby first name (optional)"
              value={del.first_name}
              onChange={(e) => setDel({ ...del, first_name: e.target.value })}
              placeholder={del.twin_index ? `Twin ${del.twin_index}` : 'Baby'}
            />
            <Input
              label="Baby last name (optional)"
              value={del.last_name}
              onChange={(e) => setDel({ ...del, last_name: e.target.value })}
              placeholder="of mother’s surname"
            />
            <Input label="Weight kg" value={del.weight_kg} onChange={(e) => setDel({ ...del, weight_kg: e.target.value })} />
            <Input label="APGAR 1" value={del.apgar_1} onChange={(e) => setDel({ ...del, apgar_1: e.target.value })} />
            <Input label="APGAR 5" value={del.apgar_5} onChange={(e) => setDel({ ...del, apgar_5: e.target.value })} />
          </div>
          <p className="text-xs text-text-muted">
            Leave names blank for “Baby of …” / “Twin 1 of …”. After save you can rename while keeping the
            same CH / MRN and immunization card.
          </p>
          <div className="space-y-2 rounded-md border border-border p-3">
            <p className="text-xs font-semibold uppercase text-text-muted">Essential newborn care</p>
            <div className="flex flex-wrap gap-3 text-sm">
              {[
                ['vitamin_k_given', 'Vitamin K'],
                ['eye_care_given', 'Eye care'],
                ['breastfeeding_initiated', 'Breastfeeding initiated'],
                ['kangaroo_care', 'Kangaroo care'],
                ['bcg_given', 'BCG given'],
                ['opv0_given', 'OPV0 given'],
              ].map(([k, label]) => (
                <label key={k} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={Boolean(del[k])}
                    onChange={(e) => setDel({ ...del, [k]: e.target.checked })}
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>
          <Button type="button" disabled={busy} onClick={saveDelivery}>
            Save delivery → create PNC & vaccine schedule
          </Button>
        </div>
      </Modal>

      <Modal
        open={Boolean(nameBaby)}
        onClose={() => setNameBaby(null)}
        title="Name baby (keep CH / MRN)"
      >
        <div className="space-y-3">
          <p className="text-sm text-text-secondary">
            Patient ID <span className="font-mono font-medium">{nameBaby?.mrn || '—'}</span> stays the
            same. Immunization card remains linked.
            {nameBaby?.twin_index ? ` · Twin ${nameBaby.twin_index}` : ''}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Input
              label="First name"
              value={nameForm.first_name}
              onChange={(e) => setNameForm((f) => ({ ...f, first_name: e.target.value }))}
            />
            <Input
              label="Last name"
              value={nameForm.last_name}
              onChange={(e) => setNameForm((f) => ({ ...f, last_name: e.target.value }))}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setNameBaby(null)}>
              Keep placeholder name
            </Button>
            <Button type="button" disabled={busy} onClick={saveBabyName}>
              Save proper name
            </Button>
          </div>
        </div>
      </Modal>

      {lastDeliveryReadback ? (
        <Card title="Last delivery read-back">
          <div className="space-y-1 text-sm text-text-secondary">
            <p>
              Baby {lastDeliveryReadback.baby_name || '—'} · MRN{' '}
              {lastDeliveryReadback.baby_mrn || '—'} · mode{' '}
              {lastDeliveryReadback.delivery?.mode || '—'}
            </p>
            <p>
              Third stage: oxytocin{' '}
              {lastDeliveryReadback.delivery?.third_stage_oxytocin ? 'yes' : 'no'} · CCT{' '}
              {lastDeliveryReadback.delivery?.third_stage_cct ? 'yes' : 'no'} · massage{' '}
              {lastDeliveryReadback.delivery?.third_stage_uterine_massage ? 'yes' : 'no'}
              {lastDeliveryReadback.delivery?.mother_post_bp_systolic != null
                ? ` · Mother BP ${lastDeliveryReadback.delivery.mother_post_bp_systolic}/${lastDeliveryReadback.delivery.mother_post_bp_diastolic ?? '—'} · pulse ${lastDeliveryReadback.delivery.mother_post_pulse ?? '—'}`
                : ''}
            </p>
            <p>
              Newborn care: vit K{' '}
              {lastDeliveryReadback.newborn?.vitamin_k_given ? 'yes' : 'no'} · eye{' '}
              {lastDeliveryReadback.newborn?.eye_care_given ? 'yes' : 'no'} · BF{' '}
              {lastDeliveryReadback.newborn?.breastfeeding_initiated ? 'yes' : 'no'} · kangaroo{' '}
              {lastDeliveryReadback.newborn?.kangaroo_care ? 'yes' : 'no'}
            </p>
          </div>
        </Card>
      ) : null}

      <DualIdConfirmModal
        open={dualIdOpen}
        onClose={() => setDualIdOpen(false)}
        onConfirm={saveDeliveryAfterDualId}
        patient={selected?.patient}
        actionLabel="Confirm & record delivery"
        busy={busy}
      />

      <Modal open={showRefIn} onClose={() => setShowRefIn(false)} title="Referral-in intake">
        <div className="space-y-3">
          <Input
            placeholder="Mother name"
            value={refIn.mother_name}
            onChange={(e) => setRefIn((r) => ({ ...r, mother_name: e.target.value }))}
          />
          <Input
            placeholder="Phone"
            value={refIn.phone}
            onChange={(e) => setRefIn((r) => ({ ...r, phone: e.target.value }))}
          />
          <Input
            placeholder="Referring facility"
            value={refIn.referring_facility}
            onChange={(e) => setRefIn((r) => ({ ...r, referring_facility: e.target.value }))}
          />
          <Input
            placeholder="Reason"
            value={refIn.reason}
            onChange={(e) => setRefIn((r) => ({ ...r, reason: e.target.value }))}
          />
          <Input
            type="date"
            value={refIn.edd}
            onChange={(e) => setRefIn((r) => ({ ...r, edd: e.target.value }))}
          />
          <Input
            placeholder="Blood group"
            value={refIn.blood_group}
            onChange={(e) => setRefIn((r) => ({ ...r, blood_group: e.target.value }))}
          />
          <Button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await apiPost('/api/hms/maternity/referral-ins', refIn);
                notify('Referral-in recorded');
                setShowRefIn(false);
                setRefIn({
                  mother_name: '',
                  phone: '',
                  referring_facility: '',
                  reason: '',
                  edd: '',
                  blood_group: '',
                });
                await load();
              } catch (err) {
                notify(err.message, 'error');
              } finally {
                setBusy(false);
              }
            }}
          >
            Save referral-in
          </Button>
        </div>
      </Modal>

      <Toast show={toast.show} message={toast.message} type={toast.type} />
    </div>
  );
}
