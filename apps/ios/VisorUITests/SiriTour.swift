// AppIntentsTesting needs iOS 27.2, and on 27.0 it stops the whole test bundle loading, so this
// tour builds only when asked for: SWIFT_ACTIVE_COMPILATION_CONDITIONS='$(inherited) SIRI_TOUR'.
#if SIRI_TOUR
import AppIntentsTesting
import XCTest

/// Runs what Siri and Spotlight reach against `bun run dev:demo` through the system's own App Intents
/// paths, without Siri: the Spotlight index, the queries Siri resolves spoken names with, and the
/// intents. It starts a chat and approves a stage, so point `VISOR_SERVER` at a demo of your own.
final class SiriTour: XCTestCase {
  private let server = ProcessInfo.processInfo.environment["VISOR_SERVER"] ?? "http://127.0.0.1:3142"
  private let visor = IntentDefinitions(
    bundleIdentifier: String((Bundle(for: SiriTour.self).bundleIdentifier ?? "").dropLast(".uitests".count)))

  @MainActor
  override func setUp() async throws {
    continueAfterFailure = false

    let app = XCUIApplication()

    app.launchArguments = ["-VisorServer", server]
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

    let chats = try await read("/api/dashboard")

    XCTAssertTrue(chats.contains(topic))
  }

  func testTheSnippetsApproveApproves() async throws {
    let before = try await read("/api/needs")

    XCTAssertTrue(before.contains("\"conversation\":\"TEST-436\""))

    try await visor.intents["ApproveIntent"].makeIntent(key: "TEST-436").run()

    let needs = try await read("/api/needs")
    let row = needs.range(of: "\"conversation\":\"TEST-436\"").map { String(needs[$0.lowerBound...].prefix(400)) }

    XCTAssertFalse(row?.contains("\"id\":\"approve\"") ?? false)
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

  private func read(_ path: String) async throws -> String {
    let url = try XCTUnwrap(URL(string: server + path))

    return String(decoding: try await URLSession.shared.data(from: url).0, as: UTF8.self)
  }

  @MainActor
  private func shot(_ name: String) {
    let image = XCUIScreen.main.screenshot()
    let attachment = XCTAttachment(screenshot: image)

    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)

    if let folder = ProcessInfo.processInfo.environment["VISOR_SHOTS"] {
      try? image.pngRepresentation.write(to: URL(fileURLWithPath: folder).appending(path: "\(name).png"))
    }
  }
}
#endif
