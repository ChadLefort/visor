import SwiftUI
import VisorKit

struct PullFeed: View {
  @Environment(AppModel.self) private var app
  let model: PullFilesModel
  @State private var comment = ""
  @State private var describing = false
  @State private var draft = ""
  @State private var saving = false
  @FocusState private var editing: Bool
  @State private var commenting = false
  @FocusState private var composing: Bool
  @State private var toggled: Set<Int> = []

  private enum Entry: Identifiable {
    case comment(Int, GithubComment)
    case thread(GithubThread)

    var id: String {
      switch self {
      case .comment(let offset, _): "comment \(offset)"
      case .thread(let thread): "thread \(thread.id)"
      }
    }

    var date: Date {
      switch self {
      case .comment(_, let comment): ISO8601.date(comment.createdAt) ?? .distantPast
      case .thread(let thread): thread.comments.first.flatMap { ISO8601.date($0.createdAt) } ?? .distantPast
      }
    }
  }

  private func entries(_ detail: GithubPullDetail) -> [Entry] {
    let comments = detail.comments.enumerated().map { Entry.comment($0.offset, $0.element) }
    let threads = detail.threads.filter { !$0.outdated }.map(Entry.thread)

    return (comments + threads).sorted { $0.date < $1.date }
  }

  var body: some View {
    if let detail = model.pull.value {
      description(detail)

      ForEach(entries(detail)) { entry in
        switch entry {
        case .comment(let offset, let comment):
          commentCard(comment, folded: (comment.collapsed == true) != toggled.contains(offset)) {
            DeskMotion.panel {
              if toggled.remove(offset) == nil { toggled.insert(offset) }
            }
          }
        case .thread(let thread): threadCard(thread)
        }
      }

      if detail.pull.state == .open { composer.padding(.top, Space.xs) }
    }
  }

  private var images: ImagePolicy { .github(repository: model.repository, number: model.number) }

  private func description(_ detail: GithubPullDetail) -> some View {
    FeedCard {
      PersonPhoto(name: detail.pull.author, photo: detail.authorAvatar, source: .github, size: 20)
      Text(detail.pull.author).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)
      Text("opened this pull request").foregroundStyle(Palette.muted)
      Spacer(minLength: Space.xs)

      if detail.pull.editable == true {
        Button("Edit description", systemImage: "pencil") {
          draft = detail.body
          describing.toggle()
        }
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .foregroundStyle(Palette.muted)
        .help("Edit the description")
        .popover(isPresented: $describing, arrowEdge: .bottom) {
          PopoverPanel(width: 640, maxHeight: 640) {
            PopoverHeading("Description", note: model.number.issueReference)

            MarkdownComposer(
              text: $draft, prompt: "Describe this pull request, in Markdown", busy: saving || draft == detail.body,
              sendTitle: "Save", sendsEmpty: true, focused: $editing
            ) {
              GitHubText(text: $0.isEmpty ? "Nothing to preview." : $0, images: images)
            } send: {
              Task { await describe() }
            }
            .padding(Space.xs)
          }
          .onAppear { editing = true }
        }
      }
    } content: {
      Group {
        if detail.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
          Text("No description.").font(.system(size: 14)).foregroundStyle(Palette.dim)
        } else {
          GitHubText(text: detail.body, images: images).font(.system(size: 15)).textSelection(.enabled)
        }
      }
      .cardBlock()
    }
  }

  private func commentCard(_ comment: GithubComment, folded: Bool, toggle: @escaping () -> Void) -> some View {
    let empty = comment.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    let replyable = model.pull.value?.pull.state == .open && !empty

    return FeedCard(accent: comment.review == .approved) {
      Button {
        if !empty { toggle() }
      } label: {
        HStack(spacing: Space.xs) {
          PersonPhoto(name: comment.author, photo: comment.avatar, source: .github, size: 20)
          Text(comment.author).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)
          Text(Self.action(comment.review)).foregroundStyle(Palette.muted)
          Spacer(minLength: Space.xs)
          Text(ISO8601.date(comment.createdAt)?.ago ?? "").foregroundStyle(Palette.dim)
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityValue(empty ? "" : folded ? "Collapsed" : "Expanded")

      if replyable {
        Button("Quote reply", systemImage: "arrowshape.turn.up.left") { quote(comment) }
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .foregroundStyle(Palette.muted)
          .help("Quote reply")
      }
    } content: {
      if !empty, !folded {
        GitHubText(text: comment.body, images: images).font(.system(size: 15)).textSelection(.enabled).cardBlock()
      }
    }
    .itemActions {
      if replyable {
        Button("Quote reply", systemImage: "arrowshape.turn.up.left") { quote(comment) }
      }

      Button("Copy text", systemImage: "doc.on.doc") { Clipboard.copy(comment.body) }
    }
  }

  private static func action(_ review: ReviewerState?) -> String {
    switch review {
    case .approved: "approved these changes"
    case .changes: "requested changes"
    case .commented: "reviewed"
    case .requested, nil: "commented"
    }
  }

  private func quote(_ comment: GithubComment) {
    let quoted = comment.body.trimmingCharacters(in: .whitespacesAndNewlines).split(
      separator: "\n", omittingEmptySubsequences: false
    )
    .map { "> \($0)" }.joined(separator: "\n")

    self.comment = (self.comment.isEmpty ? "" : self.comment + "\n\n") + quoted + "\n\n"
    composing = true
  }

  private func threadCard(_ thread: GithubThread) -> some View {
    let resolve = { (resolved: Bool) in Task { await model.resolve(thread, resolved: resolved, app) } }

    return FeedCard {
      Image(systemName: "text.bubble").font(.system(size: 13)).foregroundStyle(Palette.muted)
      Text("\(thread.path):\(thread.line)").font(.mono(13)).foregroundStyle(Palette.text).lineLimit(1)
        .truncationMode(.head)
      Spacer(minLength: Space.xs)
      ResolveThreadButton(thread: thread, changing: model.resolving.contains(thread.id)) { _ = resolve($0) }
    } content: {
      ReviewThread(thread: thread, images: images, changing: model.resolving.contains(thread.id)) { _ = resolve($0) }
        .padding(.vertical, Space.xxs)
    }
  }

  private var composer: some View {
    MarkdownComposer(
      text: $comment, prompt: "Comment on this pull request, in Markdown", busy: commenting, focused: $composing,
      title: "Add a comment", height: 270
    ) {
      GitHubText(text: $0.isEmpty ? "Nothing to preview." : $0, images: images)
    } send: {
      Task { await send() }
    }
  }

  private func describe() async {
    saving = true

    defer { saving = false }

    let saved: Void? = await app.attempt("Couldn't save the description of \(model.number.issueReference)") {
      try await $0.describePull(model.repository, model.number, body: draft)
    }

    guard saved != nil else { return }

    describing = false
    await model.loadPull(app)
  }

  private func send() async {
    let body = comment.trimmingCharacters(in: .whitespacesAndNewlines)

    commenting = true

    defer { commenting = false }

    let sent: Void? = await app.attempt("Couldn't comment on \(model.number.issueReference)") {
      try await $0.commentOnPull(model.repository, model.number, body)
    }

    guard sent != nil else { return }

    comment = ""
    await model.loadPull(app)
  }
}
