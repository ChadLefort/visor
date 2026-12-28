import Foundation
import VisorKit

struct Permission: Identifiable, Hashable {
  let id: String
  let name: String
  let list: String
  let purpose: String
  let pane: URL
  let addByHand: Bool

  var symbol: String { Self.symbols[id] ?? "lock.shield" }

  static let notifications = "notifications"
  static let microphone = "microphone"
  static let screenRecording = "screen-recording"

  private static let usedByApp: Set = [notifications, screenRecording]

  static func all(backendHere: Bool) -> [Permission] {
    let server = MacPermissionInfo.all.filter { backendHere || usedByApp.contains($0.id) }.compactMap {
      Permission(
        id: $0.id, name: $0.name, list: $0.list, purpose: $0.purpose, pane: URL(string: $0.pane),
        addByHand: $0.addByHand)
    }
    let app = Permission(
      id: microphone, name: "Microphone", list: "Microphone", purpose: "Lets you talk to Visor and dictate.",
      pane: VoiceSession.MicrophoneOff.settings)

    return server + [app].compactMap(\.self)
  }

  private init?(id: String, name: String, list: String, purpose: String, pane: URL?, addByHand: Bool = false) {
    guard let pane else { return nil }

    self.id = id
    self.name = name
    self.list = list
    self.purpose = purpose
    self.pane = pane
    self.addByHand = addByHand
  }

  private static let symbols = [
    notifications: "bell.badge", "app-management": "app.badge.checkmark", "local-network": "network",
    "full-disk": "externaldrive", "accessibility": "accessibility", screenRecording: "camera.viewfinder",
    microphone: "mic",
  ]
}

enum PermissionState: Equatable {
  case granted, off, notAsked, unknown
}
