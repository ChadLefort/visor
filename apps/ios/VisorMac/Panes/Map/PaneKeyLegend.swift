import SwiftUI
import VisorKit

struct PaneKeyLegend: View {
  var body: some View {
    PaneLegendFlow(across: 18, down: 8) {
      ForEach(Self.entries(Keyboard.shared.preferences.keys), id: \.label) { entry in
        HStack(spacing: 7) {
          Text(entry.keys)
            .font(.system(size: 11.5, weight: .medium))
            .foregroundStyle(Palette.text)
            .padding(.horizontal, 7)
            .padding(.vertical, 4)
            .background(Palette.text.opacity(0.08), in: .rect(cornerRadius: 6, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: 6, style: .continuous).strokeBorder(Palette.text.opacity(0.12)) }

          Text(entry.label)
        }
        .fixedSize()
        .accessibilityElement(children: .combine)
      }
    }
    .font(.system(size: 12.5))
    .foregroundStyle(Palette.muted)
  }

  private static func entries(_ keys: KeyMap) -> [(keys: String, label: String)] {
    let one: [(String, String)] = [
      ("panes.split-right", "Split right"), ("panes.split-down", "Split down"), ("panes.close", "Close pane"),
    ]
    let more: [(String, String)] = [
      ("panes.maximize", "Maximize pane"), ("panes.new-workspace", "New workspace"), ("panes.map", "This map"),
    ]
    let steps = ["panes.previous", "panes.next"].compactMap { keys.labels($0).first }
    let arrows = ["left", "right", "up", "down"].compactMap { chord("panes.focus-\($0)", keys) }
    let numbers = (1...PaneLimits.shared.panes).compactMap { chord("panes.go-\($0)", keys) }
    var entries = one.compactMap { id, label in keys.labels(id).first.map { ($0, label) } }

    if steps.count == 2 { entries.append((steps.joined(separator: " "), "Previous, next")) }

    if arrows.count == 4, let held = sharedHeld(arrows), arrows.allSatisfy({ $0.key.hasPrefix("Arrow") }) {
      entries.append(("\(held) arrows", "Move focus"))
    }

    if numbers.count == PaneLimits.shared.panes, let held = sharedHeld(numbers),
      numbers.map(\.key) == (1...numbers.count).map(String.init)
    {
      entries.append(("\(held)1 to \(numbers.count)", "Go to pane"))
    }

    return entries + more.compactMap { id, label in keys.labels(id).first.map { ($0, label) } }
  }

  private static func chord(_ id: String, _ keys: KeyMap) -> KeyChord? {
    keys.sequences(id).first { $0.count == 1 }?.first
  }

  private static func sharedHeld(_ chords: [KeyChord]) -> String? {
    let held = Set(chords.map { $0.caps.dropLast().joined() })

    return held.count == 1 ? held.first : nil
  }
}

private struct PaneLegendFlow: Layout {
  let across: Double
  let down: Double

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let rows = rows(subviews, width: proposal.width ?? .infinity)

    return CGSize(
      width: rows.map(\.width).max() ?? 0,
      height: rows.map(\.height).reduce(0, +) + down * Double(max(rows.count - 1, 0)))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    var top = bounds.minY

    for row in rows(subviews, width: bounds.width) {
      var leading = bounds.midX - row.width / 2

      for index in row.items {
        let size = subviews[index].sizeThatFits(.unspecified)

        subviews[index].place(
          at: CGPoint(x: leading, y: top + (row.height - size.height) / 2), proposal: ProposedViewSize(size))
        leading += size.width + across
      }

      top += row.height + down
    }
  }

  private struct Row {
    var items: [Int] = []
    var width = 0.0
    var height = 0.0
  }

  private func rows(_ subviews: Subviews, width: Double) -> [Row] {
    var rows = [Row()]

    for index in subviews.indices {
      let size = subviews[index].sizeThatFits(.unspecified)
      let wider = rows[rows.count - 1].width + (rows[rows.count - 1].items.isEmpty ? 0 : across) + size.width

      if wider > width, !rows[rows.count - 1].items.isEmpty {
        rows.append(Row(items: [index], width: size.width, height: size.height))
      } else {
        rows[rows.count - 1].items.append(index)
        rows[rows.count - 1].width = wider
        rows[rows.count - 1].height = max(rows[rows.count - 1].height, size.height)
      }
    }

    return rows.filter { !$0.items.isEmpty }
  }
}
