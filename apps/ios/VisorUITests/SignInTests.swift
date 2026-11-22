import XCTest

final class SignInTests: DemoTestCase {
  /// Signing out leaves the sign-in screen, which lists the Visors sharing on this network and keeps
  /// the code to scan.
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
    // Whether a Visor shares on this network is up to the machine running the simulator.
    _ = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Sign in to '")).firstMatch.waitForExistence(
      timeout: 8)
    shot("sign-in-nearby")
  }
}
