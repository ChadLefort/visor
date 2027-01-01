import SwiftUI
import VisorKit

struct PullFilesView: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let number: Int
  @State private var model: PullFilesModel
  @State private var width: CGFloat = 0
  @State private var onScreen: Set<String> = []
  @State private var picked: String?
  @State private var picking = false
  @State private var across: CGFloat = 0
  @State private var guiding = false

  init(repository: String, number: Int) {
    self.repository = repository
    self.number = number
    _model = State(initialValue: PullFilesModel(repository, number))
  }

  private var files: [PatchFile]? { model.files }
  private var viewed: Set<String> { model.viewed }
  private var pull: Resource<GithubPullDetail> { model.pull }

  var body: some View {
    ScrollViewReader { proxy in
      diffList(proxy)
        .sheet(isPresented: $picking) {
          ChangedFilesSheet(files: files ?? [], current: current) { path in
            picked = path
            proxy.scrollTo(path, anchor: .topLeading)
          }
        }
    }
    .sheet(item: $model.writing) { comment in
      PullLineCommentSheet(comment: comment) {
        app.reviewDrafts.save($0, on: model.draftKey, head: pull.value?.merge.head)
      }
    }
    .onChange(of: files, initial: true) { _, files in
      width = CodeLine.width(
        (files ?? []).lazy.flatMap(\.hunks).flatMap(\.lines).filter { $0.kind != .note }.map(\.text))
    }
    .screenBackground()
    .navigationTitle("Files")
    .navigationSubtitle(
      files.map { viewed.isEmpty ? "\($0.count) changed" : "\(viewed.count) of \($0.count) viewed" } ?? ""
    )
    .navigationBarTitleDisplayMode(.inline)
    .toolbarBackground(Palette.bg, for: .navigationBar)
    .toolbarBackgroundVisibility(.visible, for: .navigationBar)
    .toolbar {
      if files?.isEmpty == false {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Files", systemImage: "list.bullet.indent") { picking = true }
        }
      }

      if let detail = pull.value {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Guided review", systemImage: "sparkles") {
            Task {
              guiding = true
              await app.chat(about: detail, guided: true)
              guiding = false
            }
          }
          .disabled(guiding)
        }
      }
    }
    .overlay {
      if files == nil {
        ResourceStatus(resource: model.diff, failure: "Can't read the diff")
      } else if files?.isEmpty == true {
        ContentUnavailableView(
          "No changes", systemImage: "doc", description: Text("This pull request has no text changes to show."))
      }
    }
    .task { await model.load(app) }
  }

  private func diffList(_ proxy: ScrollViewProxy) -> some View {
    ScrollView([.vertical, .horizontal]) {
      LazyVStack(alignment: .leading, spacing: 0, pinnedViews: .sectionHeaders) {
        if let problem = pull.problem {
          Label("Can't read the pull request: \(problem)", systemImage: "exclamationmark.triangle")
            .font(.footnote).foregroundStyle(Palette.red)
            .padding(12)
            .containerRelativeFrame(.horizontal, alignment: .leading)
            .offset(x: across)
        }

        ForEach(files ?? [], id: \.path) { file in
          Section {
            if !model.folded.contains(file.path) {
              if file.hunks.isEmpty {
                Text(Sentences.shared.noLinesToShow).font(.footnote).foregroundStyle(Palette.muted)
                  .padding(12)
                  .containerRelativeFrame(.horizontal, alignment: .leading)
                  .offset(x: across)
              }

              ForEach(model.rows(file, pending: app.reviewDrafts.comments(model.draftKey)), id: \.id) { row in
                switch row.content {
                case .hunk(let header):
                  Text(header).font(.mono(12)).foregroundStyle(Palette.cyan)
                    .padding(.horizontal, 12).padding(.vertical, 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Palette.blue.opacity(0.08))
                case .line(let line, let index):
                  CodeLine(
                    number: line.new, text: line.text, kind: line.kind,
                    highlighted: model.colors[file.path].highlight?.attributed(line: index, text: line.text)
                  )
                  .contentShape(.rect)
                  .onTapGesture { model.comment(on: line, in: file) }
                  .accessibilityAction(named: "Comment") { model.comment(on: line, in: file) }
                case .pending(let comment):
                  PendingCommentCard(comment: comment) {
                    model.writing = comment
                  } delete: {
                    app.reviewDrafts.remove([comment.id], from: model.draftKey)
                  }
                  .offset(x: across)
                case .thread(let thread):
                  PullThreadCard(
                    thread: thread, images: .github(repository: repository, number: number),
                    changing: model.resolving.contains(thread.id)
                  ) { resolved in
                    Task { await model.resolve(thread, resolved: resolved, app) }
                  } reply: {
                    await model.reply(to: thread, $0, app)
                  }
                  .offset(x: across)
                }
              }
            }
          } header: {
            fileHeader(file) {
              withAnimation(.snappy) {
                if model.folded.remove(file.path) == nil { model.folded.insert(file.path) }
              }

              proxy.scrollTo(file.path, anchor: .topLeading)
            }
            .offset(x: across)
            .onAppear { onScreen.insert(file.path) }
            .onDisappear { onScreen.remove(file.path) }
            .task(id: DiffColors.look(of: file)) { await model.color(file, app) }
          }
        }
      }
      .frame(minWidth: width, alignment: .topLeading)
      .padding(.bottom, 24)
    }
    .scrollEdgeEffectHidden(true, for: .top)
    .onScrollGeometryChange(for: CGFloat.self) {
      max($0.contentOffset.x + $0.contentInsets.leading, 0)
    } action: {
      across = $1
    }
    .onScrollPhaseChange { _, phase in
      if phase == .interacting { picked = nil }
    }
  }

  // oxlint-disable-next-line visor/comments -- a section's header stays pinned while any of its lines show, so the first header on screen is the file being read
  private var current: String? { picked ?? files?.first { onScreen.contains($0.path) }?.path }

  private func fileHeader(_ file: PatchFile, toggle: @escaping () -> Void) -> some View {
    let seen = viewed.contains(file.path)

    return PullFileHeader(file: file, open: !model.folded.contains(file.path), seen: seen, toggle: toggle) {
      withAnimation(.snappy) { model.mark(file.path, viewed: !seen, app) }
    }
    .containerRelativeFrame(.horizontal, alignment: .leading)
    .background(Palette.panel)
  }
}
