import SwiftUI
import VisorKit

struct PullFilesColumn: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  let model: PullFilesModel
  let detail: GithubPullDetail
  let layout: DiffLayout
  @State private var place = DiffPlace()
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
    PullDiffPane(model: model, layout: layout, place: place)
      .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
      .clipped()
      .focusSection()
      .diffSidebar(
        files: files,
        current: place.file ?? files.first?.path,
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
              ChangedFilesSheet(files: files, current: place.file) { jumpToFile($0) }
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
    place.jumpToFile(path)
    unfold()
  }

  private func stepFile(_ offset: Int) {
    place.stepFile(offset, in: files)
    unfold()
  }

  private func stepChange(_ offset: Int) {
    place.stepChange(offset, in: files)
    unfold()
  }

  private func unfold() {
    if let file = place.file { model.folded.remove(file) }
  }
}
