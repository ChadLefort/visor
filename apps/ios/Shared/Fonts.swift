import CoreText
import SwiftUI
import UIKit

/// JetBrains Mono, the design system's mono face, which ships with the app as the web's woff2.
enum Fonts {
  static let mono = "JetBrains Mono"

  /// Registers the face for this process; the app and the widgets each call it once at launch.
  static func register() {
    guard let url = Bundle.main.url(forResource: "jetbrains-mono", withExtension: "woff2") else { return }

    CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
  }

  /// Screen titles in JetBrains Mono, as the site sets its headings.
  static func styleTitles() {
    let bar = UINavigationBar.appearance()

    if let large = UIFont(name: "JetBrainsMono-Regular", size: 32)?.withWeight(.semibold) {
      bar.largeTitleTextAttributes = [.font: UIFontMetrics(forTextStyle: .largeTitle).scaledFont(for: large)]
    }

    if let inline = UIFont(name: "JetBrainsMono-Regular", size: 17)?.withWeight(.semibold) {
      bar.titleTextAttributes = [.font: UIFontMetrics(forTextStyle: .headline).scaledFont(for: inline)]
    }
  }
}

extension UIFont {
  fileprivate func withWeight(_ weight: UIFont.Weight) -> UIFont {
    let descriptor = fontDescriptor.addingAttributes([.traits: [UIFontDescriptor.TraitKey.weight: weight]])

    return UIFont(descriptor: descriptor, size: pointSize)
  }
}
