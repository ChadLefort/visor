import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- sent comments are kept in the web page's storage, which only a page reads
/// The comments on a review's lines. The changes page keeps what was sent and places it, as it does for a chat's
/// diff, so the review has that page loaded out of sight and draws what it reports.
@Observable
final class ReviewComments {
  let page: EditorBridge
  private(set) var writing: CodeCommentDraft?
  private(set) var sending = false
  var note = ""
  var to: CodeConversation?

  init(folder: String, scope: String) {
    page = EditorBridge(directory: folder, menu: [])
    page.compareOnceLoaded(scope)
  }

  var counts: [String: Int] {
    Dictionary(grouping: page.threads.filter { !$0.isResolved }, by: \.path).mapValues(\.count)
  }

  func compare(_ scope: String) {
    if page.changes == nil { page.compareOnceLoaded(scope) } else { page.compare(scope) }
  }

  func write(_ draft: CodeCommentDraft?) {
    guard !sending else { return }

    if writing == nil { to = page.conversations.first }

    writing = draft
  }

  func send(_ draft: CodeCommentDraft, app: AppModel) async -> Bool {
    sending = true
    defer { sending = false }

    return await page.send(draft, note: note, to: to, app: app)
  }

  func close() {
    writing = nil
    note = ""
  }

  func notes(in file: PatchFile, comparing scope: String) -> [DiffNote] {
    page.threads.filter { $0.path == file.path }.map(DiffNote.comment)
      + [writing].compactMap(\.self).filter { $0.path == file.path && $0.scope == scope }.map(DiffNote.writing)
  }
}

struct ReviewCommentsPage: View {
  @Environment(ConversationModel.self) private var model
  let comments: ReviewComments

  var body: some View {
    if let client = model.client, let url = ConversationChanges.page(client, key: model.key) {
      EditorWebView(url: url, client: client, editor: comments.page)
        .id(ObjectIdentifier(comments))
        .frame(width: 0, height: 0)
        .accessibilityHidden(true)
    }
  }
}

struct ReviewFileLines: View {
  @Environment(ConversationModel.self) private var model
  let review: ReviewDiff
  let file: PatchFile
  let layout: DiffLayout

  var body: some View {
    let comments = review.comments
    let notes = comments?.notes(in: file, comparing: review.scope) ?? []
    let text = review.patch.text(of: file, layout: layout, notes: notes)

    DiffFileLines(text: text, colors: review.patch.colors[file.path], comment: comment) { note in
      if let comments {
        Group {
          switch note {
          case .writing(let draft): ReviewCommentBox(comments: comments, draft: draft).id(draft.id)
          case .comment(let thread): ReviewCommentCard(page: comments.page, thread: thread)
          case .thread, .pending: EmptyView()
          }
        }
        .font(.desk(.body))
        .padding(.trailing, Space.xl)
        .padding(.top, 10)
        .padding(.bottom, 14)
      }
    }
  }

  private var comment: ((PatchFile.Line) -> Void)? {
    guard let comments = review.comments, comments.page.ready, !comments.page.conversations.isEmpty else { return nil }

    return { line in
      comments.write(
        CodeCommentDraft(on: line, of: file.path, in: comments.page.directory, comparing: review.scope))
    }
  }
}

private struct ReviewCommentBox: View {
  @Environment(AppModel.self) private var app
  @Bindable var comments: ReviewComments
  let draft: CodeCommentDraft

  var body: some View {
    MarkdownInPlaceEditor(
      text: $comments.note, saved: "", prompt: "Comment on this line", saveTitle: "Send",
      height: .grows(min: 90, max: 320), savingTitle: "Sending…",
      lead: AnyView(SendTargetPicker(conversations: comments.page.conversations, to: $comments.to))
    ) {
      MarkdownText(text: $0)
    } save: {
      await comments.send(draft, app: app)
    } close: {
      comments.close()
    }
    .disabled(comments.sending)
  }
}

private struct SendTargetPicker: View {
  let conversations: [CodeConversation]
  @Binding var to: CodeConversation?
  @State private var choosing = false

  var body: some View {
    HStack(spacing: Space.xs) {
      Text("Send to").font(.desk(.body)).foregroundStyle(Palette.muted)

      Button {
        choosing.toggle()
      } label: {
        PopUpLabel { Text(to?.summary ?? "A new chat").lineLimit(1) }
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Send to")
      .accessibilityValue(to?.summary ?? "A new chat")
      .anchoredPopover(isPresented: $choosing, arrowEdge: .bottom) { choices }
    }
  }

  private var choices: some View {
    PopoverPanel(width: PopoverWidth.rich) {
      PopoverHeading("Send to")

      ForEach(conversations) { conversation in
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

  private func pick(_ conversation: CodeConversation?) {
    to = conversation
    choosing = false
  }
}

private struct ReviewCommentCard: View {
  @Environment(AppModel.self) private var app
  let page: EditorBridge
  let thread: CodeThread

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      message(fromAgent: thread.fromAgent, text: thread.text, at: thread.at)

      ForEach(thread.replies) { message(fromAgent: $0.fromAgent, text: $0.text, at: $0.at) }

      foot
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panelLight.opacity(0.92), in: .rect(cornerRadius: 14))
    .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.borderSubtle) }
  }

  private func message(fromAgent: Bool, text: String, at: String?) -> some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        if fromAgent {
          TalkRowMark(glows: false).frame(width: 20, height: 20)
        } else {
          AccountAvatar(owner: app.owner, size: 20)
        }

        Text(fromAgent ? "Visor" : "You").font(.desk(.row, weight: .semibold)).foregroundStyle(Palette.text)
        Text(at.flatMap(ISO8601.date)?.ago ?? "").font(.desk(.body)).foregroundStyle(Palette.dim)
      }

      MarkdownText(text: text)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, PageCard.side)
    .padding(.vertical, Space.sm)
  }

  private var foot: some View {
    HStack(spacing: Space.sm) {
      if thread.replyable {
        ReplyField { await page.reply(to: thread, note: $0, app: app) }
      } else {
        Text(status).font(.desk(.body)).foregroundStyle(thread.isResolved ? Palette.green : Palette.dim)
        Spacer(minLength: 0)
      }

      if thread.canResolve {
        Button("Resolve", systemImage: "checkmark") { Task { await page.change(thread, "resolve", app: app) } }
          .buttonStyle(BoardButtonStyle(small: true))
      }

      Button("Dismiss") { Task { await page.dismiss(thread, app: app) } }
        .buttonStyle(BoardButtonStyle(small: true))
    }
    .padding(.horizontal, PageCard.side)
    .padding(.top, 10)
    .padding(.bottom, Space.sm)
    .overlay(alignment: .top) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
  }

  private var status: String {
    if let resolved = thread.resolved { return resolved.reason.map { "Resolved: \($0)" } ?? "Resolved" }

    return thread.conversation.map { "\(thread.fromAgent ? "From" : "Sent to") \($0.summary)" } ?? ""
  }
}
