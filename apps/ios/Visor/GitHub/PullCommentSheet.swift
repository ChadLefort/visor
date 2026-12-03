import SwiftUI
import VisorKit

struct PullCommentSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let repository: String
  let number: Int
  let sent: () async -> Void
  @State private var text = ""
  @State private var sending = false
  @FocusState private var typing: Bool

  private var trimmed: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Comment on \(number.issueReference)", text: $text, axis: .vertical)
            .lineLimit(4...12)
            .focused($typing)
            .accessibilityIdentifier("pull-comment")
        }
        .listRowBackground(Palette.panel)
      }
      .listScreen()
      .navigationTitle("Comment")
      .navigationSubtitle(number.issueReference)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Comment") { Task { await send() } }
            .buttonStyle(.glassProminent)
            .disabled(sending || trimmed.isEmpty)
            .accessibilityIdentifier("pull-comment-send")
        }
      }
      .interactiveDismissDisabled(sending || !trimmed.isEmpty)
      .onAppear { typing = true }
    }
    .presentationDetents([.medium, .large])
    .failureAlert()
  }

  private func send() async {
    sending = true

    defer { sending = false }

    let done: Void? = await app.attempt("Couldn't comment on \(number.issueReference)") {
      try await $0.commentOnPull(repository, number, trimmed)
    }

    guard done != nil else { return }

    dismiss()
    await sent()
  }
}
