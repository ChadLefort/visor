import SwiftUI
import VisorKit

struct ConversationDiffScreen: View {
  let git: GitModel
  let diff: EditorBridge
  @Environment(ConversationModel.self) private var model
  @Environment(Keyboard.self) private var keyboard
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var sending = false
  @State private var pickingFile = false

  private var files: [DiffChangesReport.File] { diff.changes?.files ?? [] }

  private var commentCounts: [String: Int] {
    Dictionary(grouping: diff.threads.filter { !$0.isResolved }, by: \.path).mapValues(\.count)
  }

  var body: some View {
    ConversationChanges(git: git, diff: diff, sending: $sending)
      .commentSheets(diff)
      .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
      .clipped()
      .focusSection()
      .diffSidebar(
        files: files,
        folder: model.folder,
        current: diff.changes?.active ?? files.first?.path,
        commentCounts: commentCounts,
        onSelect: { diff.showFile($0) }
      )
      .overlay(alignment: .topLeading) {
        if diff.ready, !files.isEmpty {
          Button("Find files") { pickingFile = true }
            .shortcut("app.find-files", in: keyboard.preferences.keys)
            .opacity(0)
            .frame(width: 0, height: 0)
            .accessibilityHidden(true)
            .anchoredPopover(isPresented: $pickingFile, arrowEdge: .bottom) {
              ChangedFilesSheet(files: files, current: diff.changes?.active, pick: diff.showFile)
            }
        }
      }
      .paneValue(
        \.diffKeys,
        DiffKeys(
          hasFiles: !files.isEmpty,
          stepFile: { stepFile($0) })
      )
  }

  private func stepFile(_ offset: Int) {
    guard !files.isEmpty else { return }

    let current =
      diff.changes?.active.flatMap { path in files.firstIndex { $0.path == path } }
      ?? (offset > 0 ? -1 : files.count)
    let next = min(max(current + offset, 0), files.count - 1)

    diff.showFile(files[next].path)
  }

  static func diff(directory: String, scope: String?) -> EditorBridge {
    let diff = EditorBridge(directory: directory, menu: [])

    if let scope { diff.compareOnceLoaded(scope) }

    return diff
  }
}

struct ConversationDiffItems: PageTools {
  let git: GitModel
  let diff: EditorBridge
  let client: VisorClient?
  @Binding var comparing: Bool
  @Binding var drawerOpen: Bool

  func bar(_ edge: PageToolEdge) -> some View { group.bar(edge) }

  var items: some ToolbarContent { group.items }

  private var group: some PageTools {
    PageToolGroup {
      if diff.ready {
        Button("Comments", systemImage: "text.bubble") { diff.listing = true }
          .badge(diff.threads.open)
          .hint("Comments")

        Menu("Compare", systemImage: "arrow.left.arrow.right") {
          if let changes = diff.changes {
            CompareMenuItems(changes: changes, compare: diff.compare, canPickCommit: git.status.value?.head != nil) {
              comparing = true
            }
          }
        }
        .menuIndicator(.hidden)
        .hint("Compare with")
        .anchoredPopover(isPresented: $comparing, arrowEdge: .bottom) {
          CommitPickerSheet(target: git.target, branch: git.status.value?.branch, client: client) {
            diff.compare(DiffChangesReport.commitScope($0.id))
          }
        }

        Toggle("Details", systemImage: "sidebar.right", isOn: $drawerOpen)
          .hint(drawerOpen ? "Hide details" : "Show details", action: "app.details")
      }
    }
  }
}
