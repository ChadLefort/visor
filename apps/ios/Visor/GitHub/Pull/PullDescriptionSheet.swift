import SwiftUI
import VisorKit

struct PullDescriptionSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let repository: String
  let number: Int
  let original: String
  let saved: () async -> Void
  @State private var text: String
  @State private var saving = false
  @FocusState private var typing: Bool

  init(repository: String, number: Int, body: String, saved: @escaping () async -> Void) {
    self.repository = repository
    self.number = number
    original = body
    self.saved = saved
    _text = State(initialValue: body)
  }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Describe this pull request", text: $text, axis: .vertical)
            .lineLimit(8...30)
            .focused($typing)
        }
        .listRowBackground(Palette.panel)
      }
      .formStyle(.grouped)
      .listScreen()
      .navigationTitle("Description")
      .navigationSubtitle(number.issueReference)
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          DiscardButton(changed: text != original) { Text("Cancel") }
        }
        ToolbarItem(placement: .confirmationAction) {
          Button("Save") { Task { await save() } }
            .glassButton(prominent: true)
            .disabled(saving || text == original)
            .accessibilityIdentifier("pull-description-save")
        }
      }
      .interactiveDismissDisabled(saving || text != original)
      .onAppear { typing = true }
    }
    .drawer([.large])
    .failureAlert()
  }

  private func save() async {
    saving = true

    defer { saving = false }

    let done: Void? = await app.attempt(
      "Couldn't save the description of \(number.issueReference)",
      GitHubService.describe(repository, number, body: text))

    guard done != nil else { return }

    dismiss()
    await saved()
  }
}
