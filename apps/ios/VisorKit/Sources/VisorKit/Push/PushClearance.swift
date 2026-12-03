import Foundation

// oxlint-disable-next-line visor/comments
// iOS lets only the app take a delivered notification away, so a silent push carries the ids the
// phone's Visor cleared, sealed like an alert since they name chats and tickets. It carries the
// app icon's count too when that moved without an alert.
public enum PushClearance {
  struct Content: Decodable {
    let cleared: [String]?
    let badge: Int?
    let exp: Int
  }

  static func content(_ userInfo: [AnyHashable: Any], pushKey: String, now: Date) -> Content? {
    guard
      let enc = userInfo[NotificationButtons.server.envelope.field] as? String,
      let content = try? PushEnvelope.open(enc, as: Content.self, pushKey: pushKey),
      Double(content.exp) > now.timeIntervalSince1970
    else { return nil }

    return content
  }

  public static func cleared(_ userInfo: [AnyHashable: Any], pushKey: String, now: Date = .now) -> [String] {
    content(userInfo, pushKey: pushKey, now: now)?.cleared ?? []
  }

  public static func badge(_ userInfo: [AnyHashable: Any], pushKey: String, now: Date = .now) -> Int? {
    content(userInfo, pushKey: pushKey, now: now)?.badge
  }

  public static func identifiers(
    _ delivered: [(identifier: String, userInfo: [AnyHashable: Any])], cleared: Set<String>
  ) -> [String] {
    delivered.compactMap { item in
      guard let id = PushAlert.id(verified: item.userInfo), cleared.contains(id) else { return nil }

      return item.identifier
    }
  }
}
