/**
 * REQ-134 — Read-only ICU bed free/occupied summary widget.
 */
import { useCallback, useEffect, useState } from 'react';
import Card from '../common/Card';
import { apiGet } from '../../services/api';

export default function IcuBedSummary({ className = '' }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiGet('/api/hms/icu-bed-summary');
      setData(res);
      setError('');
    } catch (err) {
      setError(err.message || 'ICU bed summary unavailable');
      setData(null);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const free = data?.free_beds ?? '—';
  const occupied = data?.occupied_beds ?? '—';
  const total = data?.total_beds ?? '—';

  return (
    <Card hover={false} className={`space-y-2 ${className}`.trim()} title="ICU beds">
      {error ? (
        <p className="text-xs text-text-muted">{error}</p>
      ) : (
        <div className="flex flex-wrap gap-4 text-sm">
          <span>
            <strong className="text-[#11684A]">Free</strong> {free}
          </span>
          <span>
            <strong className="text-[#A3162E]">Occupied</strong> {occupied}
          </span>
          <span>
            <strong className="text-text-primary">Total</strong> {total}
          </span>
        </div>
      )}
      <p className="text-xs text-text-muted">Read-only · shared ICU bed status</p>
    </Card>
  );
}
