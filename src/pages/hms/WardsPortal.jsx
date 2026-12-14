/**
 * REQ-45 — General ward / admission board (outside maternity).
 */
import { useCallback, useEffect, useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import KpiTile from '../../components/common/KpiTile';
import StatusChip from '../../components/common/StatusChip';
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
import { apiGet, apiPost } from '../../services/api';
import { useAuthContext } from '../../auth/AuthContext';
import { getPortalAccess } from '../../permissions/hmsPermissions';

export default function WardsPortal() {
  const { role } = useAuthContext();
  const canEdit = ['edit', 'full'].includes(getPortalAccess(role, 'wards'));
  const [kpis, setKpis] = useState(null);
  const [board, setBoard] = useState([]);
  const [patients, setPatients] = useState([]);
  const [showAdmit, setShowAdmit] = useState(false);
  const [admit, setAdmit] = useState({ patient_id: '', bed_id: '', diagnosis: '' });
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const [busy, setBusy] = useState(false);

  const notify = (message, type = 'success') => setToast({ show: true, message, type });

  const load = useCallback(async () => {
    try {
      const [k, b, pts] = await Promise.all([
        apiGet('/api/hms/wards/kpis'),
        apiGet('/api/hms/wards/board'),
        apiGet('/api/hms/patients?limit=100').catch(() => []),
      ]);
      setKpis(k);
      setBoard(b || []);
      setPatients(pts || []);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const doAdmit = async () => {
    if (!admit.patient_id) return notify('Select a patient', 'error');
    setBusy(true);
    try {
      await apiPost('/api/hms/wards/admit', {
        patient_id: admit.patient_id,
        bed_id: admit.bed_id || undefined,
        diagnosis: admit.diagnosis || undefined,
        source_module: 'opd',
      });
      notify('Admitted to general ward');
      setShowAdmit(false);
      setAdmit({ patient_id: '', bed_id: '', diagnosis: '' });
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const discharge = async (admissionId) => {
    setBusy(true);
    try {
      await apiPost(`/api/hms/wards/${admissionId}/discharge`, { summary: 'Discharged from general ward' });
      notify('Discharged');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const freeBed = async (bedId) => {
    setBusy(true);
    try {
      await apiPost(`/api/hms/wards/beds/${bedId}/free`, {});
      notify('Bed marked free');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const freeBeds = board.filter((b) => b.status === 'free' && !b.admission);

  return (
    <div className="space-y-6">
      <PageHeader
        title="General wards"
        purpose="Admit from OPD to a general ward bed, track occupancy, and discharge (maternity labour beds stay on Maternity)."
        actions={
          canEdit ? (
            <Button type="button" onClick={() => setShowAdmit(true)}>
              + Admit to ward
            </Button>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Beds total" value={kpis?.beds_total ?? '—'} />
        <KpiTile label="Free" value={kpis?.beds_free ?? '—'} />
        <KpiTile label="Occupied" value={kpis?.occupied ?? '—'} />
        <KpiTile label="Open admissions" value={kpis?.admissions_open ?? '—'} />
      </div>

      <Card className="space-y-3 p-4">
        <h2 className="text-lg font-semibold">Ward board</h2>
        <Table>
          <TableHead>
            <TableRow>
              <Th>Ward</Th>
              <Th>Bed</Th>
              <Th>Status</Th>
              <Th>Patient</Th>
              <Th>Diagnosis</Th>
              <Th>Actions</Th>
            </TableRow>
          </TableHead>
          <TableBody>
            {board.map((b) => (
              <TableRow key={b.id}>
                <Td>{b.ward_name || b.ward_code}</Td>
                <Td>{b.bed_code}</Td>
                <Td>
                  <StatusChip
                    status={b.admission ? 'in-progress' : b.status === 'free' ? 'done' : 'waiting'}
                    label={b.admission ? 'occupied' : b.status}
                  />
                </Td>
                <Td>
                  {b.patient?.full_name || '—'}
                  {b.patient?.mrn ? ` · ${b.patient.mrn}` : ''}
                </Td>
                <Td>{b.admission?.diagnosis || '—'}</Td>
                <Td>
                  {canEdit && b.admission ? (
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => discharge(b.admission.id)}>
                      Discharge
                    </Button>
                  ) : null}
                  {canEdit && b.status === 'cleaning' && !b.admission ? (
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => freeBed(b.id)}>
                      Mark free
                    </Button>
                  ) : null}
                </Td>
              </TableRow>
            ))}
            {!board.length ? (
              <TableRow>
                <Td colSpan={6}>No ward beds — apply migration 20261215_phase5_batch_b.sql</Td>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </Card>

      <Modal open={showAdmit} onClose={() => setShowAdmit(false)} title="Admit to general ward">
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block text-text-secondary">Patient</span>
            <Select
              value={admit.patient_id}
              onChange={(e) => setAdmit((a) => ({ ...a, patient_id: e.target.value }))}
            >
              <option value="">—</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} {p.mrn ? `(${p.mrn})` : ''}
                </option>
              ))}
            </Select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-text-secondary">Bed (optional)</span>
            <Select value={admit.bed_id} onChange={(e) => setAdmit((a) => ({ ...a, bed_id: e.target.value }))}>
              <option value="">Auto-assign free bed</option>
              {freeBeds.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.bed_code}
                </option>
              ))}
            </Select>
          </label>
          <Input
            placeholder="Admission diagnosis"
            value={admit.diagnosis}
            onChange={(e) => setAdmit((a) => ({ ...a, diagnosis: e.target.value }))}
          />
          <Button type="button" disabled={busy} onClick={doAdmit}>
            Admit
          </Button>
        </div>
      </Modal>

      <Toast show={toast.show} message={toast.message} type={toast.type} />
    </div>
  );
}
