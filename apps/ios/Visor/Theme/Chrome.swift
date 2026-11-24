import SwiftUI

extension Font {
  /// Keys, model names, code and headings, in JetBrains Mono, scaling with Dynamic Type.
  static func mono(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
    .custom(Fonts.mono, size: size).weight(weight)
  }
}

extension View {
  /// A composer's card: the theme's glass, like the dock around it.
  func composerSurface() -> some View {
    glassEffect(Palette.glass.interactive(), in: .rect(cornerRadius: 26))
  }

  /// A card on Visor's flat panel surface, which content sits on under the glass chrome.
  func panel(radius: CGFloat = 16) -> some View {
    background(Palette.panel, in: .rect(cornerRadius: radius))
  }
}

/// An icon in its own theme colour on a soft tile of it, so places and settings tell apart at a glance,
/// as the desktop app colours its sidebar's icons.
struct TintedIcon: View {
  let symbol: String
  let tint: Color
  var size: CGFloat = 28
  /// A brand's template mark from the asset catalog, like GitHub's, in place of the symbol.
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
  /// The page fades out behind a composer and the chips above it, as the web's composer fades it, so
  /// they stay readable over whatever scrolls under them.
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
  /// Segmented pickers mark the chosen segment as the tab bar marks its tab: a dark pill with the
  /// accent, instead of the system's light grey. The colors read the theme each time they draw.
  static func styleSegments() {
    let control = UISegmentedControl.appearance()

    control.selectedSegmentTintColor = UIColor { _ in UIColor(Palette.bg) }
    control.setTitleTextAttributes([.foregroundColor: UIColor { _ in UIColor(Palette.accent) }], for: .selected)
    control.setTitleTextAttributes([.foregroundColor: UIColor { _ in UIColor(Palette.text) }], for: .normal)
  }
}

/// Visor's name as the brand sets it: capitals in a light JetBrains Mono, tracked wide.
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

/// A switch over a large-title list, like Work's filter, as the list's first row: it moves with the
/// title when the list is pulled to refresh, and scrolls away under the bar with it. A pinned bar
/// stays put while a large title moves, so the title would land under it.
struct ListSwitch<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    Section {
      content
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets())
        .listRowSeparator(.hidden)
    }
  }
}

extension View {
  /// A bar pinned to a scrolling screen's edge, on a screen with an inline title (a large-title list
  /// uses `ListSwitch`), like a switch between what it lists or a row of
  /// actions: what scrolls under it fades behind the system's scroll-edge blur, as under the
  /// navigation bar, so nothing shows through its controls or runs into them.
  /// A control like a segmented switch sits plainly on the bar, as the system draws it, inset from
  /// the screen's edges, with no glass of its own to stack on the blur; a bar that lays itself out
  /// passes `inset: false`.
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
    // The soft edge: a hard one on top would cover the navigation bar's large title and blur it.
    .scrollEdgeEffectStyle(.soft, for: edge == .top ? .top : .bottom)
  }

  /// A screen's background, run on under the keyboard, whose rounded corners show what's behind them.
  func screenBackground() -> some View {
    background { Palette.bg.ignoresSafeArea() }
  }

  /// A list or form filling a screen, on the screen's background rather than the system's grey.
  func listScreen() -> some View {
    scrollContentBackground(.hidden).screenBackground()
  }
}
