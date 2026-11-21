import Observation
import SwiftUI
import VisorKit

/// The theme the app draws with. The app sets it, following Visor's theme or the phone's own pick,
/// and keeps it in the app group so the widgets and Live Activity draw in it too.
@Observable
final class ThemeStore {
  static let shared = ThemeStore()

  private(set) var theme: VisorTheme

  private static let key = "theme"

  private static var defaults: UserDefaults? {
    (Bundle.main.object(forInfoDictionaryKey: "VisorAppGroup") as? String).flatMap(UserDefaults.init(suiteName:))
  }

  init() {
    theme =
      Self.defaults?.data(forKey: Self.key).flatMap { try? JSONDecoder().decode(VisorTheme.self, from: $0) }
      ?? .oneDark
  }

  /// Draws with a theme from now on, and says whether it changed.
  @discardableResult
  func apply(_ next: VisorTheme) -> Bool {
    guard next != theme else { return false }

    theme = next
    Self.defaults?.set(try? JSONEncoder().encode(next), forKey: Self.key)

    return true
  }

  func color(_ key: String, fallback: UInt32) -> Color {
    theme.palette[key].flatMap(Color.init(hexString:)) ?? Color(hex: fallback)
  }
}

/// Visor's colors in the current theme, from the design system's palette keys.
enum Palette {
  private static var store: ThemeStore { .shared }

  static var bg: Color { store.color("bg", fallback: 0x1B1F24) }
  static var sidebar: Color { store.color("sidebar", fallback: 0x21252B) }
  static var panel: Color { store.color("panel", fallback: 0x282C34) }
  static var panelDark: Color { store.color("panelDark", fallback: 0x23272E) }
  static var panelLight: Color { store.color("panelLight", fallback: 0x30333A) }
  static var border: Color { store.color("border", fallback: 0x3A404A) }
  static var borderSubtle: Color { store.color("borderSubtle", fallback: 0x30353E) }
  static var text: Color { store.color("text", fallback: 0xECEEF2) }
  static var muted: Color { store.color("muted", fallback: 0xAFB6C5) }
  static var dim: Color { store.color("dim", fallback: 0x9199A8) }
  static var accent: Color { store.color("accent", fallback: 0x4EC9B0) }
  static var blue: Color { store.color("blue", fallback: 0x569CD6) }
  static var cyan: Color { store.color("cyan", fallback: 0x9CDCFD) }
  static var green: Color { store.color("green", fallback: 0x73C991) }
  static var yellow: Color { store.color("yellow", fallback: 0xDCDCAA) }
  static var orange: Color { store.color("orange", fallback: 0xFFB86C) }
  static var red: Color { store.color("red", fallback: 0xFF8E87) }
  static var purple: Color { store.color("purple", fallback: 0xDDB5F2) }
  static var string: Color { store.color("string", fallback: 0xCE9178) }

  static var hover: Color { panel.mix(with: text, by: 0.04) }
  static var active: Color { panel.mix(with: text, by: 0.08) }
  static var accentSoft: Color { accent.opacity(0.12) }

  /// Text on the accent: the dark ground on a light accent, white on a dark one.
  static var onAccent: Color {
    let hex = store.theme.palette["accent"] ?? "#4ec9b0"
    let value = UInt32(hex.dropFirst(), radix: 16) ?? 0
    let luminance =
      0.299 * Double((value >> 16) & 0xFF) + 0.587 * Double((value >> 8) & 0xFF) + 0.114 * Double(value & 0xFF)

    return luminance > 140 ? Color(hex: 0x1B1F24) : .white
  }

  /// The model provider's mark, Anthropic's clay, in every theme.
  static let clay = Color(hex: 0xD97757)
}

extension Color {
  init(hex: UInt32, opacity: Double = 1) {
    self.init(
      .sRGB,
      red: Double((hex >> 16) & 0xFF) / 255,
      green: Double((hex >> 8) & 0xFF) / 255,
      blue: Double(hex & 0xFF) / 255,
      opacity: opacity
    )
  }

  init?(hexString: String) {
    guard let value = UInt32(hexString.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) else {
      return nil
    }

    self.init(hex: value)
  }
}

extension Font {
  /// Keys, model names, code and headings, in JetBrains Mono, scaling with Dynamic Type.
  static func mono(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
    .custom(Fonts.mono, size: size).weight(weight)
  }
}

extension Palette {
  /// Glass tinted with the theme's panel colour, so chrome keeps the theme's identity through it.
  static var glass: Glass { .regular.tint(panel.opacity(0.45)) }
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
