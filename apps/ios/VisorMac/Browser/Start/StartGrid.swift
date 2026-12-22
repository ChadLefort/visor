import SwiftUI

struct StartGrid: Layout {
  let least: CGFloat
  let gap: CGSize

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? least

    return CGSize(width: width, height: place(subviews, width: width).map(\.maxY).max() ?? 0)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    for (subview, frame) in zip(subviews, place(subviews, width: bounds.width)) {
      subview.place(
        at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY), proposal: ProposedViewSize(frame.size))
    }
  }

  private func place(_ subviews: Subviews, width: CGFloat) -> [CGRect] {
    let columns = max(1, Int((width + gap.width) / (least + gap.width)))
    let column = (width - gap.width * CGFloat(columns - 1)) / CGFloat(columns)
    var frames: [CGRect] = []
    var top: CGFloat = 0

    for line in stride(from: 0, to: subviews.count, by: columns) {
      let row = subviews[line..<min(line + columns, subviews.count)]
      let height = row.map { $0.sizeThatFits(ProposedViewSize(width: column, height: nil)).height }.max() ?? 0

      for at in 0..<row.count {
        frames.append(CGRect(x: CGFloat(at) * (column + gap.width), y: top, width: column, height: height))
      }

      top += height + gap.height
    }

    return frames
  }
}
