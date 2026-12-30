import SwiftUI
import VisorKit

struct PullDiffPane: View {
  let model: PullFilesModel
  let layout: DiffLayout
  let place: DiffPlace
  @State private var draft = LineCommentDraft()
  @State private var texts = DiffTexts()

  var body: some View {
    ScrollViewReader { proxy in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0, pinnedViews: .sectionHeaders) {
          if let problem = model.pull.problem {
            Label("Can't read the pull request: \(problem)", systemImage: "exclamationmark.triangle")
              .font(.desk(.caption)).foregroundStyle(Palette.red).padding(.bottom, Space.sm)
          }

          ForEach(model.files ?? [], id: \.path) { file in
            PullDiffSection(model: model, file: file, layout: layout, place: place, texts: texts, draft: draft)
          }
        }
        .padding(.bottom, Space.lg)
      }
      .scrollIndicators(.never)
      .scrollEdgeFades(pinnedTop: model.files?.isEmpty == false ? DiffFileHeader<EmptyView>.height : 0)
      .scrollsDiff(to: place, of: model.files ?? [], with: proxy)
      .onChange(of: model.folded) { was, folded in
        if let file = place.file, folded.contains(file), !was.contains(file) { proxy.scrollTo(file) }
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
}

private struct PullDiffSection: View {
  @Environment(AppModel.self) private var app
  let model: PullFilesModel
  let file: PatchFile
  let layout: DiffLayout
  let place: DiffPlace
  let texts: DiffTexts
  let draft: LineCommentDraft

  var body: some View {
    Section {
      if !model.folded.contains(file.path) {
        DiffFileLines(
          text: texts.text(of: file, layout: layout, notes: notes), colors: model.colors[file.path],
          comment: { comment(on: $0) }, note: { note($0) })
      }
    } header: {
      header
        .id(file.path)
        .onFileVisibilityChange { place.header(of: file.path, visible: $0, in: model.files ?? []) }
        .task(id: DiffColors.look(of: file)) { await model.color(file, app) }
    } footer: {
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)
    }
  }

  private var notes: [DiffNote] {
    model.threads(in: file).map(DiffNote.thread) + pending.filter { $0.path == file.path }.map(DiffNote.pending)
  }

  private var header: some View {
    let open = !model.folded.contains(file.path)
    let seen = model.viewed.contains(file.path)

    return DiffFileHeader(
      file: file, open: open,
      viewed: Binding(get: { seen }, set: { model.mark(file.path, viewed: $0, app) })
    ) {
      fold()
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
      Button(open ? "Collapse" : "Expand", systemImage: open ? "chevron.up" : "chevron.down") { fold() }
      Button(seen ? "Mark as not viewed" : "Mark as viewed", systemImage: seen ? "circle" : "checkmark.circle") {
        model.mark(file.path, viewed: !seen, app)
      }

      Divider()
      Button("Copy path", systemImage: "doc.on.doc") { Clipboard.copy(file.path) }
    }
  }

  private func fold() {
    if model.folded.remove(file.path) == nil { model.folded.insert(file.path) }
  }

  private var pending: [GithubReviewComment] {
    let saved = app.reviewDrafts.comments(model.draftKey)

    guard let writing = model.writing, !saved.contains(where: { $0.id == writing.id }) else { return saved }

    return saved + [writing]
  }

  private func comment(on line: PatchFile.Line) {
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
  private func note(_ note: DiffNote) -> some View {
    Group {
      switch note {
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
      case .comment, .writing: EmptyView()
      }
    }
    .font(.desk(.body))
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
      text: $draft.text, saved: comment.body, prompt: "Comment on this line",
      saveTitle: comment.body.isEmpty ? "Add to review" : "Save", height: .grows(min: 90, max: 320)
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
