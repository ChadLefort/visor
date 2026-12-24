import Foundation

public enum Mention: Sendable, Hashable {
  public enum After: Sendable, Hashable {
    case level(ThinkingLevel)
    case status(String)
  }

  case instance(LinkMember)
  case remoteChat(RemoteChat, on: LinkMember)
  case model(ModelOption, ThinkingLevel?)
  case agent(StageAgent)
  case file(String)
  case definition(AgentDefinition)
  case workflow(WorkflowName)
  case council(CouncilFile)
  case newAgent
  case chat(key: String, summary: String)

  public var name: String {
    switch self {
    case .instance(let member): member.name
    case .remoteChat(let chat, let member): "\(member.name) · \(chat.summary)"
    case .model(let model, _): model.name
    case .agent(let agent): agent.name
    case .file(let path): (path as NSString).lastPathComponent
    case .definition(let definition): definition.name
    case .workflow(let workflow): workflow.name
    case .council(let council): "Council · \(council.name)"
    case .newAgent: "New subagent"
    case .chat(_, let summary): summary
    }
  }

  public var after: After? {
    switch self {
    case .model(_, let level): level.map(After.level)
    case .agent(let agent): .status(agent.status)
    default: nil
    }
  }

  /// The palette color of a subagent's name and mark; anything else is in the text's own.
  public var tone: String? {
    switch self {
    case .agent(let agent): agent.tone
    case .definition(let definition): StageAgent.tone(definition.color)
    case .newAgent: StageAgent.tone(nil)
    default: nil
    }
  }
}

extension RemoteChat {
  public func member(among instances: [LinkMember]) -> LinkMember {
    instances.first { $0.url == instance.url } ?? LinkMember(url: instance.url, name: instance.name)
  }
}

public struct FoundMention: Sendable, Hashable {
  public let range: NSRange
  public let mention: Mention
}

public struct MentionSources: Sendable, Equatable {
  public struct Chat: Sendable, Hashable {
    let key: String
    let summary: String

    public init(key: String, summary: String) {
      self.key = key
      self.summary = summary
    }
  }

  public var instances: [LinkMember] = []
  public var remoteChats: [RemoteChat] = []
  public var models: [ModelOption] = []
  public var agents: [StageAgent] = []
  public var definitions: [AgentDefinition] = []
  public var files: [String] = []
  public var workflows: [WorkflowName] = []
  public var councils: [CouncilFile] = []
  public var chats: [Chat] = []

  public init() {}

  private static let token = try? NSRegularExpression(
    pattern: #"(?<![^\s(\[{])@[\p{L}\p{N}][\p{L}\p{N}._~+/:\[\]-]*"#)

  public func find(in text: String) -> [FoundMention] {
    guard text.contains("@"), let token = Self.token else { return [] }

    let masked = MentionQuery.maskCode(in: text)
    let prose = masked as NSString
    let named = files.isEmpty ? [] : fileMentions(in: prose)
    var found = named

    token.enumerateMatches(in: masked, range: NSRange(location: 0, length: prose.length)) { match, _, _ in
      guard let match, !named.contains(where: { NSLocationInRange(match.range.location, $0.range) }) else { return }

      let typed = NSRange(location: match.range.location + 1, length: match.range.length - 1)

      if let (mention, length) = resolve(prose.substring(with: typed)) {
        found.append(
          FoundMention(range: NSRange(location: match.range.location, length: length + 1), mention: mention))
      }
    }

    return found.sorted { $0.range.location < $1.range.location }
  }

  static func files(_ paths: [String], namedIn text: String) -> Set<String> {
    guard !paths.isEmpty, text.contains("@") else { return [] }

    var sources = MentionSources()

    sources.files = paths

    let prose = MentionQuery.maskCode(in: text) as NSString

    return Set(sources.fileMentions(in: prose).map { prose.substring(with: $0.range).dropFirst() }.map(String.init))
  }

  private func fileMentions(in prose: NSString) -> [FoundMention] {
    let sorted = files.sorted { $0.utf16.count > $1.utf16.count }
    var found: [FoundMention] = []
    var from = 0

    while from < prose.length {
      let at = prose.range(of: "@", range: NSRange(location: from, length: prose.length - from)).location

      guard at != NSNotFound else { break }

      from = at + 1

      if MentionQuery.startsMention(in: prose, at: at),
        let path = sorted.first(where: { MentionQuery.matchesFile($0, in: prose, at: at + 1) })
      {
        found.append(
          FoundMention(range: NSRange(location: at, length: (path as NSString).length + 1), mention: .file(path)))
      }
    }

    return found
  }

  // A full stop, colon or bracket after a mention isn't part of it, though a model id can end in a bracket.
  private func resolve(_ typed: String) -> (Mention, length: Int)? {
    var token = typed[...]

    while !token.isEmpty {
      if let mention = mention(String(token)) { return (mention, token.utf16.count) }

      guard let last = token.last, ".:]".contains(last) else { return nil }

      token.removeLast()
    }

    return nil
  }

  private func mention(_ token: String) -> Mention? {
    let rules = MentionRules.shared
    let handle = token.lowercased()

    if handle == rules.newAgent { return .newAgent }

    if let name = Self.rest(of: token, after: rules.councilPrefix) {
      return councils.first { $0.name.lowercased() == name.lowercased() }.map(Mention.council)
    }

    if let id = Self.rest(of: token, after: rules.workflowPrefix) {
      return workflows.first { $0.id == id }.map(Mention.workflow)
    }

    if let id = Self.rest(of: token, after: rules.agentPrefix) {
      return agents.first { $0.id == id }.map(Mention.agent)
    }

    if token.contains("/") { return model(token) }

    if token.contains(":") {
      return remoteChats.first { "\(MentionHandle.of($0.instance.name)):\($0.number)" == handle }
        .map { .remoteChat($0, on: $0.member(among: instances)) }
    }

    return instances.first { MentionHandle.of($0.name) == handle }.map(Mention.instance)
      ?? definitions.first { MentionHandle.of($0.name) == handle }.map(Mention.definition)
      ?? chats.first { $0.key == token }.map { .chat(key: $0.key, summary: $0.summary) }
  }

  private func model(_ token: String) -> Mention? {
    if let model = models.first(where: { $0.reference == token }) { return .model(model, nil) }

    guard let colon = token.lastIndex(of: ":"),
      let model = models.first(where: { $0.reference == token[..<colon] }),
      let level = model.thinkingLevels.first(where: { $0.rawValue == token[token.index(after: colon)...] })
    else { return nil }

    return .model(model, level)
  }

  private static func rest(of token: String, after prefix: String) -> String? {
    token.hasPrefix(prefix) ? String(token.dropFirst(prefix.count)) : nil
  }
}
