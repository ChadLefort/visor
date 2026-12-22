import SwiftUI
import VisorKit

struct UsageTotals: View {
  let totals: [UsageTotal]

  var body: some View {
    UsageColumns(count: totals.count, least: 200, even: true) {
      ForEach(totals) { total in
        VStack(alignment: .leading, spacing: Space.xs) {
          Text(total.label).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.muted)

          Text(total.value)
            .font(total.words ? .system(size: 24, weight: .semibold) : .mono(28, weight: .bold))
            .foregroundStyle(Palette.text)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .frame(height: 28)

          Text(total.detail ?? " ").font(.system(size: 14)).foregroundStyle(total.tone.color).lineLimit(1)
            .minimumScaleFactor(0.85)
        }
        .padding(.horizontal, Space.lg)
        .padding(.vertical, 18)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .boardCard()
        .accessibilityElement(children: .combine)
      }
    }
  }

  static func ghost(_ labels: [String]) -> some View {
    UsageTotals(totals: labels.map { UsageTotal(label: $0, value: "$000.00", detail: "+00% on the 30 days before") })
      .ghost(label: "Reading usage")
  }
}

struct UsageColumns<Content: View>: View {
  let count: Int
  let least: CGFloat
  var even = false
  @ViewBuilder let content: Content
  @State private var width: CGFloat = 0

  var body: some View {
    let gap = Space.md
    let fit = max(1, min(count, Int((width + gap) / (least + gap))))
    let columns = even ? (1...fit).last { count % $0 == 0 } ?? 1 : fit

    Grid(horizontalSpacing: gap, verticalSpacing: gap) {
      Group(subviews: content) { cells in
        ForEach(Array(stride(from: 0, to: cells.count, by: columns)), id: \.self) { start in
          GridRow {
            ForEach(cells[start..<min(start + columns, cells.count)]) { $0 }

            ForEach(0..<(start + columns - min(start + columns, cells.count)), id: \.self) { _ in
              Color.clear.gridCellUnsizedAxes(.vertical)
            }
          }
        }
      }
    }
    .frame(maxWidth: .infinity)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
  }
}
