import SwiftUI
import VisorKit

struct SidebarRuns: RawRepresentable {
  private var chosen: [String: Bool] = [:]

  init() {}

  init(rawValue: String) {
    for line in rawValue.split(separator: "\n") { chosen[String(line.dropFirst())] = line.first == "+" }
  }

  var rawValue: String {
    chosen.map { "\($0.value ? "+" : "-")\($0.key)" }.sorted().joined(separator: "\n")
  }

  subscript(key: String) -> Bool? {
    get { chosen[key] }
    set { chosen[key] = newValue }
  }
}

struct RunsPill: View {
  let runs: SidebarRow.Runs
  let toggle: () -> Void

  var body: some View {
    let label = runs.count == 1 ? "1 run" : "\(runs.count) runs"

    Button(action: toggle) {
      HStack(spacing: 3) {
        Image(systemName: "arrow.triangle.branch").font(.system(size: 10, weight: .medium))
        Text(runs.count, format: .number).font(.mono(.caption, weight: .medium))
        Image(systemName: "chevron.right").font(.system(size: 8.5, weight: .bold))
          .rotationEffect(.degrees(runs.open ? 90 : 0))
      }
      .foregroundStyle(Palette.muted)
      .padding(.horizontal, 7)
      .frame(height: 20)
      .background(Palette.text.opacity(0.08), in: .capsule)
      .contentShape(.capsule)
    }
    .buttonStyle(RowButtonStyle())
    .hint(runs.open ? "Hide \(label)" : "Show \(label)")
    .accessibilityLabel(label)
    .accessibilityValue(runs.open ? "Expanded" : "Collapsed")
  }
}
