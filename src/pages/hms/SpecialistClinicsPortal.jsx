/** REQ-176 — Specialist clinics sessions and consultations. */
import { useEffect, useState } from 'react';
import { Card, Button, Input, Select } from '../../components/common';
import PageHeader from '../../components/common/PageHeader';
import { apiGet, apiPost } from '../../services/api';

export default function SpecialistClinicsPortal() {
  const [clinics, setClinics] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [consult, setConsult] = useState({
    session_id: '',
    patient_id: '',
    chief_complaint: '',
    assessment: '',
    plan: '',
  });

  useEffect(() => {
    (async () => {
      try {
        setClinics(await apiGet('/api/hms/specialist/clinics'));
        setSessions(await apiGet('/api/hms/specialist/sessions'));
      } catch {
        setClinics([]);
        setSessions([]);
      }
    })();
  }, []);

  const saveConsult = async (e) => {
    e.preventDefault();
    if (!consult.session_id || !consult.patient_id) return;
    await apiPost('/api/hms/specialist/consultations', consult);
    setConsult({ session_id: '', patient_id: '', chief_complaint: '', assessment: '', plan: '' });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Specialist clinics"
        purpose="Daily specialty sessions, referrals in, consultation form with orders and follow-up."
        screen="176"
      />
      <Card title="Specialties">
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {clinics.map((c) => (
            <li key={c.id} className="rounded border border-border p-2 text-sm">
              <span className="font-medium">{c.name}</span>
              <span className="text-text-secondary"> — {c.specialty}</span>
            </li>
          ))}
          {!clinics.length ? <li className="text-text-secondary">No clinics (apply migration).</li> : null}
        </ul>
      </Card>
      <Card title="Sessions today">
        <ul className="space-y-1 text-sm">
          {sessions.map((s) => (
            <li key={s.id}>
              {s.session_date} {s.start_time}–{s.end_time} · {s.clinic?.name || s.clinic_id}
            </li>
          ))}
          {!sessions.length ? <li className="text-text-secondary">No sessions scheduled.</li> : null}
        </ul>
      </Card>
      <Card title="Consultation form">
        <form className="grid gap-3 md:grid-cols-2" onSubmit={saveConsult}>
          <Select
            label="Session"
            value={consult.session_id}
            onChange={(e) => setConsult((f) => ({ ...f, session_id: e.target.value }))}
            options={[
              { value: '', label: 'Select session' },
              ...sessions.map((s) => ({ value: s.id, label: `${s.clinic?.name || ''} ${s.session_date}` })),
            ]}
          />
          <Input label="Patient ID" value={consult.patient_id} onChange={(e) => setConsult((f) => ({ ...f, patient_id: e.target.value }))} />
          <Input className="md:col-span-2" label="Chief complaint" value={consult.chief_complaint} onChange={(e) => setConsult((f) => ({ ...f, chief_complaint: e.target.value }))} />
          <Input label="Assessment" value={consult.assessment} onChange={(e) => setConsult((f) => ({ ...f, assessment: e.target.value }))} />
          <Input label="Plan / follow-up" value={consult.plan} onChange={(e) => setConsult((f) => ({ ...f, plan: e.target.value }))} />
          <Button type="submit" variant="primary">
            Save consultation
          </Button>
        </form>
      </Card>
    </div>
  );
}