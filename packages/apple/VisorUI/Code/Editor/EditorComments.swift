import SwiftUI
import VisorKit

extension EditorBridge {
  nonisolated private struct Written: Decodable {
    let content: String
    let comment: JSONValue
  }

  nonisolated private struct Sent: Encodable {
    let folder: String
    let comment: JSONValue
    let to: CodeConversation
  }

  nonisolated private struct Lines: Encodable {
    let path: String
    let first: Int
    let last: Int
    let text: String
    let note: String
    var whole: Bool?
    var replyTo: Quoted?
    var oldSide: String?
    var scope: String?
  }

  nonisolated private struct Quoted: Encodable {
    let id: String
    let text: String
  }

  func send(_ draft: CodeCommentDraft, note: String, to: CodeConversation?, app: AppModel) async -> Bool {
    await post(Self.lines(draft, note), to: to, app: app)
  }

  func addToReview(_ draft: CodeCommentDraft, note: String, app: AppModel) async -> Bool {
    do {
      try await call(.addToReview, Self.object(Self.lines(draft, note)))

      return true
    } catch {
      app.failure = "Couldn't add the comment: \(error.localizedDescription)"

      return false
    }
  }

  private static func lines(_ draft: CodeCommentDraft, _ note: String) -> Lines {
    Lines(
      path: draft.path, first: draft.first, last: draft.last, text: draft.text, note: note, whole: draft.whole,
      oldSide: draft.oldSide, scope: draft.scope)
  }

  func reply(to thread: CodeThread, note: String, app: AppModel) async -> Bool {
    guard let conversation = thread.conversation else { return false }

    let line = thread.fromAgent ? thread.last : thread.first
    let lines = Lines(
      path: thread.path, first: line, last: line, text: "", note: note,
      replyTo: Quoted(id: thread.id, text: thread.text))

    return await post(lines, to: conversation, app: app)
  }

  func change(_ thread: CodeThread, _ action: String, app: AppModel) async {
    guard let key = thread.conversation?.key else { return }

    let changed: Void? = await app.attempt(action == "resolve" ? "Couldn't resolve" : "Couldn't dismiss") {
      try await $0.changeCodeComment(thread.id, action, in: key)
    }

    if changed != nil { _ = try? await call(.refresh) }
  }

  func dismiss(_ thread: CodeThread) async {
    _ = try? await call(.dismiss, ["folder": directory, "id": thread.id])
  }

  func reveal(_ thread: CodeThread) async {
    _ = try? await call(.reveal, ["line": max(thread.first, 1), "id": thread.id])
  }

  private func post(_ lines: Lines, to: CodeConversation?, app: AppModel) async -> Bool {
    let written: Written

    do {
      written = try Self.decoded(Written.self, await call(.message, Self.object(lines)))
    } catch {
      app.failure = "Couldn't write the comment: \(error.localizedDescription)"

      return false
    }

    let directory = directory
    let went: CodeConversation? = await app.attempt("Couldn't send the comment") { client in
      if let to {
        try await client.sendMessage(written.content, to: to.key)

        return to
      }

      let started = try await client.startChat(NewChat(content: written.content, folder: directory))

      return CodeConversation(key: started.key, summary: started.summary)
    }

    guard let went else { return false }

    _ = try? await call(.sent, Self.object(Sent(folder: directory, comment: written.comment, to: went)))

    return true
  }

  private static func object(_ value: some Encodable) throws -> [String: Any] {
    try JSONSerialization.jsonObject(with: JSONEncoder().encode(value)) as? [String: Any] ?? [:]
  }

  private static func decoded<T: Decodable>(_ type: T.Type, _ value: Any?) throws -> T {
    try JSONDecoder().decode(type, from: JSONSerialization.data(withJSONObject: value ?? [:]))
  }
}

struct CommentThreadActions: View {
  let app: AppModel
  let thread: CodeThread
  let editor: EditorBridge
  let close: () -> Void

  var body: some View {
    if thread.canResolve {
      Button("Resolve", systemImage: "checkmark.circle") { Task { await editor.change(thread, "resolve", app: app) } }
    }

    Button("Show the lines", systemImage: "text.line.first.and.arrowtriangle.forward") {
      Task { await editor.reveal(thread) }
      close()
    }

    Button("Dismiss", systemImage: "trash", role: .destructive) {
      Task {
        if thread.fromAgent { await editor.change(thread, "dismiss", app: app) } else { await editor.dismiss(thread) }
      }
      close()
    }
  }
}
