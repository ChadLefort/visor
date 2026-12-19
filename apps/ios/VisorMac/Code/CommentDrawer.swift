import SwiftUI
import VisorKit

private struct CommentPanel<Controls: View, Content: View, Footer: View>: View {
  let title: String
  @ViewBuilder let controls: Controls
  @ViewBuilder let content: Content
  @ViewBuilder let footer: Footer

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: Space.sm) {
        Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)
          .truncationMode(.middle)
          .accessibilityAddTraits(.isHeader)

        Spacer(minLength: Space.md)

        controls
      }
      .padding(.horizontal, Space.xl)
      .padding(.top, Space.xl)
      .padding(.bottom, Space.md)

      ScrollView {
        VStack(alignment: .leading, spacing: Space.lg) { content }
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, Space.xl)
          .padding(.bottom, Space.lg)
      }
      .scrollBounceBehavior(.basedOnSize)

      footer
    }
  }
}

private struct PanelFooter<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    HStack(spacing: Space.sm) { content }
      .frame(maxWidth: .infinity, alignment: .trailing)
      .padding(.horizontal, Space.xl)
      .padding(.vertical, Space.md)
      .overlay(alignment: .top) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
  }
}

private struct QuotedLines: View {
  let text: String

  var body: some View {
    ScrollView(.horizontal) {
      Text(text).font(.mono(12)).foregroundStyle(Palette.muted).fixedSize().textSelection(.enabled)
        .padding(Space.md)
    }
    .scrollIndicators(.hidden)
    .frame(maxWidth: .infinity, alignment: .leading)
    .deskPanel(radius: Space.rowRadius)
  }
}

private struct NoteField: View {
  let prompt: String
  @Binding var text: String
  let lines: ClosedRange<Int>
  let identifier: String

  var body: some View {
    TextField(prompt, text: $text, axis: .vertical)
      .textFieldStyle(.plain)
      .font(.system(size: 13))
      .lineLimit(lines)
      .padding(.horizontal, Space.md)
      .padding(.vertical, Space.sm)
      .frame(maxWidth: .infinity, alignment: .leading)
      .deskPanel(radius: Space.rowRadius)
      .accessibilityIdentifier(identifier)
  }
}

private struct ThreadMessage: View {
  @Environment(AppModel.self) private var app
  let fromAgent: Bool
  let text: String
  let at: String?

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        if fromAgent {
          TalkRowMark(glows: false).frame(width: 22, height: 22)
        } else {
          AccountAvatar(owner: app.owner, size: 22)
        }

        Text(fromAgent ? "Visor" : "You").font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.text)
        Spacer()
        Text(at.flatMap(ISO8601.date)?.ago ?? "").font(.system(size: 12)).foregroundStyle(Palette.dim)
      }

      MarkdownText(text: text)
    }
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.sm)
  }
}

struct CommentComposer: View {
  @Environment(AppModel.self) private var app
  let request: CodeCommentRequest
  let editor: EditorBridge
  @State private var note: String
  @State private var to: CodeConversation?
  @State private var sending = false
  @State private var choosing = false

  init(request: CodeCommentRequest, editor: EditorBridge) {
    self.request = request
    self.editor = editor
    _note = State(initialValue: request.draft.note)
    _to = State(initialValue: request.conversations.first)
  }

  var body: some View {
    CommentPanel(title: request.draft.whole == true ? "Comment on the file" : "Comment") {
      EmptyView()
    } content: {
      if !request.draft.text.isEmpty {
        DeskSection(request.label) { QuotedLines(text: request.draft.text) }
      }

      NoteField(prompt: "Comment, in Markdown", text: $note, lines: 4...12, identifier: "comment-note")

      DeskSection("Send to") { destination }
    } footer: {
      PanelFooter {
        Button("Cancel") { editor.composing = nil }.keyboardShortcut(.cancelAction).buttonStyle(BoardButtonStyle())

        Button("Send") {
          Task {
            sending = true

            if await editor.send(request.draft, note: note, to: to, app: app) { editor.composing = nil }

            sending = false
          }
        }
        .keyboardShortcut(.return, modifiers: .command)
        .buttonStyle(BoardButtonStyle(prominent: true))
        .disabled(sending || note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      }
    }
  }

  private var destination: some View {
    Button {
      choosing.toggle()
    } label: {
      HStack(spacing: Space.sm) {
        Image(systemName: to == nil ? "plus.bubble" : "bubble.left").foregroundStyle(Palette.muted)
        Text(to?.summary ?? "A new chat").foregroundStyle(Palette.text).lineLimit(1)
        Spacer(minLength: Space.xs)
        Image(systemName: "chevron.up.chevron.down").font(.system(size: 10, weight: .semibold))
          .foregroundStyle(Palette.dim)
      }
      .font(.system(size: 13))
      .padding(.horizontal, Space.md)
      .frame(height: Space.rowHeight)
      .deskPanel(radius: Space.rowRadius)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Send to")
    .popover(isPresented: $choosing, arrowEdge: .bottom) {
      PopoverPanel(width: PopoverWidth.rich) {
        PopoverHeading("Send to")

        ForEach(request.conversations) { conversation in
          PopoverRow(conversation.summary, selected: to == conversation) {
            pick(conversation)
          } lead: {
            Image(systemName: "bubble.left").font(.system(size: 13)).foregroundStyle(Palette.muted)
          }
        }

        PopoverSeparator()
        PopoverRow("A new chat", selected: to == nil) {
          pick(nil)
        } lead: {
          Image(systemName: "plus.bubble").font(.system(size: 13)).foregroundStyle(Palette.muted)
        }
      }
    }
  }

  private func pick(_ conversation: CodeConversation?) {
    to = conversation
    choosing = false
  }
}

struct CommentThreadView: View {
  @Environment(AppModel.self) private var app
  let id: String
  let editor: EditorBridge
  let back: (() -> Void)?
  let close: () -> Void
  @State private var reply = ""
  @State private var sending = false

  private var thread: CodeThread? { editor.threads.first { $0.id == id } }

  var body: some View {
    CommentPanel(title: thread?.label ?? "Comment") {
      if let thread { menu(thread) }
    } content: {
      if let thread {
        content(thread)
      } else {
        ContentUnavailableView("This comment is gone", systemImage: "text.bubble")
      }
    } footer: {
      PanelFooter {
        if let back {
          Button("Back", action: back).buttonStyle(BoardButtonStyle())
          Spacer()
        }

        Button("Done", action: close).keyboardShortcut(.cancelAction).buttonStyle(BoardButtonStyle())
      }
    }
  }

  @ViewBuilder
  private func content(_ thread: CodeThread) -> some View {
    if !thread.quote.isEmpty { QuotedLines(text: thread.quote) }

    RowGroup(inset: Space.md + Space.groupInset) {
      ThreadMessage(fromAgent: thread.fromAgent, text: thread.text, at: thread.at)

      ForEach(thread.replies) { ThreadMessage(fromAgent: $0.fromAgent, text: $0.text, at: $0.at) }

      if let resolved = thread.resolved {
        Label(resolved.reason.map { "Resolved: \($0)" } ?? "Resolved", systemImage: "checkmark.circle.fill")
          .font(.system(size: 13))
          .foregroundStyle(Palette.green)
          .padding(.horizontal, Space.md)
          .padding(.vertical, Space.sm)
          .frame(maxWidth: .infinity, alignment: .leading)
      }
    }
    .padding(.top, -Space.headingGap)

    if thread.replyable { replyField(thread) }

    if let conversation = thread.conversation {
      Text(thread.fromAgent ? "From \(conversation.summary)" : "Sent to \(conversation.summary)")
        .font(.system(size: 12))
        .foregroundStyle(Palette.dim)
    }
  }

  private func replyField(_ thread: CodeThread) -> some View {
    HStack(alignment: .bottom, spacing: Space.sm) {
      NoteField(prompt: "Reply, in Markdown", text: $reply, lines: 1...8, identifier: "comment-reply")

      Button("Send reply", systemImage: "arrow.up") {
        Task {
          sending = true

          if await editor.reply(to: thread, note: reply, app: app) { reply = "" }

          sending = false
        }
      }
      .buttonStyle(ToolbarButtonStyle(prominent: true, iconOnly: true))
      .keyboardShortcut(.return, modifiers: .command)
      .disabled(sending || reply.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }
  }

  private func menu(_ thread: CodeThread) -> some View {
    Menu("More", systemImage: "ellipsis") {
      CommentThreadActions(app: app, thread: thread, editor: editor, close: close)
    }
    .menuStyle(.button)
    .buttonStyle(ToolbarButtonStyle(iconOnly: true))
    .menuIndicator(.hidden)
    .fixedSize()
  }
}

struct CommentList: View {
  let editor: EditorBridge
  @State private var opened: String?

  var body: some View {
    if let opened {
      CommentThreadView(id: opened, editor: editor, back: { self.opened = nil }, close: { editor.listing = false })
    } else {
      CommentPanel(title: "Comments") {
        EmptyView()
      } content: {
        if editor.threads.isEmpty {
          ContentUnavailableView(
            "No comments", systemImage: "text.bubble",
            description: Text("Select lines and choose Comment to leave one.")
          )
          .padding(.top, Space.xxl)
        } else {
          RowGroup(inset: Space.rowX + Space.groupInset) {
            ForEach(editor.threads) { row($0) }
          }
          .padding(.top, -Space.headingGap)
        }
      } footer: {
        PanelFooter {
          Button("Done") { editor.listing = false }.keyboardShortcut(.cancelAction).buttonStyle(BoardButtonStyle())
        }
      }
    }
  }

  private func row(_ thread: CodeThread) -> some View {
    HStack(alignment: .center, spacing: Space.sm) {
      Button {
        Task { await editor.reveal(thread) }
        editor.listing = false
      } label: {
        VStack(alignment: .leading, spacing: Space.xxs) {
          Text(thread.label).font(.mono(11)).foregroundStyle(Palette.dim)
          Text(thread.text).font(.system(size: 13)).foregroundStyle(Palette.text).lineLimit(2)
          Text(thread.summary).font(.system(size: 12))
            .foregroundStyle(thread.isResolved ? Palette.green : Palette.dim)
        }
      }
      .buttonStyle(ListRowStyle())
      .help("Show the lines")

      Button("Open", systemImage: "text.bubble") { opened = thread.id }
        .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        .padding(.trailing, Space.sm)
        .help("Open the thread")
    }
    .itemActions {
      Button("Show the lines", systemImage: "text.line.first.and.arrowtriangle.forward") {
        Task { await editor.reveal(thread) }
        editor.listing = false
      }
      Button("Open the thread", systemImage: "text.bubble") { opened = thread.id }
      Divider()
      Button("Copy text", systemImage: "doc.on.doc") { Clipboard.copy(thread.text) }
    }
  }
}

extension View {
  func commentSheets(_ editor: EditorBridge) -> some View { modifier(CommentDrawer(editor: editor)) }
}

private struct CommentDrawer: ViewModifier {
  @Environment(DrawerWidths.self) private var drawers
  let editor: EditorBridge

  private var shown: Bool { editor.composing != nil || editor.reading != nil || editor.listing }

  func body(content: Content) -> some View {
    content
      .inspector(isPresented: Binding(get: { shown }, set: { if !$0 { close() } })) {
        Group {
          if let request = editor.composing {
            CommentComposer(request: request, editor: editor).id(request.id)
          } else if let id = editor.reading {
            CommentThreadView(id: id, editor: editor, back: nil) { editor.reading = nil }.id(id)
          } else if editor.listing {
            CommentList(editor: editor)
          }
        }
        .detailsDrawer(drawers.details)
        .onExitCommand(perform: close)
        .failureAlert()
      }
  }

  private func close() {
    editor.composing = nil
    editor.reading = nil
    editor.listing = false
  }
}
