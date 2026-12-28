export function Brand({ className = '', compact = false }: { className?: string; compact?: boolean }) {
  return (
    <div className={`brand${compact ? ' brand--compact' : ''}${className ? ` ${className}` : ''}`} aria-label="APEX Racing">
      <span className="brand__mark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="brand__word">
        APEX<em>//</em>RACING
      </span>
    </div>
  )
}
