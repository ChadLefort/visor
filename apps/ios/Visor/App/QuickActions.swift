import UIKit
import VisorKit

/// The app icon's long-press actions, each a `visor://` screen, opened as a widget's link is.
enum QuickActions {
  static let items = [
    item("New chat", symbol: "square.and.pencil", link: .newChat),
    item("Talk to Visor", symbol: "eye", link: .sentinel),
    item("Needs you", symbol: "checkmark.shield", link: .needs),
    item("Todos", symbol: "checklist", link: .todos),
  ]

  static func open(_ item: UIApplicationShortcutItem) {
    if let url = URL(string: item.type) { AppModel.shared.open(url) }
  }

  private static func item(_ title: String, symbol: String, link: DeepLink) -> UIApplicationShortcutItem {
    UIApplicationShortcutItem(
      type: link.url.absoluteString, localizedTitle: title, localizedSubtitle: nil,
      icon: UIApplicationShortcutIcon(systemImageName: symbol))
  }
}

/// Hears an icon action while the app runs; one that launches it arrives with the scene's options.
final class QuickActionScene: NSObject, UIWindowSceneDelegate {
  func windowScene(_ windowScene: UIWindowScene, performActionFor item: UIApplicationShortcutItem) async -> Bool {
    QuickActions.open(item)

    return true
  }
}
