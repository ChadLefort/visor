import UIKit

extension SystemScheme {
  // oxlint-disable-next-line visor/comments -- preferredColorScheme overrides a window's traits, so its scene keeps the system's scheme whatever theme the windows wear
  static func follow(_ scene: UIWindowScene) {
    ThemeStore.shared.follow(light: scene.traitCollection.userInterfaceStyle == .light)

    scene.registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (scene: UIWindowScene, _: UITraitCollection) in
      ThemeStore.shared.follow(light: scene.traitCollection.userInterfaceStyle == .light)
    }
  }
}
