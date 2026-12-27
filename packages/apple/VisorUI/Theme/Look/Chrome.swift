import SwiftUI

extension View {
  func composerSurface() -> some View {
    controlGlass(in: .rect(cornerRadius: 26))
  }
}

enum BrandMark: String {
  case github = "Provider-Github"
  case jira = "Brand-Jira"
  case google = "Provider-Google"
  case bot = "Icon-Bot"
  case code = "Icon-FolderCode"
  case heartbeat = "Icon-HeartPulse"
  case work = "Icon-FolderGit2"

  var name: String {
    switch self {
    case .github: "GitHub"
    case .jira: "Jira"
    case .google: "Google"
    case .bot: "Bot"
    case .code: "Code"
    case .heartbeat: "Heartbeat"
    case .work: "Work"
    }
  }

  var image: Image { Image(rawValue, label: Text(name)) }

  var outlined: Bool { Self.outlined(rawValue) }

  // oxlint-disable-next-line visor/comments -- how tooling/ios/ios-icon-sets.ts names what it draws
  /// The web's line icons, which look small at the size a solid logo is drawn beside SF Symbols.
  static func outlined(_ asset: String) -> Bool { asset.hasPrefix("Icon-") }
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
        let side = size * (mark.outlined ? 0.75 : 0.6)

        mark.image.resizable().scaledToFit().frame(width: side, height: side)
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

  func listScreen() -> some View {
    modifier(ListScreen())
  }
}

private struct ListScreen: ViewModifier {
  func body(content: Content) -> some View {
    content
      .scrollContentBackground(.hidden)
      .compactSections()
      .contentMargins(.top, 8, for: .scrollContent)
      .contentMargins(.bottom, 32, for: .scrollContent)
      .scrollEdgeFades()
      .screenBackground()
  }
}
