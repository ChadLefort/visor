public struct PaneTurn: Equatable, Sendable {
  public enum Step: Equatable, Sendable { case waits, shows, ends }

  public static let patience = 0.25

  public private(set) var shown: Bool
  private var pages = 0
  private var started: Double?

  public init(shown: Bool = false) { self.shown = shown }

  public mutating func expectPage() { pages += 1 }

  public mutating func pageDrew() { pages -= 1 }

  public mutating func step(at time: Double) -> Step {
    if shown { return .ends }

    guard let started else {
      started = time

      return .waits
    }

    guard pages == 0 || time - started >= Self.patience else { return .waits }

    shown = true

    return .shows
  }
}
