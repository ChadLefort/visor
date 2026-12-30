import SwiftUI

// oxlint-disable-next-line visor/comments -- every list of swipeable rows uses this: a `List` cuts a swiped row square at its card's edge, and its rows never receive a drop on iOS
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
