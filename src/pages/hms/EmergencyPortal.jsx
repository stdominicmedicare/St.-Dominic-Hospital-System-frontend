/** REQ-184 — Emergency department triage & resuscitation. */
import { useEffect, useState } from 'react';
import { Card, Button, Input, Select, Badge } from '../../components/common';
import PageHeader from '../../components/common/PageHeader';
import { apiGet, apiPost } from '../../services/api';

export default function EmergencyPortal() {
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState({
    triage_category: 'urgent',
    unknown_patient_label: '',
    resuscitation_notes: '',
  });

  const load = async () => {
    try {
      setRows(await apiGet('/api/hms/emergency/encounters?status=active'));
    } catch {
      setRows([]);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    await apiPost('/api/hms/emergency/encounters', {
      unknown_patient_label: form.unknown_patient_label || null,
      triage_category: form.triage_category,
      resuscitation_notes: form.resuscitation_notes || null,
    });
    setForm({ triage_category: 'urgent', unknown_patient_label: '', resuscitation_notes: '' });
    await load();
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Emergency" purpose="Triage ambulance arrivals; ICU nurse hands non-ICU patients here." screen="184" />
      <Card title="Quick registration / triage">
        <form className="grid gap-3 md:grid-cols-2" onSubmit={submit}>
          <Select
            label="Triage category"
            value={form.triage_category}
            onChange={(e) => setForm((f) => ({ ...f, triage_category: e.target.value }))}
            options={[
              { value: 'immediate', label: 'Immediate' },
              { value: 'very_urgent', label: 'Very urgent' },
              { value: 'urgent', label: 'Urgent' },
              { value: 'standard', label: 'Standard' },
              { value: 'non_urgent', label: 'Non-urgent' },
            ]}
          />
          <Input
            label="Unknown patient label"
            value={form.unknown_patient_label}
            onChange={(e) => setForm((f) => ({ ...f, unknown_patient_label: e.target.value }))}
            placeholder="e.g. Male ~30, red shirt"
          />
          <Input
            className="md:col-span-2"
            label="Resuscitation notes"
            value={form.resuscitation_notes}
            onChange={(e) => setForm((f) => ({ ...f, resuscitation_notes: e.target.value }))}
          />
          <Button type="submit" variant="primary">
            Register emergency encounter
          </Button>
        </form>
      </Card>
      <Card title="Active emergency board">
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 rounded border border-border p-2 text-sm">
              <Badge tone="warning">{r.triage_category}</Badge>
              <span>{r.unknown_patient_label || r.patient_id || 'Patient'}</span>
              <span className="text-text-secondary">{r.resuscitation_notes}</span>
            </li>
          ))}
          {!rows.length ? <li className="text-sm text-text-secondary">No active encounters.</li> : null}
        </ul>
      </Card>
    </div>
  );
}