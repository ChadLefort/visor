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
    case .create: "Add \(kind.noun.capitalized)"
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
    VStack(alignment: .leading, spacing: Space.lg) {
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(naming.title).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.text)
        Text("In \(place)").font(.system(size: 12.5)).foregroundStyle(Palette.muted)
      }

      VStack(alignment: .leading, spacing: Space.xs) {
        Text("Name").font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.text)

        TextField("Name", text: $name, prompt: Text(naming.kind == .subagent ? "reviewer" : "best-of-three"))
          .labelsHidden()
          .autocorrectionDisabled()
          .boardField(mono: true)
          .focused($typing)
          .onSubmit(submit)
          .onChange(of: name) { problem = nil }

        Text(problem ?? naming.kind.mention)
          .font(.system(size: 12))
          .foregroundStyle(problem == nil ? Palette.muted : Palette.red)
          .fixedSize(horizontal: false, vertical: true)
      }

      HStack(spacing: Space.xs) {
        Spacer()
        Button("Cancel") { dismiss() }.buttonStyle(BoardButtonStyle()).keyboardShortcut(.cancelAction)
        Button(busy ? "Saving…" : naming.action, action: submit)
          .buttonStyle(BoardButtonStyle(prominent: true))
          .keyboardShortcut(.defaultAction)
          .disabled(!ready || busy)
      }
    }
    .padding(Space.xl)
    .frame(width: 420)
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
