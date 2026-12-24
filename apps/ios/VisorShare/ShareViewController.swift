import SwiftUI
import UIKit
import VisorKit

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

    addChild(host)
    host.view.frame = view.bounds
    host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(host.view)
    host.didMove(toParent: self)
    registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (self: Self, _: UITraitCollection) in self.wearTheme() }
  }

  override func viewIsAppearing(_ animated: Bool) {
    super.viewIsAppearing(animated)
    wearTheme()
  }

  private func wearTheme() {
    let store = ThemeStore.shared

    store.reload()

    if case .picked(let theme) = store.choice {
      overrideUserInterfaceStyle = theme.light ? .light : .dark
    } else {
      overrideUserInterfaceStyle = .unspecified
      store.follow(light: traitCollection.userInterfaceStyle == .light)
    }
  }
}
