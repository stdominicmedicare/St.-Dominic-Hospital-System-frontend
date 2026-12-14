/**
 * REQ-84 — Confirm two identifiers (name + MRN or DOB) before risky actions.
 */
import { useEffect, useState } from 'react';
import { Button, Input, Modal } from '../common';

export default function DualIdConfirmModal({
  open,
  onClose,
  onConfirm,
  patient,
  actionLabel = 'Confirm identity',
  busy = false,
}) {
  const [name, setName] = useState('');
  const [mrn, setMrn] = useState('');
  const [dob, setDob] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setName('');
      setMrn('');
      setDob('');
      setError('');
    }
  }, [open, patient?.id]);

  const submit = () => {
    if (!String(name).trim()) {
      setError('Enter the patient full name');
      return;
    }
    if (!String(mrn).trim() && !String(dob).trim()) {
      setError('Enter MRN/PT number or date of birth as the second identifier');
      return;
    }
    setError('');
    onConfirm?.({
      name: name.trim(),
      mrn: mrn.trim() || null,
      date_of_birth: dob.trim() || null,
    });
  };

  return (
    <Modal open={open} onClose={onClose} title="Confirm patient identity">
      <div className="space-y-3 text-sm">
        <p className="text-text-secondary">
          Similar names are common. Confirm <strong>name</strong> plus{' '}
          <strong>MRN/PT</strong> or <strong>date of birth</strong> before {actionLabel.toLowerCase()}.
        </p>
        {patient ? (
          <p className="rounded border border-border bg-surface-muted px-2 py-1.5 text-xs text-text-secondary">
            Selected chart: <strong className="text-text-primary">{patient.full_name || '—'}</strong>
            {patient.mrn ? ` · MRN on file ends …${String(patient.mrn).slice(-4)}` : null}
          </p>
        ) : null}
        <label className="block">
          <span className="mb-1 block text-text-secondary">Full name</span>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="As on the patient card"
            autoFocus
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-text-secondary">MRN / PT number</span>
          <Input value={mrn} onChange={(e) => setMrn(e.target.value)} placeholder="e.g. PT-…" />
        </label>
        <label className="block">
          <span className="mb-1 block text-text-secondary">Date of birth</span>
          <Input type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
        </label>
        {error ? <p className="text-xs text-[#A3162E]">{error}</p> : null}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={submit} disabled={busy}>
            {actionLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
