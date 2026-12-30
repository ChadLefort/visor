import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI looks for a layout's guides by placing every child again, so these have none
nonisolated protocol PlainLayout: Layout {}

nonisolated extension PlainLayout {
  func explicitAlignment(
    of guide: HorizontalAlignment, in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews,
    cache: inout Cache
  ) -> CGFloat? { nil }

  func explicitAlignment(
    of guide: VerticalAlignment, in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews,
    cache: inout Cache
  ) -> CGFloat? { nil }
}

// oxlint-disable-next-line visor/comments -- a ZStack measures all it holds and looks for its guides before it places it; this stacks whole pages without measuring any first
struct FilledSpace: PlainLayout {
  var anchor = UnitPoint.center

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    proposal.replacingUnspecifiedDimensions(by: .zero)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let at = CGPoint(
      x: bounds.minX + anchor.x * bounds.width, y: bounds.minY + anchor.y * bounds.height)

    for page in subviews { page.place(at: at, anchor: anchor, proposal: ProposedViewSize(bounds.size)) }
  }
}
