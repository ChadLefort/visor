import SwiftUI
import Testing
import UIKit
import VisorKit

@testable import Visor

extension Snapshots {
  fileprivate func conversation() async throws -> (AppModel, ConversationModel) {
    let app = try await FixtureVisor.app()
    let model = ConversationModel(key: "fixture")

    await model.start(app, typeSize: .large)
    await until { model.snapshot != nil }

    return (app, model)
  }

  @Test func transcriptWithAToolCall() async throws {
    let (app, model) = try await conversation()
    defer { model.stop() }

    #expect(model.items.contains { if case .batch = $0 { true } else { false } }, "The fixture has no tool call.")

    try assertLook(
      VStack(alignment: .leading, spacing: 18) {
        ForEach(model.items) { item in TimelineRow(item: item) }
      }
      .padding(16)
      .keepsTranscriptRows()
      .environment(model)
      .environment(app),
      named: "transcript", screen: false)
  }

  @Test func waitingMessageStandsWhereItIsSent() async throws {
    let app = try await FixtureVisor.app()
    let decoder = JSONDecoder()
    let sent = #"{"id":"sent","role":"user","text":"Can you bake one more cake?"}"#
    let waiting = #"{"id":"waiting","text":"Can you bake one more cake?","mode":"followUp"}"#
    let message = try decoder.decode(Message.self, from: Data(sent.utf8))
    let pending = try decoder.decode(PendingMessage.self, from: Data(waiting.utf8))

    try assertLook(
      VStack(alignment: .leading, spacing: 18) {
        PendingBubble(pending: pending, sendNow: {}, withdraw: {})
        UserBubble(message: message)
      }
      .padding(16)
      .environment(app),
      named: "waiting", screen: false)
  }

  @Test(arguments: [false, true])
  func chatComposer(open: Bool) async throws {
    let (app, model) = try await conversation()
    defer { model.stop() }

    try assertLook(
      ComposerHost(open: open).environment(model).environment(app).environment(\.greetingDate, .now),
      named: open ? "open" : "slim", screen: false)
  }

  @Test func newChatComposer() async throws {
    let app = try await FixtureVisor.app()

    app.compose = NewChatRequest()

    try assertLook(NewChatComposer().environment(app).environment(\.greetingDate, .now), named: "new-chat")
  }

  @Test func newChatWhere() async throws {
    let app = try await FixtureVisor.app()
    let project = try #require(
      app.dashboard?.projects?.first { $0.name == "test-chambers" }, "The fixture dashboard has no test-chambers.")
    let worktrees = Resource<[Worktree]>()

    await worktrees.load(app.client) { try await $0.worktrees(of: project.path) }

    #expect(worktrees.value?.isEmpty == false, "The fixture lists no worktrees.")

    try assertLook(
      NewChatWhere(project: project, place: .newWorktree, worktrees: worktrees) { _ in }.environment(app),
      named: "new-chat-where")
  }

  // oxlint-disable-next-line visor/comments -- a drawing bug at this height
  // A transcript a little taller than its screen once drew nothing when it opened, though its rows had frames, so
  // the transcript's own list is drawn in a screen a little shorter than its rows.
  @Test func transcriptJustTallerThanTheScreen() async throws {
    let (app, model) = try await conversation()
    defer { model.stop() }

    let scene = try #require(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
    let rows = UIHostingController(
      rootView: VStack(alignment: .leading, spacing: 18) {
        ForEach(model.items) { item in TimelineRow(item: item) }
      }
      .padding(16)
      .keepsTranscriptRows()
      .environment(model)
      .environment(app))
    let tall = rows.sizeThatFits(in: CGSize(width: scene.screen.bounds.width, height: .greatestFiniteMagnitude)).height

    try assertLook(
      ConversationRows(model: model, scroll: TranscriptScroll(), tapped: {}, restore: { _ in })
        .keepsTranscriptRows()
        .environment(app)
        .frame(height: tall * 0.85),
      named: "tall-transcript", screen: false)
  }

  @Test func toolSheet() async throws {
    let (app, model) = try await conversation()
    defer { model.stop() }

    let call = try #require(
      model.items.lazy.compactMap { item in if case .batch(_, let calls) = item { calls.first } else { nil } }.first,
      "The fixture has no tool call.")

    try assertLook(ToolSheet(call: call).environment(app), named: "tool")
  }

  @Test func contextSheet() async throws {
    let (_, model) = try await conversation()
    defer { model.stop() }

    let agent = try #require(model.agent, "The fixture conversation has no agent.")
    let burden = Resource<ContextBurden>()

    await burden.load(model.client) { try await $0.contextBurden(model.key) }

    #expect(burden.value?.parts.isEmpty == false, "The fixture has no context burden.")

    try assertLook(ContextSheet(agent: agent, burden: burden).environment(model), named: "context")
  }

  @Test func modelPicker() async throws {
    let (app, model) = try await conversation()
    defer { model.stop() }

    let agent = try #require(model.agent, "The fixture conversation has no agent.")

    #expect(
      app.catalog.models.contains { ModelReference($0) == ModelReference(agent.model) },
      "The fixture model list doesn't offer the conversation's model.")

    try assertLook(
      ModelPickerSheet(
        current: agent.model, thinking: agent.thinkingLevel, fast: agent.fast, pickModel: { _ in },
        pickThinking: { _ in }
      )
      .environment(app),
      named: "model-picker")
  }

  @Test func messageWithAFileChip() async throws {
    let app = try await FixtureVisor.app()

    try assertLook(
      MessageWithFiles(
        text: "Here's the log.\n\n📎 build.log (2.0 KB) /p/uploads/0123456789abcdef0123456789abcdef/build.log"
      )
      .padding(16)
      .environment(app),
      named: "file-chip", screen: false)
  }

  @Test func usageSheet() async throws {
    let (_, model) = try await conversation()
    defer { model.stop() }

    let usage = try #require(model.agent?.providerUsage, "The fixture conversation has no usage.")

    try assertLook(UsageSheet(usage: usage), named: "usage")
  }
}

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
