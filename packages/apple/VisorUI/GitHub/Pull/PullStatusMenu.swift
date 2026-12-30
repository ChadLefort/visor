import SwiftUI
import VisorKit

struct PullStatusMenu: View {
  let detail: GithubPullDetail
  let busy: Bool
  let merge: () -> Void
  let change: (GithubPullStatusAction) -> Void

  private var pull: GithubPull { detail.pull }

  private var mergeable: Bool { pull.state == .open && detail.merge?.choices.isEmpty == false }

  var body: some View {
    if pull.statusActions.isEmpty && !mergeable {
      StagePill(label: pull.statusLabel, stage: pull.stage)
    } else {
      Menu {
        if mergeable {
          Button("Merge…", systemImage: "arrow.triangle.merge", action: merge)
          Divider()
        }

        PullStatusButtons(pull: pull, change: change)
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

struct PullStatusButtons: View {
  let pull: GithubPull
  let change: (GithubPullStatusAction) -> Void

  var body: some View {
    ForEach(pull.statusActions) { action in
      Button(
        PullStatusMenu.label(action), systemImage: PullStatusMenu.symbol(action),
        role: action == .close ? .destructive : nil
      ) {
        change(action)
      }
    }
  }
}

extension AppModel {
  func changePull(_ repository: String, _ number: Int, _ action: GithubPullStatusAction) async -> Bool {
    await attempt(PullStatusMenu.failure(action, number), GitHubService.change(repository, number, action)) != nil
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
