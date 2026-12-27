import Foundation

public struct PairingSide: Decodable, Sendable, Hashable, Identifiable {
  public enum State: String, OpenEnum, Sendable, CaseIterable {
    case confirm, waiting, linked, failed

    public init(unknown: String) { self = .failed }
  }

  public let id: String
  public let name: String
  public let url: String
  public let color: String?
  public let icon: String?
  public let code: String?
  public let state: State
  public let toJoin: Bool?
  public let error: String?

  public var finished: Bool { state == .linked || state == .failed }

  public var spacedCode: String? { code.map { "\($0.prefix(3)) \($0.dropFirst(3))" } }
}

public struct PairingView: Decodable, Sendable, Hashable {
  public let outgoing: PairingSide?
  public let incoming: [PairingSide]

  public var pollEvery: Duration {
    let rules = Contract.shared.linking.pairing.pollMs
    let sides = [outgoing].compactMap(\.self) + incoming

    return .milliseconds(sides.contains { !$0.finished } ? rules.going : rules.idle)
  }
}

public enum Pairing {
  struct Rules: Decodable, Sendable {
    struct Poll: Decodable, Sendable {
      let going: Int
      let idle: Int
    }

    let title: String
    let asking: String
    let asked: Words
    let askedToJoin: Words
    let incoming: Words
    let incomingToJoin: Words
    let pollMs: Poll
  }

  public struct Words: Decodable, Sendable {
    struct Said: Decodable, Sendable {
      let title: String
      let body: String
    }

    let confirm: Said
    let waiting: Said
    let linked: Said
    let code: String
    public let accept: String
    public let dismiss: String
  }

  public struct Message: Sendable, Equatable {
    public let title: String
    public let body: String
    public let code: String
  }

  public static let view = Query<PairingView>(QueryKey(["link", "pairing"]), fresh: .zero) {
    try await $0.get("/api/link/pairing")
  }

  public static var title: String { Contract.shared.linking.pairing.title }

  public static func asking(_ name: String) -> String {
    Contract.shared.linking.pairing.asking.replacingOccurrences(of: "{name}", with: name)
  }

  public static func words(_ side: PairingSide, asked: Bool) -> Words {
    let rules = Contract.shared.linking.pairing

    if side.toJoin == true { return asked ? rules.askedToJoin : rules.incomingToJoin }

    return asked ? rules.asked : rules.incoming
  }

  public static func message(_ side: PairingSide, asked: Bool) -> Message {
    let words = words(side, asked: asked)
    let said =
      switch side.state {
      case .confirm, .failed: words.confirm
      case .waiting: words.waiting
      case .linked: words.linked
      }
    let host = URL(string: side.url)?.host() ?? side.url
    let filled = { (text: String) in
      text.replacing(/\{(name|host)\}/) { $0.output.1 == "name" ? side.name : host }
    }

    return Message(title: filled(said.title), body: filled(said.body), code: filled(words.code))
  }
}

extension VisorClient {
  public enum PairingAnswer: String, Sendable {
    case match, approve, deny, cancel
  }

  public func pair(with instance: NearbyInstance) async throws -> PairingView {
    var row = ["id": instance.id, "ca": instance.ca, "url": instance.url]

    row["local"] = instance.local

    return try await post("/api/link/pairing", row)
  }

  public func answerPairing(_ id: String, _ answer: PairingAnswer) async throws -> PairingView {
    try await post("/api/link/pairing/\(answer.rawValue)", ["id": id])
  }
}
