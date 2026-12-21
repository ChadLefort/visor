import Testing

@testable import VisorKit

@Test func theUsageRingCornersAreTheServers() {
  #expect(HomeUsageCorner.allCases.map(\.rawValue) == Contract.shared.home.usageCorners)
  #expect(HomeUsageCorner(saved: nil) == HomeUsageCorner(rawValue: Contract.shared.home.usageCorner))
  #expect(HomeUsageCorner(saved: "bottom-left") == .standard)
  #expect(HomeUsageCorner.topLeft.label == "Top left")
}
