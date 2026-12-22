import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- GitHub refuses an author's own approval
/// GitHub doesn't let authors approve or ask for changes on their own pull request.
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
          .segmentedTabs(event)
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
      .formStyle(.grouped)
      .listScreen()
      .navigationTitle("Review \(number.issueReference)")
      .inlineBarTitle()
      .barItems {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button(event.label) { Task { await submit() } }
            .glassButton(prominent: true)
            .disabled(sending || !event.accepts(text, comments: comments.count))
            .accessibilityIdentifier("pull-review-submit")
        }
      }
      .interactiveDismissDisabled(sending)
      .onAppear { typing = true }
    }
    .drawer()
  }

  private var draftKey: String { PullReviewDrafts.key(repository, number) }

  private var comments: [GithubReviewComment] { app.reviewDrafts.comments(draftKey) }

  private func submit() async {
    sending = true
    problem = nil

    defer { sending = false }

    switch await app.review(repository, number, event: event, head: head, body: text) {
    case .sent:
      dismiss()
      await reviewed()
    case .failed(let message): problem = message
    case .offline: break
    }
  }
}

enum ReviewSending {
  case sent
  case failed(String?)
  case offline
}

extension AppModel {
  func review(
    _ repository: String, _ number: Int, event: GithubReviewEvent, head: String, body: String
  ) async
    -> ReviewSending
  {
    guard let client else { return .offline }

    let key = PullReviewDrafts.key(repository, number)
    let sent = reviewDrafts.comments(key)

    do {
      try await queries.mutate(
        GitHubService.review(
          repository, number, event: event, head: reviewDrafts.head(key) ?? head,
          body: body.trimmingCharacters(in: .whitespacesAndNewlines), comments: sent))
    } catch {
      return .failed(VisorError.reaching(client.host, failed: error)?.message)
    }

    reviewDrafts.remove(Set(sent.map(\.id)), from: key)

    return .sent
  }
}
