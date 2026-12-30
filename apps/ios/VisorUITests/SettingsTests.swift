import VisorKit
import XCTest

final class SettingsTests: DemoTestCase {
  func testConnectorsLoad() {
    visit(.settings)
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))

    let connectors = app.staticTexts["Connectors"].firstMatch

    XCTAssertTrue(reveal(connectors), "Settings has no Connectors")
    connectors.tap()
    XCTAssertTrue(app.navigationBars["Connectors"].waitForExistence(timeout: 5))
    XCTAssertTrue(labelled("Loading").waitForNonExistence(timeout: 15), "Connectors never loaded")

    let jira = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Jira' AND label CONTAINS 'Connected'"))
      .firstMatch

    XCTAssertTrue(jira.waitForExistence(timeout: 15), "Connectors doesn't say Jira is connected")
    shot("settings-connectors")
    jira.tap()

    let site = app.descendants(matching: .any).matching(
      NSPredicate(format: "label CONTAINS 'jira.aperture.example' OR value CONTAINS 'jira.aperture.example'")
    ).firstMatch

    XCTAssertTrue(reveal(site), "Jira's page shows no site")
  }

  func testIPhoneNotificationsSwitchSavesOnVisor() async throws {
    struct Push: Decodable { let apns: Bool }

    let start: Push = try await DemoAPI.get("/api/push")

    // oxlint-disable-next-line visor/comments -- demos are shared within a test shard, so a failed run must put the switch back
    addTeardownBlock {
      let _: Push = try await DemoAPI.post("/api/push/apns/enabled", ["enabled": start.apns])
    }

    visit(.settings)
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))

    let notifications = app.cells.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Notifications'")).firstMatch

    XCTAssertTrue(reveal(notifications), "Settings has no Notifications")
    notifications.tap()

    let toggle = app.switches["iPhone notifications"]

    XCTAssertTrue(toggle.waitForExistence(timeout: 15), "Notifications has no iPhone notifications switch")
    XCTAssertTrue(toggle.isEnabled, "The demo has a push relay, so the switch should be on offer")
    shot("settings-notifications")

    for on in [!start.apns, start.apns] {
      toggle.switches.firstMatch.tap()
      XCTAssertTrue(
        waitUntil(toggle, "isEnabled == true AND value == '\(on ? 1 : 0)'"),
        "The switch never settled")

      let saved: Push = try await DemoAPI.get("/api/push")

      XCTAssertEqual(saved.apns, on, "Visor didn't save the switch")
    }
  }

  func testJiraSwitchAsksForARestart() async throws {
    let start = try await restoresSettings()

    let notice = app.staticTexts["Restart Visor's backend to apply saved changes."]
    let on = start.settings["jiraEnabled"]?.bool ?? false

    flipJiraIntake(from: on)
    XCTAssertTrue(notice.waitForExistence(timeout: 10), "Workflow doesn't ask for a restart")

    visit(.settings)
    XCTAssertTrue(notice.waitForExistence(timeout: 15), "Settings doesn't ask for a restart")

    flipJiraIntake(from: !on)
    XCTAssertTrue(notice.waitForNonExistence(timeout: 10), "Switching Jira intake back still asks for a restart")
  }

  func testBrokenMcpServerTurnsOff() async throws {
    try await restoresSettings()

    visit(.settings)
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))

    let row = app.staticTexts["MCP servers"].firstMatch

    XCTAssertTrue(reveal(row), "Settings has no MCP servers")
    row.tap()
    XCTAssertTrue(app.navigationBars["MCP servers"].waitForExistence(timeout: 5))
    // oxlint-disable-next-line visor/comments -- the error names the demo's own HOME, so only its start is the same every run
    XCTAssertTrue(labelled("Couldn't connect").waitForExistence(timeout: 15), "The broken server shows no failure")

    let toggle = app.switches["turret-control"].firstMatch

    XCTAssertTrue(waitUntil(toggle, "isEnabled == true AND value == '1'"), "The broken server has no switch on offer")
    toggle.switches.firstMatch.tap()
    XCTAssertTrue(app.staticTexts["Off"].waitForExistence(timeout: 10), "The server never read Off")
    let off = try await disabledMcpServers()
    XCTAssertEqual(off, ["turret-control"], "Visor didn't save the server as off")
    shot("settings-mcp-servers")

    // oxlint-disable-next-line visor/comments -- demos are shared within a test shard, so the switch also goes back on for the tests after this one
    toggle.switches.firstMatch.tap()
    XCTAssertTrue(waitUntil(toggle, "isEnabled == true AND value == '1'", timeout: 10), "The switch never went back on")
    let back = try await disabledMcpServers()
    XCTAssertEqual(back, [], "Turning it back on left it off")
  }

  func testAddsALanguageFromAnywhereInItsRow() async throws {
    let start = try await restoresSettings()

    let _: SettingsSnapshot = try await DemoAPI.put(
      "/api/settings",
      SettingsUpdate(
        settings: start.settings.merging(["editor": .object(["inApp": .bool(true)])]) { $1 }, revision: start.revision))

    visit(.settings)
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))

    let editor = app.staticTexts["Editor"].firstMatch

    XCTAssertTrue(reveal(editor), "Settings has no Editor")
    editor.tap()

    let add = app.buttons["Add a language"].firstMatch

    XCTAssertTrue(add.waitForExistence(timeout: 10), "Editor has no Add a language")
    app.swipeUp()
    add.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap()
    XCTAssertTrue(app.buttons["CSS"].firstMatch.waitForExistence(timeout: 5), "The end of the row didn't open the menu")
    app.buttons["CSS"].firstMatch.tap()
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'CSS'")).firstMatch.waitForExistence(timeout: 5),
      "The language never joined the list")
  }

  func testPinsAWebSearchProvider() async throws {
    addTeardownBlock {
      let now: SettingsSnapshot = try await DemoAPI.get("/api/settings")
      var settings = now.settings

      guard settings.removeValue(forKey: "webSearchProvider") != nil else { return }

      let _: SettingsSnapshot = try await DemoAPI.put(
        "/api/settings", SettingsUpdate(settings: settings, revision: now.revision))
    }

    visit(.settings)
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))

    let row = app.staticTexts["Web search"].firstMatch

    XCTAssertTrue(reveal(row), "Settings has no Web search")
    row.tap()
    XCTAssertTrue(app.navigationBars["Web search"].waitForExistence(timeout: 5))

    pickSearchProvider("Firecrawl")

    let pinned = try await savedSearchProvider()

    XCTAssertEqual(pinned, "firecrawl", "Visor didn't save the provider")
    shot("settings-web-search")

    pickSearchProvider("Automatic")

    let automatic = try await savedSearchProvider()

    XCTAssertNil(automatic, "Automatic left a provider saved")
  }

  private func pickSearchProvider(_ choice: String) {
    let picker = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Web search'")).firstMatch

    XCTAssertTrue(picker.waitForExistence(timeout: 5), "Web search has no provider picker")
    picker.tap()
    app.buttons[choice].firstMatch.tap()
    XCTAssertTrue(
      waitUntil(picker, "value == '\(choice)' OR label CONTAINS '\(choice)'", timeout: 10),
      "The picker never showed \(choice)")
  }

  private func savedSearchProvider() async throws -> String? {
    let saved: SettingsSnapshot = try await DemoAPI.get("/api/settings")

    return saved.settings["webSearchProvider"]?.string
  }

  private func disabledMcpServers() async throws -> [String] {
    let saved: SettingsSnapshot = try await DemoAPI.get("/api/settings")

    return saved.settings["disabledMcpServers"]?.array?.compactMap(\.string) ?? []
  }

  private func flipJiraIntake(from on: Bool) {
    visit(.settings)
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))

    let workflow = app.staticTexts["Workflow"].firstMatch

    XCTAssertTrue(reveal(workflow), "Settings has no Workflow")
    workflow.tap()

    let jira = app.switches["Start assigned tickets automatically"]

    XCTAssertTrue(waitUntil(jira, "value == '\(on ? 1 : 0)'", timeout: 15), "Workflow never read Jira intake")
    jira.switches.firstMatch.tap()

    if !on {
      let turnOn = app.buttons["Turn on"].firstMatch

      XCTAssertTrue(turnOn.waitForExistence(timeout: 5), "Turning Jira intake on didn't ask first")
      turnOn.tap()
    }

    XCTAssertTrue(waitUntil(jira, "value == '\(on ? 0 : 1)'", timeout: 10), "The Jira switch never settled")
  }
}
