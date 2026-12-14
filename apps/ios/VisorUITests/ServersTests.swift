import XCTest

final class ServersTests: DemoTestCase {
  func testNoticeOpensItsSystem() {
    visit("visor://servers")
    XCTAssertTrue(labelled("Loading servers").waitForNonExistence(timeout: 15))

    let notice = app.buttons["atlas's disk is 81% full: 206 of 254 GB."].firstMatch

    XCTAssertTrue(notice.waitForExistence(timeout: 10), "Servers shows no warning for atlas's disk")
    notice.tap()
    XCTAssertTrue(
      app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH 'atlas'")).firstMatch
        .waitForExistence(timeout: 5), "The warning didn't open atlas")
  }

  func testContainersTabOpensContainerInspector() {
    visit("visor://servers")
    XCTAssertTrue(labelled("Loading servers").waitForNonExistence(timeout: 15))

    let containersTab = app.buttons["Containers"].firstMatch

    XCTAssertTrue(containersTab.waitForExistence(timeout: 5), "Servers has no Containers tab")
    containersTab.tap()

    let openWebUI = app.buttons.matching(NSPredicate(format: "label CONTAINS 'open-webui'")).firstMatch

    XCTAssertTrue(openWebUI.waitForExistence(timeout: 10), "Containers tab didn't list open-webui")
    openWebUI.tap()

    XCTAssertTrue(
      app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH 'open-webui'")).firstMatch
        .waitForExistence(timeout: 5), "Tapping open-webui didn't open ContainerDetailView")

    let logsTab = app.buttons["Logs"].firstMatch

    XCTAssertTrue(logsTab.waitForExistence(timeout: 5))
    logsTab.tap()
    XCTAssertTrue(
      app.staticTexts.matching(NSPredicate(format: "label CONTAINS '[open-webui]'")).firstMatch
        .waitForExistence(timeout: 10), "Logs tab didn't load container logs")

    let inspectTab = app.buttons["Inspect"].firstMatch

    inspectTab.tap()
    XCTAssertTrue(
      app.staticTexts["Docker Compose"].waitForExistence(timeout: 10),
      "Inspect tab didn't load Docker Compose details")
  }
}
