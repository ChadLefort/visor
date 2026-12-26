import CryptoKit
import Foundation
import Security

struct AuthEndpoints: Decodable, Sendable {
  let authMethods: String
  let metadata: String
  let password: String
  let passwordChange: String
  let localTrustRevoke: String
  let twoFactorBackupCodes: String
  let passkey: String
  let passkeyList: String
  let oidcUnlink: String
  let signIn: String
  let twoFactorVerifyTotp: String
  let twoFactorVerifyBackup: String
  let oidcMobileStart: String
  let passkeyMobileStart: String
  let mobileRedeem: String
  let localLaunch: String
  let signOut: String
}

public enum OidcPreset: String, Codable, Sendable, Hashable, CaseIterable {
  case authentik
  case authelia
  case pocketId = "pocket-id"
  case keycloak
  case zitadel
  case okta
  case google
  case github
  case microsoft
  case custom
}

public struct OidcMethod: Decodable, Sendable, Hashable {
  public let preset: String
  public let displayName: String
  public let color: String
  public let ink: String

  public var presetKind: OidcPreset { OidcPreset(rawValue: preset) ?? .custom }

  public init(preset: String, displayName: String, color: String, ink: String) {
    self.preset = preset
    self.displayName = displayName
    self.color = color
    self.ink = ink
  }
}

public struct AuthMethods: Decodable, Sendable, Hashable {
  public let password: Bool
  public let passkey: Bool
  public let oidc: OidcMethod?

  public static let passwordOnly = AuthMethods(passkey: false, oidc: nil)

  private enum CodingKeys: String, CodingKey {
    case password
    case passkey
    case oidc
  }

  public init(password: Bool = true, passkey: Bool, oidc: OidcMethod?) {
    self.password = password
    self.passkey = passkey
    self.oidc = oidc
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    password = try container.decodeIfPresent(Bool.self, forKey: .password) ?? true
    passkey = try container.decodeIfPresent(Bool.self, forKey: .passkey) ?? false
    oidc = try container.decodeIfPresent(OidcMethod.self, forKey: .oidc)
  }
}

public enum MobileSignInMethod: Sendable, Hashable {
  case oidc
  case passkey

  var startPath: String {
    switch self {
    case .oidc: Contract.shared.authEndpoints.oidcMobileStart
    case .passkey: Contract.shared.authEndpoints.passkeyMobileStart
    }
  }
}

public enum TwoFactorMethod: String, Codable, Sendable, Hashable, CaseIterable {
  case totp
  case backupCode = "backup-code"

  public static var totpCodeLength: Int { Contract.shared.totpCodeLength }
  public static var backupCodeMinLength: Int { Contract.shared.backupCodeMinLength }
  public static var trustDeviceDays: Int { Contract.shared.trustDeviceDays }
}

public enum SignInResult: Sendable, Hashable {
  case signedIn(session: SessionCookie, trustDevice: SessionCookie?)
  case twoFactorRequired(pendingCookie: SessionCookie, methods: [TwoFactorMethod])
}

public struct PkceChallenge: Sendable, Hashable {
  public let verifier: String
  public let challenge: String

  public init() throws {
    var bytes = [UInt8](repeating: 0, count: 32)
    let status = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)

    guard status == errSecSuccess else {
      throw VisorError(status: 0, message: "Couldn't generate a sign-in challenge.")
    }

    self.init(verifier: Data(bytes).base64EncodedString(options: [.base64URLAlphabet, .omitPaddingCharacter]))
  }

  public init(verifier: String) {
    self.verifier = verifier
    challenge = Data(SHA256.hash(data: Data(verifier.utf8)))
      .base64EncodedString(options: [.base64URLAlphabet, .omitPaddingCharacter])
  }
}

/// The universal link `ASWebAuthenticationSession` ends on, with `?claim=…` or `?error=…`. iOS hands
/// an https callback only to the app its domain names, so no other app can take the claim. Parsed
/// only inside an active sign-in session, never as an external link.
public enum MobileAuthCallback: Sendable, Hashable {
  case claim(String)
  case error(String)

  public static var host: String { Contract.shared.mobileSsoCallback.host }
  public static var path: String { Contract.shared.mobileSsoCallback.path }
  public static var loopbackPath: String { Contract.shared.mobileLoopbackCallback.path }
  public static var loopbackParam: String { Contract.shared.mobileLoopbackCallback.param }
  public static var loopbackTimeout: Duration { .milliseconds(Contract.shared.mobileLoopbackCallback.timeoutMs) }

  public static func loopbackURL(port: UInt16) -> URL? {
    let rule = Contract.shared.mobileLoopbackCallback
    let numeric = Int(port)

    guard (rule.minPort...rule.maxPort).contains(numeric) else { return nil }

    return URL(string: "http://127.0.0.1:\(port)\(rule.path)")
  }

  public init?(_ url: URL) {
    guard
      url.scheme?.lowercased() == "https",
      url.host()?.lowercased() == Self.host,
      url.path() == Self.path,
      let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
    else { return nil }

    self.init(queryItems: items)
  }

  public init?(queryItems: [URLQueryItem]) {
    if let claim = queryItems.first(where: { $0.name == "claim" })?.value, !claim.isEmpty {
      self = .claim(claim)
    } else if let error = queryItems.first(where: { $0.name == "error" })?.value, !error.isEmpty {
      self = .error(error)
    } else {
      return nil
    }
  }

  public static func isKnownErrorCode(_ code: String) -> Bool {
    let codes = Contract.shared.mobileSignInErrorCodes

    return [
      codes.oidcUnavailable,
      codes.passkeyUnavailable,
      codes.providerUnavailable,
      codes.invalidRequest,
      codes.unauthorized,
      codes.accessDenied,
    ].contains(code)
  }

  public static func errorMessage(for code: String) -> String {
    let codes = Contract.shared.mobileSignInErrorCodes

    return switch code {
    case codes.oidcUnavailable:
      "Single sign-on isn't enabled on this Visor."
    case codes.passkeyUnavailable:
      "This Visor has no passkeys to sign in with."
    case codes.providerUnavailable:
      "Visor couldn't reach your identity provider. Try again."
    case codes.invalidRequest:
      "This sign-in request wasn't valid. Try again."
    case codes.unauthorized:
      "Your identity provider account isn't authorized for this Visor."
    case codes.accessDenied:
      "Sign-in was denied by your identity provider."
    default:
      "Sign-in failed (\(code)). Try again."
    }
  }
}

extension VisorClient {
  public func mobileSignInURL(
    _ method: MobileSignInMethod, codeChallenge: String, callback: URL? = nil
  ) -> URL? {
    var query: [(key: String, value: String)] = [
      (key: "code_challenge", value: codeChallenge),
      (key: "code_challenge_method", value: "S256"),
    ]

    if let callback { query.append((key: MobileAuthCallback.loopbackParam, value: callback.absoluteString)) }

    let path = VisorClient.path(method.startPath, query)

    return URL(string: path, relativeTo: server.origin)?.absoluteURL
  }

  /// Older servers without the route fall back to password-only.
  public func authMethods() async throws -> AuthMethods {
    do {
      return try await get(Contract.shared.authEndpoints.authMethods, as: AuthMethods.self)
    } catch let error as VisorError where error.status == 404 {
      return .passwordOnly
    }
  }

  public func signIn(
    username: String, password: String, trustDeviceCookie: SessionCookie? = nil
  ) async throws -> SignInResult {
    struct SignInBody: Encodable {
      let username: String
      let password: String
      let rememberMe: Bool
    }

    struct ChallengeBody: Decodable {
      let twoFactorRedirect: Bool?
      let twoFactorMethods: [String]?
    }

    let endpoints = Contract.shared.authEndpoints
    let body = try Self.encoder.encode(SignInBody(username: username, password: password, rememberMe: true))
    let extra = trustDeviceCookie.map { [$0] } ?? []
    let (responseData, response) = try await data(
      for: request(endpoints.signIn, method: "POST", body: body, extraCookies: extra))

    if let challenge = try? Self.decoder.decode(ChallengeBody.self, from: responseData),
      challenge.twoFactorRedirect == true
    {
      guard let pending = cookie(endingWith: Contract.shared.twoFactorCookieSuffix, in: response) else {
        throw VisorError(status: 401, message: "Visor asked for two-factor verification without a challenge cookie.")
      }

      let methods = (challenge.twoFactorMethods ?? []).compactMap(TwoFactorMethod.init(rawValue:))

      return .twoFactorRequired(pendingCookie: pending, methods: methods.isEmpty ? [.totp, .backupCode] : methods)
    }

    return .signedIn(
      session: try sessionCookie(response),
      trustDevice: cookie(endingWith: Contract.shared.trustDeviceCookieSuffix, in: response)
    )
  }

  public func verifyTwoFactor(
    code: String, isBackupCode: Bool, trustDevice: Bool, pendingCookie: SessionCookie
  ) async throws -> (session: SessionCookie, trustDevice: SessionCookie?) {
    struct VerifyBody: Encodable {
      let code: String
      let trustDevice: Bool
    }

    let endpoints = Contract.shared.authEndpoints
    let path = isBackupCode ? endpoints.twoFactorVerifyBackup : endpoints.twoFactorVerifyTotp
    let trimmed = code.trimmingCharacters(in: .whitespacesAndNewlines)
    let body = try Self.encoder.encode(VerifyBody(code: trimmed, trustDevice: trustDevice))
    let (_, response) = try await data(
      for: request(path, method: "POST", body: body, extraCookies: [pendingCookie]))

    return (
      session: try sessionCookie(response),
      trustDevice: cookie(endingWith: Contract.shared.trustDeviceCookieSuffix, in: response)
    )
  }

  public func signOut() async throws {
    try await send(Contract.shared.authEndpoints.signOut)
  }

  public func redeemMobileAuth(claim: String, codeVerifier: String) async throws -> SessionCookie {
    struct RedeemBody: Encodable {
      let claim: String
      let codeVerifier: String
    }

    let body = try Self.encoder.encode(RedeemBody(claim: claim, codeVerifier: codeVerifier))
    let (_, response) = try await data(
      for: request(Contract.shared.authEndpoints.mobileRedeem, method: "POST", body: body))

    return try sessionCookie(response)
  }
}
