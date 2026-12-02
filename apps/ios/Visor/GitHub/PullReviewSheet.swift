import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments
/// GitHub doesn't let authors approve or ask for changes on their own pull request, so the author
/// only comments.
struct PullReviewSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let repository: String
  let number: Int
  let head: String
  let ownPull: Bool
  let reviewed: () async -> Void
  @State private var event = GithubReviewEvent.comment
  @State private var text = ""
  @State private var sending = false
  @State private var problem: String?
  @FocusState private var typing: Bool

  var body: some View {
    NavigationStack {
      Form {
        if ownPull {
          Text("You opened this pull request, so you can only comment.").foregroundStyle(Palette.dim)
            .listRowBackground(Palette.panel)
        } else {
          Picker("Review", selection: $event) {
            ForEach(GithubReviewEvent.allCases) { Text($0.label).tag($0) }
          }
          .pickerStyle(.segmented)
          .listRowBackground(Color.clear)
          .listRowInsets(EdgeInsets())
        }

        Section("Comment") {
          TextField(
            event == .approve || !comments.isEmpty ? "Optional" : "Leave a comment", text: $text, axis: .vertical
          )
          .lineLimit(4...12)
          .focused($typing)
        }
        .listRowBackground(Palette.panel)

        if !comments.isEmpty {
          Label(
            comments.count == 1 ? "1 file comment goes with it" : "\(comments.count) file comments go with it",
            systemImage: "text.bubble"
          )
          .foregroundStyle(Palette.muted)
          .listRowBackground(Palette.panel)
        }

        if let problem {
          Label(problem, systemImage: "exclamationmark.triangle.fill").foregroundStyle(Palette.red)
            .listRowBackground(Palette.panel)
        }
      }
      .listScreen()
      .navigationTitle("Review \(number.issueReference)")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button(event.label) { Task { await submit() } }
            .buttonStyle(.glassProminent)
            .disabled(sending || !event.accepts(text, comments: comments.count))
            .accessibilityIdentifier("pull-review-submit")
        }
      }
      .interactiveDismissDisabled(sending)
      .onAppear { typing = true }
    }
    .presentationDetents([.medium, .large])
  }

  private var draftKey: String { PullReviewDrafts.key(repository, number) }

  private var comments: [GithubReviewComment] { app.reviewDrafts.comments(draftKey) }

  private func submit() async {
    guard let client = app.client else { return }

    let sent = comments

    sending = true
    problem = nil

    defer { sending = false }

    do {
      try await client.reviewPull(
        repository, number, event: event, head: app.reviewDrafts.head(draftKey) ?? head,
        body: text.trimmingCharacters(in: .whitespacesAndNewlines),
        comments: sent)
    } catch {
      problem = VisorError.reaching(client.host, failed: error)?.message

      return
    }

    app.reviewDrafts.remove(Set(sent.map(\.id)), from: draftKey)
    dismiss()
    await reviewed()
  }
}
