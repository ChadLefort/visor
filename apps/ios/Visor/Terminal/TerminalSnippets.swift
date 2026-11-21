import Observation
import SwiftUI
import TerminalCore

/// A saved command or key combination the snippets panel sends. `keys` is written as a phone types
/// it, like `^c` to stop a program: `^x` holds Control, `<esc>`, `<tab>`, `<s-tab>`, `<enter>`
/// and the arrows name keys, and anything else is typed as it is. Without keys, `text` is typed, with
/// or without Return.
struct TerminalSnippet: Codable, Hashable, Identifiable {
  var id = UUID()
  var name: String
  var text: String
  var enter = true
  var group: Group? = .shell
  var keys: String?

  enum Group: String, Codable, CaseIterable, Identifiable {
    /// Rex's group holds no snippets of the owner's own: its tiles are Rex's actions, in a Rex terminal.
    case shell, agents, rex

    var id: String { rawValue }

    // A group this build doesn't know, like one an older build saved, reads as the shell's, so one
    // snippet can't lose the rest.
    init(from decoder: any Decoder) throws {
      self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .shell
    }

    var title: String {
      switch self {
      case .shell: "Shell"
      case .agents: "Agents"
      case .rex: "Rex"
      }
    }

    /// The groups the owner keeps snippets in.
    static var editable: [Group] { allCases.filter { $0 != .rex } }
  }

  /// What its tile shows on top: the keys in words, a comma between them, or the command.
  var shown: String {
    guard let keys, !keys.isEmpty else { return text }

    return keys.split(separator: " ").map { token in
      if token.count == 2, token.hasPrefix("^"), let character = token.last { return "ctrl \(character)" }

      return Self.named[token.lowercased()]?.shown ?? String(token)
    }
    .joined(separator: ", ")
  }

  /// The keys as presses and text, for the terminal to encode.
  var presses: [Press] {
    guard let keys else { return [] }

    return keys.split(separator: " ").map { token in
      let word = String(token)

      if word.count == 2, word.hasPrefix("^"), let character = word.last {
        return .key(.character(character), [.control])
      }

      return Self.named[word.lowercased()].map { .key($0.key, $0.modifiers) } ?? .text(word)
    }
  }

  /// The keys a snippet names, as it writes them, and as its tile shows them.
  private static let named: [String: (key: TerminalKey, modifiers: TerminalModifiers, shown: String)] = [
    "<esc>": (.escape, [], "esc"), "<tab>": (.tab, [], "tab"), "<s-tab>": (.tab, [.shift], "shift tab"),
    "<enter>": (.enter, [], "return"), "<cr>": (.enter, [], "return"), "<up>": (.up, [], "up"),
    "<down>": (.down, [], "down"), "<left>": (.left, [], "left"), "<right>": (.right, [], "right"),
    "<bs>": (.backspace, [], "backspace"),
  ]

  enum Press {
    case key(TerminalKey, TerminalModifiers)
    case text(String)
  }
}

/// The snippets, kept on this iPhone.
@Observable
final class TerminalSnippets {
  static let shared = TerminalSnippets()

  var all: [TerminalSnippet] { didSet { save() } }

  private static let key = "terminalSnippets"
  private static let seeded = "terminalSnippetGroups"
  private static let agentKeys = "terminalAgentKeys"

  private static func combo(_ name: String, _ keys: String, _ group: TerminalSnippet.Group) -> TerminalSnippet {
    TerminalSnippet(name: name, text: "", enter: false, group: group, keys: keys)
  }

  private static let shell = [
    TerminalSnippet(name: "status", text: "git status"),
    TerminalSnippet(name: "diff", text: "git diff"),
    TerminalSnippet(name: "ls", text: "ls -la"),
    TerminalSnippet(name: "cd ..", text: "cd .."),
  ]

  private static let grouped = [
    combo("stop", "^c", .agents), combo("rewind", "<esc> <esc>", .agents), combo("mode", "<s-tab>", .agents),
    TerminalSnippet(name: "clear", text: "/clear", group: .agents),
    TerminalSnippet(name: "compact", text: "/compact", group: .agents),
    TerminalSnippet(name: "resume", text: "/resume", group: .agents),
  ]

  init() {
    var saved =
      UserDefaults.standard.data(forKey: Self.key).flatMap {
        try? JSONDecoder().decode([Saved].self, from: $0).compactMap(\.snippet)
      } ?? Self.shell

    // Snippets saved before there were groups are the shell's; agents start with theirs once.
    if !UserDefaults.standard.bool(forKey: Self.seeded) {
      saved =
        saved.map { snippet in
          var snippet = snippet

          snippet.group = snippet.group ?? .shell

          return snippet
        } + Self.grouped
      UserDefaults.standard.set(true, forKey: Self.seeded)
    }

    // Once, the agents' keys come back where a group this build doesn't know cost them.
    if !UserDefaults.standard.bool(forKey: Self.agentKeys) {
      if !saved.contains(where: { $0.group == .agents }) { saved += Self.grouped.filter { $0.group == .agents } }

      UserDefaults.standard.set(true, forKey: Self.agentKeys)
    }

    all = saved
  }

  /// One saved snippet, or none for one this build can't read, so it can't cost the rest when the
  /// list is saved again.
  private struct Saved: Decodable {
    let snippet: TerminalSnippet?

    init(from decoder: any Decoder) {
      snippet = try? TerminalSnippet(from: decoder)
    }
  }

  func members(of group: TerminalSnippet.Group) -> [TerminalSnippet] {
    all.filter { ($0.group ?? .shell) == group }
  }

  private func save() {
    UserDefaults.standard.set(try? JSONEncoder().encode(all), forKey: Self.key)
  }
}

/// Adds, edits, reorders and removes snippets, by group.
struct SnippetsSheet: View {
  @Environment(\.dismiss) private var dismiss
  @Bindable var snippets = TerminalSnippets.shared
  var adding: TerminalSnippet.Group?
  @State private var group: TerminalSnippet.Group = .shell

  var body: some View {
    NavigationStack {
      List {
        Section {
          Picker("Group", selection: $group) {
            ForEach(TerminalSnippet.Group.editable) { Text($0.title).tag($0) }
          }
          .pickerStyle(.segmented)
          .listRowBackground(Color.clear)
          .listRowInsets(EdgeInsets())
        }

        Section {
          ForEach($snippets.all) { $snippet in
            if (snippet.group ?? .shell) == group {
              VStack(alignment: .leading, spacing: 8) {
                TextField("Name", text: $snippet.name).font(.body.weight(.medium))
                TextField(
                  "Keys, like ^b c or <esc>",
                  text: Binding(get: { snippet.keys ?? "" }, set: { snippet.keys = $0.isEmpty ? nil : $0 })
                )
                .font(.mono(14))
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()

                if snippet.keys == nil {
                  TextField("Or a command", text: $snippet.text, axis: .vertical)
                    .font(.mono(14))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                  Toggle("Press Return", isOn: $snippet.enter).font(.subheadline)
                }
              }
              .padding(.vertical, 4)
            }
          }
          .onDelete { snippets.all.remove(atOffsets: $0) }
          .onMove { snippets.all.move(fromOffsets: $0, toOffset: $1) }
        } footer: {
          Text(
            "Keys: ^x holds Control, and <esc>, <tab>, <s-tab>, <enter> and the arrows name keys. A command is typed as it is."
          )
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .background(Palette.bg)
      .navigationTitle("Snippets")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { EditButton() }
        ToolbarItem(placement: .topBarTrailing) { Button("Add", systemImage: "plus") { add() } }
        ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
      }
      .onAppear {
        if let adding {
          group = adding
          add()
        }
      }
    }
  }

  private func add() {
    snippets.all.append(TerminalSnippet(name: "new", text: "", group: group))
  }
}
