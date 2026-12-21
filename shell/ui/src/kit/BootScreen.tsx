export default function BootScreen({ error, retryLabel = 'Reconnect' }: { error?: string; retryLabel?: string }) {
  return (
    <div className="boot-shell" role="status" aria-label="Wandesk">
      <span className="boot-orb" />
      {error && (
        <>
          <p>{error}</p>
          <button type="button" className="boot-btn" onClick={() => location.reload()}>
            {retryLabel}
          </button>
        </>
      )}
    </div>
  )
}
