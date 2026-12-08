import SwiftUI
import UIKit
import VisorKit

enum Appearance {
  private static var override: String { UserDefaults.standard.string(forKey: ThemeSettings.override) ?? "" }

  private static var iconFollowsTheme: Bool {
    UserDefaults.standard.object(forKey: ThemeSettings.iconFollowsTheme) as? Bool
      ?? ThemeSettings.defaultIconFollowsTheme
  }

  static func choices(_ dashboard: Dashboard?) -> [VisorTheme] {
    VisorTheme.builtIn + (dashboard?.appearance?.custom ?? [])
  }

  static func resolve(_ dashboard: Dashboard?) -> VisorTheme {
    if !override.isEmpty, let picked = choices(dashboard).first(where: { $0.id == override }) { return picked }

    return dashboard?.theme ?? ThemeStore.shared.theme
  }

  static func update(_ dashboard: Dashboard?) {
    let theme = resolve(dashboard)

    guard ThemeStore.shared.apply(theme) else { return }

    updateIcon(theme)
  }

  static func updateIcon(_ theme: VisorTheme) {
    let name: String? =
      iconFollowsTheme && theme.id != VisorTheme.oneDark.id && VisorTheme.builtIn.contains(where: { $0.id == theme.id })
      ? "AppIcon-\(theme.id)" : nil

    guard UIApplication.shared.alternateIconName != name else { return }

    UIApplication.shared.setAlternateIconName(name)
  }
}
