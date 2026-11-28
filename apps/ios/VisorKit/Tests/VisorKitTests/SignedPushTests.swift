import Foundation
import Testing

@testable import VisorKit

private struct SignedCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let pushKey: String
  let fields: [String: JSONValue]
  let text: String
  let sig: String

  var testDescription: String { name }

  var category: String { fields["category"]?.string ?? "" }
  var exp: Int { Int(fields["exp"]?.number ?? 0) }

  /// The notification as iOS hands it over: `exp` and `sig` beside the fields, the category apart.
  var userInfo: [AnyHashable: Any] {
    var info: [AnyHashable: Any] = ["exp": NSNumber(value: exp), "sig": sig]

    for (name, value) in fields where name != "category" && name != "exp" { info[name] = value.string }

    return info
  }

  var beforeExpiry: Date { Date(timeIntervalSince1970: Double(exp) - 60) }
}

private func signedCases() throws -> [SignedCase] {
  try sharedFixture("apps/app/src/server/push/signature.fixtures.json")
}

@Test(arguments: try signedCases())
private func readsAnAlertTheServerSigned(_ test: SignedCase) throws {
  let strings = test.fields.compactMapValues(\.string).filter { $0.key != "category" }

  #expect(SignedPush.signedText(category: test.fields["category"]?.string, exp: test.exp, fields: strings) == test.text)

  let push = try #require(
    SignedPush(userInfo: test.userInfo, category: test.category, pushKey: test.pushKey, now: test.beforeExpiry))

  #expect(push.key == test.fields["key"]?.string)
  #expect(push.path == test.fields["path"]?.string)
  #expect(push.promptId == test.fields["promptId"]?.string)
  #expect(push.stage == test.fields["stage"]?.string)
  #expect(push.url == test.fields["url"]?.string)
}

@Test(arguments: try signedCases())
private func refusesAnAlertThatIsExpiredUnsignedOrSignedWithAnotherKey(_ test: SignedCase) {
  let read = { (info: [AnyHashable: Any], category: String, key: String?, now: Date) in
    SignedPush(userInfo: info, category: category, pushKey: key, now: now)
  }

  #expect(read(test.userInfo, test.category, test.pushKey, Date(timeIntervalSince1970: Double(test.exp))) == nil)
  #expect(read(test.userInfo, test.category, nil, test.beforeExpiry) == nil)
  #expect(read(test.userInfo, test.category, "c2hvcnQ", test.beforeExpiry) == nil)
  #expect(read(test.userInfo, test.category, String(test.pushKey.reversed()), test.beforeExpiry) == nil)

  var unsigned = test.userInfo

  unsigned["sig"] = nil
  #expect(read(unsigned, test.category, test.pushKey, test.beforeExpiry) == nil)

  var later = test.userInfo

  later["exp"] = NSNumber(value: test.exp + 86_400)
  #expect(read(later, test.category, test.pushKey, test.beforeExpiry) == nil)
}

@Test(arguments: try signedCases())
private func refusesAnAlertWhoseFieldsOrButtonsChanged(_ test: SignedCase) {
  let changes: [(String, String?)] = [
    ("key", "PROJ-8"), ("path", "/chat/other"), ("url", "https://elsewhere.example.com/"),
    ("promptId", "ffffffffffffffff"), ("stage", "publish"),
  ]

  for (name, value) in changes {
    var info = test.userInfo

    info[name] = value
    #expect(
      SignedPush(userInfo: info, category: test.category, pushKey: test.pushKey, now: test.beforeExpiry) == nil,
      "\(name) changed")

    info[name] = nil

    if test.userInfo[name] != nil {
      #expect(
        SignedPush(userInfo: info, category: test.category, pushKey: test.pushKey, now: test.beforeExpiry) == nil,
        "\(name) removed")
    }
  }

  #expect(
    SignedPush(userInfo: test.userInfo, category: "VISOR_REX_APPROVAL", pushKey: test.pushKey, now: test.beforeExpiry)
      == nil)
}
