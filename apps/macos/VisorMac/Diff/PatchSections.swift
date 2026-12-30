import SwiftUI
import VisorKit

struct PatchSections<Lines: View>: View {
  let patch: PatchReview
  let client: VisorClient?
  var openInEditor: (PatchFile) -> (() -> Void)? = { _ in nil }
  @ViewBuilder let lines: (PatchFile) -> Lines

  var body: some View {
    ForEach(patch.files, id: \.path) { file in
      Section {
        if !patch.folded.contains(file.path) { lines(file) }
      } header: {
        fileHeader(file)
          .id(file.path)
          .onFileVisibilityChange { visible in
            patch.place.header(of: file.path, visible: visible, in: patch.files)
          }
          .task(id: DiffColors.look(of: file)) { await patch.color(file, client: client) }
      } footer: {
        Rectangle().fill(Palette.borderSubtle).frame(height: 1)
      }
    }
  }

  private func fileHeader(_ file: PatchFile) -> some View {
    let open = !patch.folded.contains(file.path)
    let seen = patch.isViewed(file)

    return DiffFileHeader(
      file: file,
      open: open,
      viewed: Binding(get: { seen }, set: { patch.mark(file, viewed: $0) })
    ) {
      patch.toggleFold(file)
    } actions: {
      HStack(spacing: Space.xs) {
        if let openEditor = openInEditor(file) {
          Button("Open in editor", systemImage: "chevron.left.forwardslash.chevron.right", action: openEditor)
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
    Button(seen ? "Mark as not viewed" : "Mark as viewed", systemImage: seen ? "eye.slash" : "eye") {
      patch.mark(file, viewed: !seen)
    }

    if let openEditor = openInEditor(file) {
      Button("Open in editor", systemImage: "arrow.up.forward.app", action: openEditor)
    }

    Divider()
    Button("Copy path", systemImage: "doc.on.doc") { Clipboard.copy(file.path) }
  }
}

struct FindFilesButton<File: ChangedFile>: View {
  let files: [File]
  let current: String?
  let pick: (String) -> Void
  @Environment(Keyboard.self) private var keyboard
  @State private var picking = false

  var body: some View {
    if !files.isEmpty {
      Button("Find files") { picking = true }
        .shortcut("app.find-files", in: keyboard.preferences.keys)
        .opacity(0)
        .frame(width: 0, height: 0)
        .accessibilityHidden(true)
        .anchoredPopover(isPresented: $picking, arrowEdge: .bottom) {
          ChangedFilesSheet(files: files, current: current, pick: pick)
        }
    }
  }
}

extension View {
  func browses(_ patch: PatchReview, folder: String?, commentCounts: [String: Int] = [:]) -> some View {
    diffSidebar(
      files: patch.files,
      folder: folder,
      current: patch.place.file ?? patch.files.first?.path,
      isViewed: { patch.isViewed($0) },
      setViewed: { patch.mark($0, viewed: $1) },
      commentCounts: commentCounts,
      onSelect: { patch.jumpToFile($0) }
    )
    .paneValue(
      \.diffKeys,
      DiffKeys(
        hasFiles: !patch.files.isEmpty,
        stepFile: { patch.stepFile($0) },
        stepChange: { patch.stepChange($0) })
    )
  }
}
