import Foundation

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

/// The snippets kept on this iPhone, saved with the version of their format. A list this build can't
/// read is set aside, never saved over.
public struct SnippetStore {
  static let version = 2

  private let defaults: UserDefaults
  private let key: String

  public init(defaults: UserDefaults = .standard, key: String) {
    self.defaults = defaults
    self.key = key
  }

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

  var unreadKey: String { key + ".unread" }

  public func load() -> [TerminalSnippet] {
    guard let data = defaults.data(forKey: key) else { return Self.starters }

    if let saved = try? JSONDecoder().decode(Saved.self, from: data), saved.version == Self.version {
      return saved.snippets
    }

    defaults.set(data, forKey: unreadKey)
    defaults.removeObject(forKey: key)

    return Self.starters
  }

  public func save(_ snippets: [TerminalSnippet]) {
    guard let data = try? JSONEncoder().encode(Saved(version: Self.version, snippets: snippets)) else { return }

    defaults.set(data, forKey: key)
  }

  private struct Saved: Codable {
    let version: Int
    let snippets: [TerminalSnippet]
  }
}
