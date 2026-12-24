/// When a stream last said something, so that one gone silent can be dropped.
final class StreamPulse: Sendable {
  private let heardAt = Shared(ContinuousClock.now)

  func beat() { heardAt.value = .now }

  /// Returns once nothing was heard for that long, or false when cancelled first.
  func fallsSilent(for limit: Duration) async -> Bool {
    while !Task.isCancelled {
      guard (try? await Task.sleep(until: heardAt.value + limit, clock: .continuous)) != nil else { break }

      if heardAt.value + limit <= .now { return true }
    }

    return false
  }
}
