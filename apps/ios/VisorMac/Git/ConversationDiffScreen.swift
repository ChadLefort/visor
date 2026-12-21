import SwiftUI
import VisorKit

struct ConversationDiffScreen: View {
  let git: GitModel
  let diff: EditorBridge
  @State private var sending = false

  var body: some View {
    ConversationChanges(git: git, diff: diff, sending: $sending)
      .commentSheets(diff)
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
  @Binding var picking: Bool
  @Binding var comparing: Bool

  func bar(_ edge: PageToolEdge) -> some View { group.bar(edge) }

  var items: some ToolbarContent { group.items }

  private var group: some PageTools {
    PageToolGroup {
      if diff.ready, diff.changes?.files.isEmpty == false {
        Button("Files", systemImage: "list.bullet.indent") { picking = true }
          .shortcut("app.find-files", in: Keyboard.shared.preferences.keys)
          .help("Find files")
          .popover(isPresented: $picking, arrowEdge: .bottom) {
            if let changes = diff.changes {
              ChangedFilesSheet(files: changes.files, current: changes.active, pick: diff.showFile)
            }
          }
      }

      if diff.ready {
        Button("Comments", systemImage: "text.bubble") { diff.listing = true }
          .badge(diff.threads.open)
          .help("Comments")

        Menu("Compare", systemImage: "arrow.left.arrow.right") {
          if let changes = diff.changes {
            CompareMenuItems(changes: changes, compare: diff.compare, canPickCommit: git.status.value?.head != nil) {
              comparing = true
            }
          }
        }
        .menuIndicator(.hidden)
        .help("Compare with")
        .popover(isPresented: $comparing, arrowEdge: .bottom) {
          CommitPickerSheet(target: git.target, branch: git.status.value?.branch, client: client) {
            diff.compare(DiffChangesReport.commitScope($0.id))
          }
        }
        #if DEBUG
          .showsForCapture("commits") { comparing = true }
        #endif
      }
    }
  }
}
