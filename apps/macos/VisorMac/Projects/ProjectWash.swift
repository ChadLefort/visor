import SwiftUI
import VisorKit

extension Project {
  func wash(_ share: Double) -> Color? { tint?.opacity(share) }
}
