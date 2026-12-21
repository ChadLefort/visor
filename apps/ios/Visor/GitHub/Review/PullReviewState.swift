import SwiftUI
import VisorKit

extension ReviewerState {
  var label: String {
    switch self {
    case .requested: "Waiting"
    case .approved: "Approved"
    case .changes: "Changes requested"
    case .commented: "Commented"
    }
  }

  var tint: Color {
    switch self {
    case .requested: Palette.yellow
    case .approved: Palette.green
    case .changes: Palette.red
    case .commented: Palette.dim
    }
  }
}
