struct Backoff: Sendable {
  static let first: Duration = .seconds(1)
  static let longest: Duration = .seconds(30)

  private var wait = first

  mutating func next() -> Duration {
    defer { wait = min(wait * 2, Self.longest) }

    return wait
  }

  mutating func reset() { wait = Self.first }
}
