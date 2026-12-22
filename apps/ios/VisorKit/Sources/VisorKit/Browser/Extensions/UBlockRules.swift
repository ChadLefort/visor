import Foundation

// oxlint-disable-next-line visor/comments -- uBlock Origin Lite only takes settings from its own pages
/// What Visor asks of uBlock Origin Lite, as scripts for a page of its own. Each answers with `UBlockSites`.
public enum UBlockRules {
  // oxlint-disable-next-line visor/comments -- uBlock clears every rule id outside this range when it updates
  /// uBlock numbers its own rules below 5,000,000 and a person's from 9,000,000, and clears both on an update.
  private static let localRule = 7_000_000
  // oxlint-disable-next-line visor/comments -- the priority uBlock gives a site it is off on
  /// The same as uBlock gives a site it is off on, which no blocking rule reaches.
  private static let priority = 2_000_000

  private static let localAddresses =
    #"^https?://(localhost|[^/:]+\.(localhost|local)|127(\.[0-9]+){3}|10(\.[0-9]+){3}|192\.168(\.[0-9]+){2}"#
    + #"|172\.(1[6-9]|2[0-9]|3[01])(\.[0-9]+){2}|\[::1\])(:[0-9]+)?/"#

  private static let sites = "chrome.runtime.sendMessage({what: 'getFilteringModeDetails'})"

  public static func isLocal(_ address: URL) -> Bool {
    address.absoluteString.range(of: localAddresses, options: [.regularExpression, .caseInsensitive]) != nil
  }

  // oxlint-disable-next-line visor/comments -- uBlock's strict blocking swaps a page for one of its own
  /// Leaves local addresses alone, and blocks what a page loads but never the page itself, which uBlock would replace
  /// with a page of its own.
  public static func start() throws -> String {
    let rule: JSONValue = .object([
      "id": .number(Double(localRule)),
      "priority": .number(Double(priority)),
      "action": .object(["type": .string("allowAllRequests")]),
      "condition": .object([
        "regexFilter": .string(localAddresses),
        "resourceTypes": .array([.string("main_frame"), .string("sub_frame")]),
      ]),
    ])

    return """
      (async () => {
        await chrome.declarativeNetRequest.updateDynamicRules(
          {removeRuleIds: [\(localRule)], addRules: [\(try json(rule))]});
        await chrome.runtime.sendMessage({what: 'setStrictBlockMode', state: false});
        return \(sites);
      })()
      """
  }

  public static func turn(_ host: String, on: Bool) throws -> String {
    let message: JSONValue = .object([
      "what": .string("setFilteringMode"), "hostname": .string(host), "level": .number(on ? 2 : 0),
    ])

    return "chrome.runtime.sendMessage(\(try json(message))).then(() => \(sites))"
  }

  private static func json(_ value: JSONValue) throws -> String {
    String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
  }
}

public struct UBlockSites: Decodable, Equatable, Sendable {
  private let none: [String]

  public func isOff(on host: String) -> Bool {
    none.contains { host == $0 || host.hasSuffix(".\($0)") }
  }
}
