import SwiftUI
import VisorKit

struct ConversationChanges: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  let git: GitModel
  let diff: EditorBridge
  @Binding var sending: Bool
  @State private var refreshingFromDiff = false

  var body: some View {
    Group {
      if let client = model.client, let url = Self.page(client, key: model.key) {
        EditorPage(url: url, client: client, editor: diff)
          #if !os(macOS)
            .ignoresSafeArea(edges: .bottom)
          #endif
      } else {
        ContentUnavailableView("Not connected", systemImage: "network.slash")
      }
    }
    .overlay {
      if let problem = diff.problem {
        ContentUnavailableView(
          "Can't show the changes", systemImage: "exclamationmark.triangle", description: Text(problem))
      } else if let reason = diff.changes?.unavailable {
        ContentUnavailableView("Can't compare", systemImage: "arrow.left.arrow.right", description: Text(reason))
      }
    }
    .bridgeProbes(diff)
    .pinnedBar(.bottom, inset: false) {
      if diff.ready {
        GitActionBar {
          Button("Commit", systemImage: "checkmark.circle") { git.composingCommit = true }
            .disabled(git.status.value?.staged.isEmpty ?? true)
            .accessibilityIdentifier("git-commit")

          Button("Ask Visor", systemImage: "sparkles") {
            Task { await git.askVisor(.commit, model.client) }
          }
          .disabled(git.status.value.map { $0.staged.isEmpty && $0.unstaged.isEmpty } ?? false)
          .accessibilityLabel("Ask Visor to commit")

          Button("Send review", systemImage: "paperplane") { sendReview() }
            #if os(macOS)
              .buttonStyle(BoardButtonStyle(prominent: true))
            #else
              .glassButton(prominent: true)
            #endif
            .disabled(sending || diff.drafts == 0)
            .accessibilityLabel("Send review to Visor")
        }
        #if os(macOS)
          .buttonStyle(BoardButtonStyle())
        #else
          .controlSize(.small)
        #endif
      }
    }
    .onChange(of: statusSignature) { old, new in
      guard old != nil, new != nil else { return }

      if refreshingFromDiff {
        refreshingFromDiff = false

        return
      }

      Task { await diff.refresh() }
    }
    .onChange(of: diff.changes?.files) { old, new in
      guard old != nil, new != nil else { return }

      Task {
        let before = statusSignature

        refreshingFromDiff = true
        await git.refresh(model.client.map { app.queries(for: $0) })
        if statusSignature == before { refreshingFromDiff = false }
      }
    }
  }

  private struct StatusSignature: Equatable {
    let branch: String?
    let head: String?
    let operation: GitOperation?
    let staged: [GitFileChange]
    let unstaged: [GitFileChange]
  }

  private var statusSignature: StatusSignature? {
    git.status.value.map {
      StatusSignature(
        branch: $0.branch, head: $0.head, operation: $0.operation, staged: $0.staged, unstaged: $0.unstaged)
    }
  }

  private func sendReview() {
    sending = true

    Task {
      defer { sending = false }

      do {
        try await diff.sendReview()
      } catch {
        git.failure = "Couldn't send the review: \(error.localizedDescription)"
      }
    }
  }

  static func page(_ client: VisorClient, key: String) -> URL? {
    var parts = URLComponents(url: client.server.origin, resolvingAgainstBaseURL: false)

    parts?.path = "/changes/\(key)"
    parts?.queryItems = [.init(name: "phone", value: "true")]
    #if os(macOS)
      parts?.queryItems?.append(.init(name: "mac", value: "true"))
    #endif

    return parts?.url
  }
}
