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

struct SidebarRunLine: View {
  let first: Bool
  let last: Bool

  var body: some View {
    LinearGradient(
      stops: [
        .init(color: Palette.borderStrong.opacity(first ? 0 : 1), location: 0),
        .init(color: Palette.borderStrong, location: 0.5),
        .init(color: Palette.borderStrong.opacity(last ? 0 : 1), location: 1),
      ], startPoint: .top, endPoint: .bottom
    )
    .frame(width: 1)
  }

  static func beside(_ rows: [SidebarRow]) -> [String: SidebarRunLine] {
    var lines: [String: SidebarRunLine] = [:]

    for (at, row) in rows.enumerated() where row.nested {
      lines[row.id] = SidebarRunLine(
        first: at == 0 || !rows[at - 1].nested, last: at == rows.count - 1 || !rows[at + 1].nested)
    }

    return lines
  }
}

struct RunsPill: View {
  private static let dots = 5

  let runs: SidebarRow.Runs
  let toggle: () -> Void

  var body: some View {
    let label = runs.count == 1 ? "1 run" : "\(runs.count) runs"

    Button(action: toggle) {
      HStack(spacing: Space.xxs) {
        if runs.marks.count <= Self.dots {
          ForEach(Array(runs.marks.enumerated()), id: \.offset) { _, mark in
            Circle().fill(mark.dot).frame(width: 7, height: 7)
          }
        } else {
          Image(systemName: "arrow.triangle.branch").font(.system(size: 10, weight: .medium))
          Text(runs.count, format: .number).font(.mono(.note, weight: .medium))
        }

        FoldChevron(open: runs.open)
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

extension RunStanding {
  fileprivate var dot: Color {
    status == .running ? Palette.accent : StatusIcon(status: status, question: asks, unseen: done).color
  }
}
