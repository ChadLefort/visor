import SwiftUI
import VisorKit

/// What the owner does with comments in the editor or a diff, through the routes the web uses. The page writes
/// a comment's message as the web would and keeps it as sent once the app has posted it.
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

  nonisolated private struct Change: Encodable {
    let action: String
    let id: String
  }

  /// A new comment on these lines, to a conversation or to a new chat in this folder.
  func send(_ draft: CodeCommentDraft, note: String, to: CodeConversation?, app: AppModel) async -> Bool {
    let lines = Lines(
      path: draft.path, first: draft.first, last: draft.last, text: draft.text, note: note, whole: draft.whole,
      oldSide: draft.oldSide, scope: draft.scope)

    return await post(lines, to: to, app: app)
  }

  /// An answer in a thread, which goes to its conversation.
  func reply(to thread: CodeThread, note: String, app: AppModel) async -> Bool {
    guard let conversation = thread.conversation else { return false }

    let line = thread.fromAgent ? thread.last : thread.first
    let lines = Lines(
      path: thread.path, first: line, last: line, text: "", note: note,
      replyTo: Quoted(id: thread.id, text: thread.text))

    return await post(lines, to: conversation, app: app)
  }

  /// Marks the agent's comment dealt with, or dismisses it, which makes room for more.
  func change(_ thread: CodeThread, _ action: String, app: AppModel) async {
    guard let key = thread.conversation?.key else { return }

    let changed: Void? = await app.attempt(action == "resolve" ? "Couldn't resolve" : "Couldn't dismiss") {
      try await $0.send(VisorClient.conversationPath(key, "code-comment"), Change(action: action, id: thread.id))
    }

    if changed != nil { _ = try? await call(.refresh) }
  }

  /// Takes one of the owner's comments off the file. It's only the page's to forget.
  func dismiss(_ thread: CodeThread) async {
    _ = try? await call(.dismiss, ["folder": folder, "id": thread.id])
  }

  /// Scrolls the page to a thread's lines. A diff finds them by its id.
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

    let folder = folder
    let went: CodeConversation? = await app.attempt("Couldn't send the comment") { client in
      if let to {
        try await client.send(
          VisorClient.conversationPath(to.key, "messages"),
          OutgoingMessage(content: written.content, images: nil, requestId: UUID().uuidString))

        return to
      }

      let started = try await client.startChat(NewChat(content: written.content, folder: folder))

      return CodeConversation(key: started.key, summary: started.summary)
    }

    guard let went else { return false }

    _ = try? await call(.sent, Self.object(Sent(folder: folder, comment: written.comment, to: went)))

    return true
  }

  private static func object(_ value: some Encodable) throws -> [String: Any] {
    try JSONSerialization.jsonObject(with: JSONEncoder().encode(value)) as? [String: Any] ?? [:]
  }

  private static func decoded<T: Decodable>(_ type: T.Type, _ value: Any?) throws -> T {
    try JSONDecoder().decode(type, from: JSONSerialization.data(withJSONObject: value ?? [:]))
  }
}

extension View {
  /// The app's own sheets for the page's comments: writing one on the lines it picked, a thread its
  /// marker opened, and every thread.
  func commentSheets(_ editor: EditorBridge) -> some View {
    @Bindable var editor = editor

    return
      sheet(item: $editor.composing) { CommentComposer(request: $0, editor: editor).failureAlert() }
      .sheet(item: Binding(get: { editor.reading.map(Reading.init) }, set: { editor.reading = $0?.id })) {
        CommentThreadSheet(id: $0.id, editor: editor).failureAlert()
      }
      .sheet(isPresented: $editor.listing) { CommentList(editor: editor).failureAlert() }
  }
}

/// A thread to show in a sheet, by its id.
private struct Reading: Identifiable {
  let id: String
}

/// Who said something in a thread, with the faces the conversation uses.
private struct ThreadMessage: View {
  @Environment(AppModel.self) private var app
  let fromAgent: Bool
  let text: String
  let at: String?

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        if fromAgent { SentinelMark().frame(width: 22) } else { AccountAvatar(owner: app.owner, size: 22) }

        Text(fromAgent ? "Visor" : "You").font(.subheadline.weight(.semibold))
        Spacer()
        Text(at.flatMap(ISO8601.date)?.ago ?? "").font(.caption).foregroundStyle(Palette.dim)
      }

      MarkdownText(text: text)
    }
    .padding(.vertical, 4)
  }
}

/// The lines a comment is about, in the code font.
private struct QuotedLines: View {
  let text: String

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      Text(text).font(.mono(13)).foregroundStyle(Palette.dim).fixedSize()
    }
  }
}

/// Writing a comment on lines the page picked, sent now to a conversation in the folder or a new chat.
struct CommentComposer: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let request: CodeCommentRequest
  let editor: EditorBridge
  @State private var note: String
  @State private var to: CodeConversation?
  @State private var sending = false
  @FocusState private var typing: Bool

  init(request: CodeCommentRequest, editor: EditorBridge) {
    self.request = request
    self.editor = editor
    _note = State(initialValue: request.draft.note)
    _to = State(initialValue: request.conversations.first)
  }

  var body: some View {
    NavigationStack {
      List {
        if !request.draft.text.isEmpty {
          Section(request.label) { QuotedLines(text: request.draft.text) }
            .listRowBackground(Palette.panel)
        }

        Section {
          TextField("Comment, in Markdown", text: $note, axis: .vertical)
            .lineLimit(3...10)
            .focused($typing)
            .accessibilityIdentifier("comment-note")
        }
        .listRowBackground(Palette.panel)

        Section("Send to") {
          Picker("Conversation", selection: $to) {
            ForEach(request.conversations) { Text($0.summary).tag(Optional($0)) }
            Text("A new chat").tag(CodeConversation?.none)
          }
          .pickerStyle(.inline)
          .labelsHidden()
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .navigationTitle(request.draft.whole == true ? "Comment on the file" : "Comment")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", systemImage: "xmark") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Send", systemImage: "arrow.up") {
            Task {
              sending = true

              if await editor.send(request.draft, note: note, to: to, app: app) { dismiss() }

              sending = false
            }
          }
          .disabled(sending || note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
      }
      .onAppear { typing = true }
    }
    .presentationDetents([.medium, .large])
  }
}

/// A thread from a marker, in a sheet of its own.
struct CommentThreadSheet: View {
  @Environment(\.dismiss) private var dismiss
  let id: String
  let editor: EditorBridge

  var body: some View {
    NavigationStack {
      CommentThreadView(id: id, editor: editor) { dismiss() }
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Done", systemImage: "xmark") { dismiss() } }
        }
    }
    .presentationDetents([.medium, .large])
  }
}

/// One thread: the comment, what's been said since, a reply, and resolving or dismissing it.
struct CommentThreadView: View {
  @Environment(AppModel.self) private var app
  let id: String
  let editor: EditorBridge
  /// Closes the sheet it's in, to show the code.
  let close: () -> Void
  @State private var reply = ""
  @State private var sending = false
  @FocusState private var typing: Bool

  // Read from the page's latest report, so an answer or a resolve shows as it lands.
  private var thread: CodeThread? { editor.threads.first { $0.id == id } }

  var body: some View {
    Group {
      if let thread {
        content(thread)
      } else {
        ContentUnavailableView("This comment is gone", systemImage: "text.bubble")
      }
    }
    .scrollContentBackground(.hidden)
    .navigationTitle(thread?.label ?? "Comment")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      if let thread {
        ToolbarItem(placement: .primaryAction) { menu(thread) }
      }
    }
  }

  private func content(_ thread: CodeThread) -> some View {
    List {
      if !thread.quote.isEmpty {
        Section { QuotedLines(text: thread.quote) }.listRowBackground(Palette.panel)
      }

      Section {
        ThreadMessage(fromAgent: thread.fromAgent, text: thread.text, at: thread.at)

        ForEach(thread.replies) { ThreadMessage(fromAgent: $0.fromAgent, text: $0.text, at: $0.at) }

        if let resolved = thread.resolved {
          Label(
            resolved.reason.map { "Resolved: \($0)" } ?? "Resolved", systemImage: "checkmark.circle.fill"
          )
          .font(.subheadline)
          .foregroundStyle(Palette.green)
        }

        if thread.replyable { replyField(thread) }
      } footer: {
        if let conversation = thread.conversation {
          Text(thread.fromAgent ? "From \(conversation.summary)" : "Sent to \(conversation.summary)")
        }
      }
      .listRowBackground(Palette.panel)
    }
  }

  private func replyField(_ thread: CodeThread) -> some View {
    HStack(alignment: .bottom, spacing: 8) {
      TextField("Reply, in Markdown", text: $reply, axis: .vertical)
        .lineLimit(1...8)
        .focused($typing)
        .accessibilityIdentifier("comment-reply")

      Button("Send reply", systemImage: "arrow.up") {
        Task {
          sending = true

          if await editor.reply(to: thread, note: reply, app: app) {
            reply = ""
            typing = false
          }

          sending = false
        }
      }
      .labelStyle(.iconOnly)
      .buttonStyle(.glassProminent)
      .buttonBorderShape(.circle)
      .tint(Palette.accent)
      .disabled(sending || reply.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }
  }

  // Reopening has no route yet, so a resolved thread only goes.
  private func menu(_ thread: CodeThread) -> some View {
    Menu("More", systemImage: "ellipsis") {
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
}

/// Every thread on the open file, down it. A tap shows its lines; the bubble opens the thread.
struct CommentList: View {
  @Environment(\.dismiss) private var dismiss
  let editor: EditorBridge
  @State private var path: [String] = []

  var body: some View {
    NavigationStack(path: $path) {
      List(editor.threads) { thread in
        HStack(alignment: .top, spacing: 10) {
          Button {
            Task { await editor.reveal(thread) }
            dismiss()
          } label: {
            VStack(alignment: .leading, spacing: 4) {
              Text(thread.label).font(.mono(12)).foregroundStyle(Palette.dim)
              Text(thread.text).foregroundStyle(Palette.text).lineLimit(2)
              Text(summary(thread)).font(.caption).foregroundStyle(thread.isResolved ? Palette.green : Palette.dim)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
          }
          .buttonStyle(.borderless)

          Button("Open", systemImage: "text.bubble") { path.append(thread.id) }
            .labelStyle(.iconOnly)
            .buttonStyle(.borderless)
            .tint(Palette.accent)
        }
        .listRowBackground(Palette.panel)
      }
      .overlay {
        if editor.threads.isEmpty {
          ContentUnavailableView(
            "No comments", systemImage: "text.bubble",
            description: Text(
              editor.menu.isEmpty
                ? "Tap or drag line numbers to leave one." : "Select lines and choose Comment to leave one."))
        }
      }
      .scrollContentBackground(.hidden)
      .navigationTitle("Comments")
      .navigationBarTitleDisplayMode(.inline)
      .navigationDestination(for: String.self) { CommentThreadView(id: $0, editor: editor) { dismiss() } }
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Done", systemImage: "xmark") { dismiss() } }
      }
    }
    .presentationDetents([.medium, .large])
  }

  private func summary(_ thread: CodeThread) -> String {
    let who = thread.fromAgent ? "Visor" : "You"
    let replies =
      thread.replies.isEmpty ? "" : thread.replies.count == 1 ? ", 1 reply" : ", \(thread.replies.count) replies"

    return thread.isResolved ? "\(who)\(replies), resolved" : "\(who)\(replies)"
  }
}
