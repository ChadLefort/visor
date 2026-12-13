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

enum BrandMark: String {
  case github = "Provider-Github"
  case jira = "Brand-Jira"
  case google = "Provider-Google"

  var name: String {
    switch self {
    case .github: "GitHub"
    case .jira: "Jira"
    case .google: "Google"
    }
  }

  var image: Image { Image(rawValue, label: Text(name)) }

  // oxlint-disable-next-line visor/comments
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

extension Label where Title == Text, Icon == Image {
  init(_ title: String, mark: BrandMark) {
    self.init {
      Text(title)
    } icon: {
      mark.image
    }
  }
}

struct RowIcon: View {
  let symbol: String
  var size: CGFloat = 28
  var mark: BrandMark?
  var dimmed = false

  var body: some View {
    Group {
      if let mark {
        mark.image.resizable().scaledToFit().frame(width: size * 0.6, height: size * 0.6)
      } else {
        Image(systemName: symbol).font(.system(size: size * 0.6))
      }
    }
    .foregroundStyle(dimmed ? Palette.dim : Palette.muted)
    .frame(width: size, height: size)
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
      .scrollContentBackground(.hidden)
      .listSectionSpacing(.compact)
      .contentMargins(.top, 8, for: .scrollContent)
      .contentMargins(.bottom, 32, for: .scrollContent)
      .screenBackground()
  }
}
