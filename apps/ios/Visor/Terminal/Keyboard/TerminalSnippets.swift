import Observation
import SwiftUI
import TerminalCore
import VisorKit

extension TerminalSnippet {
  enum Press {
    case key(TerminalKey, TerminalModifiers)
    case text(String)
    case paste(String)
  }

  var presses: [Press] {
    tokens?.map(\.press) ?? [.paste(text)] + (enter ? [.key(.enter, [])] : [])
  }

  var shown: String {
    tokens?.map(\.shown).joined(separator: ", ") ?? text
  }

  static var keysHelp: String {
    "Keys: ^x holds Control, and \(named.map(\.name).formatted(.list(type: .and))) name keys. A command is typed as it is."
  }

  private var tokens: [(press: Press, shown: String)]? {
    guard let keys, !keys.isEmpty else { return nil }

    return keys.split(separator: " ").map(Self.token)
  }

  private static func token(_ word: Substring) -> (press: Press, shown: String) {
    if word.count == 2, word.hasPrefix("^"), let character = word.last {
      return (.key(.character(character), [.control]), "ctrl \(character)")
    }

    guard let named = named.first(where: { $0.name == word.lowercased() }) else {
      return (.text(String(word)), String(word))
    }

    return (.key(named.key, named.modifiers), named.shown)
  }

  private static let named: [(name: String, key: TerminalKey, modifiers: TerminalModifiers, shown: String)] = [
    ("<esc>", .escape, [], "esc"), ("<tab>", .tab, [], "tab"), ("<s-tab>", .tab, [.shift], "shift tab"),
    ("<enter>", .enter, [], "return"), ("<cr>", .enter, [], "return"), ("<up>", .up, [], "up"),
    ("<down>", .down, [], "down"), ("<left>", .left, [], "left"), ("<right>", .right, [], "right"),
    ("<bs>", .backspace, [], "backspace"),
  ]
}

@Observable
final class TerminalSnippets {
  @ObservationIgnored private let store: SnippetStore

  var all: [TerminalSnippet] { didSet { store.save(all) } }

  init() {
    let store = SnippetStore(key: TerminalSettings.snippets)

    self.store = store
    all = store.load()
  }

  func members(of group: TerminalSnippet.Group) -> [TerminalSnippet] {
    all.filter { $0.group == group }
  }

  func add(to group: TerminalSnippet.Group) {
    all.append(Self.blank(in: group))
  }

  func dropBlanks() {
    all.removeAll { $0 == Self.blank($0.id, in: $0.group) }
  }

  private static func blank(_ id: UUID = UUID(), in group: TerminalSnippet.Group) -> TerminalSnippet {
    TerminalSnippet(id: id, name: "new", text: "", group: group)
  }
}

struct SnippetsSheet: View {
  @Environment(\.dismiss) private var dismiss
  @Bindable var snippets: TerminalSnippets
  var adding: TerminalSnippet.Group?
  @State private var group: TerminalSnippet.Group = .shell

  var body: some View {
    NavigationStack {
      List {
        Section {
          ForEach($snippets.all) { $snippet in
            if snippet.group == group {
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
          Text(TerminalSnippet.keysHelp)
        }
        .listRowBackground(Palette.panel)
      }
      .pinnedBar(.top) {
        Picker("Group", selection: $group) {
          ForEach(TerminalSnippet.Group.allCases) { Text($0.title).tag($0) }
        }
        .segmentedTabs(group)
      }
      .scrollContentBackground(.hidden)
      .navigationTitle("Snippets")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { EditButton() }
        ToolbarItem(placement: .topBarTrailing) { Button("Add", systemImage: "plus") { snippets.add(to: group) } }
        ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
      }
      .onAppear {
        if let adding {
          group = adding
          snippets.add(to: adding)
        }
      }
      .onDisappear { snippets.dropBlanks() }
    }
  }
}

extension TerminalSession {
  func run(_ snippet: TerminalSnippet) {
    for press in snippet.presses {
      switch press {
      case .key(let key, let modifiers): send(terminal.encode(key, modifiers: modifiers))
      case .text(let text): send(Array(text.utf8))
      case .paste(let text): send(terminal.paste(text))
      }
    }
  }
}
