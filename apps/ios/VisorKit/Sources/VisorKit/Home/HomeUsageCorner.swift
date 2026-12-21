import Foundation

public enum HomeUsageCorner: String, CaseIterable, Sendable, Identifiable {
  case off
  case topLeft = "top-left"
  case topRight = "top-right"

  public var id: String { rawValue }

  public var label: String { Contract.shared.home.usageCornerLabels[rawValue] ?? rawValue }

  public static var standard: HomeUsageCorner {
    HomeUsageCorner(rawValue: Contract.shared.home.usageCorner) ?? .topRight
  }

  public init(saved: String?) { self = saved.flatMap(HomeUsageCorner.init(rawValue:)) ?? .standard }
}
