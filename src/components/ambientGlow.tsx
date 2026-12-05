/**
 * Decorative colour fields that drift slowly behind the whole app, echoing the
 * now-playing glow in Spotify. Purely visual: hidden from assistive tech, never
 * intercepts a click, and frozen for anyone who asked for reduced motion.
 */
export function AmbientGlow() {
  return (
    <div className="ambient-glow" aria-hidden="true">
      <span className="ambient-blob ambient-blob-a" />
      <span className="ambient-blob ambient-blob-b" />
      <span className="ambient-blob ambient-blob-c" />
    </div>
  );
}
