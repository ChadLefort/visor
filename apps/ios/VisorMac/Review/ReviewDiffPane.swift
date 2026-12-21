import SwiftUI
import VisorKit

struct ReviewDiffPane: View {
  @Environment(ConversationModel.self) private var model
  @Environment(Keyboard.self) private var keyboard
  let review: ReviewDiff
  let layout: DiffLayout
  @State private var visibleFiles: Set<String> = []
  @State private var editorFailure: String?
  @State private var pickingFile = false

  var body: some View {
    diffScroller
      .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
      .clipped()
      .focusSection()
      .diffSidebar(
        files: review.files,
        current: review.currentFile ?? review.files.first?.path,
        isViewed: { review.isViewed($0) },
        setViewed: { review.mark($0, viewed: $1) },
        onSelect: { review.jumpToFile($0) }
      )
      .overlay(alignment: .topLeading) {
        if !review.files.isEmpty {
          Button("Find files") { pickingFile = true }
            .shortcut("app.find-files", in: keyboard.preferences.keys)
            .opacity(0)
            .frame(width: 0, height: 0)
            .accessibilityHidden(true)
            .anchoredPopover(isPresented: $pickingFile, arrowEdge: .bottom) {
              ChangedFilesSheet(files: review.files, current: review.currentFile) { review.jumpToFile($0) }
            }
        }
      }
      .overlay { status }
      .paneValue(
        \.diffKeys,
        DiffKeys(
          hasFiles: !review.files.isEmpty,
          stepFile: { review.stepFile($0) },
          stepChange: { review.stepChange($0) })
      )
      .alert(
        "Couldn't open the editor",
        isPresented: Binding(get: { editorFailure != nil }, set: { _ in editorFailure = nil })
      ) {
        Button("OK", role: .cancel) {}
      } message: {
        Text(editorFailure ?? "")
      }
      .task(id: model.ticket?.updatedAt) { await review.load(model.client) }
  }

  private var diffScroller: some View {
    ScrollViewReader { proxy in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0, pinnedViews: .sectionHeaders) {
          if review.diff.loading {
            DiffGhost(label: "Loading the changes").padding(Space.lg)
          }

          ForEach(review.files, id: \.path) { file in
            Section {
              if !review.folded.contains(file.path) {
                lines(file)
              }
            } header: {
              fileHeader(file)
                .id(file.path)
                .onScrollVisibilityChange(threshold: 0.01) { visible in
                  updateVisible(file.path, visible: visible)
                }
                .task { await review.color(file, client: model.client) }
            } footer: {
              Rectangle().fill(Palette.borderSubtle).frame(height: 1)
            }
          }

          if let untracked = review.diff.value?.untracked, !untracked.isEmpty {
            UntrackedFiles(paths: untracked)
              .padding(Space.lg)
          }

          if let ticket = model.ticket {
            ReviewSections(ticket: ticket)
              .padding(.horizontal, Space.lg)
              .padding(.top, Space.md)
          }
        }
        .padding(.bottom, Space.pageBottom)
      }
      .scrollIndicators(.never)
      .scrollEdgeFades(pinnedTop: review.files.isEmpty ? 0 : DiffFileHeader<EmptyView>.height)
      .onChange(of: review.jumpTarget) { _, target in
        guard let target else { return }

        switch target {
        case .file(let path):
          withAnimation(.snappy) { proxy.scrollTo(path, anchor: .top) }
        case .hunk(let id):
          withAnimation(.snappy) { proxy.scrollTo(id, anchor: .center) }
        }

        review.jumpTarget = nil
      }
    }
  }

  private func updateVisible(_ path: String, visible: Bool) {
    if visible {
      visibleFiles.insert(path)
    } else {
      visibleFiles.remove(path)
    }

    if let top = review.files.first(where: { visibleFiles.contains($0.path) })?.path {
      review.currentFile = top
    }
  }

  private func fileHeader(_ file: PatchFile) -> some View {
    let open = !review.folded.contains(file.path)
    let seen = review.isViewed(file)

    return DiffFileHeader(
      file: file,
      open: open,
      viewed: Binding(get: { seen }, set: { review.mark(file, viewed: $0) })
    ) {
      review.toggleFold(file)
    } actions: {
      HStack(spacing: Space.xs) {
        if let openEditor = openInEditor(file) {
          Button("Open in Editor", systemImage: "chevron.left.forwardslash.chevron.right", action: openEditor)
            .labelStyle(.iconOnly)
            .buttonStyle(HoverRowStyle(radius: 6))
            .foregroundStyle(Palette.muted)
            .hint("Open in editor")
        }

        Menu("More", systemImage: "ellipsis") { fileActions(file, seen: seen) }
          .menuIndicator(.hidden)
          .fixedSize()
          .hint("More")
      }
    }
    .background(Palette.panel)
    .overlay(alignment: .bottom) {
      if open { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
    }
    .itemActions { fileActions(file, seen: seen) }
  }

  @ViewBuilder
  private func fileActions(_ file: PatchFile, seen: Bool) -> some View {
    Button(seen ? "Mark as Not Viewed" : "Mark as Viewed", systemImage: seen ? "eye.slash" : "eye") {
      review.mark(file, viewed: !seen)
    }

    if let openEditor = openInEditor(file) {
      Button("Open in Editor", systemImage: "arrow.up.forward.app", action: openEditor)
    }

    Divider()
    Button("Copy Path", systemImage: "doc.on.doc") { Clipboard.copy(file.path) }
  }

  private func openInEditor(_ file: PatchFile) -> (() -> Void)? {
    guard model.instance == nil, let client = model.client,
      let folder = model.ticket?.workspace ?? model.ticket?.checkout
    else { return nil }

    let path = file.path

    return {
      Task {
        do { try await ExternalEditor.open(client: client, folder: folder, path: path) } catch {
          editorFailure = ExternalEditor.message(error)
        }
      }
    }
  }

  @ViewBuilder
  private func lines(_ file: PatchFile) -> some View {
    let rows = review.rows(file)
    let colors = review.colors[file.path]
    let words = review.wordDiffs(file)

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
      ForEach(review.splitRows(file)) { row in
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

  @ViewBuilder private var status: some View {
    if let diff = review.diff.value {
      if !diff.available {
        ContentUnavailableView(
          "Can't compare", systemImage: "arrow.left.arrow.right", description: Text(diff.reason ?? ""))
      } else if review.files.isEmpty {
        ContentUnavailableView(
          diff.patch?.isEmpty == false ? "No text preview" : "No tracked changes", systemImage: "doc",
          description: Text(emptyDescription(diff)))
      }
    } else {
      ResourceStatus(resource: review.diff, failure: "Can't read the changes", ghosted: true)
    }
  }

  private func emptyDescription(_ diff: WorkspaceDiff) -> String {
    if review.scope == "working" {
      return "This working tree matches its last commit."
    }

    return "Nothing on \(diff.branch ?? "this branch") differs from \(diff.baseBranch ?? "its base") yet."
  }
}

private struct UntrackedFiles: View {
  let paths: [String]

  var body: some View {
    DisclosureGroup {
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text("Untracked contents aren't read. Stage a file in Git to include its diff.")
          .foregroundStyle(Palette.dim)
          .padding(.bottom, Space.xxs)

        ForEach(paths, id: \.self) { Text($0).font(.mono(12)).foregroundStyle(Palette.muted) }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.top, Space.xs)
    } label: {
      Text("\(paths.count) untracked \(paths.count == 1 ? "file" : "files") not included").foregroundStyle(
        Palette.muted)
    }
    .font(.system(size: 13))
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.sm)
    .deskPanel()
  }
}
