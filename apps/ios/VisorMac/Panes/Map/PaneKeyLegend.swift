import SwiftUI
import VisorKit

struct PaneKeyLegend: View {
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    PaneLegendFlow(across: 18, down: 8) {
      ForEach(Self.entries(keyboard.preferences.keys), id: \.label) { entry in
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

  static func entries(_ keys: KeyMap) -> [(keys: String, label: String)] {
    let toggle = keys.labels("panes.map").first ?? "`"

    return [
      ("1–\(PaneLimits.shared.panes)", "Jump to pane"),
      ("h j k l · arrows", "Move selection"),
      ("↵", "Focus pane"),
      ("n", "Split right"),
      ("N", "Split down"),
      ("d", "Close"),
      ("m", "Maximize"),
      ("f", "Float or dock"),
      ("r", "Change content"),
      ("w", "New tab"),
      ("\(toggle) · Esc", "Close map"),
    ]
  }
}

struct PaneLegendFlow: Layout {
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
