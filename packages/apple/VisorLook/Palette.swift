import Observation
import SwiftUI
import VisorKit

#if canImport(UIKit)
  import UIKit
#endif

/// The theme the app draws with. The app sets it, following Visor's theme or the phone's own pick,
/// and keeps it in the app group so the widgets draw in it too.
@Observable
final class ThemeStore {
  static let shared = ThemeStore()

  private(set) var choice: ThemeChoice
  private(set) var systemLight: Bool
  private(set) var theme: VisorTheme { didSet { resetCache() } }
  @ObservationIgnored private var colors: [String: Color] = [:]
  @ObservationIgnored private var cachedOnAccent: Color?
  #if canImport(UIKit)
    @ObservationIgnored private var uiColors: [String: UIColor] = [:]
  #endif

  private init() {
    let choice = AppGroup.themeChoice
    let light = SystemScheme.light

    self.choice = choice
    systemLight = light
    theme = choice.theme(light: light)
  }

  @discardableResult
  func apply(_ next: ThemeChoice) -> Bool {
    guard next != choice else { return false }

    choice = next
    AppGroup.save(next)
    draw()

    return true
  }

  func follow(light: Bool) {
    guard light != systemLight else { return }

    systemLight = light
    draw()
  }

  /// Takes up the theme the app saved last. The widget extension's process outlives a change of
  /// theme in the app, so its Live Activities ask each time they draw.
  func reload() {
    let saved = AppGroup.themeChoice

    guard saved != choice else { return }

    choice = saved
    draw()
  }

  private func draw() {
    let next = choice.theme(light: systemLight)

    if next != theme { theme = next }
  }

  func color(_ key: String) -> Color {
    let current = theme

    if let known = colors[key] { return known }

    let resolved = Color(key, in: current)

    colors[key] = resolved

    return resolved
  }

  var onAccent: Color {
    let current = theme

    if let cachedOnAccent { return cachedOnAccent }

    let resolved = Color(hexString: current.onAccent) ?? .white

    cachedOnAccent = resolved

    return resolved
  }

  #if canImport(UIKit)
    func uiColor(_ key: String) -> UIColor {
      _ = theme

      if let known = uiColors[key] { return known }

      let resolved = UIColor(color(key))

      uiColors[key] = resolved

      return resolved
    }
  #endif

  private func resetCache() {
    colors.removeAll(keepingCapacity: true)
    cachedOnAccent = nil
    #if canImport(UIKit)
      uiColors.removeAll(keepingCapacity: true)
    #endif
  }
}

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

  static func named(_ key: String) -> Color { store.color(key) }

  #if canImport(UIKit)
    static func ui(_ key: String) -> UIColor { store.uiColor(key) }
  #endif

  static var active: Color { panel.mix(with: text, by: 0.08) }
  static var ownerMessage: Color { panel.mix(with: text, by: 0.02) }
  static var ownerMessageBorder: Color { border.opacity(0.44) }
  static var accentSoft: Color { accent.opacity(0.12) }

  static var onAccent: Color { store.onAccent }

  static func calendar(_ tint: CalendarTint) -> Color { Color(hexString: store.theme.calendar(tint)) ?? accent }

  static var glass: Glass { .regular.tint(panel.opacity(0.45)) }
}

extension Color {
  init?(hexString: String) {
    guard let rgb = RGB(hex: hexString) else { return nil }

    self.init(.sRGB, red: Double(rgb.red) / 255, green: Double(rgb.green) / 255, blue: Double(rgb.blue) / 255)
  }

  init(_ key: String, in theme: VisorTheme) {
    self = theme.hex(key).flatMap(Color.init(hexString:)) ?? .clear
  }
}
