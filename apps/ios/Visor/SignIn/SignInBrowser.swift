import AuthenticationServices
import VisorKit

final class SignInBrowser: NSObject, ASWebAuthenticationPresentationContextProviding {
  private let anchor: ASPresentationAnchor
  private var session: ASWebAuthenticationSession?

  init(anchor: ASPresentationAnchor) {
    self.anchor = anchor
  }

  func authenticate(url: URL, callback: ASWebAuthenticationSession.Callback) async throws -> URL {
    defer { session = nil }

    return try await withCheckedThrowingContinuation { continuation in
      // oxlint-disable-next-line visor/comments -- AuthenticationServices calls back off the main queue
      // macOS calls this from a background queue, and a main-actor closure traps there.
      let authSession = ASWebAuthenticationSession(url: url, callback: callback) { @Sendable callbackURL, error in
        if let callbackURL {
          continuation.resume(returning: callbackURL)
        } else {
          continuation.resume(throwing: error ?? URLError(.cancelled))
        }
      }

      authSession.presentationContextProvider = self
      // oxlint-disable-next-line visor/comments -- ASWebAuthenticationSession's ephemeral session hides IdP passkeys
      // A shared Safari session lets IdP passkeys and existing logins work.
      authSession.prefersEphemeralWebBrowserSession = false
      session = authSession

      if !authSession.start() {
        continuation.resume(throwing: VisorError(status: 0, message: "Couldn't open the sign-in browser window."))
      }
    }
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { anchor }

  #if canImport(UIKit)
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
  #endif
}
