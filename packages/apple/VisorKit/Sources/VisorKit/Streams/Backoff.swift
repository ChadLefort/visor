struct Backoff: Sendable {
  static var first: Duration { .milliseconds(Contract.shared.eventStream.backoffFirstMs) }
  static var longest: Duration { .milliseconds(Contract.shared.eventStream.backoffMaxMs) }

  private var wait = Self.first

  mutating func next() -> Duration {
    defer { wait = min(wait * 2, Self.longest) }

    return wait
  }

  mutating func reset() { wait = Self.first }
}
