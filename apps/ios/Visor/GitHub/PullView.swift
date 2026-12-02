import SwiftUI
import VisorKit

struct PullView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let repository: String
  let number: Int
  @State private var pull = Resource<GithubPullDetail>()
  @State private var toggled: Set<Int> = []
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var showsChecks = false

  var body: some View {
    List {
      if let detail {
        header(detail)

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

          checks(detail)
        }
        .listRowBackground(Palette.panel)

        if !detail.reviewers.isEmpty { reviewers(detail) }

        if let stack = detail.stack { stackSection(stack) }

        Section("Description") {
          if detail.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            Text("No description.").foregroundStyle(Palette.dim)
          } else {
            GitHubText(text: detail.body, images: .github(repository: repository, number: number))
          }
        }
        .listRowBackground(Palette.panel)

        if !detail.comments.isEmpty { comments(detail.comments) }

        LinkedChats(target: .pull(url: detail.pull.url))
      } else if pull.loading {
        GhostSections(label: "Loading the pull request", rows: [2, 3, 1])
      }
    }
    .listScreen()
    .pageTitle(number.issueReference, more: detail?.pull.title)
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItemGroup(placement: .topBarTrailing) {
        let link = detail.flatMap { URL(string: $0.pull.url) }

        // Handed to the system, so the GitHub app takes it when it's installed.
        if let link { Button("Open in GitHub", systemImage: "arrow.up.forward.app") { openURL(link) } }

        Menu {
          if let link {
            ShareLink(item: link)
            Button("Copy link", systemImage: "link") { UIPasteboard.general.url = link }
          }

          Button("Copy number", systemImage: "doc.on.doc") { UIPasteboard.general.string = number.issueReference }
        } label: {
          Label("More", systemImage: "ellipsis")
        }
      }
    }
    .overlay {
      ResourceStatus(resource: pull, failure: "Can't read \(number.issueReference)", ghosted: true)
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
          PersonPhoto(name: pull.author, photo: detail.authorAvatar, source: .github, size: 20)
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
    Section("Stack \(stack.number.issueReference)") {
      ForEach(stack.pulls.reversed()) { part in
        let current = part.number == number

        NavigationLink(value: Route.pull(repository, part.number)) {
          HStack(alignment: .top, spacing: 10) {
            StackStep { Text("\(part.position)").font(.mono(11, weight: .bold)) }
              .accessibilityLabel("Part \(part.position) of \(stack.pulls.count)")
            PullIcon(part: part).padding(.top, 1)
            VStack(alignment: .leading, spacing: 2) {
              Text(part.title).foregroundStyle(current ? Palette.accent : Palette.text).lineLimit(2)
              let branch = Text(part.branch).font(.mono(11))

              Text("\(part.number.issueReference) · \(branch)")
                .font(.caption).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.middle)
            }
          }
        }
        .disabled(current)
        .accessibilityAddTraits(current ? .isSelected : [])
      }

      HStack(spacing: 10) {
        StackStep { Image(systemName: "arrow.triangle.branch").font(.system(size: 10, weight: .semibold)) }
        Text(stack.base).font(.mono(12)).foregroundStyle(Palette.muted)
      }
      .accessibilityElement(children: .combine)
      .accessibilityLabel("Based on \(stack.base)")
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
            PersonPhoto(name: reviewer.login, photo: reviewer.avatar, source: .github, size: 24)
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

  @ViewBuilder
  private func checks(_ detail: GithubPullDetail) -> some View {
    if detail.checks.isEmpty {
      Label("No checks on the latest commit", systemImage: "checkmark.circle").foregroundStyle(Palette.dim)
    } else {
      DisclosureGroup(isExpanded: $showsChecks) {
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
      } label: {
        checksSummary(detail)
      }
      .accessibilityIdentifier("pull-checks")
    }
  }

  private func checksSummary(_ detail: GithubPullDetail) -> some View {
    let states = Dictionary(grouping: detail.checks, by: \.state).sorted { $0.key.order < $1.key.order }
    let overall = detail.pull.checks

    return HStack(spacing: 10) {
      CheckMark(state: overall)
      Text("Checks").font(.mono(14)).foregroundStyle(Palette.text)
      Spacer()
      Text(states.map { "\($0.value.count) \($0.key.runLabel.lowercased())" }.joined(separator: " · "))
        .font(.mono(12)).foregroundStyle(overall == .failed ? Palette.red : Palette.dim)
    }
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
              PersonPhoto(name: comment.author, photo: comment.avatar, source: .github, size: 24)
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
            GitHubText(text: comment.body, images: .github(repository: repository, number: number))
          }
        }
        .padding(.vertical, 4)
      }
    }
    .listRowBackground(Palette.panel)
  }

  private var detail: GithubPullDetail? { pull.value }

  private func load() async {
    await pull.load(app.client) { try await $0.pull(repository, number) }
  }
}

struct PullFilesView: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let number: Int
  @State private var diff = Resource<Diff>()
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
                    highlighted: colors[file.path]?.attributed(line: index, text: line.text))
                case .thread(let thread):
                  ThreadCard(thread: thread, images: .github(repository: repository, number: number))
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
    let width: CGFloat
  }

  private var files: [PatchFile]? { diff.value?.files }
  private var threads: [GithubThread] { diff.value?.threads ?? [] }

  private func load() async {
    async let marks = app.client.map { client in Task { try? await client.viewedFiles(repository, number) } }

    await diff.load(app.client) { client in
      async let patch = client.pullDiff(repository, number)
      async let detail = client.pull(repository, number)
      let files = try await patch

      let lines = files.flatMap { $0.hunks.flatMap { $0.lines.filter { $0.kind != .note }.map(\.text) } }

      return Diff(files: files, threads: (try? await detail)?.threads ?? [], width: CodeLine.width(lines))
    }

    if let seen = await marks?.value {
      viewed = seen
      confirmed = seen
      folded.formUnion(seen)
    }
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

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      if thread.resolved { Text("Resolved").font(.caption.weight(.semibold)).foregroundStyle(Palette.green) }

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
    .padding(12)
    .containerRelativeFrame(.horizontal) { width, _ in width - 24 }
    .panel(radius: 12)
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.border))
    .padding(.horizontal, 12)
    .padding(.vertical, 6)
  }
}
