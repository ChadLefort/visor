import VisorKit
import XCTest

// oxlint-disable-next-line visor/comments -- starting TEST-415 would change Assigned and Needs you for every later class on the shard's demo; RouterTests covers Start
final class WorkTests: DemoTestCase {
  private var chambers: XCUIElement { labelled("test-chambers, ") }
  private var turrets: XCUIElement { labelled("turret-calibration, ") }

  private var chambersFirst: Bool { chambers.frame.minY < turrets.frame.minY }

  private func openWork() {
    visit(.work)
    XCTAssertTrue(chambers.waitForExistence(timeout: 20))
    XCTAssertTrue(turrets.waitForExistence(timeout: 5))
  }

  func testAssignedTickets() {
    visit(.work)

    let start = app.buttons["assigned-start-TEST-415"]

    XCTAssertTrue(reveal(start, swipes: 8), "Work lists no TEST-415 to start")
    let header = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Assigned,'"))
    XCTAssertTrue(header.firstMatch.exists, "Work shows no Assigned section")
    shot("work-assigned")

    app.buttons["assigned-TEST-415"].tap()
    XCTAssertTrue(app.buttons["jira-start"].waitForExistence(timeout: 15), "TEST-415's Jira page didn't open")
  }

  func testProjectHeaderGestures() throws {
    openWork()

    chambers.tap()
    XCTAssertTrue(waitUntil(chambers, "value == 'Folded'"), "A tap didn't fold the group")

    chambers.press(forDuration: 1)
    XCTAssertTrue(app.navigationBars["Edit project"].waitForExistence(timeout: 5), "Holding a header didn't edit it")
    app.buttons["Cancel"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Edit project"].waitForNonExistence(timeout: 5))

    let wasFirst = chambersFirst
    let (moving, target) = wasFirst ? (chambers, turrets) : (turrets, chambers)

    moving.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5))
      .press(
        forDuration: 1, thenDragTo: target.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)),
        withVelocity: .slow, thenHoldForDuration: 0.5)
    XCTAssertTrue(
      waitUntil(timeout: 10) { self.chambersFirst != wasFirst }, "The dropped group didn't take the other's place")

    openWork()
    XCTAssertNotEqual(chambersFirst, wasFirst, "The groups' order didn't last past a relaunch")

    chambers.tap()
    XCTAssertTrue(waitUntil(chambers, "value == 'Open'"), "A second tap didn't open the group")
    XCTAssertGreaterThan(scrolled(from: chambers), 20, "The list didn't scroll under a swipe from the header")
  }

  func testStartsAProjectChatInANewWorktree() async throws {
    let message = "Sketch a quieter alarm for chamber 19."

    openWork()

    let newChat = app.buttons["New chat in test-chambers"].firstMatch

    XCTAssertTrue(hittable(newChat, timeout: 10), "test-chambers has no New chat")
    newChat.tap()

    let place = app.buttons["Where Visor edits: In the directory"].firstMatch

    XCTAssertTrue(hittable(place, timeout: 10), "A project's new chat has no Where chip")
    place.tap()
    XCTAssertTrue(
      labelled("TEST-431-add-greeting-banner").waitForExistence(timeout: 15), "The sheet didn't list the worktrees")
    labelled("New worktree").tap()

    let chosen = app.buttons["Where Visor edits: New worktree"].firstMatch

    XCTAssertTrue(chosen.waitForExistence(timeout: 10), "The chip didn't take New worktree")
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10))
    app.typeText(message)
    app.buttons["Send"].firstMatch.tap()

    let here = labelled("This computer, ")

    XCTAssertTrue(hittable(here, timeout: 10), "The project's first chat didn't ask where to run")
    here.tap()
    app.buttons["Start"].firstMatch.tap()
    XCTAssertTrue(chosen.waitForNonExistence(timeout: 20), "The chat didn't start")

    struct Listed: Decodable {
      struct Chat: Decodable {
        let key: String
        let description: String
      }

      let chats: [Chat]?
    }

    struct Started: Decodable {
      struct Ticket: Decodable {
        let workspaceMode: String?
        let repository: String?
      }

      let ticket: Ticket
    }

    struct Removed: Decodable { let ok: Bool }

    let listed: Listed = try await DemoAPI.get("/api/dashboard")
    let key = try XCTUnwrap(listed.chats?.first { $0.description == message }?.key, "The dashboard lists no new chat")
    let started: Started = try await DemoAPI.get("/api/tickets/\(key)")

    XCTAssertEqual(started.ticket.workspaceMode, "worktree")
    XCTAssertEqual(started.ticket.repository.map { URL(fileURLWithPath: $0).lastPathComponent }, "test-chambers")

    let _: Removed = try await DemoAPI.post("/api/tickets/\(key)/remove", [String: Bool]())
  }
}
