import SwiftUI
import VisorKit

enum PullDiffJump: Equatable {
  case file(String)
  case hunk(String)
}

struct PullDiffPane: View {
  @Environment(AppModel.self) private var app
  let model: PullFilesModel
  let layout: DiffLayout
  @Binding var jump: PullDiffJump?
  @Binding var activeFile: String?
  @State private var visibleFiles: Set<String> = []
  @State private var draft = LineCommentDraft()

  var body: some View {
    ScrollViewReader { proxy in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0, pinnedViews: .sectionHeaders) {
          if let problem = model.pull.problem {
            Label("Can't read the pull request: \(problem)", systemImage: "exclamationmark.triangle")
              .font(.system(size: 12)).foregroundStyle(Palette.red).padding(.bottom, Space.sm)
          }

          ForEach(model.files ?? [], id: \.path) { file in
            Section {
              if !model.folded.contains(file.path) { lines(file) }
            } header: {
              header(file)
                .id(file.path)
                .onScrollVisibilityChange(threshold: 0.01) { visible in
                  updateVisible(file.path, visible: visible)
                }
                .task(id: ThemeStore.shared.theme.syntax) { await model.color(file, app) }
            } footer: {
              Rectangle().fill(Palette.borderSubtle).frame(height: 1)
            }
          }
        }
        .padding(.bottom, Space.lg)
      }
      .scrollIndicators(.never)
      .scrollEdgeFades(pinnedTop: model.files?.isEmpty == false ? DiffFileHeader<EmptyView>.height : 0)
      .onChange(of: model.files == nil ? nil : jump, initial: true) { _, target in
        guard let target else { return }

        switch target {
        case .file(let path):
          withAnimation(.snappy) { proxy.scrollTo(path, anchor: .top) }
        case .hunk(let id):
          withAnimation(.snappy) { proxy.scrollTo(id, anchor: .center) }
        }

        jump = nil
      }
      .onChange(of: model.folded) { was, folded in
        if let activeFile, folded.contains(activeFile), !was.contains(activeFile) { proxy.scrollTo(activeFile) }
      }
    }
    .overlay(alignment: .top) {
      if model.files == nil, model.diff.loading {
        DiffGhost(label: "Loading the diff")
      } else if model.files == nil {
        ResourceStatus(resource: model.diff, failure: "Can't read the diff", ghosted: true)
          .frame(maxHeight: .infinity)
      } else if model.files?.isEmpty == true {
        ContentUnavailableView(
          "No changes", systemImage: "doc", description: Text("This pull request has no text changes to show."))
      }
    }
  }

  private func header(_ file: PatchFile) -> some View {
    let open = !model.folded.contains(file.path)
    let seen = model.viewed.contains(file.path)

    return DiffFileHeader(
      file: file, open: open,
      viewed: Binding(get: { seen }, set: { model.mark(file.path, viewed: $0, app) })
    ) {
      fold(file)
    } actions: {
      Menu("More", systemImage: "ellipsis") {
        Button("Copy path", systemImage: "doc.on.doc") { Clipboard.copy(file.path) }
      }
      .menuIndicator(.hidden)
      .fixedSize()
      .hint("More")
    }
    .background(Palette.panel)
    .overlay(alignment: .bottom) {
      if open { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
    }
    .itemActions {
      Button(open ? "Collapse" : "Expand", systemImage: open ? "chevron.up" : "chevron.down") { fold(file) }
      Button(seen ? "Mark as not viewed" : "Mark as viewed", systemImage: seen ? "circle" : "checkmark.circle") {
        model.mark(file.path, viewed: !seen, app)
      }

      Divider()
      Button("Copy path", systemImage: "doc.on.doc") { Clipboard.copy(file.path) }
    }
  }

  private func fold(_ file: PatchFile) {
    if model.folded.remove(file.path) == nil { model.folded.insert(file.path) }
  }

  @ViewBuilder
  private func lines(_ file: PatchFile) -> some View {
    let rows = model.rows(file, pending: pending)
    let colors = model.colors[file.path]
    let pairs = SplitRow.rows(rows)
    let words = WordDiff.ranges(pairs)

    switch layout {
    case .unified:
      ForEach(rows, id: \.id) { row in
        Group {
          switch row.content {
          case .hunk(let header): hunk(header).id(row.id)
          case .line(let line, let index):
            DiffLineCell(
              line: line,
              highlighted: colors?.attributed(line: index, text: line.text, fontSize: DiffLineCell.fontSize),
              changed: words[row.id]
            )
            .commentable { comment(on: line, in: file) }
          case .thread, .pending: note(row).padding(.leading, DiffLineCell.gutter)
          }
        }
        .diffPanelRow()
      }
    case .split:
      ForEach(pairs) { row in
        Group {
          switch row {
          case .hunk(let id, let header): hunk(header).id(id)
          case .pair(let old, let new):
            HStack(spacing: 0) {
              side(old, in: file, colors: colors, old: true, changed: old.flatMap { words[$0.id] })
              Rectangle().fill(Palette.borderSubtle).frame(width: 1)
              side(new, in: file, colors: colors, old: false, changed: new.flatMap { words[$0.id] })
            }
            .fixedSize(horizontal: false, vertical: true)
          case .note(let row): note(row).padding(.leading, DiffLineCell.gutter)
          }
        }
        .diffPanelRow()
      }
    }
  }

  private func side(
    _ side: DiffSide?, in file: PatchFile, colors: CodeHighlight?, old: Bool, changed: Range<Int>?
  ) -> some View {
    DiffLineCell(
      line: side?.line, old: old, new: !old,
      highlighted: side.flatMap {
        colors?.attributed(line: $0.index, text: $0.line.text, fontSize: DiffLineCell.fontSize)
      },
      changed: changed
    )
    .commentable { if let side { comment(on: side.line, in: file) } }
  }

  private func hunk(_ header: String) -> some View {
    DiffHunkHeader(header: header)
  }

  private func updateVisible(_ path: String, visible: Bool) {
    if visible {
      visibleFiles.insert(path)
    } else {
      visibleFiles.remove(path)
    }

    if let top = model.files?.first(where: { visibleFiles.contains($0.path) })?.path {
      activeFile = top
    }
  }

  private var pending: [GithubReviewComment] {
    let saved = app.reviewDrafts.comments(model.draftKey)

    guard let writing = model.writing, !saved.contains(where: { $0.id == writing.id }) else { return saved }

    return saved + [writing]
  }

  private func comment(on line: PatchFile.Line, in file: PatchFile) {
    model.comment(on: line, in: file)
    draft.text = model.writing?.body ?? ""
  }

  private func editor(_ comment: GithubReviewComment) -> some View {
    LineCommentEditor(
      comment: comment, draft: draft, images: .github(repository: model.repository, number: model.number)
    ) {
      app.reviewDrafts.save($0, on: model.draftKey, head: model.pull.value?.merge?.head)
    } close: {
      model.writing = nil
    }
    .id(comment.id)
  }

  @ViewBuilder
  private func note(_ row: PullFilesModel.Row) -> some View {
    Group {
      switch row.content {
      case .pending(let comment) where comment.id == model.writing?.id:
        editor(comment)
      case .pending(let comment):
        PendingComment(comment: comment) {
          model.writing = comment
          draft.text = comment.body
        } delete: {
          app.reviewDrafts.remove([comment.id], from: model.draftKey)
        }
        .padding(Space.md)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.panelDark, in: .rect(cornerRadius: Space.groupRadius))
        .overlay { RoundedRectangle(cornerRadius: Space.groupRadius).strokeBorder(Palette.yellow.opacity(0.4)) }
      case .thread(let thread):
        ReviewThread(
          thread: thread, images: .github(repository: model.repository, number: model.number),
          changing: model.resolving.contains(thread.id)
        ) { resolved in
          Task { await model.resolve(thread, resolved: resolved, app) }
        } reply: {
          await model.reply(to: thread, $0, app)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.panelLight.opacity(0.92), in: .rect(cornerRadius: 14))
        .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.borderSubtle) }
      case .hunk, .line: EmptyView()
      }
    }
    .font(.system(size: 13))
    .padding(.trailing, Space.xl)
    .padding(.top, 10)
    .padding(.bottom, 14)
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI redraws whichever view reads the text
/// What's typed on a line, apart from the pane so a keystroke doesn't draw the diff again.
@Observable
private final class LineCommentDraft {
  var text = ""
}

private struct LineCommentEditor: View {
  let comment: GithubReviewComment
  @Bindable var draft: LineCommentDraft
  let images: ImagePolicy
  let save: (GithubReviewComment) -> Void
  let close: () -> Void

  var body: some View {
    MarkdownInPlaceEditor(
      text: $draft.text, saved: comment.body, prompt: "Comment on this line", height: .grows(min: 90, max: 320)
    ) {
      GitHubText(text: $0, images: images)
    } save: {
      var saved = comment

      saved.body = draft.text.trimmingCharacters(in: .whitespacesAndNewlines)
      save(saved)

      return true
    } close: {
      close()
    }
  }
}

extension View {
  fileprivate func diffPanelRow() -> some View {
    background(Palette.panel)
  }

  fileprivate func commentable(_ comment: @escaping () -> Void) -> some View {
    modifier(Commentable(comment: comment))
  }
}

private struct Commentable: ViewModifier {
  let comment: () -> Void
  @State private var hovered = false

  func body(content: Content) -> some View {
    content
      .overlay { if hovered { Palette.accent.opacity(0.08).allowsHitTesting(false) } }
      .overlay(alignment: .leading) {
        if hovered {
          Button("Comment on this line", systemImage: "plus.bubble.fill", action: comment)
            .labelStyle(.iconOnly)
            .buttonStyle(.plain)
            .font(.system(size: 12))
            .foregroundStyle(Palette.accent)
            .padding(.leading, 4)
            .hint("Comment on this line")
        }
      }
      .onHover { hovered = $0 }
      .accessibilityAction(named: "Comment", comment)
  }
}
