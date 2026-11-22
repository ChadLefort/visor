import SwiftUI
import UIKit
import VisorKit

/// Which theme the phone draws with, and its icon: Visor's own theme unless this iPhone picked one.
enum Appearance {
  private static var override: String { UserDefaults.standard.string(forKey: AppPreferences.themeOverride) ?? "" }

  private static var iconFollowsTheme: Bool {
    UserDefaults.standard.object(forKey: AppPreferences.iconFollowsTheme) as? Bool ?? true
  }

  /// Every theme the owner can pick: the built-in ones and the ones they made in Visor.
  static func choices(_ dashboard: Dashboard?) -> [VisorTheme] {
    VisorTheme.builtIn + (dashboard?.appearance?.custom ?? [])
  }

  static func resolve(_ dashboard: Dashboard?) -> VisorTheme {
    if !override.isEmpty, let picked = choices(dashboard).first(where: { $0.id == override }) { return picked }

    return dashboard?.theme ?? ThemeStore.shared.theme
  }

  /// Draws with the resolved theme, and gives the icon its look when it changed.
  static func update(_ dashboard: Dashboard?) {
    let theme = resolve(dashboard)

    guard ThemeStore.shared.apply(theme) else { return }

    updateIcon(theme)
  }

  static func updateIcon(_ theme: VisorTheme) {
    // Only built-in themes have icons; one the owner made keeps Visor's own.
    let name: String? =
      iconFollowsTheme && theme.id != VisorTheme.oneDark.id && VisorTheme.builtIn.contains(where: { $0.id == theme.id })
      ? "AppIcon-\(theme.id)" : nil

    guard UIApplication.shared.alternateIconName != name else { return }

    UIApplication.shared.setAlternateIconName(name)
  }
}
