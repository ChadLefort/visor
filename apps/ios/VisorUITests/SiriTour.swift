@_weakLinked import AppIntentsTesting
import XCTest

/// Runs what Siri and Spotlight reach against `bun run dev:demo` through the system's own App Intents
/// paths, without Siri: the Spotlight index, the queries Siri resolves spoken names with, and the
/// intents. It runs only with `VISOR_SIRI_TOUR=1`, and since it starts a chat and approves a stage,
/// against a demo of its own. AppIntentsTesting needs iOS 27.2, and it's weak linked so the bundle
/// still loads on 27.0.
final class SiriTour: XCTestCase {
  private var visor: IntentDefinitions {
    IntentDefinitions(
      bundleIdentifier: String((Bundle(for: SiriTour.self).bundleIdentifier ?? "").dropLast(".uitests".count)))
  }

  @MainActor
  override func setUp() async throws {
    continueAfterFailure = false
    try XCTSkipUnless(
      ProcessInfo.processInfo.environment["VISOR_SIRI_TOUR"] == "1",
      "The Siri tour runs only with TEST_RUNNER_VISOR_SIRI_TOUR=1.")
    try requireWritableDemo()

    guard #available(iOS 27.2, *) else { throw XCTSkip("AppIntentsTesting needs iOS 27.2.") }

    let app = XCUIApplication()

    app.launchArguments = ["-VisorServer", Demo.server]
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
  }

  func testSpotlightFindsConversationsPullRequestsAndTodos() async throws {
    let conversations = try await found("ConversationEntity", "login redirect")
    let pulls = try await found("PullRequestEntity", "footer")
    let todos = try await found("TodoEntity", "release notes")

    XCTAssertTrue(conversations.contains("TEST-428"), "\(conversations)")
    XCTAssertTrue(pulls.contains("aperture/test-chambers#132"), "\(pulls)")
    XCTAssertFalse(todos.isEmpty)
  }

  func testSiriFindsATicketBySpokenName() async throws {
    let conversations = visor.entities["ConversationEntity"]

    let named = try await conversations.entities(matching: "test 428")
    let suggested = try await conversations.suggestedEntities()

    XCTAssertEqual(named.first?.identifier.instanceIdentifier, "TEST-428")
    XCTAssertFalse(suggested.isEmpty)
  }

  func testTheVoiceIntentsRun() async throws {
    let ticket = visor.entities["ConversationEntity"].makeReference(identifier: "TEST-428")
    let blocked = visor.entities["ConversationEntity"].makeReference(identifier: "TEST-431")
    let topic = "Check the footer year on the chamber board"

    try await visor.intents["NeedsYouIntent"].makeIntent().run()
    try await visor.intents["NeedsSnippetIntent"].makeIntent().run()
    try await visor.intents["ConversationStatusIntent"].makeIntent(target: ticket).run()
    // Nothing waits on approval there, so it answers without asking for a yes.
    try await visor.intents["ApproveConversationIntent"].makeIntent(target: blocked).run()
    try await visor.intents["StartChatIntent"].makeIntent(topic: topic).run()

    let chats = String(decoding: try await read("/api/dashboard"), as: UTF8.self)

    XCTAssertTrue(chats.contains(topic))
  }

  func testTheSnippetsApproveApproves() async throws {
    let before = try await rows("TEST-436")

    XCTAssertFalse(before.isEmpty)

    try await visor.intents["ApproveIntent"].makeIntent(key: "TEST-436").run()

    let after = try await rows("TEST-436")

    XCTAssertFalse(after.contains { $0.actions.contains { $0.id == "approve" } }, "TEST-436 still waits on approval")
  }

  @MainActor
  func testOpeningAFoundConversationShowsIt() async throws {
    let ticket = visor.entities["ConversationEntity"].makeReference(identifier: "TEST-428")

    try await visor.intents["OpenConversationIntent"].makeIntent(target: ticket).run()

    XCTAssertTrue(XCUIApplication().buttons["composer-field"].waitForExistence(timeout: 15))
    shot("siri-open-conversation")
  }

  /// The ids Spotlight finds for a search, once the app has indexed them.
  private func found(_ entity: String, _ query: String) async throws -> [String] {
    for _ in 0..<20 {
      let ids = try await visor.entities[entity].spotlightQuery(query).map(\.identifier.instanceIdentifier)

      if !ids.isEmpty { return ids }

      try await Task.sleep(for: .seconds(1))
    }

    return []
  }

  private struct Needs: Decodable {
    struct Row: Decodable {
      struct Action: Decodable {
        let id: String
      }

      let conversation: String?
      let actions: [Action]
    }

    let rows: [Row]
  }

  /// The rows of Needs you about `conversation`.
  private func rows(_ conversation: String) async throws -> [Needs.Row] {
    try JSONDecoder().decode(Needs.self, from: try await read("/api/needs")).rows.filter {
      $0.conversation == conversation
    }
  }

  private func read(_ path: String) async throws -> Data {
    let url = try XCTUnwrap(URL(string: Demo.server + path))

    return try await URLSession.shared.data(from: url).0
  }
}
