import SwiftUI
import VisorKit

private struct ThreadMessage: View {
  @Environment(AppModel.self) private var app
  let fromAgent: Bool
  let text: String
  let at: String?

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        if fromAgent { MascotMark().frame(width: 22) } else { AccountAvatar(owner: app.owner, size: 22) }

        Text(fromAgent ? "Visor" : "You").font(.subheadline.weight(.semibold))
        Spacer()
        Text(at.flatMap(ISO8601.date)?.ago ?? "").font(.caption).foregroundStyle(Palette.dim)
      }

      MarkdownText(text: text)
    }
    .padding(.vertical, 4)
  }
}

private struct QuotedLines: View {
  let text: String

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      Text(text).font(.mono(13)).foregroundStyle(Palette.dim).fixedSize()
    }
  }
}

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

        if request.draft.isOnDiff {
          Section {
            Button("Add to review", systemImage: "text.badge.plus") {
              finish { await editor.addToReview(request.draft, note: note, app: app) }
            }
            .disabled(incomplete)
          }
          .listRowBackground(Palette.panel)
        }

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
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", systemImage: "xmark") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Send", systemImage: "arrow.up") {
            finish { await editor.send(request.draft, note: note, to: to, app: app) }
          }
          .disabled(incomplete)
        }
      }
      .onAppear { typing = true }
    }
    .drawer()
  }

  private var incomplete: Bool { sending || note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

  private func finish(_ action: @escaping () async -> Bool) {
    Task {
      sending = true

      if await action() { dismiss() }

      sending = false
    }
  }
}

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
    .drawer()
  }
}

struct CommentThreadView: View {
  @Environment(AppModel.self) private var app
  let id: String
  let editor: EditorBridge
  let close: () -> Void
  @State private var reply = ""
  @State private var sending = false
  @FocusState private var typing: Bool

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
    .inlineBarTitle()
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
      .glassButton(prominent: true)
      .buttonBorderShape(.circle)
      .tint(Palette.accent)
      .disabled(sending || reply.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }
  }

  private func menu(_ thread: CodeThread) -> some View {
    Menu("More", systemImage: "ellipsis") {
      CommentThreadActions(app: app, thread: thread, editor: editor, close: close)
    }
  }
}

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
              Text(thread.summary).font(.caption).foregroundStyle(thread.isResolved ? Palette.green : Palette.dim)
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
      .inlineBarTitle()
      .navigationDestination(for: String.self) { CommentThreadView(id: $0, editor: editor) { dismiss() } }
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Done", systemImage: "xmark") { dismiss() } }
      }
    }
    .drawer()
  }
}

extension View {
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

private struct Reading: Identifiable {
  let id: String
}
