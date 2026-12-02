import Foundation

// oxlint-disable-next-line visor/comments
// iOS lets only the app take a delivered notification away, so a silent push carries the ids the
// phone's Visor cleared, sealed like an alert since they name chats and tickets.
public enum PushClearance {
  struct Cleared: Decodable {
    let cleared: [String]
    let exp: Int
  }

  public static func cleared(_ userInfo: [AnyHashable: Any], pushKey: String, now: Date = .now) -> [String] {
    guard
      let enc = userInfo[NotificationButtons.server.envelope.field] as? String,
      let content = try? PushEnvelope.open(enc, as: Cleared.self, pushKey: pushKey),
      Double(content.exp) > now.timeIntervalSince1970
    else { return [] }

    return content.cleared
  }

  public static func identifiers(
    _ delivered: [(identifier: String, userInfo: [AnyHashable: Any])], cleared: Set<String>, now: Date = .now
  ) -> [String] {
    delivered.compactMap { item in
      guard let id = PushAlert(verified: item.userInfo, now: now)?.id, cleared.contains(id) else { return nil }

      return item.identifier
    }
  }
}
