import SwiftUI
import Testing
import VisorKit

@testable import Visor

extension Snapshots {
  /// The fixture conversation, its stream read from the fixture Visor until the snapshot lands.
  fileprivate func conversation() async throws -> (AppModel, ConversationModel) {
    let app = try await FixtureVisor.app()
    let model = ConversationModel(key: "fixture")

    await model.start(app)
    await until { model.snapshot != nil }

    return (app, model)
  }

  @Test func transcriptWithAToolCall() async throws {
    let (app, model) = try await conversation()
    defer { model.stop() }

    #expect(model.items.contains { if case .batch = $0 { true } else { false } }, "The fixture has no tool call.")

    try assertLook(
      VStack(alignment: .leading, spacing: 18) {
        ForEach(model.items) { item in TimelineRow(item: item, lastBatch: false) }
      }
      .padding(16)
      .environment(model)
      .environment(app),
      named: "transcript", screen: false)
  }

  @Test(arguments: [false, true])
  func chatComposer(open: Bool) async throws {
    let (app, model) = try await conversation()
    defer { model.stop() }

    try assertLook(
      ComposerHost(open: open).environment(model).environment(app), named: open ? "open" : "slim", screen: false)
  }

  @Test func newChatComposer() async throws {
    let app = try await FixtureVisor.app()

    app.compose = NewChatRequest()

    try assertLook(NewChatComposer().environment(app), named: "new-chat")
  }

  @Test func usageSheet() async throws {
    let (_, model) = try await conversation()
    defer { model.stop() }

    let usage = try #require(model.agent?.providerUsage, "The fixture conversation has no usage.")

    try assertLook(UsageSheet(usage: usage), named: "usage")
  }
}

/// The conversation's composer with the state its screen would hold, open as when the owner writes.
private struct ComposerHost: View {
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var text = ""
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State var open: Bool
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var images: [ImageAttachment] = []
  @FocusState private var focused: Bool

  var body: some View {
    Composer(text: $text, focused: $focused, open: $open, images: $images) { _ in }
  }
}
