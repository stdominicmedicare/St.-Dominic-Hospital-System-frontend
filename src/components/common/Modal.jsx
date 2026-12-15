/**
 * Design system: Modal. Uses theme tokens only.
 * Compact size, scrollable body. Touch-friendly; no hover-only interactions.
 * size: sm (default max-w-md) | md | lg — wider for dense clinical forms.
 */
const SIZE_CLASS = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-2xl',
};

export default function Modal({ open, onClose, title, children, size = 'sm' }) {
  if (!open) return null;
  const width = SIZE_CLASS[size] || SIZE_CLASS.sm;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
    >
      <div
        className="absolute inset-0 bg-text-primary/50"
        onClick={onClose}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
        aria-hidden="true"
      />
      <div
        className={`relative flex min-w-0 w-full ${width} max-h-[90vh] flex-col rounded-card bg-surface shadow-dropdown`}
      >
        {title && (
          <div className="shrink-0 border-b border-border px-4 py-2.5">
            <h2 id="modal-title" className="text-base font-semibold text-text-primary">
              {title}
            </h2>
          </div>
        )}
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-3">
          {children}
        </div>
      </div>
    </div>
  );
}
