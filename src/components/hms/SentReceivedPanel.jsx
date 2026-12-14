/**
 * REQ-181 — Sent & received handoff panel (reuse on HMS portals).
 */
import { useCallback, useEffect, useState } from 'react';
import { Card, Button, Badge, Input, Select } from '../common';
import { apiGet, apiPost, apiPatch } from '../../services/api';

export default function SentReceivedPanel({ portalKey, canEdit = false }) {
  const [received, setReceived] = useState([]);
  const [sent, setSent] = useState([]);
  const [form, setForm] = useState({
    receiver_portal: 'lab',
    subject: '',
    body: '',
    urgency: 'routine',
  });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, s] = await Promise.all([
        apiGet(`/api/hms/handoffs?portal=${encodeURIComponent(portalKey)}&direction=received`),
        apiGet(`/api/hms/handoffs?portal=${encodeURIComponent(portalKey)}&direction=sent`),
      ]);
      setReceived(Array.isArray(r) ? r : []);
      setSent(Array.isArray(s) ? s : []);
    } catch {
      setReceived([]);
      setSent([]);
    } finally {
      setLoading(false);
    }
  }, [portalKey]);

  useEffect(() => {
    load();
  }, [load]);

  const patchStatus = async (id, status, extra = {}) => {
    await apiPatch(`/api/hms/handoffs/${id}`, { status, ...extra });
    await load();
  };

  const sendHandoff = async (e) => {
    e.preventDefault();
    if (!form.subject.trim()) return;
    await apiPost('/api/hms/handoffs', {
      sender_portal: portalKey,
      receiver_portal: form.receiver_portal,
      subject: form.subject.trim(),
      body: form.body || null,
      urgency: form.urgency,
    });
    setForm({ receiver_portal: 'lab', subject: '', body: '', urgency: 'routine' });
    await load();
  };

  return (
    <Card title="Sent & received" className="mt-4">
      {loading ? <p className="text-sm text-text-secondary">Loading…</p> : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold uppercase text-text-muted">Received</h3>
          <ul className="space-y-2">
            {received.map((h) => (
              <li key={h.id} className="rounded border border-border p-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{h.subject}</span>
                  <Badge tone={h.urgency === 'urgent' ? 'warning' : 'neutral'}>{h.status}</Badge>
                  {h.overdue ? <Badge tone="error">Overdue</Badge> : null}
                </div>
                <p className="text-text-secondary">{h.body}</p>
                {canEdit && h.status === 'sent' ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => patchStatus(h.id, 'received')}>
                      Mark received
                    </Button>
                    <Button size="sm" variant="primary" onClick={() => patchStatus(h.id, 'accepted')}>
                      Accept
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => patchStatus(h.id, 'returned', { return_reason: 'Incomplete' })}>
                      Return
                    </Button>
                  </div>
                ) : null}
                {canEdit && ['received', 'accepted'].includes(h.status) ? (
                  <Button size="sm" className="mt-2" variant="primary" onClick={() => patchStatus(h.id, 'done')}>
                    Mark done
                  </Button>
                ) : null}
              </li>
            ))}
            {!received.length && !loading ? <li className="text-sm text-text-secondary">No received items.</li> : null}
          </ul>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold uppercase text-text-muted">Sent</h3>
          <ul className="space-y-2 mb-4">
            {sent.map((h) => (
              <li key={h.id} className="rounded border border-border p-2 text-sm">
                <span className="font-medium">{h.subject}</span>
                <Badge className="ml-2" tone="neutral">{h.status}</Badge>
                {canEdit && h.status === 'sent' ? (
                  <Button size="sm" className="ml-2" variant="outline" onClick={() => patchStatus(h.id, 'cancelled')}>
                    Cancel
                  </Button>
                ) : null}
              </li>
            ))}
            {!sent.length && !loading ? <li className="text-sm text-text-secondary">No sent items.</li> : null}
          </ul>
          {canEdit ? (
            <form className="space-y-2 border-t border-border pt-3" onSubmit={sendHandoff}>
              <Select
                label="To portal"
                value={form.receiver_portal}
                onChange={(e) => setForm((f) => ({ ...f, receiver_portal: e.target.value }))}
                options={[
                  { value: 'lab', label: 'Lab' },
                  { value: 'pharmacy', label: 'Pharmacy' },
                  { value: 'billing', label: 'Billing' },
                  { value: 'opd', label: 'OPD' },
                ]}
              />
              <Input label="Subject" value={form.subject} onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))} />
              <Input label="Message" value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} />
              <Button type="submit" variant="primary" size="sm">
                Send handoff
              </Button>
            </form>
          ) : null}
        </div>
      </div>
    </Card>
  );
}