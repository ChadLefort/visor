import Foundation

public struct PopoverClickGate: Sendable {
  public enum EventKind: Sendable {
    case leftMouseDown
    case leftMouseUp
    case other
  }

  private var closing: (number: Int, time: TimeInterval)?

  public init() {}

  public mutating func shouldCancelReopen(
    shown: Bool,
    event: EventKind,
    eventNumber: Int,
    timestamp: TimeInterval,
    doubleClickInterval: TimeInterval
  ) -> Bool {
    guard event == .leftMouseDown || event == .leftMouseUp else {
      closing = nil
      return false
    }

    if !shown {
      closing = event == .leftMouseDown ? (eventNumber, timestamp) : nil
      return false
    }

    let sameClick =
      closing.map {
        event == .leftMouseUp
          && ($0.number != 0
            ? $0.number == eventNumber
            : eventNumber == 0 && timestamp - $0.time < doubleClickInterval)
      } ?? false

    closing = nil
    return sameClick
  }
}
