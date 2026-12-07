import SwiftUI

extension View {
  func pageTitle(_ title: String, more: String? = nil, subtitle: String? = nil) -> some View {
    pageTitle(title, more: more, subtitle: subtitle, menu: Optional<EmptyView>.none)
  }

  func pageTitle(_ title: String, more: String? = nil, subtitle: String? = nil, menu: (some View)?) -> some View {
    navigationTitle(title)
      .toolbar(removing: .title)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          if let menu {
            Menu {
              menu
            } label: {
              HStack(spacing: 4) {
                PageTitleText(title: title, more: more, subtitle: subtitle)
                Image(systemName: "chevron.down").font(.caption.weight(.semibold)).foregroundStyle(Palette.dim)
              }
            }
            .accessibilityLabel(title)
          } else {
            PageTitleText(title: title, more: more, subtitle: subtitle)
              .accessibilityElement(children: .combine)
              .accessibilityAddTraits(.isHeader)
          }
        }
        .sharedBackgroundVisibility(.hidden)
      }
  }
}

private struct PageTitleText: View {
  static let most: CGFloat = 190

  let title: String
  let more: String?
  let subtitle: String?

  var body: some View {
    CappedWidth(most: Self.most) {
      VStack(alignment: .leading, spacing: 0) {
        LateTail(most: Self.most) {
          Text(title)

          if let more, !more.isEmpty { Text(" \(more)") }
        }
        .font(.mono(17, weight: .semibold))
        .foregroundStyle(Palette.text)

        if let subtitle, !subtitle.isEmpty {
          CappedWidth(most: Self.most) { Text(subtitle).font(.caption).foregroundStyle(Palette.dim) }
            .frame(width: 0, alignment: .leading)
        }
      }
      .lineLimit(1)
    }
  }
}
// oxlint-disable-next-line visor/comments
// The bar keeps the width it measured during a push, so text that arrives later draws past it without adding any.
private struct LateTail: Layout {
  let most: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    subviews.first?.sizeThatFits(proposal) ?? .zero
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    guard let first = subviews.first else { return }

    let width = first.sizeThatFits(proposal).width

    first.place(at: bounds.origin, proposal: proposal)
    subviews.dropFirst().first?.place(
      at: CGPoint(x: bounds.minX + width, y: bounds.minY),
      proposal: ProposedViewSize(width: max(most - width, 0), height: bounds.height))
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
