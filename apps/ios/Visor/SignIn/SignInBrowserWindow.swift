#if canImport(UIKit)
  import UIKit

  extension SignInBrowser {
    static let browserName = "Safari"
    static let trustAdvice = "Install Visor's trust profile in iOS Settings"

    static func keyWindow() -> UIWindow? {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }

      return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.first?.windows.first
    }
  }
#else
  import AppKit

  extension SignInBrowser {
    static let browserName = "Your browser"
    static let trustAdvice = "Trust Visor's certificate in Keychain Access"

    static func keyWindow() -> NSWindow? { NSApp.keyWindow ?? NSApp.mainWindow }
  }
#endif
