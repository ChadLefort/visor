import SwiftUI
import VisorKit

struct InstructionsEditorBadge {
  let kind: DefinitionKind
  let icon: String?
  let color: String?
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
  var badge: InstructionsEditorBadge?
  let path: String
  var target: String?
  let about: String?
  let placeholder: String
  let text: String
  let writable: Bool
  let problem: String?
  let actions: InstructionsFileActions
  let save: (String) async throws -> Void

  @State private var draft: String?
  @State private var saving = false
  @State private var failure: String?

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

      footer
    }
    .padding(.horizontal, Space.lg)
    .padding(.vertical, Space.lg)
  }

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
        if let badge {
          DefinitionGlyph(kind: badge.kind, icon: badge.icon, color: badge.color, size: 17)
        }

        Text(title)
          .font(.system(size: 18, weight: .semibold))
          .foregroundStyle(badge.map { $0.kind.toneColor(for: $0.color) } ?? Palette.text)
      }

      if let about {
        Text(about)
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)
      }

      Text(displayedPath)
        .font(.mono(12))
        .foregroundStyle(Palette.dim)
        .lineLimit(1)
        .truncationMode(.middle)
        .textSelection(.enabled)
        .help(target ?? path)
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
      title, text: Binding(get: { current }, set: { draft = $0 == text ? nil : $0 }), prompt: placeholder,
      height: .fills, defaultPreview: !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    )
    .disabled(!writable)
    .frame(minHeight: 280)
  }

  private var footer: some View {
    HStack(spacing: Space.sm) {
      Spacer(minLength: 0)

      Button("Discard") { draft = nil }
        .buttonStyle(BoardButtonStyle())
        .disabled(draft == nil || saving)

      Button(saving ? "Saving…" : "Save \(title)") { Task { await commit() } }
        .buttonStyle(BoardButtonStyle(prominent: true))
        .keyboardShortcut("s", modifiers: .command)
        .disabled(draft == nil || saving || !writable)
    }
    .padding(.top, Space.xxs)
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
