import SwiftUI
import VisorKit

struct JiraDescriptionSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let key: String
  let onSaved: () async -> Void
  // oxlint-disable-next-line visor/comments
  // State, so a reread of the issue behind the sheet doesn't move what it started from.
  @State private var base: String
  @State private var text: String
  @State private var saving = false
  @State private var discarding = false

  init(key: String, description: String, onSaved: @escaping () async -> Void) {
    self.key = key
    self.onSaved = onSaved
    _base = State(initialValue: description)
    _text = State(initialValue: description)
  }

  var body: some View {
    NavigationStack {
      TextEditor(text: $text)
        .font(.body)
        .scrollContentBackground(.hidden)
        .padding(10)
        .panel()
        .overlay(alignment: .topLeading) {
          if text.isEmpty {
            Text("Describe this issue, in Markdown").foregroundStyle(Palette.dim)
              .padding(.horizontal, 15).padding(.vertical, 18)
              .allowsHitTesting(false)
          }
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .screenBackground()
        .navigationTitle("Edit \(key)")
        .navigationBarTitleDisplayMode(.inline)
        .disabled(saving)
        .toolbar { toolbar }
        .confirmationDialog("Discard your changes?", isPresented: $discarding, titleVisibility: .visible) {
          Button("Discard changes", role: .destructive) { dismiss() }
        }
        .interactiveDismissDisabled(saving || text != base)
    }
    .failureAlert()
  }

  @ToolbarContentBuilder
  private var toolbar: some ToolbarContent {
    ToolbarItem(placement: .cancellationAction) {
      Button("Cancel", role: .cancel) {
        if text == base { dismiss() } else { discarding = true }
      }
    }

    ToolbarItem(placement: .confirmationAction) {
      Button("Save") { Task { await save() } }
        .buttonStyle(.glassProminent)
        .disabled(saving || text == base)
        .accessibilityIdentifier("jira-description-save")
    }
  }

  private func save() async {
    saving = true

    defer { saving = false }

    let saved: Void? = await app.attempt("Couldn't save the description of \(key)") {
      try await $0.describe(key, as: text, over: base)
    }

    guard saved != nil else { return }

    dismiss()
    await onSaved()
  }
}
