import Foundation
import Testing

@testable import VisorKit

private func dashboard(_ release: [String: String]?) throws -> Dashboard {
  var json = try #require(JSONSerialization.jsonObject(with: fixture("dashboard.json")) as? [String: Any])

  json["newRelease"] = release

  return try JSONDecoder().decode(Dashboard.self, from: JSONSerialization.data(withJSONObject: json))
}

@Test func theDashboardCarriesANewerReleaseWithItsNotes() throws {
  let url = "https://github.com/ChadLefort/visor/releases/tag/v0.2.0"
  let release = try #require(try dashboard(["title": "Version 0.2.0 is out", "url": url]).newRelease)

  #expect(release.title == "Version 0.2.0 is out")
  #expect(release.url.absoluteString == url)
  #expect(release.update == nil)

  let brewed = try dashboard(["title": "Version 0.2.0 is out", "url": url, "command": "brew upgrade --cask visor"])

  #expect(brewed.newRelease?.update == "Update with brew upgrade --cask visor")
}

@Test func anOlderServerNamesNoRelease() throws {
  #expect(try dashboard(nil).newRelease == nil)
}
