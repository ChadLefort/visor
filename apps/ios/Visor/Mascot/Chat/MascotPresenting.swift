import Foundation

extension AppModel {
  func openMascot() {
    QuickAsk.shared.stop()
    if mascot == nil { mascot = MascotRequest(listening: .waiting) }
  }

  func holdMascot() {
    if mascot == nil { mascot = MascotRequest(listening: .whileHeld) } else { mascot?.listening = .whileHeld }
  }

  func letGoOfMascot() {
    if mascot?.listening == .whileHeld { mascot?.listening = .waiting }
  }

  func summonMascot() {
    QuickAsk.shared.stop()
    paletteOpen = false
    mascot = MascotRequest(listening: .untilPause)
  }

  func closeMascot() { mascot = nil }
}
