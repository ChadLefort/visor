import SwiftUI

extension View {
  func pageTitle(_ title: String, subtitle: String? = nil) -> some View {
    pageTitle(title, subtitle: subtitle, menu: Optional<EmptyView>.none)
  }

  func pageTitle(_ title: String, subtitle: String? = nil, menu: (some View)?) -> some View {
    navigationTitle(title)
      .toolbar(removing: .title)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          if let menu {
            Menu {
              menu
            } label: {
              HStack(spacing: 4) {
                PageTitleText(title: title, subtitle: subtitle)
                Image(systemName: "chevron.down").font(.caption.weight(.semibold)).foregroundStyle(Palette.dim)
              }
            }
            .accessibilityLabel(title)
          } else {
            PageTitleText(title: title, subtitle: subtitle)
              .accessibilityElement(children: .combine)
              .accessibilityAddTraits(.isHeader)
          }
        }
        .sharedBackgroundVisibility(.hidden)
      }
  }
}

private struct PageTitleText: View {
  let title: String
  let subtitle: String?

  var body: some View {
    CappedWidth(most: 210) {
      VStack(alignment: .leading, spacing: 0) {
        Text(title).font(.mono(17, weight: .semibold)).foregroundStyle(Palette.text)

        // oxlint-disable-next-line visor/comments
        // The bar keeps the width it measured before a late subtitle, so this one takes none of its own.
        if let subtitle, !subtitle.isEmpty {
          CappedWidth(most: 210) { Text(subtitle).font(.caption).foregroundStyle(Palette.dim) }
            .frame(width: 0, alignment: .leading)
        }
      }
      .lineLimit(1)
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
