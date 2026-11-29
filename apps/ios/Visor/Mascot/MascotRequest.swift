import Foundation
import VisorKit

/// Each ask carries a fresh UUID so another while the mascot is open listens again.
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

  /// Takes the mic from Ask Visor's island, and closes the palette, whose sheet would cover the mascot.
  func summonMascot() {
    QuickAsk.shared.stop()
    paletteOpen = false
    mascot = MascotRequest(listening: .untilPause)
  }

  func closeMascot() { mascot = nil }

  var voiceClient: VisorClient? { client }
}
