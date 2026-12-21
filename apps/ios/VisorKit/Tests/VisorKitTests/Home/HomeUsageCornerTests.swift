import Testing

@testable import VisorKit

@Test func theUsageRingCornersAreTheServers() {
  #expect(HomeUsageCorner.allCases.map(\.rawValue) == Contract.shared.home.usageCorners)
  #expect(HomeUsageCorner(saved: nil) == .standard)
  #expect(HomeUsageCorner(saved: "bottom-left") == .standard)
}
