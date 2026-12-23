import SwiftUI

// oxlint-disable-next-line visor/comments -- a SwiftUI List masks rows and drops drags on iOS
/// Every list of swipeable rows scrolls in this rather than a `List`: a `List` masks each row to its card, which
/// cuts a swiped row square at the card's edge, and its rows' drop destinations never receive a drag on iOS.
struct CardList<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 0) {
        content
      }
      .padding(.horizontal, 16)
      .padding(.bottom, 24)
    }
    .swipeActionsContainer()
    .scrollEdgeFades()
    .screenBackground()
  }
}

struct RowChevron: View {
  var body: some View {
    Image(systemName: "chevron.right")
      .font(.footnote.weight(.semibold))
      .foregroundStyle(Palette.dim)
      .accessibilityHidden(true)
  }
}
