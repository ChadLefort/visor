import Foundation
import VisorKit

/// Sentinel asked to open, and how it listens: waiting for a tap, while its button is held, or until a
/// pause. Each ask is its own, so another while Sentinel is open listens again.
struct SentinelRequest: Equatable {
  var listening: SentinelModel.Opening
  let ask = UUID()
}

extension AppModel {
  /// Opens Sentinel waiting for a tap, unless it's open already.
  func openSentinel() {
    if sentinel == nil { sentinel = SentinelRequest(listening: .waiting) }
  }

  /// Opens Sentinel listening while its button beside the tabs is held, until `letGoOfSentinel()`.
  func holdSentinel() {
    if sentinel == nil { sentinel = SentinelRequest(listening: .whileHeld) } else { sentinel?.listening = .whileHeld }
  }

  func letGoOfSentinel() {
    if sentinel?.listening == .whileHeld { sentinel?.listening = .waiting }
  }

  /// Opens Sentinel listening until a pause, or listens again while it's open, as the Action button asks.
  /// It takes the mic from Ask Visor's island.
  func summonSentinel() {
    QuickAsk.shared.stop()
    sentinel = SentinelRequest(listening: .untilPause)
  }

  func closeSentinel() { sentinel = nil }

  /// The Visor voice talks to: the one shown, as Sentinel stays with it.
  var voiceClient: VisorClient? { client }
}
