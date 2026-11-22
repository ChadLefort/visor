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

  /// What it sends, in order: its keys, or its command pasted and Return if it presses it.
  var presses: [Press] {
    tokens?.map(\.press) ?? [.paste(text)] + (enter ? [.key(.enter, [])] : [])
  }

  /// What its tile shows on top: the keys in words, a comma between them, or the command.
  var shown: String {
    tokens?.map(\.shown).joined(separator: ", ") ?? text
  }

  /// How keys are written, for the editor's help.
  static var keysHelp: String {
    "Keys: ^x holds Control, and \(named.map(\.name).formatted(.list(type: .and))) name keys. A command is typed as it is."
  }

  private var tokens: [(press: Press, shown: String)]? {
    guard let keys, !keys.isEmpty else { return nil }

    return keys.split(separator: " ").map(Self.token)
  }

  // `^x` holds Control, a name in angle brackets is a key, and anything else is typed as it is.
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

/// The snippets, kept on this iPhone.
@Observable
final class TerminalSnippets {
  static let shared = TerminalSnippets()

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
            ForEach(TerminalSnippet.Group.allCases) { Text($0.title).tag($0) }
          }
          .pickerStyle(.segmented)
          .listRowBackground(Color.clear)
          .listRowInsets(EdgeInsets())
        }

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
      .scrollContentBackground(.hidden)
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
