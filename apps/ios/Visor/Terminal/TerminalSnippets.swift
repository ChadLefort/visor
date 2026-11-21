import Observation
import SwiftUI

/// A saved command the keyboard row types: its name on the chip, and its text, with or without Return.
struct TerminalSnippet: Codable, Hashable, Identifiable {
  var id = UUID()
  var name: String
  var text: String
  var enter = true
}

/// The keyboard row's snippets, kept on this iPhone.
@Observable
final class TerminalSnippets {
  static let shared = TerminalSnippets()

  var all: [TerminalSnippet] { didSet { save() } }

  private static let key = "terminalSnippets"

  private static let starters = [
    TerminalSnippet(name: "status", text: "git status"),
    TerminalSnippet(name: "diff", text: "git diff"),
    TerminalSnippet(name: "ls", text: "ls -la"),
    TerminalSnippet(name: "cd ..", text: "cd .."),
  ]

  init() {
    all =
      UserDefaults.standard.data(forKey: Self.key).flatMap {
        try? JSONDecoder().decode([TerminalSnippet].self, from: $0)
      }
      ?? Self.starters
  }

  private func save() {
    UserDefaults.standard.set(try? JSONEncoder().encode(all), forKey: Self.key)
  }
}

/// Adds, edits, reorders and removes the keyboard row's snippets.
struct SnippetsSheet: View {
  @Environment(\.dismiss) private var dismiss
  @Bindable var snippets = TerminalSnippets.shared

  var body: some View {
    NavigationStack {
      List {
        ForEach($snippets.all) { $snippet in
          VStack(alignment: .leading, spacing: 8) {
            TextField("Name", text: $snippet.name).font(.body.weight(.medium))
            TextField("Command", text: $snippet.text, axis: .vertical)
              .font(.mono(14))
              .textInputAutocapitalization(.never)
              .autocorrectionDisabled()
            Toggle("Press Return", isOn: $snippet.enter).font(.subheadline)
          }
          .padding(.vertical, 4)
          .listRowBackground(Palette.panel)
        }
        .onDelete { snippets.all.remove(atOffsets: $0) }
        .onMove { snippets.all.move(fromOffsets: $0, toOffset: $1) }
      }
      .scrollContentBackground(.hidden)
      .background(Palette.bg)
      .navigationTitle("Snippets")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { EditButton() }
        ToolbarItem(placement: .topBarTrailing) {
          Button("Add", systemImage: "plus") { snippets.all.append(TerminalSnippet(name: "new", text: "")) }
        }
        ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
      }
    }
  }
}
