import Foundation
import VisorKit

struct Permission: Identifiable, Hashable {
  let id: String
  let name: String
  let purpose: String
  let pane: URL
  let addByHand: Bool

  var symbol: String { Self.symbols[id] ?? "lock.shield" }

  static let notifications = "notifications"
  static let microphone = "microphone"

  // oxlint-disable-next-line visor/comments -- the backend's checks run on the computer it runs on
  /// The server's permissions describe the computer it runs on, so they only show when that's this Mac.
  static func all(backendHere: Bool) -> [Permission] {
    let server = MacPermissionInfo.all.filter { backendHere || $0.id == notifications }.compactMap {
      Permission(id: $0.id, name: $0.name, purpose: $0.purpose, pane: URL(string: $0.pane), addByHand: $0.addByHand)
    }
    let app = Permission(
      id: microphone, name: "Microphone", purpose: "Talk to Visor and dictate messages.",
      pane: VoiceSession.MicrophoneOff.settings)

    return server + [app].compactMap(\.self)
  }

  private init?(id: String, name: String, purpose: String, pane: URL?, addByHand: Bool = false) {
    guard let pane else { return nil }

    self.id = id
    self.name = name
    self.purpose = purpose
    self.pane = pane
    self.addByHand = addByHand
  }

  private static let symbols = [
    notifications: "bell.badge", "app-management": "app.badge.checkmark", "local-network": "network",
    "full-disk": "externaldrive", "accessibility": "accessibility", microphone: "mic",
  ]
}

enum PermissionState: Equatable {
  case granted, off, notAsked, unknown
}
