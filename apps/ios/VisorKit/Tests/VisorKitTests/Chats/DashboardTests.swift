import Foundation
import Testing

@testable import VisorKit

@Test func theDemoDashboardSaysWhatAChatWaitsOn() throws {
  let dashboard = try JSONDecoder().decode(Dashboard.self, from: fixture("dashboard.json"))

  #expect(dashboard.conversation("TEST-428")?.status == .approval)
}
