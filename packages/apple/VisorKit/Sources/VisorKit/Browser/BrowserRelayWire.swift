import Foundation

struct BrowserRelayRules: Decodable, Sendable {
  let events: String
  let reply: String
  let event: String
  let command: String
  let replyBytes: Int
  let tooLargeError: String
  let pageEvents: Set<String>

  static var shared: BrowserRelayRules { Contract.shared.browserRelay }
}

public enum BrowserRelayLimits {
  public static var replyBytes: Int { BrowserRelayRules.shared.replyBytes }
  public static var tooLargeError: String { BrowserRelayRules.shared.tooLargeError }
}

public struct BrowserRelayCommand: Decodable, Equatable, Sendable {
  public enum Kind: String, Decodable, Equatable, Sendable {
    case list, open, send, close
  }

  public let kind: Kind
  public let requestId: String?
  public let sessionId: String?
  public let targetId: String?
  public let method: String?
  public let params: [String: JSONValue]?
  public let cdpSessionId: String?

  public init?(_ event: ServerSentEvent) {
    guard event.event == BrowserRelayRules.shared.command,
      let decoded = try? JSONDecoder().decode(Self.self, from: Data(event.data.utf8))
    else { return nil }

    self = decoded
  }
}

public struct BrowserRelayTarget: Codable, Equatable, Sendable {
  public let id: String
  public let title: String
  public let url: String
  public let faviconUrl: String?

  public init(id: String, title: String, url: String, faviconUrl: String? = nil) {
    self.id = id
    self.title = title
    self.url = url
    self.faviconUrl = faviconUrl
  }
}

public enum BrowserRelayWire {
  public static func passesOn(_ event: String) -> Bool { BrowserRelayRules.shared.pageEvents.contains(event) }

  // oxlint-disable-next-line visor/comments -- these DevTools commands overrule what Visor asks the person, or wrap or hand a page commands that do
  /// What an agent may not do to a page: say where its downloads go or what it may use, or have another command
  /// carry one that does.
  private static let refused: Set = [
    "Page.setDownloadBehavior", "Browser.setDownloadBehavior", "Browser.setPermission", "Browser.grantPermissions",
    "Browser.resetPermissions", "Target.sendMessageToTarget", "Target.exposeDevToolsProtocol",
  ]

  public static func admits(_ method: String) -> Bool { !refused.contains(method) }

  private struct TargetsResult: Encodable {
    let targets: [BrowserRelayTarget]
  }

  private struct TargetsReply: Encodable {
    let host: String
    let requestId: String
    let result: TargetsResult
  }

  private struct ErrorReply: Encodable {
    let host: String
    let requestId: String
    let error: String
  }

  private struct DetachedEvent: Encodable {
    let host: String
    let sessionId: String
    let detached: Bool
  }

  private static let encoder = JSONEncoder()

  public static func encodeTargetsReply(
    host: UUID, requestId: String, targets: [BrowserRelayTarget]
  ) throws -> Data {
    try encoder.encode(
      TargetsReply(host: host.uuidString.lowercased(), requestId: requestId, result: TargetsResult(targets: targets)))
  }

  public static func encodeErrorReply(host: UUID, requestId: String, error: String) throws -> Data {
    try encoder.encode(ErrorReply(host: host.uuidString.lowercased(), requestId: requestId, error: error))
  }

  public static func encodeRawResultReply(host: UUID, requestId: String, resultJSON: Data) throws -> Data {
    let hostJSON = try encoder.encode(host.uuidString.lowercased())
    let idJSON = try encoder.encode(requestId)
    let rawResult = resultJSON.isEmpty ? Data("{}".utf8) : resultJSON

    var out = Data(capacity: 36 + hostJSON.count + idJSON.count + rawResult.count)
    out.append(contentsOf: #"{"host":"#.utf8)
    out.append(hostJSON)
    out.append(contentsOf: #","requestId":"#.utf8)
    out.append(idJSON)
    out.append(contentsOf: #","result":"#.utf8)
    out.append(rawResult)
    out.append(contentsOf: "}".utf8)

    return out
  }

  public static func encodeRawEvent(
    host: UUID, sessionId: String, method: String, paramsJSON: Data
  ) throws -> Data {
    let hostJSON = try encoder.encode(host.uuidString.lowercased())
    let sessionJSON = try encoder.encode(sessionId)
    let methodJSON = try encoder.encode(method)
    let rawParams = paramsJSON.isEmpty ? Data("{}".utf8) : paramsJSON

    var out = Data(capacity: 48 + hostJSON.count + sessionJSON.count + methodJSON.count + rawParams.count)
    out.append(contentsOf: #"{"host":"#.utf8)
    out.append(hostJSON)
    out.append(contentsOf: #","sessionId":"#.utf8)
    out.append(sessionJSON)
    out.append(contentsOf: #","method":"#.utf8)
    out.append(methodJSON)
    out.append(contentsOf: #","params":"#.utf8)
    out.append(rawParams)
    out.append(contentsOf: "}".utf8)

    return out
  }

  public static func encodeDetachedEvent(host: UUID, sessionId: String) throws -> Data {
    try encoder.encode(DetachedEvent(host: host.uuidString.lowercased(), sessionId: sessionId, detached: true))
  }
}

extension VisorClient {
  public func browserRelayCommands(host: UUID) -> LiveStream {
    LiveStream(client: self, path: Self.path(BrowserRelayRules.shared.events, ["host": host.uuidString.lowercased()]))
  }

  public func sendBrowserRelayReply(_ body: Data) async throws {
    try await data(for: request(BrowserRelayRules.shared.reply, method: "POST", body: body))
  }

  public func sendBrowserRelayEvent(_ body: Data) async throws {
    try await data(for: request(BrowserRelayRules.shared.event, method: "POST", body: body))
  }
}
