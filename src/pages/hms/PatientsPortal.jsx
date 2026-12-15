/**
 * Screen 13 — Patient registration & records (Phase 1).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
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
import { apiGet, apiPost, apiPatch, apiDownload } from '../../services/api';
import { useAuthContext } from '../../auth/AuthContext';
import { getPortalAccess, canExportReports } from '../../permissions/hmsPermissions';
import { printPatientCard } from '../../utils/patientCard';
import { formatDobAge, formatKnownAs } from '../../utils/patientDisplay';
import { supabase } from '../../services/supabase';

/** Exact MRN / phone / NHIS-style lookup — open chart without second-ID confirm. */
function isExactIdentifierQuery(query) {
  const q = String(query || '').trim();
  if (!q) return false;
  const digits = q.replace(/\D/g, '');
  // Clear phone (7+ digits, few letters)
  if (digits.length >= 7 && !/[a-zA-Z]{2,}/.test(q)) return true;
  // MRN-like: starts with letters+digits pattern or pure digits short code
  if (/^[A-Za-z]{1,4}[-/]?\d{3,}$/.test(q) || /^\d{4,}$/.test(q)) return true;
  // NHIS member no often alphanumeric without spaces looking like ID
  if (/^[A-Za-z0-9-]{6,}$/.test(q) && !/\s/.test(q) && /\d/.test(q) && !/[a-zA-Z]{4,}/.test(q.replace(/\d/g, ''))) {
    return true;
  }
  return false;
}

function isNameLikeSearch(query) {
  const q = String(query || '').trim();
  if (!q) return false;
  if (isExactIdentifierQuery(q)) return false;
  return /[a-zA-Z]/.test(q);
}

const EMPTY_FORM = {
  first_name: '',
  middle_name: '',
  last_name: '',
  known_as: '',
  sex: 'female',
  date_of_birth: '',
  dob_estimated: false,
  estimated_age_years: '',
  phone: '',
  national_id: '',
  insurance_scheme: 'none',
  insurance_member_no: '',
  address_village: '',
  next_of_kin: '',
  next_of_kin_phone: '',
  blood_group: '',
  allergies: '',
  chronic_conditions: '',
  sms_consent: false,
  data_consent: true,
  force_duplicate: false,
};

function sexAge(p) {
  const sex = p.sex ? String(p.sex)[0].toUpperCase() : '?';
  return `${sex}${p.age != null ? ` ${p.age}` : ''}`;
}

export default function PatientsPortal() {
  const { role, profile } = useAuthContext();
  const access = getPortalAccess(role, 'patients');
  const canEdit = ['edit', 'full'].includes(access);
  const canAdmin = access === 'full' || role === 'Admin';
  const canExport = canExportReports(role, profile);

  const [patients, setPatients] = useState([]);
  const [kpis, setKpis] = useState(null);
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [showRegister, setShowRegister] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [duplicates, setDuplicates] = useState([]);
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const [busy, setBusy] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeForm, setMergeForm] = useState({ survivor_id: '', duplicate_id: '', reason: '' });
  const [mergeCases, setMergeCases] = useState([]);
  const [officers, setOfficers] = useState([]);
  const [assignForm, setAssignForm] = useState({
    assigned_to: '',
    due_date: '',
    survivor_candidate_id: '',
    notes: '',
  });
  const [mineOnly, setMineOnly] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingPatient, setPendingPatient] = useState(null);
  const [confirmMrn, setConfirmMrn] = useState('');
  const [confirmDob, setConfirmDob] = useState('');
  const [confirmPhone, setConfirmPhone] = useState('');
  const [linkedFamily, setLinkedFamily] = useState(null);
  const [showEdit, setShowEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    first_name: '',
    middle_name: '',
    last_name: '',
    known_as: '',
  });

  const notify = (message, type = 'success') => setToast({ show: true, message, type });

  const load = useCallback(async () => {
    try {
      const [list, kpi] = await Promise.all([
        apiGet(`/api/hms/patients?q=${encodeURIComponent(q || '')}`),
        apiGet('/api/hms/patients/kpis'),
      ]);
      setPatients(list || []);
      setKpis(kpi);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [q]);

  const loadMergeCases = useCallback(async () => {
    try {
      const [cases, offs] = await Promise.all([
        apiGet(`/api/hms/patients/merge-cases?${mineOnly ? 'mine=1' : 'status=open'}`),
        apiGet('/api/hms/patients/records-officers'),
      ]);
      setMergeCases(Array.isArray(cases) ? cases : []);
      setOfficers(Array.isArray(offs) ? offs : []);
    } catch {
      setMergeCases([]);
      setOfficers([]);
    }
  }, [mineOnly]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadMergeCases();
  }, [loadMergeCases]);

  useEffect(() => {
    if (!toast.show) return undefined;
    const t = setTimeout(() => setToast((p) => ({ ...p, show: false })), 3500);
    return () => clearTimeout(t);
  }, [toast.show]);

  const loadPatientChart = async (p) => {
    setSelected(p);
    setTimeline([]);
    setLinkedFamily(null);
    try {
      const [pack, family] = await Promise.all([
        apiGet(`/api/hms/patients/${p.id}/timeline`),
        apiGet(`/api/hms/patients/${p.id}/linked-family`).catch(() => null),
      ]);
      setSelected(pack.patient || p);
      setTimeline(pack.events || []);
      setLinkedFamily(family);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const openPatient = async (p) => {
    if (isNameLikeSearch(q)) {
      setPendingPatient(p);
      setConfirmMrn('');
      setConfirmDob(p.date_of_birth || '');
      setConfirmPhone(p.phone || '');
      setConfirmOpen(true);
      return;
    }
    await loadPatientChart(p);
  };

  const confirmSecondId = async () => {
    if (!pendingPatient) return;
    const mrnOk =
      confirmMrn.trim() &&
      String(pendingPatient.mrn || '').toLowerCase() === confirmMrn.trim().toLowerCase();
    const dobOk =
      confirmDob &&
      String(pendingPatient.date_of_birth || '').slice(0, 10) === String(confirmDob).slice(0, 10);
    const phoneDigits = (s) => String(s || '').replace(/\D/g, '');
    const phoneOk =
      phoneDigits(confirmPhone).length >= 7 &&
      phoneDigits(confirmPhone) === phoneDigits(pendingPatient.phone);
    if (!mrnOk && !(dobOk && phoneOk)) {
      notify('Confirm MRN, or both DOB and phone, to match this patient', 'error');
      return;
    }
    setConfirmOpen(false);
    const p = pendingPatient;
    setPendingPatient(null);
    await loadPatientChart(p);
  };

  const checkDupes = async () => {
    try {
      const res = await apiPost('/api/hms/patients/check-duplicates', form);
      setDuplicates(res.duplicates || []);
      if ((res.duplicates || []).length) {
        notify(`Possible match: ${res.duplicates.length} near-duplicate(s)`, 'error');
      } else {
        notify('No duplicates found');
      }
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const savePatient = async (force = false, { printCard = false } = {}) => {
    if (!form.dob_estimated && !form.date_of_birth) {
      return notify('Date of birth is required (or use estimated age)', 'error');
    }
    if (form.dob_estimated && (form.estimated_age_years === '' || form.estimated_age_years == null)) {
      return notify('Enter estimated age in years', 'error');
    }
    setBusy(true);
    try {
      const payload = {
        ...form,
        force_duplicate: force || form.force_duplicate,
        estimated_age_years: form.dob_estimated ? Number(form.estimated_age_years) : undefined,
        date_of_birth: form.dob_estimated ? undefined : form.date_of_birth,
      };
      const created = await apiPost('/api/hms/patients/register', payload);
      notify(`Registered ${created.mrn || created.full_name}`);
      setShowRegister(false);
      setForm(EMPTY_FORM);
      setDuplicates([]);
      await load();
      await openPatient(created);
      if (printCard) {
        try {
          printPatientCard(created);
        } catch (e) {
          notify(e.message || 'Could not open print dialog', 'error');
        }
      }
    } catch (err) {
      if (err.status === 409 || err.data?.code === 'DUPLICATE_PATIENT') {
        setDuplicates(err.data?.duplicates || []);
        notify(err.message || 'Possible duplicate patient(s) found', 'error');
      } else {
        notify(err.message, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const openEditNames = () => {
    if (!selected) return;
    setEditForm({
      first_name: selected.first_name || '',
      middle_name: selected.middle_name || '',
      last_name: selected.last_name || '',
      known_as: selected.known_as || '',
    });
    setShowEdit(true);
  };

  const saveEditNames = async () => {
    if (!selected?.id || !canEdit) return;
    if (!editForm.first_name?.trim() && !editForm.last_name?.trim()) {
      return notify('First or last name is required', 'error');
    }
    setBusy(true);
    try {
      const updated = await apiPatch(`/api/hms/patients/${selected.id}`, {
        first_name: editForm.first_name.trim() || null,
        middle_name: editForm.middle_name.trim() || null,
        last_name: editForm.last_name.trim() || null,
        known_as: editForm.known_as.trim() || null,
      });
      setSelected(updated);
      setShowEdit(false);
      notify('Names updated');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const uploadPhoto = async (file) => {
    if (!selected?.id || !file || !canEdit) return;
    if (file.size > 2 * 1024 * 1024) {
      notify('Photo must be under 2 MB', 'error');
      return;
    }
    setBusy(true);
    try {
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      const path = `${selected.id}/${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('patient-photos').upload(path, file, {
        upsert: true,
        contentType: file.type || 'image/jpeg',
      });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from('patient-photos').getPublicUrl(path);
      const photo_url = pub?.publicUrl;
      const updated = await apiPatch(`/api/hms/patients/${selected.id}`, { photo_url });
      setSelected(updated);
      notify('Photo saved');
      await load();
    } catch (err) {
      notify(err.message || 'Photo upload failed — apply patient-photos bucket migration', 'error');
    } finally {
      setBusy(false);
    }
  };

  const deactivate = async () => {
    if (!selected || !canAdmin) return;
    if (!window.confirm(`Deactivate ${selected.full_name}? This never hard-deletes.`)) return;
    setBusy(true);
    try {
      await apiPost(`/api/hms/patients/${selected.id}/deactivate`, { reason: 'staff deactivate' });
      notify('Patient deactivated');
      setSelected(null);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const doMerge = async () => {
    setBusy(true);
    try {
      await apiPost('/api/hms/patients/merge', mergeForm);
      notify('Patients merged (audited)');
      setMergeOpen(false);
      await load();
      await loadMergeCases();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const assignDuplicateCluster = async () => {
    if (!duplicates.length) return notify('Run Check duplicates first', 'error');
    if (!assignForm.assigned_to || !assignForm.due_date) {
      return notify('Pick a records officer and due date', 'error');
    }
    setBusy(true);
    try {
      const survivor = assignForm.survivor_candidate_id || duplicates[0].id;
      const dupIds = duplicates.map((d) => d.id).filter((id) => id !== survivor);
      await apiPost('/api/hms/patients/merge-cases', {
        survivor_candidate_id: survivor,
        duplicate_candidate_ids: dupIds.length ? dupIds : [duplicates[0].id],
        assigned_to: assignForm.assigned_to,
        due_date: assignForm.due_date,
        match_summary: duplicates,
        notes: assignForm.notes || null,
      });
      notify('Duplicate cluster assigned');
      setAssignForm({ assigned_to: '', due_date: '', survivor_candidate_id: '', notes: '' });
      await loadMergeCases();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const exportRows = useMemo(
    () =>
      patients.map((p) => [
        p.mrn,
        p.full_name,
        p.sex,
        p.date_of_birth,
        p.phone,
        p.insurance_scheme,
      ]),
    [patients]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Patient registration & records"
        purpose="Register each patient once. Every portal reads and writes to this one record."
        actions={
          <>
            {canEdit ? (
              <Button type="button" onClick={() => setShowRegister(true)}>
                + Register new patient
              </Button>
            ) : null}
            {canExport ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => apiDownload('/api/hms/patients/export.xlsx', 'patients.xlsx').catch((e) => notify(e.message, 'error'))}
                >
                  Export Excel
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => apiDownload('/api/hms/patients/export.pdf', 'patients.pdf').catch((e) => notify(e.message, 'error'))}
                >
                  Export PDF
                </Button>
              </>
            ) : null}
            {canAdmin ? (
              <Button type="button" variant="secondary" onClick={() => setMergeOpen(true)}>
                Merge duplicates
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Total patients" value={kpis?.total_patients ?? '—'} />
        <KpiTile label="Registered today" value={kpis?.registered_today ?? '—'} />
        <KpiTile label="Possible duplicates" value={duplicates.length || '—'} subtitle="From last check" />
        <KpiTile label="Open merge cases" value={mergeCases.length} subtitle={mineOnly ? 'Assigned to me' : 'All open'} />
      </div>

      {(canEdit || canAdmin) && (
        <Card className="space-y-3" hover={false}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-text-primary">Duplicate merge assignments</h2>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />
              My due merges
            </label>
          </div>
          {duplicates.length ? (
            <div className="grid gap-2 sm:grid-cols-4">
              <Select
                label="Records officer"
                value={assignForm.assigned_to}
                onChange={(e) => setAssignForm((f) => ({ ...f, assigned_to: e.target.value }))}
                options={[
                  { value: '', label: 'Select…' },
                  ...officers.map((o) => ({
                    value: o.id,
                    label: `${o.full_name} (${o.role})`,
                  })),
                ]}
              />
              <Input
                label="Due date"
                type="date"
                value={assignForm.due_date}
                onChange={(e) => setAssignForm((f) => ({ ...f, due_date: e.target.value }))}
              />
              <Select
                label="Survivor candidate"
                value={assignForm.survivor_candidate_id}
                onChange={(e) => setAssignForm((f) => ({ ...f, survivor_candidate_id: e.target.value }))}
                options={[
                  { value: '', label: 'First match' },
                  ...duplicates.map((d) => ({
                    value: d.id,
                    label: `${d.full_name} · ${d.mrn || ''}`,
                  })),
                ]}
              />
              <div className="flex items-end">
                <Button type="button" disabled={busy} onClick={assignDuplicateCluster}>
                  Assign cluster
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-text-secondary">
              Run <strong>Check duplicates</strong> on registration (or open Merge) to assign a cluster.
            </p>
          )}
          {mergeCases.length ? (
            <Table>
              <TableHead>
                <TableRow>
                  <Th>Due</Th>
                  <Th>Assignee</Th>
                  <Th>Survivor</Th>
                  <Th>Duplicates</Th>
                  <Th>Status</Th>
                </TableRow>
              </TableHead>
              <TableBody>
                {mergeCases.map((c) => (
                  <TableRow key={c.id}>
                    <Td>{c.due_date || '—'}</Td>
                    <Td>{c.assignee?.full_name || c.assigned_to || '—'}</Td>
                    <Td className="font-mono text-xs">{String(c.survivor_candidate_id || '').slice(0, 8)}…</Td>
                    <Td>{(c.duplicate_candidate_ids || []).length}</Td>
                    <Td>
                      <StatusChip status={c.status === 'open' ? 'waiting' : 'done'} label={c.status} />
                    </Td>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-text-muted">No open merge assignments.</p>
          )}
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="space-y-3 lg:col-span-3">
          <div className="flex flex-wrap gap-2">
            <Input
              className="min-w-[12rem] flex-1"
              placeholder="Search MRN, phone, NHIS, or name (card scan N/A)"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Button type="button" variant="secondary" onClick={load}>
              Search
            </Button>
          </div>
          <Table>
            <TableHead>
              <TableRow>
                <Th>Patient ID</Th>
                <Th>Name</Th>
                <Th>DOB / Sex / Age</Th>
                <Th>Phone</Th>
                <Th>Mother</Th>
                <Th>Insurance</Th>
              </TableRow>
            </TableHead>
            <TableBody>
              {patients.map((p) => (
                <TableRow
                  key={p.id}
                  className={`cursor-pointer ${selected?.id === p.id ? 'bg-primary/5' : ''}`}
                  onClick={() => openPatient(p)}
                >
                  <Td className="font-mono text-xs">{p.mrn || '—'}</Td>
                  <Td>
                    <div>{p.full_name}</div>
                    {p.known_as ? (
                      <div className="text-xs text-text-muted">known as {p.known_as}</div>
                    ) : null}
                  </Td>
                  <Td>
                    <div className="text-xs">{formatDobAge(p) || p.date_of_birth || '—'}</div>
                    <div>{sexAge(p)}</div>
                  </Td>
                  <Td>{p.phone || '—'}</Td>
                  <Td className="text-xs">{p.mother_name || p.mother?.full_name || '—'}</Td>
                  <Td>
                    <div>{p.insurance_scheme || 'none'}</div>
                    {/* REQ-39: programs only present when API allows this role */}
                    {p.programs?.hiv || p.programs?.anc || p.programs?.fp ? (
                      <div className="mt-0.5 text-[10px] text-text-muted">
                        {[
                          p.programs.hiv && 'HIV',
                          p.programs.anc && 'ANC',
                          p.programs.fp && 'FP',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    ) : null}
                  </Td>
                </TableRow>
              ))}
              {!patients.length ? (
                <TableRow>
                  <Td colSpan={6} className="text-text-muted">
                    No patients found
                  </Td>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </Card>

        <Card className="space-y-3 lg:col-span-2">
          {selected ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold text-text-primary">
                    Record · {selected.full_name} · {selected.mrn}
                  </h2>
                  {formatKnownAs(selected) ? (
                    <p className="text-sm text-text-secondary">{formatKnownAs(selected)}</p>
                  ) : null}
                  <p className="text-sm text-text-secondary">
                    {formatDobAge(selected) || '—'} · Allergies: {selected.allergies || '—'} · Blood
                    group {selected.blood_group || 'Unknown'}
                  </p>
                  {Array.isArray(selected.name_history) && selected.name_history.length > 0 ? (
                    <details className="mt-1 text-xs text-text-muted">
                      <summary className="cursor-pointer">Name history</summary>
                      <ul className="mt-1 list-disc pl-4">
                        {[...selected.name_history].reverse().map((h, i) => (
                          <li key={`${h.changed_at || i}-${h.full_name}`}>
                            {h.full_name}
                            {h.changed_at ? ` · ${String(h.changed_at).slice(0, 10)}` : ''}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {canEdit ? (
                    <Button type="button" variant="secondary" onClick={openEditNames}>
                      Edit names
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      try {
                        printPatientCard(selected);
                      } catch (e) {
                        notify(e.message, 'error');
                      }
                    }}
                  >
                    Print card / QR
                  </Button>
                  {canAdmin ? (
                    <Button type="button" variant="secondary" disabled={busy} onClick={deactivate}>
                      Deactivate
                    </Button>
                  ) : null}
                </div>
              </div>
              {canEdit ? (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  {selected.photo_url ? (
                    <img
                      src={selected.photo_url}
                      alt=""
                      className="h-16 w-16 rounded-lg border border-border object-cover"
                    />
                  ) : (
                    <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-border text-xs text-text-muted">
                      No photo
                    </div>
                  )}
                  <label className="cursor-pointer text-primary underline">
                    Upload photo
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) uploadPhoto(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              ) : selected.photo_url ? (
                <img
                  src={selected.photo_url}
                  alt=""
                  className="h-16 w-16 rounded-lg border border-border object-cover"
                />
              ) : null}
              {/* TODO(Phase 6): patient-portal family accounts / parent login linking */}
              {linkedFamily &&
              ((linkedFamily.children || []).length > 0 || (linkedFamily.mothers || []).length > 0) ? (
                <div className="rounded-lg border border-border bg-surface-muted/40 p-3 text-sm">
                  <h3 className="mb-2 text-sm font-semibold text-text-primary">Linked family</h3>
                  {(linkedFamily.mothers || []).length > 0 ? (
                    <div className="mb-2">
                      <p className="text-xs font-medium text-text-secondary">Mother</p>
                      <ul className="mt-1 space-y-1">
                        {(linkedFamily.mothers || []).map((m) => (
                          <li key={m.patient_id || m.newborn_id}>
                            {m.patient?.full_name || '—'} · {m.patient?.mrn || 'no MRN'}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {(linkedFamily.children || []).length > 0 ? (
                    <div>
                      <p className="text-xs font-medium text-text-secondary">Children</p>
                      <ul className="mt-1 space-y-2">
                        {(linkedFamily.children || []).map((c) => (
                          <li
                            key={c.patient_id || c.newborn_id}
                            className="flex flex-wrap items-center justify-between gap-2"
                          >
                            <span>
                              {c.patient?.full_name || '—'} · {c.patient?.mrn || 'no MRN'}
                            </span>
                            {c.patient_id ? (
                              <Link
                                to={`/hms/immunization?patient=${encodeURIComponent(c.patient_id)}`}
                                className="text-primary underline"
                              >
                                Open immunization
                              </Link>
                            ) : (
                              <span className="text-xs text-text-muted">MRN only — no linked patient id</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <p className="text-xs text-text-muted">
                Timeline from every portal. HIV entries are hidden unless your role may see them.
                Lab results appear only after verification.
              </p>
              <ul className="max-h-[28rem] space-y-2 overflow-y-auto text-sm">
                {timeline.map((ev) => (
                  <li key={`${ev.type}-${ev.source_id}`} className="border-b border-border pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-text-muted">
                        {ev.occurred_at ? new Date(ev.occurred_at).toLocaleString() : '—'}
                      </span>
                      <StatusChip
                        status={
                          ev.status === 'urgent' || ev.status === 'missed'
                            ? 'urgent'
                            : ev.status === 'done' || ev.status === 'seen' || ev.status === 'completed' || ev.status === 'paid'
                              ? 'done'
                              : ev.status === 'in_progress' || ev.status === 'arrived'
                                ? 'in-progress'
                                : 'waiting'
                        }
                        label={(ev.module || ev.type || '').toUpperCase()}
                      />
                    </div>
                    <p className="mt-1 text-text-primary">{ev.summary}</p>
                  </li>
                ))}
                {!timeline.length ? <li className="text-text-muted">No encounters yet</li> : null}
              </ul>
            </>
          ) : (
            <p className="text-sm text-text-secondary">Select a patient to open the shared record timeline.</p>
          )}
        </Card>
      </div>

      <Modal open={showRegister} onClose={() => setShowRegister(false)} title="Register new patient">
        <div className="grid max-h-[70vh] gap-3 overflow-y-auto sm:grid-cols-2">
          {[
            ['first_name', 'First name *'],
            ['middle_name', 'Middle name'],
            ['last_name', 'Last name *'],
            ['known_as', 'Known as / other names'],
            ['phone', 'Phone'],
            ['national_id', 'National ID'],
            ['insurance_member_no', 'Member no.'],
            ['address_village', 'Address / village'],
            ['next_of_kin', 'Next of kin'],
            ['next_of_kin_phone', 'Next of kin phone'],
            ['blood_group', 'Blood group'],
            ['allergies', 'Allergies'],
            ['chronic_conditions', 'Chronic conditions'],
          ].map(([key, label, type]) => (
            <label key={key} className="block text-sm">
              <span className="mb-1 block text-text-secondary">{label}</span>
              <Input
                type={type || 'text'}
                value={form[key]}
                onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
              />
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={form.dob_estimated}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  dob_estimated: e.target.checked,
                  date_of_birth: e.target.checked ? '' : f.date_of_birth,
                }))
              }
            />
            Age unknown — use estimated age (years)
          </label>
          {form.dob_estimated ? (
            <label className="block text-sm">
              <span className="mb-1 block text-text-secondary">Estimated age (years) *</span>
              <Input
                type="number"
                min="0"
                value={form.estimated_age_years}
                onChange={(e) => setForm((f) => ({ ...f, estimated_age_years: e.target.value }))}
              />
            </label>
          ) : (
            <label className="block text-sm">
              <span className="mb-1 block text-text-secondary">Date of birth *</span>
              <Input
                type="date"
                value={form.date_of_birth}
                onChange={(e) => setForm((f) => ({ ...f, date_of_birth: e.target.value }))}
              />
            </label>
          )}
          <label className="block text-sm">
            <span className="mb-1 block text-text-secondary">Sex *</span>
            <Select value={form.sex} onChange={(e) => setForm((f) => ({ ...f, sex: e.target.value }))}>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
              <option value="unknown">Unknown</option>
            </Select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-text-secondary">Insurance scheme</span>
            <Select
              value={form.insurance_scheme}
              onChange={(e) => setForm((f) => ({ ...f, insurance_scheme: e.target.value }))}
            >
              <option value="none">None</option>
              <option value="nhis">NHIS</option>
              <option value="private">Private</option>
            </Select>
          </label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={form.sms_consent}
              onChange={(e) => setForm((f) => ({ ...f, sms_consent: e.target.checked }))}
            />
            Consent to SMS reminders
          </label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={form.data_consent}
              onChange={(e) => setForm((f) => ({ ...f, data_consent: e.target.checked }))}
            />
            Consent to store patient data *
          </label>
        </div>

        {duplicates.length ? (
          <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p className="font-semibold">Possible match found:</p>
            <ul className="mt-1 list-disc pl-5">
              {duplicates.map((d) => (
                <li key={d.id}>
                  {d.full_name}, {d.sex || '?'}, born {d.date_of_birth || '—'}, {d.mrn}. Reasons:{' '}
                  {(d.match_reasons || []).join(', ')}
                  <Button
                    type="button"
                    variant="secondary"
                    className="ml-2"
                    onClick={() => {
                      setShowRegister(false);
                      openPatient(d);
                    }}
                  >
                    Use existing record
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={checkDupes}>
            Check duplicates
          </Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => savePatient(true)}>
            Save anyway
          </Button>
          <Button type="button" disabled={busy} onClick={() => savePatient(false, { printCard: true })}>
            Save · print patient card
          </Button>
        </div>
      </Modal>

      <Modal open={mergeOpen} onClose={() => setMergeOpen(false)} title="Merge duplicate patients">
        <div className="space-y-3">
          <Input
            placeholder="Survivor patient UUID"
            value={mergeForm.survivor_id}
            onChange={(e) => setMergeForm((f) => ({ ...f, survivor_id: e.target.value }))}
          />
          <Input
            placeholder="Duplicate patient UUID"
            value={mergeForm.duplicate_id}
            onChange={(e) => setMergeForm((f) => ({ ...f, duplicate_id: e.target.value }))}
          />
          <Input
            placeholder="Reason"
            value={mergeForm.reason}
            onChange={(e) => setMergeForm((f) => ({ ...f, reason: e.target.value }))}
          />
          <Button type="button" disabled={busy} onClick={doMerge}>
            Merge (keeps history, audited)
          </Button>
        </div>
      </Modal>

      <Modal
        open={confirmOpen}
        onClose={() => {
          setConfirmOpen(false);
          setPendingPatient(null);
        }}
        title="Confirm second identifier"
      >
        <div className="space-y-3">
          <p className="text-sm text-text-secondary">
            Name search is ambiguous. Confirm MRN <strong>or</strong> DOB + phone before opening{' '}
            <strong>{pendingPatient?.full_name}</strong>.
          </p>
          <Input
            placeholder="MRN"
            value={confirmMrn}
            onChange={(e) => setConfirmMrn(e.target.value)}
          />
          <p className="text-xs text-text-muted">— or —</p>
          <Input
            type="date"
            label="Date of birth"
            value={confirmDob}
            onChange={(e) => setConfirmDob(e.target.value)}
          />
          <Input
            placeholder="Phone"
            value={confirmPhone}
            onChange={(e) => setConfirmPhone(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={confirmSecondId}>
              Open chart
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setConfirmOpen(false);
                setPendingPatient(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={showEdit} onClose={() => setShowEdit(false)} title="Edit names / known as">
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ['first_name', 'First name'],
            ['middle_name', 'Middle name'],
            ['last_name', 'Last name'],
            ['known_as', 'Known as / other names'],
          ].map(([key, label]) => (
            <label key={key} className="block text-sm">
              <span className="mb-1 block text-text-secondary">{label}</span>
              <Input
                value={editForm[key]}
                onChange={(e) => setEditForm((f) => ({ ...f, [key]: e.target.value }))}
              />
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs text-text-muted">
          Changing first/middle/last appends the previous full name to name history. MRN / CH number is
          unchanged.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setShowEdit(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={busy} onClick={saveEditNames}>
            Save names
          </Button>
        </div>
      </Modal>

      {/* exportRows kept for potential client-side export parity */}
      <span className="hidden">{exportRows.length}</span>
      <Toast visible={toast.show} message={toast.message} type={toast.type} />
    </div>
  );
}
