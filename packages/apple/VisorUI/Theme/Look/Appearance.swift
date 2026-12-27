import SwiftUI
import VisorKit

enum Appearance {
  private static let dotsKey = "background.dots"

  private static var override: String { UserDefaults.standard.string(forKey: ThemeSettings.override) ?? "" }

  private static var iconFollowsTheme: Bool {
    UserDefaults.standard.object(forKey: ThemeSettings.iconFollowsTheme) as? Bool
      ?? ThemeSettings.defaultIconFollowsTheme
  }

  static func choices(_ dashboard: Dashboard?) -> [VisorTheme] {
    VisorTheme.builtIn + (dashboard?.appearance?.custom ?? [])
  }

  static func resolve(_ dashboard: Dashboard?) -> ThemeChoice {
    ThemeChoice(id: override, among: choices(dashboard)) ?? dashboard?.theme ?? ThemeStore.shared.choice
  }

  static var dots: Bool { UserDefaults.standard.bool(forKey: dotsKey) }

  static func update(_ dashboard: Dashboard?) {
    if let dashboard { UserDefaults.standard.set(dashboard.background == .dots, forKey: dotsKey) }

    let choice = resolve(dashboard)

    guard ThemeStore.shared.apply(choice) else { return }

    updateIcon(choice)
  }

  // oxlint-disable-next-line visor/comments -- iOS puts up an alert each time an icon changes, and macOS restyles only the standard one
  /// Auto keeps the standard icon, or iOS would put up its alert at every sunset.
  static func updateIcon(_ choice: ThemeChoice) {
    let theme: VisorTheme? =
      if iconFollowsTheme, case .picked(let theme) = choice, theme.id != VisorTheme.oneDark.id { theme } else { nil }

    Surfaces.wear(theme)
  }
}

extension EnvironmentValues {
  @Entry var desktopLayout = DesktopLayout.shared
}
