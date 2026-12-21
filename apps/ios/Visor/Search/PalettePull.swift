import SwiftUI

// oxlint-disable-next-line visor/comments -- the Dynamic Island's size and the metaball blur trick
// Go to's field dripping out of the Dynamic Island as the title bar is pulled, joined to it by a liquid neck
// until it's pulled clear, the way the system's search drops in. The neck is the metaball trick: both shapes
// blurred, then cut at half opacity. The island is 126 by 37 points, 11 below the screen's top.
struct PalettePullBar: View {
  let pull: CGFloat

  var body: some View {
    GeometryReader { geometry in
      let shape = Self.shape(pull: pull, width: geometry.size.width)
      let detached = min(max((pull - 0.55) / 0.35, 0), 1)

      ZStack(alignment: .topLeading) {
        Canvas { context, _ in
          context.addFilter(.alphaThreshold(min: 0.5, color: .black))
          context.addFilter(.blur(radius: 7))
          context.drawLayer { layer in
            layer.fill(Capsule().path(in: Self.island(width: geometry.size.width)), with: .color(.black))
            layer.fill(Capsule().path(in: shape), with: .color(.black))
          }
        }

        HStack(spacing: 10) {
          Image(systemName: "command").foregroundStyle(Palette.accent)
          Text("Go to a page, chat or ticket").foregroundStyle(Palette.dim).lineLimit(1)
          Spacer(minLength: 0)
        }
        .padding(.horizontal, 16)
        .frame(width: shape.width, height: shape.height)
        .background(Palette.panel, in: .capsule)
        .overlay { Capsule().strokeBorder(Palette.border) }
        .opacity(detached)
        .offset(x: shape.minX, y: shape.minY)
      }
    }
    .ignoresSafeArea()
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  private static func island(width: CGFloat) -> CGRect {
    CGRect(x: (width - 126) / 2, y: 11, width: 126, height: 37)
  }

  private static func shape(pull: CGFloat, width: CGFloat) -> CGRect {
    let grown = min(pull, 1)
    let eased = 1 - pow(1 - grown, 3)
    let swell = sin(grown * .pi) * 0.12
    let extra = min(max(pull - 1, 0), 0.6)
    let fieldWidth = width - 24
    let shapeWidth = (60 + (fieldWidth - 60) * eased) * (1 + 0.04 * extra)
    let shapeHeight = (30 + 24 * eased) * (1 + swell) * (1 - 0.06 * extra)
    let top = 11 + 37 * (1 - eased) * 0.2 + (statusBar + 8 - 11) * eased + 14 * extra

    return CGRect(x: (width - shapeWidth) / 2, y: top, width: shapeWidth, height: shapeHeight)
  }

  private static var statusBar: CGFloat {
    UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.safeAreaInsets.top
      ?? 59
  }
}

struct IslandBubble: ViewModifier {
  let grown: Bool

  func body(content: Content) -> some View {
    content
      .scaleEffect(grown ? 1 : 0.32, anchor: .top)
      .offset(y: grown ? 0 : -52)
      .opacity(grown ? 1 : 0)
      .blur(radius: grown ? 0 : 6)
  }
}
