final class StreamPulse: Sendable {
  private let heardAt = Shared(ContinuousClock.now)

  func beat() { heardAt.value = .now }

  func fallsSilent(for limit: Duration) async -> Bool {
    while !Task.isCancelled {
      guard (try? await Task.sleep(until: heardAt.value + limit, clock: .continuous)) != nil else { break }

      if heardAt.value + limit <= .now { return true }
    }

    return false
  }
}
