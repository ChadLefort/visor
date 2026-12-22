import SwiftUI

struct SectionHeading<Icon: View>: View {
  let title: String
  let count: Int
  var counting = "todos"
  @ViewBuilder let icon: () -> Icon

  var body: some View {
    HStack(spacing: Space.xs) {
      icon()
      Text(title).lineLimit(1)
      CountBubble(note: count.formatted()).accessibilityHidden(true)
    }
    .font(.system(size: 14, weight: .semibold))
    .foregroundStyle(Palette.muted)
    .padding(.horizontal, Space.xxs)
    .accessibilityElement(children: .combine)
    .accessibilityLabel("\(title), \(count) \(counting)")
    .accessibilityAddTraits(.isHeader)
  }
}

struct FoldChevron: View {
  let open: Bool

  var body: some View {
    Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold))
      .rotationEffect(.degrees(open ? 90 : 0))
      .accessibilityHidden(true)
  }
}

extension SectionHeading where Icon == EmptyView {
  init(title: String, count: Int, counting: String = "todos") {
    self.init(title: title, count: count, counting: counting) { EmptyView() }
  }
}
