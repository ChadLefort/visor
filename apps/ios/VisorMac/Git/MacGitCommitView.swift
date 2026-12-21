import SwiftUI
import VisorKit

struct MacGitCommitView: View {
  let git: GitModel
  let client: VisorClient
  @State private var activeCommit: GitCommitRef
  @State private var model: MacGitCommitModel
  @State private var visibleFiles: Set<String> = []
  @State private var pickingFile = false
  @State private var sideTab: MacGitSidePanel.Tab = .history
  @AppStorage("git.window.panel") private var showGitPanel = true
  @AppStorage("review.layout") private var layout = DiffLayout.unified

  init(git: GitModel, client: VisorClient, commit: GitCommitRef) {
    self.git = git
    self.client = client
    _activeCommit = State(initialValue: commit)
    _model = State(initialValue: MacGitCommitModel(target: git.target, commitID: commit.id))
  }

  var body: some View {
    VStack(spacing: 0) {
      toolbarBar
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      HStack(spacing: 0) {
        diffScroller
          .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
          .clipped()
          .focusSection()

        if showGitPanel {
          MacGitSidePanel(
            git: git,
            client: client,
            tab: $sideTab,
            activeCommitID: activeCommit.id,
            onOpenFile: { file, staged in
              git.opening = .file(file.path, staged: staged)
            },
            onOpenCommit: { row in
              activeCommit = row.ref
            }
          )
        }
      }
      .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity)
    }
    .screenBackground()
    .pageTitle(activeCommit.short, subtitle: headerSubtitle)
    .diffSidebar(
      files: model.files,
      current: model.currentFile ?? model.files.first?.path,
      isViewed: { model.isViewed($0) },
      setViewed: { model.mark($0, viewed: $1) },
      onSelect: { model.jumpToFile($0) }
    )
    .paneValue(
      \.diffKeys,
      DiffKeys(
        hasFiles: !model.files.isEmpty,
        stepFile: { model.stepFile($0) },
        stepChange: { model.stepChange($0) })
    )
    .toolbar {
      ToolbarItem(placement: .barTrailing) {
        Menu("Commit options", systemImage: "ellipsis") {
          Button("Ask Visor about this commit", systemImage: "sparkles") {
            Task { await git.askVisor(.explain, commit: activeCommit.id, client) }
          }
          Button("Copy commit ID", systemImage: "doc.on.doc") { Clipboard.copy(activeCommit.id) }
          Button("Refresh", systemImage: "arrow.clockwise") {
            Task { await model.load(client, commitID: activeCommit.id) }
          }
        }
      }
    }
    .task(id: activeCommit.id) {
      await model.load(client, commitID: activeCommit.id)
    }
  }

  private var headerSubtitle: String {
    guard !model.files.isEmpty else { return activeCommit.subject }

    let added = model.files.map(\.added).reduce(0, +)
    let removed = model.files.map(\.removed).reduce(0, +)

    return "\(model.files.count) \(model.files.count == 1 ? "file" : "files") · +\(added) −\(removed)"
  }

  private var toolbarBar: some View {
    HStack(spacing: Space.md) {
      if !model.files.isEmpty {
        Text("\(model.viewedCount) of \(model.files.count) viewed")
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)
          .monospacedDigit()
      }

      DeskSegments(
        label: "Diff layout",
        selection: $layout,
        choices: [DiffLayout.unified, .split].map { ($0, $0.label) }
      )
      .help("Show changes unified or side by side")

      // Quick file jump kept behind the find-files shortcut, matching the web.
      if !model.files.isEmpty {
        Button("Find files") { pickingFile = true }
          .shortcut("app.find-files", in: Keyboard.shared.preferences.keys)
          .opacity(0)
          .frame(width: 0, height: 0)
          .accessibilityHidden(true)
          .anchoredPopover(isPresented: $pickingFile, arrowEdge: .bottom) {
            ChangedFilesSheet(files: model.files, current: model.currentFile) { path in
              model.jumpToFile(path)
            }
          }
      }

      Spacer(minLength: Space.sm)

      Button {
        DeskMotion.panel { showGitPanel.toggle() }
      } label: {
        Label("Git", systemImage: "sidebar.right")
      }
      .buttonStyle(BoardButtonStyle(height: 30))
      .help(showGitPanel ? "Hide Git panel" : "Show Git panel")
      .accessibilityValue(showGitPanel ? "Shown" : "Hidden")
    }
    .padding(.horizontal, Space.lg)
    .frame(height: 46)
    .background(Palette.panel)
  }

  private var diffScroller: some View {
    ScrollViewReader { proxy in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0, pinnedViews: .sectionHeaders) {
          if let loaded = model.commit.value {
            MacGitCommitHeader(commit: loaded) {
              Task { await git.askVisor(.explain, commit: loaded.id, client) }
            }
            Rectangle().fill(Palette.borderSubtle).frame(height: 1)
          }

          if model.commit.loading || model.loadingPatches {
            DiffGhost(label: "Reading the commit").padding(Space.lg)
          }

          ForEach(model.files, id: \.path) { file in
            Section {
              if !model.folded.contains(file.path) {
                lines(file)
              }
            } header: {
              fileHeader(file)
                .id(file.path)
                .onScrollVisibilityChange(threshold: 0.01) { visible in
                  updateVisible(file.path, visible: visible)
                }
                .task { await model.color(file, client: client) }
            } footer: {
              Rectangle().fill(Palette.borderSubtle).frame(height: 1)
            }
          }

          if !model.binaryFiles.isEmpty {
            VStack(alignment: .leading, spacing: Space.xxs) {
              Text("\(model.binaryFiles.count) binary \(model.binaryFiles.count == 1 ? "file" : "files")")
                .font(.system(size: 13, weight: .medium))
                .foregroundStyle(Palette.muted)
              ForEach(model.binaryFiles, id: \.self) { path in
                Text(path).font(.mono(12)).foregroundStyle(Palette.dim)
              }
            }
            .padding(Space.lg)
          }
        }
        .padding(.bottom, Space.pageBottom)
      }
      .scrollIndicators(.never)
      .scrollEdgeFades(pinnedTop: model.files.isEmpty ? 0 : DiffFileHeader<EmptyView>.height)
      .onChange(of: model.jumpTarget) { _, target in
        guard let target else { return }

        switch target {
        case .file(let path):
          withAnimation(.snappy) { proxy.scrollTo(path, anchor: .top) }
        case .hunk(let id):
          withAnimation(.snappy) { proxy.scrollTo(id, anchor: .center) }
        }

        model.jumpTarget = nil
      }
    }
    .overlay { statusOverlay }
  }

  @ViewBuilder private var statusOverlay: some View {
    if let patchFailure = model.patchFailure {
      ContentUnavailableView(
        "Can't show the commit", systemImage: "exclamationmark.triangle", description: Text(patchFailure))
    } else if !model.commit.loading, !model.loadingPatches, model.commit.value != nil,
      model.files.isEmpty, model.binaryFiles.isEmpty
    {
      ContentUnavailableView(
        "No file changes", systemImage: "doc", description: Text("This commit changes no files."))
    } else if model.commit.value == nil {
      ResourceStatus(resource: model.commit, failure: "Can't read the commit", ghosted: true)
    }
  }

  private func updateVisible(_ path: String, visible: Bool) {
    if visible {
      visibleFiles.insert(path)
    } else {
      visibleFiles.remove(path)
    }

    if let top = model.files.first(where: { visibleFiles.contains($0.path) })?.path {
      model.currentFile = top
    }
  }

  private func fileHeader(_ file: PatchFile) -> some View {
    let open = !model.folded.contains(file.path)
    let seen = model.isViewed(file)

    return DiffFileHeader(
      file: file,
      open: open,
      viewed: Binding(get: { seen }, set: { model.mark(file, viewed: $0) })
    ) {
      model.toggleFold(file)
    } actions: {
      Menu("More", systemImage: "ellipsis") {
        Button(seen ? "Mark as Not Viewed" : "Mark as Viewed", systemImage: seen ? "eye.slash" : "eye") {
          model.mark(file, viewed: !seen)
        }
        Divider()
        Button("Copy Path", systemImage: "doc.on.doc") { Clipboard.copy(file.path) }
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
      Button(seen ? "Mark as Not Viewed" : "Mark as Viewed", systemImage: seen ? "eye.slash" : "eye") {
        model.mark(file, viewed: !seen)
      }
      Divider()
      Button("Copy Path", systemImage: "doc.on.doc") { Clipboard.copy(file.path) }
    }
  }

  @ViewBuilder
  private func lines(_ file: PatchFile) -> some View {
    let rows = model.rows(file)
    let colors = model.colors[file.path]
    let words = model.wordDiffs(file)

    switch layout {
    case .unified:
      ForEach(rows, id: \.id) { row in
        Group {
          switch row.part {
          case .hunk(let header):
            DiffHunkHeader(header: header).id(row.id)
          case .line(let line, let index):
            DiffLineCell(
              line: line,
              highlighted: colors?.attributed(line: index, text: line.text, fontSize: DiffLineCell.fontSize),
              changed: words[row.id]
            )
          case .note:
            EmptyView()
          }
        }
        .background(Palette.panel)
      }
    case .split:
      ForEach(model.splitRows(file)) { row in
        Group {
          switch row {
          case .hunk(let id, let header):
            DiffHunkHeader(header: header).id(id)
          case .pair(let old, let new):
            HStack(spacing: 0) {
              DiffLineCell(
                line: old?.line, old: true, new: false,
                highlighted: old.flatMap {
                  colors?.attributed(line: $0.index, text: $0.line.text, fontSize: DiffLineCell.fontSize)
                },
                changed: old.flatMap { words[$0.id] }
              )
              Rectangle().fill(Palette.borderSubtle).frame(width: 1)
              DiffLineCell(
                line: new?.line, old: false, new: true,
                highlighted: new.flatMap {
                  colors?.attributed(line: $0.index, text: $0.line.text, fontSize: DiffLineCell.fontSize)
                },
                changed: new.flatMap { words[$0.id] }
              )
            }
            .fixedSize(horizontal: false, vertical: true)
          case .note:
            EmptyView()
          }
        }
        .background(Palette.panel)
      }
    }
  }
}

private struct MacGitCommitHeader: View {
  let commit: GitCommit
  let onAsk: () -> Void
  @State private var expanded = true

  private var added: Int { commit.files.compactMap(\.added).reduce(0, +) }
  private var removed: Int { commit.files.compactMap(\.removed).reduce(0, +) }

  private var formattedDate: String {
    ISO8601.date(commit.date).map {
      $0.formatted(date: .abbreviated, time: .shortened)
    } ?? commit.date
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.sm) {
        Button {
          DeskMotion.panel { expanded.toggle() }
        } label: {
          HStack(spacing: Space.sm) {
            GitAuthorAvatar(author: commit.author, size: expanded ? 30 : 22)

            Text(commit.subject)
              .font(.system(size: 15, weight: .semibold))
              .foregroundStyle(Palette.text)
              .lineLimit(expanded ? 2 : 1)

            if !expanded {
              Text(commit.short)
                .font(.mono(12))
                .foregroundStyle(Palette.dim)
            }

            Spacer(minLength: Space.sm)

            HStack(spacing: 4) {
              Text("+\(added)").foregroundStyle(Palette.green)
              Text("−\(removed)").foregroundStyle(Palette.red)
            }
            .font(.mono(12.5))
            .monospacedDigit()

            Image(systemName: expanded ? "chevron.up" : "chevron.down")
              .font(.system(size: 11, weight: .semibold))
              .foregroundStyle(Palette.dim)
          }
          .contentShape(.rect)
        }
        .buttonStyle(.plain)

        Button("Ask Visor about this commit", systemImage: "sparkles", action: onAsk)
          .labelStyle(.iconOnly)
          .buttonStyle(HoverRowStyle(radius: 6))
          .foregroundStyle(Palette.muted)
          .hint("Ask Visor about this commit")

        Button("Copy SHA", systemImage: "doc.on.doc") { Clipboard.copy(commit.id) }
          .labelStyle(.iconOnly)
          .buttonStyle(HoverRowStyle(radius: 6))
          .foregroundStyle(Palette.muted)
          .hint("Copy commit SHA")
      }

      if expanded {
        VStack(alignment: .leading, spacing: Space.xs) {
          HStack(spacing: 6) {
            Text(commit.author.name)
              .fontWeight(.semibold)
              .foregroundStyle(Palette.text)
            Text("·").foregroundStyle(Palette.dim)
            Text(formattedDate).foregroundStyle(Palette.muted)
            Text("·").foregroundStyle(Palette.dim)
            Text(commit.author.email).font(.mono(12)).foregroundStyle(Palette.muted)
          }
          .font(.system(size: 13))

          if !commit.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            Text(commit.body.trimmingCharacters(in: .whitespacesAndNewlines))
              .font(.system(size: 13))
              .foregroundStyle(Palette.muted)
              .textSelection(.enabled)
              .padding(.top, 2)
          }

          if !commit.pills.isEmpty || !commit.parents.isEmpty {
            HStack(spacing: Space.xs) {
              ForEach(commit.pills, id: \.self) { pill in
                GitPillView(pill: pill)
              }

              ForEach(commit.parents, id: \.self) { parent in
                Text("Parent \(String(parent.prefix(7)))")
                  .font(.mono(12))
                  .foregroundStyle(Palette.dim)
              }
            }
            .padding(.top, 2)
          }
        }
      }
    }
    .padding(.horizontal, Space.lg)
    .padding(.vertical, Space.md)
    .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
    .background(Palette.panel)
  }
}
