import CryptoKit
import Foundation

/// An alert as this phone's own Visor wrote it: its text, what it opens, and the terminal prompt or
/// workflow stage its buttons answer. A device token is no secret, so the text travels sealed with
/// the key the phone got when it registered, and the app acts only on what the notification service
/// opened with that key, until it expires.
public struct PushAlert: Codable, Equatable, Sendable {
  public let title: String
  public let body: String
  public let exp: Int
  public let category: String?
  public let threadId: String?
  public let key: String?
  public let path: String?
  public let url: String?
  public let promptId: String?
  public let stage: String?
  public let id: String?
  public let badge: Int?

  /// Set only by the notification service, on what it opened. The relay builds every payload itself
  /// and passes on no caller's fields, so nothing else can put it in a notification.
  private static var verified: String { NotificationButtons.server.verifiedKey }

  public var userInfo: [AnyHashable: Any] {
    var info: [AnyHashable: Any] = [Self.verified: true]

    if let data = try? JSONEncoder().encode(self),
      let fields = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    {
      for (name, value) in fields { info[name] = value }
    }

    return info
  }

  // oxlint-disable-next-line visor/comments
  // Unlike acting on an alert, clearing one or saying it was dismissed needs no expiry: iOS keeps a
  // notification on screen for as long as the owner leaves it.
  public static func id(verified userInfo: [AnyHashable: Any]) -> String? {
    guard userInfo[Self.verified] as? Bool == true else { return nil }

    return userInfo["id"] as? String
  }

  public init?(verified userInfo: [AnyHashable: Any], now: Date = .now) {
    guard userInfo[Self.verified] as? Bool == true else { return nil }

    var fields: [String: Any] = [:]

    for case (let name as String, let value) in userInfo where name != Self.verified { fields[name] = value }

    guard
      JSONSerialization.isValidJSONObject(fields),
      let data = try? JSONSerialization.data(withJSONObject: fields),
      let alert = try? JSONDecoder().decode(Self.self, from: data),
      Double(alert.exp) > now.timeIntervalSince1970
    else { return nil }

    self = alert
  }
}

/// Opens the sealed text the relay delivers as `enc` beside `aps`: base64url of a 12 byte nonce,
/// the AES-256-GCM ciphertext and its 16 byte tag, under a key derived from the phone's `pushKey`.
public enum PushEnvelope {
  public enum Failure: Error {
    case badKey, noEnvelope, badEnvelope, expired
  }

  public static var unreadable: (title: String, body: String) {
    (NotificationButtons.server.placeholder.title, NotificationButtons.server.unreadableBody)
  }

  public static func open(_ userInfo: [AnyHashable: Any], pushKey: String, now: Date = .now) throws -> PushAlert {
    guard let enc = userInfo[NotificationButtons.server.envelope.field] as? String else { throw Failure.noEnvelope }

    return try open(enc, pushKey: pushKey, now: now)
  }

  static func open(_ enc: String, pushKey: String, now: Date = .now) throws -> PushAlert {
    let alert = try open(enc, as: PushAlert.self, pushKey: pushKey)

    guard Double(alert.exp) > now.timeIntervalSince1970 else { throw Failure.expired }

    return alert
  }

  static func open<Sealed: Decodable>(_ enc: String, as type: Sealed.Type, pushKey: String) throws -> Sealed {
    guard let secret = decoded(pushKey), secret.count == 32 else { throw Failure.badKey }
    guard let sealed = decoded(enc) else { throw Failure.badEnvelope }

    let text = try AES.GCM.open(
      AES.GCM.SealedBox(combined: sealed), using: key(secret),
      authenticating: Data(NotificationButtons.server.envelope.aad.utf8))

    return try JSONDecoder().decode(type, from: text)
  }

  static func key(_ pushKey: Data) -> SymmetricKey {
    HKDF<SHA256>.deriveKey(
      inputKeyMaterial: SymmetricKey(data: pushKey), salt: Data(),
      info: Data(NotificationButtons.server.envelope.info.utf8), outputByteCount: 32)
  }

  static func decoded(_ base64URL: String) -> Data? {
    let base64 = base64URL.replacing("-", with: "+").replacing("_", with: "/")

    return Data(base64Encoded: base64 + String(repeating: "=", count: (4 - base64.count % 4) % 4))
  }
}
