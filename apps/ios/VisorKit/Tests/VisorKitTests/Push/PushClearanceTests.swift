import CryptoKit
import Foundation
import Testing

@testable import VisorKit

private let pushKey = Data(repeating: 7, count: 32).base64EncodedString()
  .replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "")

private func sealed(_ json: String) throws -> String {
  let key = PushEnvelope.key(try #require(PushEnvelope.decoded(pushKey)))
  let box = try AES.GCM.seal(
    Data(json.utf8), using: key, authenticating: Data(NotificationButtons.server.envelope.aad.utf8))

  return try #require(box.combined).base64EncodedString()
    .replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "")
}

private func alert(id: String?, exp: Int = 4_102_444_800) throws -> [AnyHashable: Any] {
  let fields = ["title": "Morning briefing", "body": "Replied", "exp": exp, "id": id as Any].compactMapValues { $0 }
  let data = try JSONSerialization.data(withJSONObject: fields)

  return try JSONDecoder().decode(PushAlert.self, from: data).userInfo
}

private let field = NotificationButtons.server.envelope.field

@Test func opensTheIdsItsVisorClearedAndNothingElse() throws {
  let push = [field: try sealed(#"{"cleared":["chat-1","https://mac.example.com chat-9"],"exp":4102444800}"#)]

  #expect(PushClearance.cleared(push, pushKey: pushKey) == ["chat-1", "https://mac.example.com chat-9"])

  let expired = [field: try sealed(#"{"cleared":["chat-1"],"exp":1}"#)]

  #expect(PushClearance.cleared(expired, pushKey: pushKey).isEmpty)
  #expect(PushClearance.cleared([field: "garbled"], pushKey: pushKey).isEmpty)
  #expect(PushClearance.cleared([:], pushKey: pushKey).isEmpty)
  #expect(PushClearance.badge(push, pushKey: pushKey) == nil)
}

@Test func opensTheAppIconCountAloneOrWithTheClearedIds() throws {
  let push = [field: try sealed(#"{"badge":3,"exp":4102444800}"#)]

  #expect(PushClearance.badge(push, pushKey: pushKey) == 3)
  #expect(PushClearance.cleared(push, pushKey: pushKey).isEmpty)

  let both = [field: try sealed(#"{"cleared":["chat-1"],"badge":0,"exp":4102444800}"#)]

  #expect(PushClearance.badge(both, pushKey: pushKey) == 0)
  #expect(PushClearance.cleared(both, pushKey: pushKey) == ["chat-1"])

  let expired = [field: try sealed(#"{"badge":3,"exp":1}"#)]

  #expect(PushClearance.badge(expired, pushKey: pushKey) == nil)
  #expect(PushClearance.badge([field: "garbled"], pushKey: pushKey) == nil)
}

@Test func takesAwayOnlyTheNotificationsItsVisorOpenedWhoseIdWasCleared() throws {
  let delivered: [(identifier: String, userInfo: [AnyHashable: Any])] = [
    ("a", try alert(id: "chat-1")),
    ("b", try alert(id: "chat-2")),
    ("c", try alert(id: nil)),
    ("d", ["id": "chat-1"]),
    ("e", try alert(id: "chat-9", exp: 1)),
  ]

  #expect(PushClearance.identifiers(delivered, cleared: ["chat-1", "chat-9"]) == ["a", "e"])
}
