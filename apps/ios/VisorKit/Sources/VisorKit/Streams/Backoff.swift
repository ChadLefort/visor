/// How long a dropped connection waits before it tries again, as the web app's streams do: a second,
/// then twice as long each time up to half a minute, starting over once one works.
struct Backoff: Sendable {
  static let first: Duration = .seconds(1)
  static let longest: Duration = .seconds(30)

  private var wait = first

  /// The wait before the next try, after which the one after is longer.
  mutating func next() -> Duration {
    defer { wait = min(wait * 2, Self.longest) }

    return wait
  }

  mutating func reset() { wait = Self.first }
}
