import SwiftUI
import VisorKit

struct UsageTotals: View {
  let totals: [UsageTotal]

  var body: some View {
    UsageColumns(least: 200, even: true) {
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

struct UsageColumns: PlainLayout {
  let least: CGFloat
  var even = false

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? least

    return CGSize(width: width, height: frames(subviews, width: width).map(\.maxY).max() ?? 0)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    for (card, frame) in zip(subviews, frames(subviews, width: bounds.width)) {
      card.place(frame, in: bounds, height: frame.height)
    }
  }

  private func frames(_ subviews: Subviews, width: CGFloat) -> [CGRect] {
    let gap = Space.md
    let fit = max(1, Int(min(CGFloat(subviews.count), (width + gap) / (least + gap))))
    let columns = even ? (1...fit).last { subviews.count % $0 == 0 } ?? 1 : fit
    let column = max((width - gap * CGFloat(columns - 1)) / CGFloat(columns), 0)
    var frames: [CGRect] = []
    var top: CGFloat = 0

    for start in stride(from: 0, to: subviews.count, by: columns) {
      let row = start..<min(start + columns, subviews.count)
      let height = row.map { subviews[$0].height(at: column) }.max() ?? 0

      frames += row.map {
        CGRect(x: CGFloat($0 - start) * (column + gap), y: top, width: column, height: height)
      }
      top += height + gap
    }

    return frames
  }
}
