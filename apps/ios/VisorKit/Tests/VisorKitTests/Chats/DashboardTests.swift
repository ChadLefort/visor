import Foundation
import Testing

@testable import VisorKit

@Test func theDemoDashboardSaysWhatAChatWaitsOn() throws {
  let dashboard = try JSONDecoder().decode(Dashboard.self, from: fixture("dashboard.json"))

  #expect(dashboard.conversation("TEST-428")?.status == .approval)
}

@Test func messagesTakeSidesOnlyWhenVisorSaysSo() throws {
  let captured = String(decoding: try fixture("dashboard.json"), as: UTF8.self)
  let appearance = #""appearance":{"theme":"one-dark","custom":[]}"#
  let sides = captured.replacingOccurrences(
    of: appearance, with: #""appearance":{"theme":"one-dark","custom":[],"messageSides":true}"#)

  #expect(captured.contains(appearance))
  #expect(try JSONDecoder().decode(Dashboard.self, from: Data(captured.utf8)).messageSides == false)
  #expect(try JSONDecoder().decode(Dashboard.self, from: Data(sides.utf8)).messageSides == true)
}
