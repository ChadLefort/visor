import QuartzCore

// oxlint-disable-next-line visor/comments -- a nested CATransaction's completion block runs once the outermost transaction has committed and has no animations left
/// Runs `step` once the Core Animation transaction now open has committed, which is when what it drew goes to the
/// render server.
@MainActor func afterCommit(_ step: @escaping () -> Void) {
  CATransaction.begin()
  CATransaction.setCompletionBlock { MainActor.assumeIsolated { step() } }
  CATransaction.commit()
}
