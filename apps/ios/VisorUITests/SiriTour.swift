@_weakLinked import AppIntentsTesting
import XCTest

// oxlint-disable-next-line visor/comments -- AppIntentsTesting needs iOS 27.2 and is weak linked for 27.0
/// Runs the intents Siri reaches through the system's own App Intents paths, without Siri. AppIntentsTesting needs
/// iOS 27.2, and it's weak linked so the bundle still loads on 27.0.
@MainActor
final class SiriTour: XCTestCase {
  private var visor: IntentDefinitions {
    IntentDefinitions(
      bundleIdentifier: String((Bundle(for: SiriTour.self).bundleIdentifier ?? "").dropLast(".uitests".count)))
  }

  func testWhatSiriReaches() async throws {
    continueAfterFailure = false
    guard #available(iOS 27.2, *) else { throw XCTSkip("AppIntentsTesting needs iOS 27.2.") }

    let app = XCUIApplication()

    app.launchArguments = ["-VisorServer", Demo.server] + Demo.steadyIcon
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    try await voiceIntentsRun()
    try await theSnippetsApproveApproves()

    let ticket = visor.entities["ConversationEntity"].makeReference(identifier: "TEST-428")

    try await visor.intents["OpenConversationIntent"].makeIntent(target: ticket).run()

    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 15))
    shot("siri-open-conversation")
  }

  private func voiceIntentsRun() async throws {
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

  private func theSnippetsApproveApproves() async throws {
    let before = try await rows("TEST-436")

    XCTAssertFalse(before.isEmpty)

    let stage = try XCTUnwrap(before.lazy.flatMap(\.actions).first { $0.id == "approve" }?.stage)

    try await visor.intents["ApproveIntent"].makeIntent(key: "TEST-436", stage: stage).run()

    let after = try await rows("TEST-436")

    // oxlint-disable-next-line visor/comments -- the demo's TEST-436 is manual, so it stops before its next stage
    // TEST-436 is manual: the approved stage runs in a moment and it waits on approving the next one.
    XCTAssertFalse(
      after.contains { $0.actions.contains { $0.id == "approve" && $0.stage == stage } },
      "TEST-436 still waits on approving \(stage)")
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
