import SwiftUI

struct PalettePullBar: View {
  let pull: CGFloat

  var body: some View {
    let shown = min(pull, 1)

    HStack(spacing: 10) {
      Image(systemName: "command").foregroundStyle(Palette.accent)
      Text("Go to a page, chat or ticket").foregroundStyle(Palette.dim)
      Spacer(minLength: 0)
    }
    .padding(.horizontal, 16)
    .frame(height: 54)
    .background(Palette.panel, in: .rect(cornerRadius: 28))
    .overlay { RoundedRectangle(cornerRadius: 28).strokeBorder(Palette.border) }
    .padding(.horizontal, 12)
    .padding(.top, 8)
    .scaleEffect(0.82 + 0.18 * shown, anchor: .top)
    .offset(y: -70 + 70 * shown + 18 * max(pull - 1, 0))
    .opacity(shown)
    .frame(maxHeight: .infinity, alignment: .top)
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

struct PaletteGlow: View {
  let pull: CGFloat
  let open: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var flare = false

  var body: some View {
    let strength = flare ? 1 : min(pull, 1) * 0.8
    let colors = [Palette.accent, Palette.blue, Palette.purple, Palette.red, Palette.yellow, Palette.accent]

    ZStack {
      ContainerRelativeShape()
        .strokeBorder(AngularGradient(colors: colors, center: .center), lineWidth: 10)
        .blur(radius: 14)
      ContainerRelativeShape()
        .strokeBorder(AngularGradient(colors: colors, center: .center), lineWidth: 3)
        .blur(radius: 2)
    }
    .opacity(reduceMotion ? 0 : strength)
    .ignoresSafeArea()
    .allowsHitTesting(false)
    .accessibilityHidden(true)
    .onChange(of: open) { _, opened in
      guard opened, pull > 0 || !flare else { return }

      flare = true
      withAnimation(.easeOut(duration: 0.7).delay(0.15)) { flare = false }
    }
  }
}
