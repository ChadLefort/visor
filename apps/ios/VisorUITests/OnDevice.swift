import XCTest

/// Runs on the owner's phone against their own Visor, signed in as it is: opens a linked instance from
/// the sidebar, then one of its conversations. It only reads, and sends nothing.
final class OnDevice: XCTestCase {
  func testLinkedInstance() throws {
    let app = XCUIApplication()

    app.launch()

    let sidebar = app.buttons["Sidebar"].firstMatch

    XCTAssertTrue(sidebar.waitForExistence(timeout: 20))
    sidebar.tap()
    sleep(3)
    keep(app, "device-sidebar")

    let linked = app.buttons.matching(identifier: "linked-instance")

    guard linked.firstMatch.waitForExistence(timeout: 10) else {
      XCTFail("The sidebar lists no linked instances")

      return
    }

    linked.firstMatch.tap()
    sleep(4)
    keep(app, "device-instance")

    let item = app.buttons.matching(identifier: "linked-item").firstMatch

    if item.waitForExistence(timeout: 8) {
      item.tap()
      sleep(8)
      keep(app, "device-linked-conversation")
    }
  }

  private func keep(_ app: XCUIApplication, _ name: String) {
    let attachment = XCTAttachment(screenshot: app.screenshot())

    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }
}
