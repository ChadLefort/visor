import VisorKit
import XCTest

// oxlint-disable-next-line visor/comments -- XCUITest can't drive ASWebAuthenticationSession or Safari, which run out of process
/// The seeded demo starts signed in to Anthropic and GitHub Copilot, and its one login lasts the
/// whole shard, so each test puts its provider back. The browser sheet and Safari run outside the
/// app, so these answer in the app's own fields.
final class ModelLoginsTests: DemoTestCase {
  private func openProviders() {
    visit("visor://settings")
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))

    let row = app.staticTexts["Model providers"].firstMatch

    XCTAssertTrue(reveal(row), "Settings has no Model providers")
    row.tap()
    XCTAssertTrue(app.navigationBars["Model providers"].waitForExistence(timeout: 5))
  }

  func testSignOutAndBackIn() throws {
    addTeardownBlock { try await DemoLogins.signIn("github-copilot") }
    openProviders()

    let more = app.buttons["More for GitHub Copilot"]

    XCTAssertTrue(hittable(more), "GitHub Copilot isn't connected")
    more.tap()

    let menuSignOut = app.buttons["Sign out"].firstMatch

    XCTAssertTrue(menuSignOut.waitForExistence(timeout: 5))
    menuSignOut.tap()
    XCTAssertTrue(app.staticTexts["Sign out of GitHub Copilot?"].waitForExistence(timeout: 5))
    app.buttons["Sign out"].firstMatch.tap()

    let signIn = app.buttons["Sign in to GitHub Copilot"]

    XCTAssertTrue(signIn.waitForExistence(timeout: 10), "GitHub Copilot didn't move to Add a provider")
    XCTAssertTrue(reveal(signIn))
    signIn.tap()
    XCTAssertTrue(app.staticTexts["K7QF-2MXP"].waitForExistence(timeout: 10), "No device code to copy")
    shot("model-login-device")

    // oxlint-disable-next-line visor/comments -- apps/app/src/demo/setup.ts finishes it after FINISH_MS
    // The demo finishes a sign-in like this one four seconds after it starts.
    XCTAssertTrue(more.waitForExistence(timeout: 15), "GitHub Copilot didn't come back under Connected")
    XCTAssertTrue(app.staticTexts["Signed in to GitHub Copilot."].exists)
  }

  func testCodeField() throws {
    addTeardownBlock { try await DemoLogins.cancel() }
    openProviders()

    let more = app.buttons["More for Anthropic"]

    XCTAssertTrue(hittable(more), "Anthropic isn't connected")
    more.tap()

    let reconnect = app.buttons["Reconnect"].firstMatch

    XCTAssertTrue(reconnect.waitForExistence(timeout: 5))
    reconnect.tap()

    let copyCode = app.buttons["Copy code login (headless)"]

    XCTAssertTrue(copyCode.waitForExistence(timeout: 10), "Anthropic didn't ask how to sign in")
    copyCode.tap()

    let field = app.textFields["Paste the code Anthropic shows after you sign in:"]

    XCTAssertTrue(field.waitForExistence(timeout: 10), "No field for Anthropic's code")
    XCTAssertTrue(app.buttons["Open sign-in page"].exists)
    field.tap()
    field.typeText("fixture-code#fixture-state")
    app.buttons["Continue"].tap()
    XCTAssertTrue(app.staticTexts["Signed in to Anthropic."].waitForExistence(timeout: 10))
  }

  func testApiKey() throws {
    addTeardownBlock { try await DemoLogins.signOut("fireworks") }
    openProviders()

    let addKey = app.buttons["Add a key for Fireworks"]

    XCTAssertTrue(reveal(addKey), "Fireworks isn't offered")
    addKey.tap()

    let field = app.secureTextFields["API key"]

    XCTAssertTrue(field.waitForExistence(timeout: 10), "No field for the key")
    field.tap()
    field.typeText("fixture-fireworks-key")
    app.buttons["Save key"].tap()
    XCTAssertTrue(app.staticTexts["Saved your Fireworks key."].waitForExistence(timeout: 10))
    XCTAssertTrue(app.buttons["More for Fireworks"].waitForExistence(timeout: 5), "Fireworks isn't under Connected")
  }
}

private enum DemoLogins {
  private struct Answered: Decodable, Sendable { let ok: Bool }

  private struct Login: Encodable {
    let provider: String
    let method: String
  }

  static func signIn(_ provider: String) async throws {
    let started: ModelLoginState = try await DemoAPI.post(
      "/api/setup/models/login", Login(provider: provider, method: "oauth"))

    XCTAssertEqual(started.provider, provider)
    XCTAssertEqual(started.status, .waiting)

    let answered: Answered = try await DemoAPI.post("/api/setup/models/answer", ["value": "fixture-code"])

    XCTAssertTrue(answered.ok)
  }

  static func signOut(_ provider: String) async throws {
    let answered: Answered = try await DemoAPI.post("/api/setup/models/logout", ["provider": provider])

    XCTAssertTrue(answered.ok)
  }

  static func cancel() async throws {
    let answered: Answered = try await DemoAPI.post("/api/setup/models/cancel", [String: String]())

    XCTAssertTrue(answered.ok)
  }
}
