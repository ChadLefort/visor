import SwiftUI
import VisorKit

struct PullFilesView: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let number: Int
  @State private var diff = Resource<Diff>()
  @State private var pull = Resource<GithubPullDetail>()
  @State private var onScreen: Set<String> = []
  @State private var picked: String?
  @State private var folded: Set<String> = []
  @State private var picking = false
  @State private var colors: [String: CodeHighlight] = [:]
  @State private var across: CGFloat = 0
  @State private var viewed: Set<String> = []
  @State private var confirmed: Set<String> = []
  @State private var queued: [String: Int] = [:]
  @State private var marking: Task<Void, Never>?
  @State private var resolving: Set<String> = []
  @State private var writing: GithubReviewComment?
  @State private var guiding = false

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
    .sheet(item: $writing) { comment in
      PullLineCommentSheet(comment: comment) {
        app.reviewDrafts.save($0, on: draftKey, head: pull.value?.merge?.head)
      }
    }
    .screenBackground()
    .navigationTitle("Files")
    .navigationSubtitle(
      files.map { viewed.isEmpty ? "\($0.count) changed" : "\(viewed.count) of \($0.count) viewed" } ?? ""
    )
    .navigationBarTitleDisplayMode(.inline)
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
        ResourceStatus(resource: diff, failure: "Can't read the diff")
      } else if files?.isEmpty == true {
        ContentUnavailableView(
          "No changes", systemImage: "doc", description: Text("This pull request has no text changes to show."))
      }
    }
    .task { await load() }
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
            if !folded.contains(file.path) {
              ForEach(rows(file), id: \.id) { row in
                switch row.content {
                case .hunk(let header):
                  Text(header).font(.mono(12)).foregroundStyle(Palette.cyan)
                    .padding(.horizontal, 12).padding(.vertical, 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Palette.blue.opacity(0.08))
                case .line(let line, let index):
                  CodeLine(
                    number: line.new, text: line.text, kind: line.kind,
                    highlighted: colors[file.path]?.attributed(line: index, text: line.text)
                  )
                  .contentShape(.rect)
                  .onTapGesture { comment(on: line, in: file) }
                  .accessibilityAction(named: "Comment") { comment(on: line, in: file) }
                case .pending(let comment):
                  PendingCommentCard(comment: comment) {
                    writing = comment
                  } delete: {
                    app.reviewDrafts.remove([comment.id], from: draftKey)
                  }
                  .offset(x: across)
                case .thread(let thread):
                  ThreadCard(
                    thread: thread, images: .github(repository: repository, number: number),
                    resolving: resolving.contains(thread.id)
                  ) {
                    Task { await resolve(thread) }
                  }
                  .offset(x: across)
                }
              }
            }
          } header: {
            fileHeader(file) {
              withAnimation(.snappy) {
                if folded.remove(file.path) == nil { folded.insert(file.path) }
              }

              proxy.scrollTo(file.path, anchor: .topLeading)
            }
            .offset(x: across)
            .onAppear { onScreen.insert(file.path) }
            .onDisappear { onScreen.remove(file.path) }
            .task { await color(file) }
          }
        }
      }
      .frame(minWidth: diff.value?.width ?? 0, alignment: .leading)
      .padding(.bottom, 24)
    }
    .onScrollGeometryChange(for: CGFloat.self) {
      max($0.contentOffset.x + $0.contentInsets.leading, 0)
    } action: {
      across = $1
    }
    .onScrollPhaseChange { _, phase in
      if phase == .interacting { picked = nil }
    }
  }

  // oxlint-disable-next-line visor/comments
  // A section's header stays pinned while any of its lines show, so the first header on screen is the file being read.
  private var current: String? { picked ?? files?.first { onScreen.contains($0.path) }?.path }

  private func fileHeader(_ file: PatchFile, toggle: @escaping () -> Void) -> some View {
    let open = !folded.contains(file.path)
    let seen = viewed.contains(file.path)

    return HStack(spacing: 8) {
      Button(action: toggle) {
        HStack(spacing: 8) {
          Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Palette.dim)
            .rotationEffect(.degrees(open ? 90 : 0))
          FileTypeIcon(path: file.path, size: 16)
          VStack(alignment: .leading, spacing: 1) {
            Text(file.path).font(.mono(13, weight: .medium)).foregroundStyle(seen ? Palette.muted : Palette.text)
              .lineLimit(1)
            if let previous = file.from { Text("from \(previous)").font(.caption).foregroundStyle(Palette.dim) }
          }
          Spacer(minLength: 12)
          Text("+\(file.added)").foregroundStyle(Palette.green)
          Text("−\(file.removed)").foregroundStyle(Palette.red)
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityLabel(file.path)
      .accessibilityValue(open ? "Shown" : "Folded")
      .accessibilityHint(open ? "Folds this file" : "Shows this file")

      Button {
        mark(file.path, viewed: !seen)
      } label: {
        Image(systemName: seen ? "checkmark.square.fill" : "square").font(.body)
          .foregroundStyle(seen ? Palette.accent : Palette.dim)
          .frame(width: 32, height: 32)
          .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Viewed \(file.path)")
      .accessibilityAddTraits(seen ? .isSelected : [])
    }
    .font(.mono(12))
    .padding(.leading, 12)
    .padding(.trailing, 6)
    .padding(.vertical, 6)
    .containerRelativeFrame(.horizontal, alignment: .leading)
    .background(Palette.panel)
  }

  private func mark(_ path: String, viewed on: Bool) {
    show(path, viewed: on)
    queued[path, default: 0] += 1

    let previous = marking

    marking = Task {
      await previous?.value

      let marked: Void? = await app.attempt("Couldn't mark \(path) \(on ? "viewed" : "not viewed")") {
        try await $0.markViewed(repository, number, path: path, viewed: on)
      }

      if marked != nil { if on { confirmed.insert(path) } else { confirmed.remove(path) } }

      queued[path, default: 1] -= 1

      guard queued[path] == 0 else { return }

      queued[path] = nil

      if marked == nil { show(path, viewed: confirmed.contains(path)) }
    }
  }

  private func show(_ path: String, viewed on: Bool) {
    withAnimation(.snappy) {
      if on {
        viewed.insert(path)
        folded.insert(path)
      } else {
        viewed.remove(path)
        folded.remove(path)
      }
    }
  }

  private struct Row {
    enum Content {
      case hunk(String)
      case line(PatchFile.Line, Int)
      case thread(GithubThread)
      case pending(GithubReviewComment)
    }

    let id: String
    let content: Content
  }

  // oxlint-disable-next-line visor/comments
  // One lazy stack holds every file, so each row's id names its file and hunk to stay unique.
  // Outdated threads point at lines that moved, so only current ones sit on the diff.
  private func rows(_ file: PatchFile) -> [Row] {
    var index = 0

    return file.hunks.enumerated().flatMap { number, hunk in
      let prefix = "\(file.path):\(number)"

      // oxlint-disable-next-line visor/comments
      // Notes like "No newline at end of file" aren't code, so they're neither shown nor colored.
      return [Row(id: prefix, content: .hunk(hunk.header))]
        + hunk.lines.filter { $0.kind != .note }.flatMap { line in
          let here = threads.filter { $0.sits(on: line, in: file.path) }
          let place = GithubReviewComment.place(of: line)
          let pending = pendingComments.filter {
            $0.path == file.path && $0.side == place?.side && $0.line == place?.line
          }

          defer { index += 1 }

          return [Row(id: "\(prefix):\(index)", content: .line(line, index))]
            + here.map { Row(id: "\(prefix):thread:\($0.id)", content: .thread($0)) }
            + pending.map { Row(id: "\(prefix):pending:\($0.id)", content: .pending($0)) }
        }
    }
  }

  private struct Diff {
    let files: [PatchFile]
    let width: CGFloat
  }

  private var files: [PatchFile]? { diff.value?.files }
  private var threads: [GithubThread] { pull.value?.threads ?? [] }

  private var draftKey: String { PullReviewDrafts.key(repository, number) }

  private var pendingComments: [GithubReviewComment] { app.reviewDrafts.comments(draftKey) }

  private func comment(on line: PatchFile.Line, in file: PatchFile) {
    guard pull.value?.pull.state == .open, let place = GithubReviewComment.place(of: line) else { return }

    writing = GithubReviewComment(path: file.path, side: place.side, line: place.line, body: "")
  }

  private func load() async {
    async let marks = app.client.map { client in Task { try? await client.viewedFiles(repository, number) } }

    async let detail: Void = loadPull()

    await diff.load(app.client) { client in
      let files = try await client.pullDiff(repository, number)
      let lines = files.flatMap { $0.hunks.flatMap { $0.lines.filter { $0.kind != .note }.map(\.text) } }

      return Diff(files: files, width: CodeLine.width(lines))
    }

    await detail

    if let seen = await marks?.value {
      viewed = seen
      confirmed = seen
      folded.formUnion(seen)
    }
  }

  private func resolve(_ thread: GithubThread) async {
    resolving.insert(thread.id)

    defer { resolving.remove(thread.id) }

    let resolved: Void? = await app.attempt("Couldn't resolve the thread") {
      try await $0.resolveThread(repository, number, thread: thread.id)
    }

    if resolved != nil { await loadPull() }
  }

  private func loadPull() async {
    await pull.load(app.client) { try await $0.pull(repository, number) }
  }

  private func color(_ file: PatchFile) async {
    guard colors[file.path] == nil, !file.hunks.isEmpty else { return }

    let text = file.hunks.flatMap { $0.lines.filter { $0.kind != .note }.map(\.text) }.joined(separator: "\n")

    if let highlight = await Highlighter.highlight(.init(text: text, path: file.path), client: app.client) {
      colors[file.path] = highlight
    }
  }
}

private struct ThreadCard: View {
  let thread: GithubThread
  let images: ImagePolicy
  let resolving: Bool
  let resolve: () -> Void
  @State private var opened = false

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      if thread.resolved {
        Button {
          withAnimation(.snappy) { opened.toggle() }
        } label: {
          HStack(spacing: 6) {
            Image(systemName: opened ? "chevron.down" : "chevron.right").font(.caption.weight(.semibold))
            Text("Resolved").font(.caption.weight(.semibold))
          }
          .foregroundStyle(Palette.green)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityValue(opened ? "Expanded" : "Collapsed")
      }

      if !thread.resolved || opened { comments }

      if thread.resolvable == true, !thread.resolved {
        Button("Resolve", systemImage: "checkmark", action: resolve)
          .buttonStyle(.glass)
          .controlSize(.small)
          .disabled(resolving)
      }
    }
    .padding(12)
    .containerRelativeFrame(.horizontal) { width, _ in width - 24 }
    .panel(radius: 12)
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.border))
    .padding(.horizontal, 12)
    .padding(.vertical, 6)
  }

  private var comments: some View {
    ForEach(Array(thread.comments.enumerated()), id: \.offset) { _, comment in
      VStack(alignment: .leading, spacing: 4) {
        HStack(spacing: 6) {
          PersonPhoto(name: comment.author, photo: comment.avatar, source: .github, size: 20)
          Text(comment.author).font(.caption.weight(.semibold))
          Text(ISO8601.date(comment.createdAt)?.ago ?? "").font(.caption).foregroundStyle(Palette.dim)
        }

        GitHubText(text: comment.body, images: images)
      }
    }
  }
}
