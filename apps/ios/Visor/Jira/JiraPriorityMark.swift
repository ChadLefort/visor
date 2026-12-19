import SwiftUI

struct JiraPriorityMark: View {
  let priority: String

  var body: some View {
    if let mark {
      Image(systemName: mark.symbol).font(.system(size: 11, weight: .bold)).foregroundStyle(mark.tint)
        .frame(width: 14)
        .accessibilityHidden(true)
    }
  }

  private var mark: (symbol: String, tint: Color)? {
    switch priority.lowercased() {
    case "highest", "blocker", "critical": ("chevron.up.2", Palette.red)
    case "high", "major": ("chevron.up", Palette.red)
    case "medium": ("equal", Palette.orange)
    case "low", "minor": ("chevron.down", Palette.blue)
    case "lowest", "trivial": ("chevron.down.2", Palette.blue)
    default: nil
    }
  }
}
