import AuthenticationServices
import UIKit
import VisorKit

final class SignInBrowser: NSObject, ASWebAuthenticationPresentationContextProviding {
  private let anchor: ASPresentationAnchor
  private var session: ASWebAuthenticationSession?

  init(anchor: ASPresentationAnchor) {
    self.anchor = anchor
  }

  func authenticate(url: URL) async throws -> URL {
    defer { session = nil }

    return try await withCheckedThrowingContinuation { continuation in
      let authSession = ASWebAuthenticationSession(
        url: url, callback: .https(host: MobileAuthCallback.host, path: MobileAuthCallback.path)
      ) { callbackURL, error in
        if let callbackURL {
          continuation.resume(returning: callbackURL)
        } else {
          continuation.resume(throwing: error ?? URLError(.cancelled))
        }
      }

      authSession.presentationContextProvider = self
      // oxlint-disable-next-line visor/comments
      // A shared Safari session lets IdP passkeys and existing logins work.
      authSession.prefersEphemeralWebBrowserSession = false
      session = authSession

      if !authSession.start() {
        continuation.resume(throwing: VisorError(status: 0, message: "Couldn't open the sign-in browser window."))
      }
    }
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { anchor }

  static func keyWindow() -> UIWindow? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }

    return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.first?.windows.first
  }

  static func isCertificateError(_ error: any Error) -> Bool {
    let nsError = error as NSError

    if nsError.domain == NSURLErrorDomain {
      let certCodes: Set<Int> = [
        NSURLErrorSecureConnectionFailed,
        NSURLErrorServerCertificateHasBadDate,
        NSURLErrorServerCertificateUntrusted,
        NSURLErrorServerCertificateHasUnknownRoot,
        NSURLErrorServerCertificateNotYetValid,
        NSURLErrorClientCertificateRejected,
      ]

      if certCodes.contains(nsError.code) { return true }
    }

    if let underlying = nsError.userInfo[NSUnderlyingErrorKey] as? NSError {
      return isCertificateError(underlying)
    }

    return false
  }
}
