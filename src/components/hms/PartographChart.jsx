/**
 * REQ-6 — Lightweight SVG partograph (cervix + FHR) with alert & action lines.
 * Chosen over Recharts to avoid a new dependency; pure SVG fits existing Vite stack.
 */
const W = 640;
const H = 280;
const PAD = { t: 24, r: 48, b: 36, l: 44 };

function scaleX(i, n, x0, x1) {
  if (n <= 1) return (x0 + x1) / 2;
  return x0 + (i / (n - 1)) * (x1 - x0);
}

function scaleY(v, min, max, y0, y1) {
  const t = (Number(v) - min) / (max - min || 1);
  return y1 - t * (y1 - y0);
}

function polyline(points) {
  return points.map((p) => `${p.x},${p.y}`).join(' ');
}

export default function PartographChart({
  entries = [],
  admittedAt = null,
  fhrLow = 110,
  fhrHigh = 160,
  className = '',
}) {
  const rows = (entries || []).filter((e) => e.cervix_cm != null || e.fhr != null);
  const x0 = PAD.l;
  const x1 = W - PAD.r;
  const y0 = PAD.t;
  const y1 = H - PAD.b;

  const cervixPts = [];
  const fhrPts = [];
  const actionPts = [];

  rows.forEach((e, i) => {
    const x = scaleX(i, Math.max(rows.length, 2), x0, x1);
    if (e.cervix_cm != null) {
      cervixPts.push({ x, y: scaleY(e.cervix_cm, 0, 10, y0, y1) });
    }
    if (e.fhr != null) {
      fhrPts.push({ x, y: scaleY(e.fhr, 60, 200, y0, y1) });
    }
    // Action line: 4 + hours since active labour proxy from admit
    if (admittedAt && e.recorded_at && e.cervix_cm != null && Number(e.cervix_cm) >= 4) {
      const hours = (new Date(e.recorded_at) - new Date(admittedAt)) / 3600000;
      const expected = 4 + Math.max(0, hours);
      actionPts.push({ x, y: scaleY(Math.min(10, expected), 0, 10, y0, y1) });
    }
  });

  const fhrLoY = scaleY(fhrLow, 60, 200, y0, y1);
  const fhrHiY = scaleY(fhrHigh, 60, 200, y0, y1);

  if (!rows.length) {
    return (
      <div className={`rounded-md border border-border bg-surface px-3 py-6 text-center text-sm text-text-muted ${className}`}>
        Partograph chart — add cervix / FHR entries to plot
      </div>
    );
  }

  return (
    <div className={`overflow-x-auto ${className}`}>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full max-w-3xl" role="img" aria-label="Partograph chart">
        <rect x="0" y="0" width={W} height={H} fill="transparent" />
        {/* grid */}
        {[0, 2, 4, 6, 8, 10].map((cm) => {
          const y = scaleY(cm, 0, 10, y0, y1);
          return (
            <g key={`g${cm}`}>
              <line x1={x0} y1={y} x2={x1} y2={y} stroke="#E5E7EB" strokeWidth="1" />
              <text x={x0 - 8} y={y + 3} textAnchor="end" fontSize="10" fill="#6B7280">
                {cm}
              </text>
            </g>
          );
        })}
        {/* FHR alert lines */}
        <line x1={x0} y1={fhrLoY} x2={x1} y2={fhrLoY} stroke="#A3162E" strokeDasharray="4 3" strokeWidth="1.5" />
        <line x1={x0} y1={fhrHiY} x2={x1} y2={fhrHiY} stroke="#A3162E" strokeDasharray="4 3" strokeWidth="1.5" />
        <text x={x1 + 4} y={fhrLoY + 3} fontSize="9" fill="#A3162E">
          FHR {fhrLow}
        </text>
        <text x={x1 + 4} y={fhrHiY + 3} fontSize="9" fill="#A3162E">
          FHR {fhrHigh}
        </text>
        {/* Action line */}
        {actionPts.length > 1 ? (
          <polyline
            fill="none"
            stroke="#B45309"
            strokeWidth="2"
            strokeDasharray="6 4"
            points={polyline(actionPts)}
          />
        ) : null}
        {/* Cervix */}
        {cervixPts.length > 1 ? (
          <polyline fill="none" stroke="#1D4ED8" strokeWidth="2.5" points={polyline(cervixPts)} />
        ) : null}
        {cervixPts.map((p, i) => (
          <circle key={`c${i}`} cx={p.x} cy={p.y} r="3.5" fill="#1D4ED8" />
        ))}
        {/* FHR */}
        {fhrPts.length > 1 ? (
          <polyline fill="none" stroke="#059669" strokeWidth="2" points={polyline(fhrPts)} />
        ) : null}
        {fhrPts.map((p, i) => (
          <circle key={`f${i}`} cx={p.x} cy={p.y} r="3" fill="#059669" />
        ))}
        <text x={x0} y={H - 10} fontSize="10" fill="#6B7280">
          Time → · Cervix (blue, cm 0–10) · FHR (green) · Action line (amber) · FHR alerts (red)
        </text>
      </svg>
    </div>
  );
}
