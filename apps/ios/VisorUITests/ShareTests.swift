import XCTest

/// The share extension, which reads the sign-in the app left in the app group. It starts chats.
final class ShareTests: DemoTestCase {
  /// Shares a page from Safari into Visor through the share extension, which reads the sign-in the
  /// app left in the app group. Safari opens the page first: `xcrun simctl openurl <device> <page>`.
  func testShareFromSafari() throws {
    try requireWritableDemo()
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    let share = safari.buttons["Share"].firstMatch
    let pageMenu = safari.buttons["Page Menu"].firstMatch

    safari.activate()
    XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 10))

    if !share.waitForExistence(timeout: 3) {
      guard pageMenu.waitForExistence(timeout: 3) else {
        throw XCTSkip("Safari has no page open to share: open one with xcrun simctl openurl.")
      }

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

  /// Shares a picture from Photos into Visor. Add a large one first: `xcrun simctl addmedia <device> <photo>`.
  func testShareFromPhotos() throws {
    try requireWritableDemo()
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let photos = XCUIApplication(bundleIdentifier: "com.apple.mobileslideshow")

    photos.launch()

    if photos.buttons["Continue"].waitForExistence(timeout: 3) { photos.buttons["Continue"].tap() }

    // The large photo added last, which the extension has to shrink.
    let photo = photos.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo, ' AND NOT label CONTAINS ', 20'"))
      .firstMatch

    guard photo.waitForExistence(timeout: 10) else {
      throw XCTSkip("Photos has no photo added this year to share: add one with xcrun simctl addmedia.")
    }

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
