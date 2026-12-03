import SwiftUI
import Testing
import VisorKit

@testable import Visor

extension Snapshots {
  @Test func selectModeWithTwoPicked() async throws {
    let app = try await FixtureVisor.app()
    let chats = Array((app.dashboard?.conversations ?? []).filter { !$0.isArchived }.prefix(5))

    try #require(chats.count >= 3, "The fixture has too few chats.")

    app.selecting = .chats

    try assertLook(
      NavigationStack {
        SelectionHost(chats: chats, picked: Set(chats.prefix(2).map(\.key))).toolbarTitleDisplayMode(.inline)
      }
      .environment(app),
      named: "chats")
  }
}

private struct SelectionHost: View {
  let chats: [Ticket]
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State var picked: Set<String>

  var body: some View {
    List(chats, selection: $picked) { item in
      ConversationRow(item: item).listRowBackground(Palette.panel)
    }
    .listScreen()
    .pageTitle("Chats")
    .conversationSelection(.chats, shown: chats, picked: $picked)
  }
}
