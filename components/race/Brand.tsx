export function Brand({ small = false }: { small?: boolean }) {
  return (
    <div className="brand" aria-label="APEX Racing">
      <span className="brand__mark" aria-hidden="true" />
      <span className="brand__word" style={small ? { fontSize: '1.2rem' } : undefined}>
        APEX<em>//</em>RACING
      </span>
    </div>
  )
}
