import Observation
import SwiftUI
import VisorKit

/// The theme the app draws with. The app sets it, following Visor's theme or the phone's own pick,
/// and keeps it in the app group so the widgets draw in it too.
@Observable
final class ThemeStore {
  static let shared = ThemeStore()

  private(set) var theme = AppGroup.theme ?? .oneDark

  @discardableResult
  func apply(_ next: VisorTheme) -> Bool {
    guard next != theme else { return false }

    theme = next
    AppGroup.save(next)

    return true
  }

  /// Takes up the theme the app saved last. The widget extension's process outlives a change of
  /// theme in the app, so its Live Activities ask each time they draw.
  func reload() {
    if let saved = AppGroup.theme, saved != theme { theme = saved }
  }

  func color(_ key: String) -> Color { Color(key, in: theme) }
}

/// Visor's colors in the current theme, from the design system's palette keys.
enum Palette {
  private static var store: ThemeStore { .shared }

  static var bg: Color { store.color("bg") }
  static var panel: Color { store.color("panel") }
  static var panelDark: Color { store.color("panelDark") }
  static var panelLight: Color { store.color("panelLight") }
  static var border: Color { store.color("border") }
  static var borderSubtle: Color { store.color("borderSubtle") }
  static var text: Color { store.color("text") }
  static var muted: Color { store.color("muted") }
  static var dim: Color { store.color("dim") }
  static var accent: Color { store.color("accent") }
  static var blue: Color { store.color("blue") }
  static var cyan: Color { store.color("cyan") }
  static var teal: Color { store.color("teal") }
  static var green: Color { store.color("green") }
  static var yellow: Color { store.color("yellow") }
  static var orange: Color { store.color("orange") }
  static var red: Color { store.color("red") }
  static var purple: Color { store.color("purple") }
  static var string: Color { store.color("string") }

  /// The colour a palette key names, like one the contract gives a stage.
  static func named(_ key: String) -> Color { store.color(key) }

  static var active: Color { panel.mix(with: text, by: 0.08) }
  static var accentSoft: Color { accent.opacity(0.12) }

  static var onAccent: Color { Color(hexString: store.theme.onAccent) ?? .white }

  /// Glass tinted with the theme's panel colour, so chrome keeps the theme's identity through it.
  static var glass: Glass { .regular.tint(panel.opacity(0.45)) }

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
    guard let rgb = RGB(hex: hexString) else { return nil }

    self.init(.sRGB, red: Double(rgb.red) / 255, green: Double(rgb.green) / 255, blue: Double(rgb.blue) / 255)
  }

  /// A palette key's colour in a theme, or One Dark's for a key a theme the owner made leaves out.
  init(_ key: String, in theme: VisorTheme) {
    self = theme.hex(key).flatMap(Color.init(hexString:)) ?? .clear
  }
}
