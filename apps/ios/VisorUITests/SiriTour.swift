@_weakLinked import AppIntentsTesting
import XCTest

/// Runs what Siri and Spotlight reach against `bun run dev:demo` through the system's own App Intents
/// paths, without Siri: the Spotlight index, the queries Siri resolves spoken names with, and the
// oxlint-disable-next-line visor/comments
/// intents. It starts a chat and approves a stage. AppIntentsTesting needs iOS 27.2, and it's weak
/// linked so the bundle still loads on 27.0.
@MainActor
final class SiriTour: XCTestCase {
  private var visor: IntentDefinitions {
    IntentDefinitions(
      bundleIdentifier: String((Bundle(for: SiriTour.self).bundleIdentifier ?? "").dropLast(".uitests".count)))
  }

  override func setUp() async throws {
    continueAfterFailure = false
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
    let topic = "Check the footer year on the chamber board"

    let needsResult = try await visor.intents["NeedsYouIntent"].makeIntent().run()
    let needs: [AnyTransientAppEntity] = try needsResult.value

    XCTAssertFalse(needs.isEmpty)
    XCTAssertFalse((try needs[0].title as String).isEmpty)

    try await visor.intents["NeedsSnippetIntent"].makeIntent().run()

    let statusResult = try await visor.intents["ConversationStatusIntent"].makeIntent(target: ticket).run()
    let status: String = try statusResult.value

    XCTAssertTrue(status.contains("TEST-428"), status)

    let startedResult = try await visor.intents["StartChatIntent"].makeIntent(topic: topic).run()
    let started: AnyAppEntity = try startedResult.value
    let startedTitle: String = try started.title

    XCTAssertFalse(started.identifier.instanceIdentifier.isEmpty)
    XCTAssertFalse(startedTitle.isEmpty)

    // oxlint-disable-next-line visor/comments
    // A chat just started waits on no approval, so it answers without asking for a yes.
    let fresh = visor.entities["ConversationEntity"].makeReference(identifier: started.identifier.instanceIdentifier)
    let approveResult = try await visor.intents["ApproveConversationIntent"].makeIntent(target: fresh).run()
    let approved: AnyAppEntity? = try approveResult.value

    XCTAssertNil(approved)

    let chats = String(decoding: try await read("/api/dashboard"), as: UTF8.self)

    XCTAssertTrue(chats.contains(topic))
  }

  func testTheSnippetsApproveApproves() async throws {
    let before = try await rows("TEST-436")

    XCTAssertFalse(before.isEmpty)

    let stage = try XCTUnwrap(before.lazy.flatMap(\.actions).first { $0.id == "approve" }?.stage)

    try await visor.intents["ApproveIntent"].makeIntent(key: "TEST-436", stage: stage).run()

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

  // oxlint-disable-next-line visor/comments
  // Spotlight takes in what the app indexes on its own schedule and says nothing when it's done.
  private func found(_ entity: String, _ query: String) async throws -> [String] {
    let deadline = ContinuousClock.now + .seconds(20)

    while ContinuousClock.now < deadline {
      let ids = try await visor.entities[entity].spotlightQuery(query).map(\.identifier.instanceIdentifier)

      if !ids.isEmpty { return ids }
    }

    return []
  }

  private struct Needs: Decodable {
    struct Row: Decodable {
      struct Action: Decodable {
        let id: String
        let stage: String?
      }

      let conversation: String?
      let actions: [Action]
    }

    let rows: [Row]
  }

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
