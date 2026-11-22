import SwiftUI
import VisorKit

/// A pull request on its own page, as the web's: its state and branches, the stack it's in, who's
/// reviewing, its checks by workflow with each Actions job's run a tap away, its files, description
/// and comments. GitHub itself is a tap away, in its app when it's installed.
struct PullView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let repository: String
  let number: Int
  @State private var pull = Resource<GithubPullDetail>()
  /// The comments opened or folded from how they start, by their place in the conversation.
  @State private var toggled: Set<Int> = []

  var body: some View {
    List {
      if let detail {
        header(detail)

        if let stack = detail.stack, stack.pulls.count > 1 { stackSection(stack) }

        if !detail.reviewers.isEmpty { reviewers(detail) }

        LinkedChats(target: .pull(url: detail.pull.url))

        checks(detail)

        Section {
          NavigationLink(value: Route.pullFiles(repository, number)) {
            HStack {
              Label("Files changed", systemImage: "doc.text.magnifyingglass")
              Spacer()
              Text("+\(detail.pull.additions)").foregroundStyle(Palette.green)
              Text("−\(detail.pull.deletions)").foregroundStyle(Palette.red)
            }
            .font(.mono(14))
          }
          .accessibilityIdentifier("pull-files")
        }
        .listRowBackground(Palette.panel)

        Section("Description") {
          if detail.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            Text("No description.").foregroundStyle(Palette.dim)
          } else {
            MarkdownText(
              text: GitHubHTML.markdown(detail.body), images: .github(repository: repository, number: number))
          }
        }
        .listRowBackground(Palette.panel)

        if !detail.comments.isEmpty { comments(detail.comments) }
      } else if pull.loading {
        GhostSections(label: "Loading the pull request", rows: [2, 3, 1])
      }
    }
    .listScreen()
    .navigationTitle(detail.map { "#\(number) \($0.pull.title)" } ?? "#\(number)")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItemGroup(placement: .topBarTrailing) {
        if let link = detail.flatMap({ URL(string: $0.pull.url) }) {
          // Handed to the system, so the GitHub app takes it when it's installed.
          Button("Open in GitHub", systemImage: "arrow.up.forward.app") { openURL(link) }

          Menu {
            ShareLink(item: link)
            Button("Copy link", systemImage: "link") { UIPasteboard.general.url = link }
          } label: {
            Label("More", systemImage: "ellipsis")
          }
        }
      }
    }
    .overlay {
      ResourceStatus(resource: pull, failure: "Can't read #\(number)", ghosted: true)
    }
    .refreshable { await load() }
    .task { await load() }
  }

  private func header(_ detail: GithubPullDetail) -> some View {
    let pull = detail.pull

    return Section {
      VStack(alignment: .leading, spacing: 10) {
        HStack(spacing: 8) {
          StagePill(label: pull.statusLabel, stage: pull.stage)
          if pull.conflicts { StagePill(label: "Conflicts", stage: "stopped") }
          Spacer()
          Text(pull.updated.ago).font(.caption).foregroundStyle(Palette.dim)
        }

        Text(pull.title).font(.title3.weight(.semibold)).foregroundStyle(Palette.text)

        HStack(spacing: 6) {
          PersonPhoto(name: pull.author, photo: detail.authorAvatar, source: "github", size: 20)
          Text(pull.author).font(.subheadline)
          Text("in").foregroundStyle(Palette.dim)
          Text(pull.repository).font(.mono(13)).lineLimit(1)
        }
        .foregroundStyle(Palette.muted)

        HStack(spacing: 6) {
          Text(pull.branch).lineLimit(1).truncationMode(.middle)
          Image(systemName: "arrow.right").foregroundStyle(Palette.dim)
          Text(pull.base)
        }
        .font(.mono(12))
        .foregroundStyle(Palette.muted)
      }
      .padding(.vertical, 4)
    }
    .listRowBackground(Palette.panel)
  }

  private func stackSection(_ stack: GithubStack) -> some View {
    Section("Stack #\(stack.number) on \(stack.base)") {
      ForEach(stack.pulls.sorted { $0.position > $1.position }) { part in
        let current = part.number == number

        NavigationLink(value: Route.pull(repository, part.number)) {
          HStack(spacing: 10) {
            Text("\(part.position)").font(.mono(12, weight: .bold)).foregroundStyle(
              current ? Palette.accent : Palette.dim
            )
            .frame(width: 18)
            VStack(alignment: .leading, spacing: 2) {
              Text(part.title).foregroundStyle(Palette.text).lineLimit(1)
              Text("#\(part.number)\(part.draft ? " · Draft" : "")").font(.caption).foregroundStyle(Palette.dim)
            }
          }
        }
        .disabled(current)
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func reviewers(_ detail: GithubPullDetail) -> some View {
    Section("Reviewers") {
      ForEach(detail.reviewers) { reviewer in
        HStack(spacing: 10) {
          if reviewer.team != nil {
            Image(systemName: "person.3").foregroundStyle(Palette.dim).frame(width: 24)
          } else {
            PersonPhoto(name: reviewer.login, photo: reviewer.avatar, source: "github", size: 24)
          }

          Text(reviewer.team.map { "\($0) team" } ?? reviewer.login).foregroundStyle(Palette.text)

          Spacer()

          Text(Self.reviewLabel(reviewer.state)).font(.caption.weight(.semibold))
            .foregroundStyle(Self.reviewTint(reviewer.state))
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  static func reviewLabel(_ state: ReviewerState) -> String {
    switch state {
    case .requested: "Waiting"
    case .approved: "Approved"
    case .changes: "Changes requested"
    case .commented: "Commented"
    }
  }

  static func reviewTint(_ state: ReviewerState) -> Color {
    switch state {
    case .requested: Palette.yellow
    case .approved: Palette.green
    case .changes: Palette.red
    case .commented: Palette.dim
    }
  }

  private func checks(_ detail: GithubPullDetail) -> some View {
    let passed = detail.checks.count { $0.state == .passed }

    return Section {
      if detail.checks.isEmpty {
        Text("No checks reported for the latest commit.").foregroundStyle(Palette.dim)
      }

      ForEach(GithubCheck.byWorkflow(detail.checks), id: \.workflow) { group in
        ForEach(group.checks) { check in
          if let run = check.runId {
            NavigationLink(value: Route.run(repository, run)) { checkRow(check, workflow: group.workflow) }
          } else if let link = check.url.flatMap(URL.init(string:)) {
            Button {
              openURL(link)
            } label: {
              HStack {
                checkRow(check, workflow: group.workflow)
                Spacer()
                Image(systemName: "arrow.up.right").font(.caption).foregroundStyle(Palette.dim)
              }
            }
          } else {
            checkRow(check, workflow: group.workflow)
          }
        }
      }
    } header: {
      HStack {
        Text("Checks")
        Spacer()
        Text("\(passed) of \(detail.checks.count) passed").font(.mono(12)).textCase(nil)
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func checkRow(_ check: GithubCheck, workflow: String) -> some View {
    HStack(spacing: 10) {
      CheckMark(state: check.state)
      VStack(alignment: .leading, spacing: 1) {
        Text(check.name).foregroundStyle(Palette.text)
        Text(workflow).font(.caption).foregroundStyle(Palette.dim)
      }
    }
  }

  // Comments only grow, so a comment's place keeps what was opened or folded across a refresh.
  private func comments(_ comments: [GithubComment]) -> some View {
    Section("Conversation") {
      ForEach(Array(comments.enumerated()), id: \.offset) { offset, comment in
        let folded = (comment.collapsed == true) != toggled.contains(offset)

        VStack(alignment: .leading, spacing: 8) {
          Button {
            withAnimation(.snappy) {
              if toggled.contains(offset) { toggled.remove(offset) } else { toggled.insert(offset) }
            }
          } label: {
            HStack(spacing: 8) {
              PersonPhoto(name: comment.author, photo: comment.avatar, source: "github", size: 24)
              Text(comment.author).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
              if let review = comment.review {
                Text(Self.reviewLabel(review)).font(.caption.weight(.semibold)).foregroundStyle(
                  Self.reviewTint(review))
              }
              Spacer()
              Text(ISO8601.date(comment.createdAt)?.ago ?? "").font(.caption).foregroundStyle(Palette.dim)
              Image(systemName: folded ? "chevron.right" : "chevron.down").font(.caption.weight(.semibold))
                .foregroundStyle(Palette.dim)
            }
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
          .accessibilityValue(folded ? "Collapsed" : "Expanded")

          if !folded {
            MarkdownText(
              text: GitHubHTML.markdown(comment.body), images: .github(repository: repository, number: number))
          }
        }
        .padding(.vertical, 4)
      }
    }
    .listRowBackground(Palette.panel)
  }

  private var detail: GithubPullDetail? { pull.value }

  private func load() async {
    await pull.load(app.client) { try await $0.get(Self.path(repository, number), as: GithubPullDetail.self) }
  }

  static func path(_ repository: String, _ number: Int) -> String { "/api/github/pulls/\(repository)/\(number)" }
}

/// A pull request's diff, file by file, with its review threads under the lines they're on.
struct PullFilesView: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let number: Int
  @State private var diff = Resource<Diff>()
  @State private var folded: Set<String> = []
  /// Each file's diff lines in Visor's syntax colors, by path, as they're read.
  @State private var colors: [String: CodeHighlight] = [:]

  var body: some View {
    ScrollView([.vertical, .horizontal]) {
      LazyVStack(alignment: .leading, spacing: 0, pinnedViews: .sectionHeaders) {
        ForEach(files ?? []) { file in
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
                    highlighted: colors[file.path]?.attributed(line: index, text: line.text))
                case .thread(let thread): ThreadCard(thread: thread)
                }
              }
            }
          } header: {
            fileHeader(file)
          }
        }
      }
      .padding(.bottom, 24)
    }
    .screenBackground()
    .navigationTitle("Files")
    .navigationSubtitle(files.map { "\($0.count) changed" } ?? "")
    .navigationBarTitleDisplayMode(.inline)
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

  private func fileHeader(_ file: PatchFile) -> some View {
    Button {
      withAnimation(.snappy) {
        if folded.contains(file.path) { folded.remove(file.path) } else { folded.insert(file.path) }
      }
    } label: {
      HStack(spacing: 8) {
        Image(systemName: folded.contains(file.path) ? "chevron.right" : "chevron.down").font(
          .caption.weight(.semibold))
        FileTypeIcon(path: file.path, size: 16)
        VStack(alignment: .leading, spacing: 1) {
          Text(file.path).font(.mono(13, weight: .medium)).foregroundStyle(Palette.text).lineLimit(1)
          if let previous = file.oldPath { Text("from \(previous)").font(.caption).foregroundStyle(Palette.dim) }
        }
        Spacer(minLength: 12)
        Text("+\(file.added)").foregroundStyle(Palette.green)
        Text("−\(file.removed)").foregroundStyle(Palette.red)
      }
      .font(.mono(12))
      .padding(.horizontal, 12)
      .padding(.vertical, 10)
      .containerRelativeFrame(.horizontal, alignment: .leading)
      .background(Palette.panel)
    }
    .buttonStyle(.plain)
  }

  private struct Row {
    enum Content {
      case hunk(String)
      /// A line, and where it falls among the file's lines, which are colored together.
      case line(PatchFile.Line, Int)
      case thread(GithubThread)
    }

    let id: String
    let content: Content
  }

  // One lazy stack holds every file, so each row's id names its file and hunk to stay unique.
  // Outdated threads point at lines that moved, so only current ones sit on the diff.
  private func rows(_ file: PatchFile) -> [Row] {
    var index = 0

    return file.hunks.enumerated().flatMap { number, hunk in
      let prefix = "\(file.path):\(number)"

      // Notes like "No newline at end of file" aren't code, so they're neither shown nor colored.
      return [Row(id: prefix, content: .hunk(hunk.header))]
        + hunk.lines.filter { $0.kind != .note }.flatMap { line in
          let here = threads.filter { thread in
            line.kind != .removed && !thread.outdated && thread.side == "new" && thread.path == file.path
              && thread.line == line.new
          }

          defer { index += 1 }

          return [Row(id: "\(prefix):\(index)", content: .line(line, index))]
            + here.map { Row(id: "\(prefix):thread:\($0.id)", content: .thread($0)) }
        }
    }
  }

  private struct Diff {
    let files: [PatchFile]
    let threads: [GithubThread]
  }

  private var files: [PatchFile]? { diff.value?.files }
  private var threads: [GithubThread] { diff.value?.threads ?? [] }

  private func load() async {
    nonisolated struct Patch: Decodable { let patch: String }

    await diff.load(app.client) { client in
      async let patch = client.get("\(PullView.path(repository, number))/diff", as: Patch.self)
      async let detail = client.get(PullView.path(repository, number), as: GithubPullDetail.self)
      let files = PatchFile.parse(try await patch.patch)

      // The diff shows without its review threads when those don't read.
      return Diff(files: files, threads: (try? await detail)?.threads ?? [])
    }

    if let files { await color(files) }
  }

  // Each file's lines, old and new as the diff lists them, colored as one text by its path's
  // language, a file at a time so the first ones color first.
  private func color(_ files: [PatchFile]) async {
    for file in files where !file.hunks.isEmpty {
      let text = file.hunks.flatMap { $0.lines.filter { $0.kind != .note }.map(\.text) }.joined(separator: "\n")

      if let highlight = await Highlighter.highlight(.init(text: text, path: file.path), client: app.client) {
        colors[file.path] = highlight
      }
    }
  }
}

/// A review thread under its line: each comment, and whether it's resolved.
private struct ThreadCard: View {
  let thread: GithubThread

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      if thread.resolved { Text("Resolved").font(.caption.weight(.semibold)).foregroundStyle(Palette.green) }

      ForEach(Array(thread.comments.enumerated()), id: \.offset) { _, comment in
        VStack(alignment: .leading, spacing: 4) {
          HStack(spacing: 6) {
            PersonPhoto(name: comment.author, photo: comment.avatar, source: "github", size: 20)
            Text(comment.author).font(.caption.weight(.semibold))
            Text(ISO8601.date(comment.createdAt)?.ago ?? "").font(.caption).foregroundStyle(Palette.dim)
          }

          Text(comment.body).font(.subheadline).foregroundStyle(Palette.text)
        }
      }
    }
    .padding(12)
    .containerRelativeFrame(.horizontal) { width, _ in width - 24 }
    .panel(radius: 12)
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.border))
    .padding(.horizontal, 12)
    .padding(.vertical, 6)
  }
}
