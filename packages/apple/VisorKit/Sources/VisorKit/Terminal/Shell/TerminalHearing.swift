/// Whether a terminal's open stream still speaks. A Visor too old to ping its terminals never counts as quiet.
public struct TerminalHearing {
  private var heard: ContinuousClock.Instant?

  public init() {}

  public mutating func hear(_ output: TerminalOutput, at now: ContinuousClock.Instant = .now) {
    if output == .ping || heard != nil { heard = now }
  }

  public mutating func startOver() { heard = nil }

  public func quiet(at now: ContinuousClock.Instant = .now) -> Bool {
    heard.map { now - $0 > .milliseconds(Contract.shared.eventStream.pingMs * 2) } ?? false
  }
}
