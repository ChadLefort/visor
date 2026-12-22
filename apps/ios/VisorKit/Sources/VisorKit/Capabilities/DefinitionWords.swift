import Foundation

struct DefinitionRules: Decodable, Sendable {
  let kinds: [String: DefinitionWords]
  let check: DefinitionCheck.Rules
  let standing: DefinitionStanding
}

public struct DefinitionWords: Decodable, Sendable {
  public let broken: String
  public let readable: String
  public let placeholder: String
  public let renameNote: String
  let scopes: [String: String]
  let directoryLabels: [String: [String: String]]
}

struct DefinitionStanding: Decodable, Sendable {
  let off: String
  let replaced: String
  let replaces: String
  let project: String
}

public struct DefinitionCheck: Decodable, Sendable {
  public struct Rules: Decodable, Sendable {
    public let checking: String
    let waitMs: Int

    public var wait: Duration { .milliseconds(waitMs) }
  }

  public static var rules: Rules { Contract.shared.definitions.check }

  public let look: DefinitionFile.Look?
  public let error: String?
}

extension DefinitionKind {
  public var words: DefinitionWords {
    guard let words = Contract.shared.definitions.kinds[rawValue] else {
      preconditionFailure("contract.json has no words for a \(rawValue)")
    }

    return words
  }

  public func directoryLabel(_ file: DefinitionFile) -> String {
    words.directoryLabels[file.scope]?[file.folder] ?? file.folder
  }

  public func summary(_ file: DefinitionFile, _ look: DefinitionFile.Look?) -> String {
    let place = words.scopes[file.scope] ?? ""

    switch self {
    case .subagent:
      return [place, look?.model.map { "on \($0)" }, look?.thinking.map { "with \($0) thinking" }]
        .compactMap { $0 }.joined(separator: " ")
    case .council:
      return ([place] + (look?.lineup.map(Self.summary) ?? [])).joined(separator: " · ")
    }
  }

  private static func summary(_ lineup: CouncilLineup) -> [String] {
    let slots = lineup.workers + lineup.reviewers + [lineup.apply].compactMap { $0 }
    let models = slots.compactMap { slot in slot.model.map { "\($0.provider)/\($0.modelId)" } }
    let named = models.enumerated().filter { models.firstIndex(of: $1) == $0 }.map(\.element)

    return [
      count(lineup.workers, "worker"), count(lineup.reviewers, "reviewer"),
      Contract.shared.council.modes[lineup.mode] ?? lineup.mode,
    ] + named
  }

  private static func count(_ slots: [CouncilSlot], _ noun: String) -> String {
    let total = slots.reduce(0) { $0 + $1.count }

    return "\(total) \(noun)\(total == 1 ? "" : "s")"
  }
}

extension DefinitionFile {
  public func standing(_ look: Look?) -> [String] {
    let words = Contract.shared.definitions.standing

    return [
      look?.enabled == false ? words.off : nil,
      replaced == true ? words.replaced.replacingOccurrences(of: "{name}", with: name) : nil,
      replaces == true ? words.replaces.replacingOccurrences(of: "{name}", with: name) : nil,
      scope == "project" ? words.project : nil,
    ].compactMap { $0 }
  }
}

extension VisorClient {
  public func checkDefinition(_ kind: DefinitionKind, named name: String, text: String) async throws -> DefinitionCheck
  {
    try await post(kind.path + "/check", ["name": name, "text": text])
  }
}
