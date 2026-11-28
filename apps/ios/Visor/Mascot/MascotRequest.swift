import Foundation
import VisorKit

/// The mascot asked to open, and how it listens: waiting for a tap, while its button is held, or until a
/// pause. Each ask is its own, so another while the mascot is open listens again.
struct MascotRequest: Equatable {
  var listening: MascotModel.Opening
  let ask = UUID()
}

extension AppModel {
  func openMascot() {
    if mascot == nil { mascot = MascotRequest(listening: .waiting) }
  }

  func holdMascot() {
    if mascot == nil { mascot = MascotRequest(listening: .whileHeld) } else { mascot?.listening = .whileHeld }
  }

  func letGoOfMascot() {
    if mascot?.listening == .whileHeld { mascot?.listening = .waiting }
  }

  /// Opens the mascot listening until a pause, or listens again while it's open, as the Action button asks.
  /// It takes the mic from Ask Visor's island, and closes the palette, whose sheet would cover the mascot.
  func summonMascot() {
    QuickAsk.shared.stop()
    paletteOpen = false
    mascot = MascotRequest(listening: .untilPause)
  }

  func closeMascot() { mascot = nil }

  var voiceClient: VisorClient? { client }
}
