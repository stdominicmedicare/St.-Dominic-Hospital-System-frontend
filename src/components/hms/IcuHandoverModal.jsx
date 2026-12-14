/**
 * REQ-135 — Minimal structured ICU handover checklist before admit/transfer/discharge.
 */
import { useEffect, useState } from 'react';
import { Button, Modal } from '../common';
import { apiPost } from '../../services/api';

const ITEMS = [
  { key: 'identity_confirmed', label: 'Identity confirmed' },
  { key: 'allergies_reviewed', label: 'Allergies reviewed' },
  { key: 'lines_meds_handed_over', label: 'Lines / meds handed over' },
  { key: 'receiving_nurse_informed', label: 'Receiving nurse informed' },
];

const EMPTY = Object.fromEntries(ITEMS.map((i) => [i.key, false]));

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {string} props.title
 * @param {'admit'|'transfer'|'discharge'|'step_down'} props.eventType
 * @param {string} [props.admissionRecordId]
 * @param {string} [props.patientId]
 * @param {(handover: object) => void|Promise<void>} props.onConfirm
 * @param {boolean} [props.busy]
 */
export default function IcuHandoverModal({
  open,
  onClose,
  title = 'Handover checklist',
  eventType,
  admissionRecordId,
  patientId,
  onConfirm,
  busy = false,
}) {
  const [checks, setChecks] = useState(EMPTY);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setChecks(EMPTY);
      setNotes('');
    }
  }, [open]);

  const allChecked = ITEMS.every((i) => checks[i.key]);

  const handleConfirm = async () => {
    if (!allChecked || submitting) return;
    setSubmitting(true);
    const handover = {
      event_type: eventType,
      checklist: { ...checks },
      notes: notes.trim() || null,
      confirmed_at: new Date().toISOString(),
      admission_record_id: admissionRecordId || null,
      patient_id: patientId || null,
    };
    try {
      // Persist when endpoint exists; ignore if not yet wired.
      try {
        await apiPost('/api/icu/handover', handover);
      } catch {
        /* endpoint may not exist yet — body still sent with action API */
      }
      await onConfirm(handover);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="space-y-3">
        <p className="text-sm text-text-secondary">
          Confirm handover before {eventType || 'proceeding'}. All items required.
        </p>
        <ul className="space-y-2">
          {ITEMS.map((item) => (
            <li key={item.key}>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(checks[item.key])}
                  onChange={(e) => setChecks((c) => ({ ...c, [item.key]: e.target.checked }))}
                />
                {item.label}
              </label>
            </li>
          ))}
        </ul>
        <label className="block text-sm">
          <span className="mb-1 block text-text-secondary">Notes (optional)</span>
          <input
            className="w-full rounded-button border border-border bg-surface px-3 py-2 text-sm"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Handover notes"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="primary"
            disabled={!allChecked || busy || submitting}
            onClick={handleConfirm}
          >
            Confirm handover
          </Button>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  );
}
