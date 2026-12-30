import Foundation
import SwiftUI
import VisorKit

struct PullCommentRequest {
  let id = UUID()
  let repository: String
  let number: Int
  let sent: () async -> Void

  var key: String { PullReviewDrafts.key(repository, number) }
}

struct PullCommentComposer: View {
  @Environment(AppModel.self) private var app
  @FocusState private var focused: Bool
  @State private var text = ""
  @State private var drafts: [String: String] = [:]
  @State private var targetKey: String?
  @State private var lastPlaceholder = ""
  @State private var sending = false
  @State private var dictation = Dictation()

  private var trimmed: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

  private var placeholder: String {
    app.pullComment.map { "Comment on \($0.number.issueReference)" } ?? lastPlaceholder
  }

  var body: some View {
    ComposerOverlay(shown: app.pullComment != nil, dismiss: dismiss) {
      ComposerCard(
        textSource: .binding($text), focused: $focused, placeholder: placeholder, dictation: dictation,
        canSend: !trimmed.isEmpty,
        send: send
      )
      .disabled(sending)
      .onAppear { focused = true }
    }
    .onChange(of: app.pullComment?.id, initial: true) { _, _ in sync() }
    .onDisappear { dictation.cancel() }
  }

  private func sync() {
    if let targetKey { drafts[targetKey] = trimmed.isEmpty ? nil : text }

    guard let request = app.pullComment else {
      if dictation.active { dictation.cancel() }

      targetKey = nil

      return
    }

    targetKey = request.key
    lastPlaceholder = "Comment on \(request.number.issueReference)"
    text = drafts[request.key] ?? ""
    focused = true
  }

  private func send() {
    guard let request = app.pullComment, !trimmed.isEmpty, !sending else { return }

    let body = trimmed

    if dictation.active { dictation.cancel() }

    sending = true

    Task {
      let done: Void? = await app.attempt(
        "Couldn't comment on \(request.number.issueReference)",
        GitHubService.comment(on: request.repository, request.number, body))

      sending = false

      guard done != nil else { return }

      drafts[request.key] = nil

      if app.pullComment?.id == request.id {
        targetKey = nil
        text = ""
        dismiss()
      }

      await request.sent()
    }
  }

  private func dismiss() {
    guard !sending else { return }

    if dictation.active { dictation.cancel() }

    focused = false
    app.pullComment = nil
  }
}
