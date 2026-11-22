import Foundation

/// A saved command or key combination the terminal's snippets panel sends. `keys` is written as a
/// phone types it, like `^c` to stop a program; without keys, `text` is typed, with or without Return.
public struct TerminalSnippet: Codable, Hashable, Identifiable, Sendable {
  public var id: UUID
  public var name: String
  public var text: String
  public var enter: Bool
  public var group: Group
  public var keys: String?

  public init(
    id: UUID = UUID(), name: String, text: String, enter: Bool = true, group: Group = .shell, keys: String? = nil
  ) {
    self.id = id
    self.name = name
    self.text = text
    self.enter = enter
    self.group = group
    self.keys = keys
  }

  public enum Group: String, Codable, CaseIterable, Identifiable, Sendable {
    case shell, agents

    public var id: String { rawValue }

    public var title: String {
      switch self {
      case .shell: "Shell"
      case .agents: "Agents"
      }
    }
  }
}

/// The snippets kept on this iPhone, saved with the version of their format. A list an earlier build
/// saved is brought up to date once; one this build can't read is set aside, never saved over.
public struct SnippetStore {
  static let version = 2

  private let defaults: UserDefaults
  private let key: String

  public init(defaults: UserDefaults = .standard, key: String) {
    self.defaults = defaults
    self.key = key
  }

  /// What a new phone starts with.
  public static let starters =
    [
      TerminalSnippet(name: "status", text: "git status"),
      TerminalSnippet(name: "diff", text: "git diff"),
      TerminalSnippet(name: "ls", text: "ls -la"),
      TerminalSnippet(name: "cd ..", text: "cd .."),
    ] + agents

  private static let agents = [
    combo("stop", "^c"), combo("rewind", "<esc> <esc>"), combo("mode", "<s-tab>"),
    TerminalSnippet(name: "clear", text: "/clear", group: .agents),
    TerminalSnippet(name: "compact", text: "/compact", group: .agents),
    TerminalSnippet(name: "resume", text: "/resume", group: .agents),
  ]

  private static func combo(_ name: String, _ keys: String) -> TerminalSnippet {
    TerminalSnippet(name: name, text: "", enter: false, group: .agents, keys: keys)
  }

  /// Where a list this build can't read is kept.
  var unreadKey: String { key + ".unread" }

  public func load() -> [TerminalSnippet] {
    guard let data = defaults.data(forKey: key) else { return Self.starters }

    if let saved = try? JSONDecoder().decode(Saved.self, from: data) {
      if saved.version == Self.version { return saved.snippets }
    } else if let first = try? JSONDecoder().decode([FirstFormat].self, from: data) {
      let snippets = upgrade(first.compactMap(\.snippet))

      save(snippets)

      return snippets
    }

    defaults.set(data, forKey: unreadKey)
    defaults.removeObject(forKey: key)

    return Self.starters
  }

  public func save(_ snippets: [TerminalSnippet]) {
    // Strings, a UUID and flags always encode.
    guard let data = try? JSONEncoder().encode(Saved(version: Self.version, snippets: snippets)) else { return }

    defaults.set(data, forKey: key)
  }

  private struct Saved: Codable {
    let version: Int
    let snippets: [TerminalSnippet]
  }

  // The first format kept two flags beside the list: that the agents' snippets were added, and that
  // they were added again for anyone a group the build didn't know had cost them.
  private func upgrade(_ snippets: [TerminalSnippet]) -> [TerminalSnippet] {
    let seeded = defaults.bool(forKey: "terminalSnippetGroups")
    let restored = defaults.bool(forKey: "terminalAgentKeys")
    let lacksAgents = !snippets.contains { $0.group == .agents }

    defaults.removeObject(forKey: "terminalSnippetGroups")
    defaults.removeObject(forKey: "terminalAgentKeys")

    return !seeded || (!restored && lacksAgents) ? snippets + Self.agents : snippets
  }
}

/// One snippet of the first format, a bare list: one saved before groups has none, a group this build
/// doesn't know reads as the shell's, and one that can't be read at all is skipped.
private struct FirstFormat: Decodable {
  let snippet: TerminalSnippet?

  private struct Entry: Decodable {
    let id: UUID
    let name: String
    let text: String
    let enter: Bool
    let group: String?
    let keys: String?
  }

  init(from decoder: any Decoder) {
    snippet = (try? Entry(from: decoder)).map {
      TerminalSnippet(
        id: $0.id, name: $0.name, text: $0.text, enter: $0.enter,
        group: $0.group.flatMap(TerminalSnippet.Group.init(rawValue:)) ?? .shell, keys: $0.keys)
    }
  }
}
