import SwiftUI

struct PopoverListFrame<Highlight: Hashable, Rows: View, Footer: View>: View {
  let title: String
  let count: Int
  let width: CGFloat
  let maxHeight: CGFloat
  let highlighted: Highlight?
  @ViewBuilder let rows: Rows
  @ViewBuilder let footer: Footer

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      PopoverHeading(title, note: "\(count)")
        .padding(.horizontal, Space.xs)
        .padding(.top, Space.xs)
        .padding(.bottom, Space.xxs)

      rule

      ScrollViewReader { proxy in
        ScrollView {
          VStack(alignment: .leading, spacing: 0) { rows }
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(maxHeight: maxHeight)
        .fixedSize(horizontal: false, vertical: true)
        .scrollEdgeFades()
        .onChange(of: highlighted) { _, target in
          guard let target else { return }

          withAnimation(DeskMotion.hover) { proxy.scrollTo(target, anchor: .center) }
        }
      }

      rule

      footer
    }
    .frame(width: width)
    .popoverSurface()
    .vimArea(.popover, dims: false)
  }

  private var rule: some View { Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1) }
}

struct PopoverFooterRow: View {
  let symbol: String
  let title: String
  var chosen = false
  let action: () -> Void
  @Environment(VimFocus.self) private var vimFocus

  var body: some View {
    Button(action: action) {
      HStack(spacing: Space.xs) {
        Image(systemName: symbol)
          .font(.system(size: 13, weight: .medium))
          .foregroundStyle(Palette.accent)
        Text(title)
          .font(.desk(.note, weight: .medium))
          .foregroundStyle(Palette.accent)
        Spacer(minLength: 0)
        Image(systemName: "chevron.right")
          .font(.system(size: 11, weight: .semibold))
          .foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, Space.md)
      .frame(height: 40)
      .rowHighlight(chosen: chosen, focused: chosen && vimFocus.showsRing)
    }
    .buttonStyle(.plain)
  }
}
