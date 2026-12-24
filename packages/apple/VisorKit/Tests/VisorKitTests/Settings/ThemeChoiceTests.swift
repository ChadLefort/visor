import Foundation
import Testing

@testable import VisorKit

private func dashboard(theme: String) throws -> Dashboard {
  let captured = String(decoding: try fixture("dashboard.json"), as: UTF8.self)
  let start = try #require(captured.range(of: #""appearance":{"theme":""#))
  let end = try #require(captured[start.upperBound...].firstIndex(of: "\""))

  return try JSONDecoder().decode(
    Dashboard.self, from: Data(captured.replacingCharacters(in: start.upperBound..<end, with: theme).utf8))
}

@Test func autoDrawsInTheDevicesSchemeAndAPickedThemeInItsOwn() throws {
  let auto = try dashboard(theme: "auto").theme
  let picked = try dashboard(theme: "dracula").theme

  #expect(auto == .auto)
  #expect(auto.theme(light: false).name == "One Dark")
  #expect(auto.theme(light: true).name == "GitHub Light")
  #expect(picked.theme(light: true).name == "Dracula")
}

@Test func aThemeThisAppDoesntKnowDrawsAsOneDark() throws {
  #expect(try dashboard(theme: "from-a-newer-visor").theme.theme(light: true).name == "One Dark")
}
