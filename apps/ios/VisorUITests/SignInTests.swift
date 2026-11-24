import XCTest

final class SignInTests: DemoTestCase {
  func testSignInNearby() {
    app.launchArguments += ["-VisorOpen", "visor://settings"]
    app.launch()

    let account = app.buttons.matching(NSPredicate(format: "label CONTAINS ', Account'")).firstMatch
    let signOut = app.buttons["Sign out"].firstMatch

    XCTAssertTrue(account.waitForExistence(timeout: 15), "Settings has no account")
    account.tap()
    XCTAssertTrue(signOut.waitForExistence(timeout: 5))
    signOut.tap()

    XCTAssertTrue(app.staticTexts["On this network"].waitForExistence(timeout: 15))
    XCTAssertTrue(app.buttons["Scan the code from Add a phone"].exists)
    _ = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Sign in to '")).firstMatch.waitForExistence(
      timeout: 8)
    shot("sign-in-nearby")
  }
}
