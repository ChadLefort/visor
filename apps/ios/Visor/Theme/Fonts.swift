import CoreText
import SwiftUI
import UIKit

/// JetBrains Mono, the design system's mono face, and the web terminal's Nerd Font glyphs, which ship
/// with the app as the web's woff2 files.
enum Fonts {
  static let mono = "JetBrains Mono"
  /// Prompt icons and powerline symbols, which the terminal falls back to.
  static let glyphs = "JetBrainsMono NFM"

  /// Registers the faces for this process; the app and the widgets each call it once at launch.
  static func register() {
    for name in ["jetbrains-mono", "nerd-glyphs"] {
      if let url = Bundle.main.url(forResource: name, withExtension: "woff2") {
        CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
      }
    }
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
