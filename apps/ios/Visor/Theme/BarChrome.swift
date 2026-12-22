import SwiftUI
import UIKit

extension View {
  func controlGlass(in shape: some Shape, tint: Color? = nil, interactive: Bool = true) -> some View {
    modifier(ControlGlass(shape: shape, tint: tint, interactive: interactive))
  }
}

private struct ControlGlass<S: Shape>: ViewModifier {
  let shape: S
  let tint: Color?
  let interactive: Bool
  @Environment(\.accessibilityReduceTransparency) private var plain
  @Environment(\.glassDepth) private var depth
  @Environment(\.colorScheme) private var scheme

  func body(content: Content) -> some View {
    let level = GlassLook.shared.level.drawn(plain: plain)

    content
      .environment(\.glassDepth, depth + 1)
      .background {
        if level == .solid {
          shape.fill(GlassLevel.solid(depth: depth)).overlay { shape.fill(tint ?? .clear) }
        }
      }
      .glassEffect(level.control(tint: tint, interactive: interactive), in: shape)
      .overlay { if level == .solid { shape.stroke(GlassLevel.edge(scheme)).allowsHitTesting(false) } }
  }
}

extension BrandMark {
  // oxlint-disable-next-line visor/comments -- the tab bar draws an image at its own size
  // The tab bar draws an image at its own size, and the asset's is smaller than an SF Symbol's.
  var tabIcon: Image {
    let mark = UIImage(named: rawValue) ?? UIImage()
    let side: CGFloat = 24
    let fitted = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in
      let scale = min(side / mark.size.width, side / mark.size.height) * 0.85
      let size = CGSize(width: mark.size.width * scale, height: mark.size.height * scale)

      mark.draw(in: CGRect(origin: CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2), size: size))
    }

    return Image(uiImage: fitted.withRenderingMode(.alwaysTemplate))
  }
}

enum Chrome {
  static func styleSegments() {
    let control = UISegmentedControl.appearance()

    control.selectedSegmentTintColor = UIColor { _ in UIColor(Palette.bg) }
    control.setTitleTextAttributes([.foregroundColor: UIColor { _ in UIColor(Palette.accent) }], for: .selected)
    control.setTitleTextAttributes([.foregroundColor: UIColor { _ in UIColor(Palette.text) }], for: .normal)
  }
}

struct PageTitleBar<TitleMenu: View>: ViewModifier {
  let title: String
  let more: String?
  let subtitle: String?
  let menu: TitleMenu?

  func body(content: Content) -> some View {
    content
      .navigationTitle(title)
      .toolbar(removing: .title)
      .barItems {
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
// oxlint-disable-next-line visor/comments -- the navigation bar keeps the width it measured during a push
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

// oxlint-disable-next-line visor/comments -- a leading toolbar item gets only its proposed width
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
