import Foundation
import VisorKit

/// Sentinel asked to open, and how it listens: waiting for a tap, while its button is held, or until a
/// pause. Each ask is its own, so another while Sentinel is open listens again.
struct SentinelRequest: Equatable {
  var listening: SentinelModel.Opening
  let ask = UUID()
}

extension AppModel {
  func openSentinel() {
    if sentinel == nil { sentinel = SentinelRequest(listening: .waiting) }
  }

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

  var voiceClient: VisorClient? { client }
}
