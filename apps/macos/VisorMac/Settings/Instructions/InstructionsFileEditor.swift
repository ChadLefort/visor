import SwiftUI
import VisorKit

struct InstructionsDefinition {
  let kind: DefinitionKind
  let file: DefinitionFile
  let check: (String) async throws -> DefinitionCheck
  let rename: () -> Void
  let delete: () -> Void
}

struct InstructionsFileActions {
  struct Open {
    let name: String
    let run: () -> Void
  }

  let reveal: (() -> Void)?
  let open: Open?
}

struct InstructionsFileEditor: View {
  let title: String
  var definition: InstructionsDefinition?
  let path: String
  var target: String?
  let about: String
  let placeholder: String
  let text: String
  let writable: Bool
  let problem: String?
  let actions: InstructionsFileActions
  let save: (String) async throws -> Void

  @State private var draft: String?
  @State private var saving = false
  @State private var failure: String?
  @State private var checked: (text: String, result: DefinitionCheck)?

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      header

      if let shown = failure ?? problem {
        Label(shown, systemImage: "exclamationmark.triangle").font(.system(size: 12)).foregroundStyle(Palette.red)
      }

      if !writable {
        Label("Visor can't write this file.", systemImage: "lock").font(.system(size: 12))
          .foregroundStyle(Palette.muted)
      }

      code

      if let definition { checkNote(definition.kind.words) }

      footer
    }
    .padding(.horizontal, Space.lg)
    .padding(.vertical, Space.lg)
    .task(id: draft) { await check() }
  }

  private var fileName: String { definition == nil ? title : "\(title).md" }
  private var look: DefinitionFile.Look? { (draft == nil ? nil : checked?.result.look) ?? definition?.file.look }
  private var mistake: String? { draft == nil ? definition?.file.error : checked?.result.error }
  private var checking: Bool { definition != nil && draft != nil && checked?.text != draft }

  private var current: String { draft ?? text }

  private var displayedPath: String {
    let short = TildePath.short(path)

    if let target { return "\(short) → \(TildePath.short(target))" }

    return short
  }

  private var header: some View {
    ViewThatFits(in: .horizontal) {
      HStack(alignment: .top, spacing: Space.md) {
        words.frame(minWidth: 300, idealWidth: 300, maxWidth: .infinity, alignment: .leading)
        openButtons.fixedSize()
      }

      VStack(alignment: .leading, spacing: Space.sm) {
        words
        openButtons
      }
    }
  }

  private var words: some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      HStack(spacing: Space.xs) {
        if let definition {
          DefinitionGlyph(kind: definition.kind, icon: look?.icon, color: look?.color, size: 17)
        }

        Text(title)
          .font(.system(size: 18, weight: .semibold))
          .foregroundStyle(definition?.kind.toneColor(for: look?.color) ?? Palette.text)
      }

      Text(definition.map { $0.kind.summary($0.file, look) } ?? about)
        .font(.system(size: 13))
        .foregroundStyle(Palette.muted)

      Text(displayedPath)
        .font(.mono(12))
        .foregroundStyle(Palette.dim)
        .lineLimit(1)
        .truncationMode(.middle)
        .textSelection(.enabled)
        .help(target ?? path)

      ForEach(definition?.file.standing(look) ?? [], id: \.self) { note in
        Text(note).font(.system(size: 13)).foregroundStyle(Palette.muted)
      }
    }
  }

  @ViewBuilder private func checkNote(_ words: DefinitionWords) -> some View {
    if let mistake {
      Label("\(mistake) \(words.broken)", systemImage: "exclamationmark.triangle")
        .font(.system(size: 13)).foregroundStyle(Palette.red)
    } else {
      Label {
        Text(checking ? DefinitionCheck.rules.checking : words.readable).foregroundStyle(Palette.muted)
      } icon: {
        Image(systemName: "checkmark").foregroundStyle(checking ? Palette.dim : Palette.green)
      }
      .font(.system(size: 13))
    }
  }

  private var openButtons: some View {
    WrappingRow(spacing: Space.xs) {
      if let reveal = actions.reveal {
        Button("Show in Finder", systemImage: "folder", action: reveal).buttonStyle(BoardButtonStyle())
      }

      if let open = actions.open {
        Button("Open in \(open.name)", systemImage: "arrow.up.forward.app", action: open.run)
          .buttonStyle(BoardButtonStyle())
      }
    }
  }

  private var code: some View {
    MarkdownEditor(
      fileName, text: Binding(get: { current }, set: { draft = $0 == text ? nil : $0 }), prompt: placeholder,
      height: .fills, defaultPreview: !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    )
    .disabled(!writable)
    .frame(minHeight: 280)
  }

  private var footer: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Space.sm) {
        definitionButtons
        Spacer(minLength: 0)
        draftButtons
      }

      VStack(alignment: .leading, spacing: Space.sm) {
        HStack(spacing: Space.sm) { definitionButtons }
        HStack(spacing: Space.sm) { draftButtons }
      }
    }
    .padding(.top, Space.xxs)
  }

  @ViewBuilder private var definitionButtons: some View {
    if let definition {
      Button("Delete…", role: .destructive, action: definition.delete)
        .buttonStyle(BoardButtonStyle())
        .disabled(saving || !writable)

      Button("Rename…", action: definition.rename)
        .buttonStyle(BoardButtonStyle())
        .disabled(draft != nil || saving || !writable)
    }
  }

  @ViewBuilder private var draftButtons: some View {
    Button("Discard") { draft = nil }
      .buttonStyle(BoardButtonStyle())
      .disabled(draft == nil || saving)

    Button(saving ? "Saving…" : "Save \(fileName)") { Task { await commit() } }
      .buttonStyle(BoardButtonStyle(prominent: true))
      .keyboardShortcut("s", modifiers: .command)
      .disabled(draft == nil || saving || !writable || checking || (draft != nil && mistake != nil))
  }

  private func check() async {
    guard let definition, let draft else { return }

    do {
      try await Task.sleep(for: DefinitionCheck.rules.wait)
      checked = (draft, try await definition.check(draft))
      failure = nil
    } catch {
      if !Task.isCancelled { failure = error.localizedDescription }
    }
  }

  private func commit() async {
    guard let draft else { return }

    saving = true
    failure = nil

    defer { saving = false }

    do {
      try await save(draft)
      self.draft = nil
    } catch {
      failure = error.localizedDescription
    }
  }
}
