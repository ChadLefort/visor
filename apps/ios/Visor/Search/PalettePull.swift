import SwiftUI

// oxlint-disable-next-line visor/comments
// Go to's field growing out of the Dynamic Island as the title bar is pulled, the way the system's own search
// drops in. The island is 126 by 37 points, 11 below the screen's top.
struct PalettePullBar: View {
  let pull: CGFloat

  var body: some View {
    GeometryReader { geometry in
      let grown = min(pull, 1)
      let eased = 1 - pow(1 - grown, 3)
      let stretch = 1 + 0.06 * min(max(pull - 1, 0), 0.6)
      let width = 126 + (geometry.size.width - 24 - 126) * eased
      let height = 37 + (54 - 37) * eased
      let top = 11 + (Self.statusBar + 8 - 11) * eased

      HStack(spacing: 10) {
        Image(systemName: "command").foregroundStyle(Palette.accent)
        Text("Go to a page, chat or ticket").foregroundStyle(Palette.dim).lineLimit(1)
        Spacer(minLength: 0)
      }
      .padding(.horizontal, 16)
      .opacity(max(0, eased - 0.35) / 0.65)
      .frame(width: width, height: height)
      .background(Color.black.mix(with: Palette.panel, by: eased), in: .rect(cornerRadius: height / 2))
      .overlay { RoundedRectangle(cornerRadius: height / 2).strokeBorder(Palette.border.opacity(eased)) }
      .scaleEffect(x: stretch, y: 1 / stretch, anchor: .top)
      .position(x: geometry.size.width / 2, y: top + height / 2)
    }
    .ignoresSafeArea()
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  private static var statusBar: CGFloat {
    UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.safeAreaInsets.top
      ?? 59
  }
}
