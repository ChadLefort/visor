import SwiftUI

extension Font {
  static func mono(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
    .custom(Fonts.mono, size: size).weight(weight)
  }
}

extension View {
  func composerSurface() -> some View {
    glassEffect(Palette.glass.interactive(), in: .rect(cornerRadius: 26))
  }

  func panel(radius: CGFloat = 16) -> some View {
    background(Palette.panel, in: .rect(cornerRadius: radius))
  }
}

struct TintedIcon: View {
  let symbol: String
  let tint: Color
  var size: CGFloat = 28
  var mark: String?

  var body: some View {
    Group {
      if let mark {
        Image(mark).resizable().scaledToFit().frame(width: size * 0.56, height: size * 0.56)
      } else {
        Image(systemName: symbol).font(.system(size: size * 0.5, weight: .medium))
      }
    }
    .foregroundStyle(tint)
    .frame(width: size, height: size)
    .background(tint.opacity(0.16), in: .rect(cornerRadius: size * 0.28))
  }
}

extension View {
  func composerFade() -> some View {
    background(alignment: .bottom) {
      VStack(spacing: 0) {
        LinearGradient(colors: [Palette.bg.opacity(0), Palette.bg], startPoint: .top, endPoint: .bottom)
          .frame(height: 44)
        Palette.bg
      }
      .padding(.top, -44)
      .ignoresSafeArea(edges: .bottom)
      .allowsHitTesting(false)
    }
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

struct Wordmark: View {
  var size: CGFloat = 22

  var body: some View {
    Text("VISOR")
      .font(.mono(size, weight: .thin))
      .tracking(size * 0.14)
      .foregroundStyle(Palette.text)
      .accessibilityLabel("Visor")
  }
}

extension View {
  func pinnedBar<Bar: View>(_ edge: VerticalEdge, inset: Bool = true, @ViewBuilder _ bar: () -> Bar) -> some View {
    let content = bar()

    return safeAreaBar(edge: edge) {
      if inset {
        content
          .padding(.horizontal, 16)
          .padding(.vertical, 6)
      } else {
        content
      }
    }
    .modifier(EdgeUnderBar(edge: edge))
  }

  func screenBackground() -> some View {
    background { Palette.bg.ignoresSafeArea() }
  }

  func listScreen() -> some View {
    modifier(ListScreen())
  }
}

private struct ListScreen: ViewModifier {
  func body(content: Content) -> some View {
    content
      .modifier(EdgeUnderBar(edge: .top))
      .scrollContentBackground(.hidden)
      .listSectionSpacing(.compact)
      .contentMargins(.top, 8, for: .scrollContent)
      .screenBackground()
  }
}

// oxlint-disable-next-line visor/comments
// A hard top edge frosts behind a bar's controls, so rows never show between them, but it draws its band and
// rule even with nothing under the bar, so it stays hidden until the content scrolls under.
private struct EdgeUnderBar: ViewModifier {
  let edge: VerticalEdge
  @State private var atTop = true

  func body(content: Content) -> some View {
    if edge == .top {
      content
        .onScrollGeometryChange(for: Bool.self) {
          $0.contentOffset.y + $0.contentInsets.top < 1
        } action: {
          atTop = $1
        }
        .scrollEdgeEffectStyle(.hard, for: .top)
        .scrollEdgeEffectHidden(atTop, for: .top)
    } else {
      content.scrollEdgeEffectStyle(.soft, for: .bottom)
    }
  }
}
