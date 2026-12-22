import CoreText
import SwiftUI
import Synchronization

#if canImport(UIKit)
  import UIKit
#endif

enum Fonts {
  static let mono = "JetBrains Mono"
  static let monoFace = "JetBrainsMono-Regular"
  static let glyphs = "JetBrainsMono NFM"

  nonisolated private static let glyphsRegistered = Mutex(false)

  static var monoFile: URL? { file("jetbrains-mono") }

  static func register() {
    registerFont("jetbrains-mono")
  }

  nonisolated static func registerGlyphs() {
    let shouldRegister = glyphsRegistered.withLock { registered -> Bool in
      guard !registered else { return false }

      registered = true

      return true
    }

    guard shouldRegister else { return }

    registerFont("nerd-glyphs")
  }

  nonisolated private static func registerFont(_ name: String) {
    if let url = file(name) { CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil) }
  }

  nonisolated private static func file(_ name: String) -> URL? {
    Bundle.main.url(forResource: name, withExtension: "woff2")
  }

  #if canImport(UIKit)
    static func styleTitles() {
      let bar = UINavigationBar.appearance()

      if let inline = UIFont(name: monoFace, size: 17)?.withWeight(.semibold) {
        bar.titleTextAttributes = [.font: UIFontMetrics(forTextStyle: .headline).scaledFont(for: inline)]
      }
    }
  #endif
}

extension Font {
  static func mono(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
    .custom(Fonts.mono, size: size).weight(weight)
  }
}

#if canImport(UIKit)
  extension UIFont {
    fileprivate func withWeight(_ weight: UIFont.Weight) -> UIFont {
      let descriptor = fontDescriptor.addingAttributes([.traits: [UIFontDescriptor.TraitKey.weight: weight]])

      return UIFont(descriptor: descriptor, size: pointSize)
    }
  }
#endif
