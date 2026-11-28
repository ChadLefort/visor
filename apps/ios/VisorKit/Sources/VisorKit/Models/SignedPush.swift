import CryptoKit
import Foundation

/// What a notification says to do: the conversation, page or linked instance it opens, and the
/// terminal prompt or workflow stage its buttons answer. A device token is no secret and the push
/// relay signs for anyone, so these are read only from an alert this phone's own Visor signed with
/// the key it handed over when the phone registered, and only until the alert expires.
public struct SignedPush: Equatable, Sendable {
  public let key: String?
  public let path: String?
  public let promptId: String?
  public let stage: String?
  public let url: String?

  /// `category` is the one the system showed buttons for, and `pushKey` the key as the server sent it.
  public init?(userInfo: [AnyHashable: Any], category: String, pushKey: String?, now: Date = .now) {
    guard
      let secret = pushKey.flatMap(Self.decoded), secret.count == 32,
      let exp = userInfo["exp"] as? Int, Double(exp) > now.timeIntervalSince1970,
      let signature = (userInfo["sig"] as? String).flatMap(Self.decoded)
    else { return nil }

    var fields: [String: String] = [:]

    for name in NotificationButtons.server.signedKeys { fields[name] = userInfo[name] as? String }

    let text = Self.signedText(category: category.isEmpty ? nil : category, exp: exp, fields: fields)

    guard
      HMAC<SHA256>.isValidAuthenticationCode(
        signature, authenticating: Data(text.utf8), using: SymmetricKey(data: secret))
    else { return nil }

    key = fields["key"]
    path = fields["path"]
    promptId = fields["promptId"]
    stage = fields["stage"]
    url = fields["url"]
  }

  /// The text the server signed, as `signedText` in `apps/app/src/server/push/signature.ts` writes
  /// it: JSON with its keys in order and absent fields left out.
  static func signedText(category: String?, exp: Int, fields: [String: String]) -> String {
    var members = fields.mapValues(quoted)

    members["category"] = category.map(quoted)
    members["exp"] = String(exp)

    return "{" + members.sorted { $0.key < $1.key }.map { "\(quoted($0.key)):\($0.value)" }.joined(separator: ",") + "}"
  }

  /// A string as JavaScript's `JSON.stringify` writes it, which `JSONSerialization` doesn't match:
  /// it escapes slashes, and its escapes for control characters aren't promised to stay the same.
  private static func quoted(_ text: String) -> String {
    var out = "\""

    for scalar in text.unicodeScalars {
      switch scalar {
      case "\"": out += "\\\""
      case "\\": out += "\\\\"
      case "\u{08}": out += "\\b"
      case "\u{0C}": out += "\\f"
      case "\n": out += "\\n"
      case "\r": out += "\\r"
      case "\t": out += "\\t"
      case _ where scalar.value < 0x20: out += String(format: "\\u%04x", scalar.value)
      default: out.unicodeScalars.append(scalar)
      }
    }

    return out + "\""
  }

  private static func decoded(_ base64URL: String) -> Data? {
    let base64 = base64URL.replacing("-", with: "+").replacing("_", with: "/")

    return Data(base64Encoded: base64 + String(repeating: "=", count: (4 - base64.count % 4) % 4))
  }
}
