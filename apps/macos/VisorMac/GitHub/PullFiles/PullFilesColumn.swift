import SwiftUI
import VisorKit

struct PullFilesColumn: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  let model: PullFilesModel
  let detail: GithubPullDetail
  let layout: DiffLayout
  @State private var activeFile: String?
  @State private var currentHunk: String?
  @State private var jump: PullDiffJump?
  @State private var pickingFile = false

  private var files: [PatchFile] { model.files ?? [] }

  private var commentCounts: [String: Int] {
    var counts: [String: Int] = [:]

    for thread in detail.threads where !thread.resolved && !thread.outdated {
      counts[thread.path, default: 0] += 1
    }

    for comment in app.reviewDrafts.comments(model.draftKey) {
      counts[comment.path, default: 0] += 1
    }

    return counts
  }

  var body: some View {
    PullDiffPane(model: model, layout: layout, jump: $jump, activeFile: $activeFile)
      .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
      .clipped()
      .focusSection()
      .diffSidebar(
        files: files,
        current: activeFile ?? files.first?.path,
        isViewed: { model.viewed.contains($0.path) },
        setViewed: { model.mark($0.path, viewed: $1, app) },
        commentCounts: commentCounts,
        onSelect: { jumpToFile($0) }
      )
      .overlay(alignment: .topLeading) {
        if !files.isEmpty {
          Button("Find files") { pickingFile = true }
            .shortcut("app.find-files", in: keyboard.preferences.keys)
            .opacity(0)
            .frame(width: 0, height: 0)
            .accessibilityHidden(true)
            .anchoredPopover(isPresented: $pickingFile, arrowEdge: .bottom) {
              ChangedFilesSheet(files: files, current: activeFile) { jumpToFile($0) }
            }
        }
      }
      .paneValue(
        \.diffKeys,
        DiffKeys(
          hasFiles: !files.isEmpty,
          stepFile: { stepFile($0) },
          stepChange: { stepChange($0) })
      )
  }

  private func jumpToFile(_ path: String) {
    model.folded.remove(path)
    activeFile = path
    currentHunk = nil
    jump = .file(path)
  }

  private func stepFile(_ offset: Int) {
    guard !files.isEmpty else { return }

    let current =
      activeFile.flatMap { path in files.firstIndex { $0.path == path } }
      ?? (offset > 0 ? -1 : files.count)
    let next = min(max(current + offset, 0), files.count - 1)

    jumpToFile(files[next].path)
  }

  private func stepChange(_ offset: Int) {
    let hunks = files.flatMap { file in
      file.hunks.indices.map { (file: file.path, id: "\(file.path):\($0)") }
    }

    guard !hunks.isEmpty else { return }

    let index: Int

    if let currentHunk, let found = hunks.firstIndex(where: { $0.id == currentHunk }) {
      index = found
    } else if let activeFile, let found = hunks.firstIndex(where: { $0.file == activeFile }) {
      index = offset > 0 ? found - 1 : found
    } else {
      index = offset > 0 ? -1 : hunks.count
    }

    let next = min(max(index + offset, 0), hunks.count - 1)
    let target = hunks[next]

    model.folded.remove(target.file)
    activeFile = target.file
    currentHunk = target.id
    jump = .hunk(target.id)
  }
}
