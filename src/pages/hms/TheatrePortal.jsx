/** REQ-186 — Theatre list + WHO checklist. */
import { useEffect, useState } from 'react';
import { Card, Button, Input, Badge } from '../../components/common';
import PageHeader from '../../components/common/PageHeader';
import { apiGet, apiPost, apiPatch } from '../../services/api';

export default function TheatrePortal() {
  const [cases, setCases] = useState([]);
  const [form, setForm] = useState({ patient_id: '', procedure_name: '' });

  const load = async () => {
    try {
      setCases(await apiGet('/api/hms/theatre/cases'));
    } catch {
      setCases([]);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const addCase = async (e) => {
    e.preventDefault();
    if (!form.patient_id || !form.procedure_name) return;
    await apiPost('/api/hms/theatre/cases', form);
    setForm({ patient_id: '', procedure_name: '' });
    await load();
  };

  const advance = async (id, status) => {
    await apiPatch(`/api/hms/theatre/cases/${id}`, { status });
    await load();
  };

  const steps = ['listed', 'sign_in', 'time_out', 'sign_out', 'recovery', 'done'];

  return (
    <div className="space-y-4">
      <PageHeader title="Theatre" purpose="Daily list, WHO safety checklist, anaesthesia and recovery notes." screen="186" />
      <Card title="Add to theatre list">
        <form className="flex flex-wrap gap-2" onSubmit={addCase}>
          <Input label="Patient ID" value={form.patient_id} onChange={(e) => setForm((f) => ({ ...f, patient_id: e.target.value }))} />
          <Input label="Procedure" value={form.procedure_name} onChange={(e) => setForm((f) => ({ ...f, procedure_name: e.target.value }))} />
          <Button type="submit" variant="primary" className="self-end">
            List case
          </Button>
        </form>
      </Card>
      <Card title="Today&apos;s list">
        <ul className="space-y-3">
          {cases.map((c) => (
            <li key={c.id} className="rounded border border-border p-3 text-sm">
              <div className="font-medium">{c.procedure_name}</div>
              <Badge tone="neutral">{c.status}</Badge>
              <div className="mt-2 flex flex-wrap gap-2">
                {steps.map((s) =>
                  c.status !== s && steps.indexOf(s) === steps.indexOf(c.status) + 1 ? (
                    <Button key={s} size="sm" variant="outline" onClick={() => advance(c.id, s)}>
                      {s.replace('_', ' ')}
                    </Button>
                  ) : null
                )}
              </div>
            </li>
          ))}
          {!cases.length ? <li className="text-text-secondary">No cases listed.</li> : null}
        </ul>
      </Card>
    </div>
  );
}