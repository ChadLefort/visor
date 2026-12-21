import Foundation
import SwiftUI
import VisorKit

enum BrowserSignInOutcome {
  case claim(String, verifier: String)
  case cancelled(note: String?)
  case failed(message: String, note: String?)
}

#if canImport(UIKit)
  import UIKit
#endif

#if canImport(UIKit)
  import AuthenticationServices

  extension SignInBrowser {
    static let browserName = "Safari"
    static let trustAdvice = "Install Visor's trust profile in iOS Settings"

    static func keyWindow() -> UIWindow? {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }

      return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.first?.windows.first
    }
  }

  enum BrowserSignIn {
    static func authenticate(method: MobileSignInMethod, server: Server) async -> BrowserSignInOutcome {
      guard let anchor = SignInBrowser.keyWindow() else {
        return .failed(message: "Couldn't open the sign-in browser window.", note: nil)
      }

      do {
        let pkce = try PkceChallenge()
        let client = VisorClient(server: server, cookie: nil)

        guard let startURL = client.mobileSignInURL(method, codeChallenge: pkce.challenge) else {
          return .failed(message: "Couldn't build the sign-in address.", note: nil)
        }

        let callbackURL = try await SignInBrowser(anchor: anchor).authenticate(
          url: startURL, callback: .https(host: MobileAuthCallback.host, path: MobileAuthCallback.path))

        switch MobileAuthCallback(callbackURL) {
        case .claim(let claim):
          return .claim(claim, verifier: pkce.verifier)
        case .error(let code):
          return .failed(message: MobileAuthCallback.errorMessage(for: code), note: nil)
        case nil:
          return .failed(message: "Visor didn't return a sign-in claim. Try again.", note: nil)
        }
      } catch let authError as ASWebAuthenticationSessionError where authError.code == .canceledLogin {
        let note =
          server.authority != nil
          ? "\(SignInBrowser.browserName) didn't trust this self-signed LAN certificate. \(SignInBrowser.trustAdvice), or sign in with your password."
          : nil

        return .cancelled(note: note)
      } catch {
        let message =
          SignInBrowser.isCertificateError(error)
          ? "\(SignInBrowser.browserName) doesn't trust this self-signed LAN certificate. \(SignInBrowser.trustAdvice), or sign in with your password."
          : error.localizedDescription

        return .failed(message: message, note: nil)
      }
    }
  }

  extension View {
    @ViewBuilder
    func signInActionStyle(tint: Color? = nil, ink: Color = Palette.text) -> some View {
      if let tint {
        buttonStyle(.glassProminent)
          .tint(tint)
          .foregroundStyle(ink)
      } else {
        buttonStyle(.glass)
      }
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
