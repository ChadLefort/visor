import CryptoKit
import Foundation
import Security

/// Auth API paths shared between server and iOS via `contract.json`.
struct AuthEndpoints: Decodable, Sendable {
  let authMethods: String
  let signIn: String
  let legacySignIn: String
  let twoFactorVerifyTotp: String
  let twoFactorVerifyBackup: String
  let oidcMobileStart: String
  let mobileRedeem: String
  let signOut: String
}

/// Built-in OIDC identity provider presets shared with the server via `contract.json`.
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

/// Public SSO button details returned by `GET /api/auth/methods`.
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

/// Available sign-in methods returned by `GET /api/auth/methods`.
public struct AuthMethods: Decodable, Sendable, Hashable {
  public let password: Bool
  public let passkey: Bool
  public let oidc: OidcMethod?

  public static let passwordOnly = AuthMethods(password: true, passkey: false, oidc: nil)

  public init(password: Bool, passkey: Bool, oidc: OidcMethod?) {
    self.password = password
    self.passkey = passkey
    self.oidc = oidc
  }
}

/// Second-factor methods the server accepts for a pending sign-in challenge.
public enum TwoFactorMethod: String, Codable, Sendable, Hashable, CaseIterable {
  case totp
  case backupCode = "backup-code"

  public static var totpCodeLength: Int { Contract.shared.totpCodeLength }
  public static var backupCodeMinLength: Int { Contract.shared.backupCodeMinLength }
  public static var trustDeviceDays: Int { Contract.shared.trustDeviceDays }
}

/// Outcome of a username/password sign-in attempt.
public enum SignInResult: Sendable, Hashable {
  case signedIn(session: SessionCookie, trustDevice: SessionCookie?)
  case twoFactorRequired(pendingCookie: SessionCookie, methods: [TwoFactorMethod])
}

/// A single-use PKCE S256 verifier and challenge pair binding a mobile OIDC start to its redemption.
public struct PkceChallenge: Sendable, Hashable {
  public let verifier: String
  public let challenge: String

  /// Generates a fresh 32-byte random verifier (43 base64url chars) and its S256 challenge.
  public init() throws {
    var bytes = [UInt8](repeating: 0, count: 32)
    let status = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)

    guard status == errSecSuccess else {
      throw VisorError(status: 0, message: "Couldn't generate a sign-in challenge.")
    }

    self.init(verifier: Self.base64URL(Data(bytes)))
  }

  /// Builds a pair from an existing verifier using RFC 7636 S256.
  public init(verifier: String) {
    self.verifier = verifier
    challenge = Self.base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
  }

  private static func base64URL(_ data: Data) -> String {
    data.base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }
}

/// Callback returned to `ASWebAuthenticationSession` (`visor://auth?claim=…` or `visor://auth?error=…`).
/// Parsed only inside an active sign-in session, never as an external deep link.
public enum MobileAuthCallback: Sendable, Hashable {
  case claim(String)
  case error(String)

  /// The custom URL scheme `ASWebAuthenticationSession` listens for, from `contract.json`.
  public static var urlScheme: String { Contract.shared.mobileCallbackUrlScheme }

  public init?(_ url: URL) {
    guard
      let expected = URL(string: Contract.shared.mobileCallbackScheme),
      url.scheme?.lowercased() == expected.scheme?.lowercased(),
      url.host()?.lowercased() == expected.host()?.lowercased(),
      let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
    else { return nil }

    if let claim = items.first(where: { $0.name == "claim" })?.value, !claim.isEmpty {
      self = .claim(claim)
    } else if let error = items.first(where: { $0.name == "error" })?.value, !error.isEmpty {
      self = .error(error)
    } else {
      return nil
    }
  }

  /// Human-readable message for a mobile OIDC error code returned by Visor or the identity provider.
  public static func errorMessage(for code: String) -> String {
    let codes = Contract.shared.mobileOidcErrorCodes

    return switch code {
    case codes.oidcUnavailable:
      "Single sign-on isn't enabled on this Visor."
    case codes.providerUnavailable:
      "Visor couldn't reach your identity provider. Try again."
    case codes.invalidRequest:
      "This sign-in request wasn't valid. Try again."
    case codes.unauthorized:
      "Your identity provider account isn't authorized for this Visor."
    case codes.accessDenied:
      "Sign-in was denied by your identity provider."
    default:
      "Single sign-on failed (\(code)). Try again."
    }
  }
}

extension VisorClient {
  /// Browser entry point for OIDC mobile sign-in (`ASWebAuthenticationSession`), bound to a PKCE S256 challenge.
  public func oidcMobileStartURL(codeChallenge: String) -> URL? {
    let path = VisorClient.path(
      Contract.shared.authEndpoints.oidcMobileStart,
      ["code_challenge": codeChallenge, "code_challenge_method": "S256"])

    return URL(string: path, relativeTo: server.origin)?.absoluteURL
  }

  /// Probes `GET /api/auth/methods`. Older servers without the route fall back to password-only.
  public func authMethods() async throws -> AuthMethods {
    do {
      return try await get(Contract.shared.authEndpoints.authMethods, as: AuthMethods.self)
    } catch let error as VisorError where error.status == 404 {
      return .passwordOnly
    }
  }

  /// Signs in with username and password, sending `rememberMe: true` and any saved `trust_device`
  /// cookie so trusted devices skip 2FA. Falls back to `/api/auth/sign-in/username` on 404 for
  /// older Visors.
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
    let responseData: Data
    let response: HTTPURLResponse

    do {
      (responseData, response) = try await data(
        for: request(endpoints.signIn, method: "POST", body: body, extraCookies: extra))
    } catch let error as VisorError where error.status == 404 {
      let legacyBody = try Self.encoder.encode(["username": username, "password": password])

      (responseData, response) = try await data(
        for: request(endpoints.legacySignIn, method: "POST", body: legacyBody))
    }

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

  /// Completes a pending two-factor challenge with a TOTP or backup code.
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

  /// Ends this session on the server, as the web's Sign out does, so its cookie stops working.
  public func signOut() async throws {
    try await send(Contract.shared.authEndpoints.signOut)
  }

  /// Redeems a one-time OIDC mobile sign-in claim and its PKCE verifier for a session cookie.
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
