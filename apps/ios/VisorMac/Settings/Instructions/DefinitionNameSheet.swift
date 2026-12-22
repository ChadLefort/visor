import SwiftUI
import VisorKit

struct DefinitionNaming: Identifiable {
  enum Intent {
    case create
    case rename(DefinitionFile)
    case duplicate(DefinitionFile)
  }

  let kind: DefinitionKind
  let intent: Intent
  let id = UUID()

  var title: String {
    switch intent {
    case .create: "New \(kind.noun)"
    case .rename(let file): "Rename \(file.name)"
    case .duplicate(let file): "Duplicate \(file.name)"
    }
  }

  var action: String {
    switch intent {
    case .create: "Add \(kind.noun)"
    case .rename: "Rename"
    case .duplicate: "Duplicate"
    }
  }

  var initial: String {
    switch intent {
    case .create: ""
    case .rename(let file): file.name
    case .duplicate(let file): "\(file.name)-copy"
    }
  }

  var current: String? {
    if case .rename(let file) = intent { return file.name }

    return nil
  }
}

struct DefinitionNameSheet: View {
  let naming: DefinitionNaming
  let place: String
  let save: (String) async throws -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var name = ""
  @State private var problem: String?
  @State private var busy = false
  @FocusState private var typing: Bool

  var body: some View {
    DeskSheet(naming.title, subtitle: "In \(place)", width: 420) {
      SheetField(label: "Name") {
        TextField("Name", text: $name, prompt: Text(naming.kind == .subagent ? "reviewer" : "best-of-three"))
          .autocorrectionDisabled()
          .boardField(mono: true)
          .focused($typing)
          .onSubmit(submit)
          .onChange(of: name) { problem = nil }
      }

      SheetNote(naming.kind.words.renameNote, problem: problem)
    } actions: {
      Button("Cancel") { dismiss() }
      Button(busy ? "Saving…" : naming.action, action: submit)
        .buttonStyle(BoardButtonStyle(prominent: true))
        .keyboardShortcut(.defaultAction)
        .disabled(!ready || busy)
    }
    .onAppear {
      name = naming.initial
      typing = true
    }
  }

  private var trimmed: String { name.trimmingCharacters(in: .whitespaces) }
  private var ready: Bool { !trimmed.isEmpty && trimmed != naming.current }

  private func submit() {
    guard ready, !busy else { return }

    busy = true

    Task {
      defer { busy = false }

      do {
        try await save(trimmed)
        dismiss()
      } catch {
        problem = error.localizedDescription
      }
    }
  }
}
