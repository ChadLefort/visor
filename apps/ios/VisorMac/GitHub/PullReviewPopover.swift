import SwiftUI
import VisorKit

struct PullReviewPopover: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let number: Int
  let head: String
  // oxlint-disable-next-line visor/comments -- GitHub API rule on self-reviews
  /// GitHub doesn't let authors approve or ask for changes on their own pull request.
  let ownPull: Bool
  let reviewed: () async -> Void
  @State private var event = GithubReviewEvent.comment
  @State private var text = ""
  @State private var sending = false
  @State private var problem: String?
  @State private var keyed: GithubReviewEvent?
  @FocusState private var typing: Bool

  private var drafted: Int { app.reviewDrafts.comments(PullReviewDrafts.key(repository, number)).count }

  var body: some View {
    PopoverPanel(width: 560) {
      PopoverHeading(
        "Review \(number.issueReference)",
        note: drafted == 0 ? nil : drafted == 1 ? "1 file comment goes with it" : "\(drafted) file comments go with it")

      if ownPull {
        PopoverNote("You opened this pull request, so you can only comment.")
      } else {
        ForEach(GithubReviewEvent.allCases) { item in
          PopoverRow(item.label, detail: Self.detail(item), selected: item == event, highlighted: keyed == item) {
            event = item
          } lead: {
            Image(systemName: Self.symbol(item)).font(.system(size: 14)).foregroundStyle(Self.tint(item))
          }
        }
      }

      MarkdownComposer(
        text: $text, prompt: event == .approve || drafted > 0 ? "Add a comment, if you like" : "Leave a comment",
        busy: sending || !event.accepts(text, comments: drafted), sendTitle: event.label, sendsEmpty: true,
        focused: $typing
      ) {
        GitHubText(
          text: $0.isEmpty ? "Nothing to preview." : $0, images: .github(repository: repository, number: number))
      } send: {
        Task { await submit() }
      }
      .padding(Space.xs)

      if let problem {
        Label(problem, systemImage: "exclamationmark.triangle.fill").font(.system(size: 13))
          .foregroundStyle(Palette.red).padding(Space.sm)
      }
    }
    .popoverKeys(ownPull ? [] : GithubReviewEvent.allCases, highlighted: $keyed) { event = $0 }
    .onAppear { typing = true }
  }

  private static func detail(_ event: GithubReviewEvent) -> String {
    switch event {
    case .comment: "General feedback, without approving"
    case .approve: "Give your approval to merge"
    case .requestChanges: "Feedback that must be addressed first"
    }
  }

  private static func symbol(_ event: GithubReviewEvent) -> String {
    switch event {
    case .comment: "text.bubble"
    case .approve: "checkmark.circle"
    case .requestChanges: "exclamationmark.bubble"
    }
  }

  private static func tint(_ event: GithubReviewEvent) -> Color {
    switch event {
    case .comment: Palette.muted
    case .approve: Palette.green
    case .requestChanges: Palette.red
    }
  }

  private func submit() async {
    sending = true
    problem = nil

    defer { sending = false }

    switch await app.review(repository, number, event: event, head: head, body: text) {
    case .sent: await reviewed()
    case .failed(let message): problem = message ?? "GitHub didn't take the review."
    case .offline: break
    }
  }
}
