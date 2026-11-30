import SwiftUI

extension View {
  func pageTitle(_ title: String, subtitle: String? = nil) -> some View {
    navigationTitle(title)
      .toolbar(removing: .title)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          CappedWidth(most: 210) {
            VStack(alignment: .leading, spacing: 0) {
              Text(title).font(.mono(17, weight: .semibold)).foregroundStyle(Palette.text)

              // oxlint-disable-next-line visor/comments
              // The bar sizes the item before a late subtitle (a board name) arrives during a push and centers
              // the wider text on that stale width, over the back button. Taking no width of its own, the
              // subtitle draws from the leading edge and the item stays the title's width.
              if let subtitle, !subtitle.isEmpty {
                CappedWidth(most: 210) { Text(subtitle).font(.caption).foregroundStyle(Palette.dim) }
                  .frame(width: 0, alignment: .leading)
              }
            }
            .lineLimit(1)
          }
          .accessibilityElement(children: .combine)
          .accessibilityAddTraits(.isHeader)
        }
        .sharedBackgroundVisibility(.hidden)
      }
  }
}

// oxlint-disable-next-line visor/comments
// A leading toolbar item gets only the width it's proposed, which leaves a Text a few letters, so this takes
// the title's own width, up to a cap that leaves the bar's buttons room, and truncates past it.
private struct CappedWidth: Layout {
  let most: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    guard let child = subviews.first else { return .zero }

    let width = min(child.sizeThatFits(.unspecified).width, most)

    return child.sizeThatFits(ProposedViewSize(width: width, height: proposal.height))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
  }
}
