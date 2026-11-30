import SwiftUI

extension View {
  func pageTitle(_ title: String, subtitle: String? = nil) -> some View {
    navigationTitle(title)
      .toolbar(removing: .title)
      .toolbar {
        // oxlint-disable-next-line visor/comments
        // The bar can keep a leading item's first width when its text changes during a push, like a board name
        // arriving, which leaves the wider line hanging off it. A new id makes it a new item, measured again.
        ToolbarItem(id: "title \(title) \(subtitle ?? "")", placement: .topBarLeading) {
          CappedWidth(most: 210) {
            VStack(alignment: .leading, spacing: 0) {
              Text(title).font(.mono(17, weight: .semibold)).foregroundStyle(Palette.text)

              if let subtitle, !subtitle.isEmpty {
                Text(subtitle).font(.caption).foregroundStyle(Palette.dim)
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
