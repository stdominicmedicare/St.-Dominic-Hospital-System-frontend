/**
 * REQ-5 — Patient safety banner (allergies / weight / pregnancy / key labs).
 */
import StatusChip from '../common/StatusChip';

function hasContent(v) {
  if (v == null) return false;
  if (Array.isArray(v)) return v.length > 0;
  const s = String(v).trim();
  return s !== '' && s.toLowerCase() !== 'none' && s !== '—';
}

function formatLabs(keyLabs) {
  if (!keyLabs) return null;
  if (typeof keyLabs === 'string') return keyLabs.trim() || null;
  if (Array.isArray(keyLabs)) {
    const parts = keyLabs
      .map((lab) => {
        if (lab == null) return null;
        if (typeof lab === 'string') return lab;
        const name = lab.name || lab.test || lab.code || '';
        const value = lab.value != null ? String(lab.value) : '';
        const unit = lab.unit ? ` ${lab.unit}` : '';
        const final =
          lab.locked === true ||
          ['verified', 'sent', 'completed'].includes(String(lab.status || lab.verification_status || ''));
        const badge =
          value && !final
            ? ' [Unverified]'
            : final
              ? ' [Verified]'
              : '';
        const line = [name, value ? `${value}${unit}${badge}` : ''].filter(Boolean).join(': ');
        return line || null;
      })
      .filter(Boolean);
    return parts.length ? parts.join(' · ') : null;
  }
  if (typeof keyLabs === 'object') {
    return Object.entries(keyLabs)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' · ');
  }
  return null;
}

export default function PatientSafetyBanner({
  allergies,
  weightKg,
  pregnancyStatus,
  keyLabs,
  className = '',
}) {
  const labsSummary = formatLabs(keyLabs);
  const showAllergies = hasContent(allergies);
  const showWeight = weightKg != null && String(weightKg).trim() !== '';
  const showPregnancy = hasContent(pregnancyStatus);
  const showLabs = hasContent(labsSummary);

  if (!showAllergies && !showWeight && !showPregnancy && !showLabs) return null;

  return (
    <div
      className={`rounded-lg border border-[#A3162E]/40 bg-[#FDE7EA] px-3 py-2.5 text-sm text-[#A3162E] ${className}`.trim()}
      role="status"
      aria-label="Patient safety alerts"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold uppercase tracking-wide">Safety</span>
        {showAllergies ? (
          <StatusChip status="urgent" label={`Allergies: ${allergies}`} className="!font-bold" />
        ) : null}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#7A1224]">
        {showWeight ? (
          <span>
            <strong>Weight:</strong> {weightKg} kg
          </span>
        ) : null}
        {showPregnancy ? (
          <span>
            <strong>Pregnancy:</strong> {pregnancyStatus}
          </span>
        ) : null}
        {showLabs ? (
          <span>
            <strong>Key labs:</strong> {labsSummary}
          </span>
        ) : null}
      </div>
    </div>
  );
}
