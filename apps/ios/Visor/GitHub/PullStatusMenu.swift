import SwiftUI
import VisorKit

struct PullStatusMenu: View {
  let detail: GithubPullDetail
  let busy: Bool
  let merge: () -> Void
  let change: (GithubPullStatusAction) -> Void

  private var pull: GithubPull { detail.pull }

  private var actions: [GithubPullStatusAction] {
    GithubPullStatusAction.offered(state: pull.state, draft: pull.draft, editable: pull.editable == true)
  }

  private var mergeable: Bool { pull.state == .open && detail.merge?.choices.isEmpty == false }

  var body: some View {
    if actions.isEmpty && !mergeable {
      StagePill(label: pull.statusLabel, stage: pull.stage)
    } else {
      Menu {
        if mergeable {
          Button("Merge…", systemImage: "arrow.triangle.merge", action: merge)
          Divider()
        }

        ForEach(actions) { action in
          Button(Self.label(action), systemImage: Self.symbol(action), role: action == .close ? .destructive : nil) {
            change(action)
          }
        }
      } label: {
        StagePill(label: pull.statusLabel, stage: pull.stage, chevron: true)
      }
      .buttonStyle(.plain)
      .disabled(busy)
      .accessibilityLabel("Status: \(pull.statusLabel). Change status")
      .accessibilityIdentifier("pull-status")
    }
  }

  static func label(_ action: GithubPullStatusAction) -> String {
    switch action {
    case .ready: "Ready for review"
    case .draft: "Convert to draft"
    case .close: "Close pull request"
    case .reopen: "Reopen pull request"
    }
  }

  static func failure(_ action: GithubPullStatusAction, _ number: Int) -> String {
    switch action {
    case .ready: "Couldn't mark \(number.issueReference) ready for review"
    case .draft: "Couldn't turn \(number.issueReference) back into a draft"
    case .close: "Couldn't close \(number.issueReference)"
    case .reopen: "Couldn't reopen \(number.issueReference)"
    }
  }

  static func shortLabel(_ action: GithubPullStatusAction) -> String {
    switch action {
    case .ready: "Ready"
    case .draft: "Draft"
    case .close: "Close"
    case .reopen: "Reopen"
    }
  }

  static func symbol(_ action: GithubPullStatusAction) -> String {
    switch action {
    case .ready: "eye"
    case .draft: "pencil.circle"
    case .close: "xmark.circle"
    case .reopen: "arrow.uturn.backward.circle"
    }
  }
}

extension AppModel {
  func changePull(_ repository: String, _ number: Int, _ action: GithubPullStatusAction) async -> Bool {
    await attempt(PullStatusMenu.failure(action, number)) { try await $0.changePull(repository, number, action) } != nil
  }
}

extension View {
  func pullCloseConfirmation(_ number: Int, isPresented: Binding<Bool>, close: @escaping () -> Void) -> some View {
    confirmationDialog("Close \(number.issueReference)?", isPresented: isPresented, titleVisibility: .visible) {
      Button(PullStatusMenu.label(.close), role: .destructive, action: close)
    } message: {
      Text("It stays on GitHub, and you can reopen it later.")
    }
  }
}

struct PullCommentBar: View {
  let number: Int
  let send: (String) async -> Bool
  @State private var text = ""
  @State private var sending = false

  private var trimmed: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

  var body: some View {
    HStack(alignment: .bottom, spacing: 8) {
      TextField("Comment on \(number.issueReference)", text: $text, axis: .vertical)
        .lineLimit(1...6)
        .padding(.vertical, 8)
        .accessibilityIdentifier("pull-comment")

      Button("Send", systemImage: "arrow.up") {
        Task {
          sending = true

          if await send(trimmed) { text = "" }

          sending = false
        }
      }
      .labelStyle(.iconOnly)
      .buttonStyle(.glassProminent)
      .buttonBorderShape(.circle)
      .tint(Palette.accent)
      .disabled(sending || trimmed.isEmpty)
    }
    .padding(.leading, 16)
    .padding(.trailing, 6)
    .padding(.vertical, 4)
    .composerSurface()
    .padding(.horizontal, 12)
    .padding(.bottom, 8)
  }
}
