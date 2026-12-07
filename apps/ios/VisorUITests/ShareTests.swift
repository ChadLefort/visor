import XCTest

final class ShareTests: DemoTestCase {
  /// Shares a page from Safari into Visor through the share extension, which reads the sign-in the
  // oxlint-disable-next-line visor/comments
  /// app left in the app group.
  func testShareFromSafari() throws {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    let share = safari.buttons["Share"].firstMatch
    let pageMenu = safari.buttons["Page Menu"].firstMatch

    safari.open(try XCTUnwrap(URL(string: Demo.server)))
    XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 10))

    if !share.waitForExistence(timeout: 10) {
      XCTAssertTrue(pageMenu.waitForExistence(timeout: 5), safari.debugDescription)
      pageMenu.tap()
    }

    XCTAssertTrue(share.waitForExistence(timeout: 10), safari.debugDescription)
    share.tap()

    let visor = safari.staticTexts.matching(NSPredicate(format: "identifier == 'cellTitleLabel' AND label == 'Visor'"))
      .firstMatch

    XCTAssertTrue(visor.waitForExistence(timeout: 10), safari.debugDescription)
    shot("share-sheet")
    visor.tap()

    let task = safari.descendants(matching: .any)["share-task"]

    XCTAssertTrue(hittable(task, timeout: 15), safari.debugDescription)
    task.tap()
    task.typeText("Summarize this page")
    shot("share-compose")
    safari.descendants(matching: .any)["share-start"].firstMatch.tap()
    XCTAssertTrue(
      safari.descendants(matching: .any)["share-started"].waitForExistence(timeout: 20), safari.debugDescription)
    shot("share-started")
  }

  // oxlint-disable-next-line visor/comments
  /// Shares a picture from Photos into Visor, one `bun run ios:ui` adds to the simulator.
  func testShareFromPhotos() throws {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let photos = XCUIApplication(bundleIdentifier: "com.apple.mobileslideshow")

    photos.launch()

    if photos.buttons["Continue"].waitForExistence(timeout: 3) { photos.buttons["Continue"].tap() }

    let photo = photos.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo, ' AND NOT label CONTAINS ', 20'"))
      .firstMatch

    XCTAssertTrue(photo.waitForExistence(timeout: 10), "Photos has no photo added this year to share")

    photo.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()

    let share = photos.buttons["Share"].firstMatch

    XCTAssertTrue(share.waitForExistence(timeout: 10), photos.debugDescription)
    share.tap()

    let visor = photos.staticTexts.matching(NSPredicate(format: "identifier == 'cellTitleLabel' AND label == 'Visor'"))
      .firstMatch

    XCTAssertTrue(visor.waitForExistence(timeout: 10), photos.debugDescription)
    visor.tap()

    let task = photos.descendants(matching: .any)["share-task"]

    XCTAssertTrue(hittable(task, timeout: 15), photos.debugDescription)
    task.tap()
    task.typeText("What's in this picture?")
    shot("share-photo-compose")
    photos.descendants(matching: .any)["share-start"].firstMatch.tap()
    XCTAssertTrue(
      photos.descendants(matching: .any)["share-started"].waitForExistence(timeout: 30), photos.debugDescription)
    shot("share-photo-started")
  }
}
