import SwiftUI
import Testing
import VisorKit

@testable import Visor

extension Snapshots {
  @Test func linkedBackends() throws {
    let members = [
      LinkMember(url: "https://chell.aperture.example", name: "Chell’s MacBook", color: "#4ec9b0", icon: "laptop"),
      LinkMember(url: "https://glados.aperture.example", name: "GLaDOS", color: "#ff8800"),
      LinkMember(url: "https://wheatley.aperture.example", name: "Wheatley"),
      LinkMember(url: "https://atlas.aperture.example", name: "Atlas"),
    ]
    let words = BackendRestart.words
    let notes = [
      members[0].url: words.connected,
      members[1].url: words.restarting,
      members[2].url: words.notReachable,
      members[3].url: words.failedPrefix + "Shutdown blocked.",
    ]

    try assertLook(
      NavigationStack {
        List {
          LinkedInstancesSection(
            group: members, rows: members, shown: members[0].url, notes: notes, restartable: [members[0].url],
            pending: false, anyAvailable: true, open: { _ in }, restart: { _ in })
        }
        .listScreen()
        .pageTitle("Settings")
      },
      named: "linked-backends")
  }
}
