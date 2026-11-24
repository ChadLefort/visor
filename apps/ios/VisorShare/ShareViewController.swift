import SwiftUI
import UIKit
import VisorKit

/// The share sheet's Visor: what another app shared starts a chat or a todo, with the sign-in the app
/// left in the app group, whether or not the app is running.
// swiftlint:disable:next unused_declaration - the extension's Info.plist names it as the principal class
final class ShareViewController: UIViewController {
  override func viewDidLoad() {
    super.viewDidLoad()

    let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
    let model = ShareModel(items: items) { [weak self] cancelled in
      if cancelled {
        self?.extensionContext?.cancelRequest(withError: CocoaError(.userCancelled))
      } else {
        self?.extensionContext?.completeRequest(returningItems: nil)
      }
    }
    let host = UIHostingController(rootView: ShareView(model: model))

    overrideUserInterfaceStyle = ThemeStore.shared.theme.light ? .light : .dark
    addChild(host)
    host.view.frame = view.bounds
    host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(host.view)
    host.didMove(toParent: self)
  }
}
