import XCTest

final class ChatsTests: DemoTestCase {
  private var chambers: XCUIElement { labelled("test-chambers, ") }
  private var turrets: XCUIElement { labelled("turret-calibration, ") }

  private var chambersFirst: Bool { chambers.frame.minY < turrets.frame.minY }

  private func openChats() {
    visit("visor://chats")
    XCTAssertTrue(chambers.waitForExistence(timeout: 20))
    XCTAssertTrue(turrets.waitForExistence(timeout: 5))
  }

  func testProjectHeaderGestures() throws {
    openChats()

    chambers.tap()
    XCTAssertTrue(waitUntil(chambers, "value == 'Folded'"), "A tap didn't fold the group")
    chambers.tap()
    XCTAssertTrue(waitUntil(chambers, "value == 'Open'"), "A second tap didn't open the group")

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

    openChats()
    XCTAssertNotEqual(chambersFirst, wasFirst, "The groups' order didn't last past a relaunch")

    // oxlint-disable-next-line visor/comments -- the demo's chats barely outrun the screen
    // The demo's chats run only a little past the screen, so the list has little room to move.
    XCTAssertGreaterThan(scrolled(from: chambers), 20, "The list didn't scroll under a swipe from the header")
  }

  func testPinsAChatAndLeavesArchivedInOneTap() throws {
    openChats()

    let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-429'")).firstMatch

    XCTAssertTrue(hittable(row, timeout: 10))
    row.press(forDuration: 1.5)
    XCTAssertTrue(app.buttons["Pin"].firstMatch.waitForExistence(timeout: 5), "Holding a chat offered no Pin")
    app.buttons["Pin"].firstMatch.tap()

    let archived = app.staticTexts["Archived"].firstMatch

    XCTAssertTrue(reveal(archived), "The list has no Archived")
    archived.tap()
    XCTAssertTrue(app.navigationBars["Archived"].waitForExistence(timeout: 5))
    app.navigationBars["Archived"].buttons.firstMatch.tap()
    XCTAssertTrue(
      app.navigationBars["Archived"].waitForNonExistence(timeout: 5), "One tap on Back didn't leave Archived")

    app.tabBars.buttons["Home"].tap()
    app.buttons["Sidebar"].firstMatch.tap()

    let pinned = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-429'")).firstMatch

    XCTAssertTrue(hittable(pinned), "The slide-out doesn't list the pinned chat")
    pinned.press(forDuration: 1.2)
    XCTAssertTrue(app.buttons["Unpin"].firstMatch.waitForExistence(timeout: 5), "The slide-out's chat isn't pinned")
    app.buttons["Unpin"].firstMatch.tap()
  }

  func testStartsAProjectChatInANewWorktree() async throws {
    let message = "Sketch a quieter alarm for chamber 19."

    openChats()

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
