import SwiftUI
import VisorKit

struct MacGitFileView: View {
  @Environment(\.gitPageDrawer) private var drawer
  @AppStorage("review.layout") private var layout = DiffLayout.unified
  let git: GitModel
  let page: EditorBridge
  let client: VisorClient
  let url: URL?
  let path: String
  @Binding var side: String

  private var unstaged: GitFileChange? { git.status.value?.unstaged.first { $0.path == path } }
  private var staged: GitFileChange? { git.status.value?.staged.first { $0.path == path } }
  private var isStaged: Bool { side == "staged" }
  private var conflicted: Bool { unstaged?.change == "conflicted" }
  private var twoSided: Bool { !conflicted && (unstaged?.change != "untracked" || staged != nil) }

  private var flipTitle: String { conflicted ? "Mark resolved" : isStaged ? "Unstage file" : "Stage file" }

  var body: some View {
    VStack(spacing: 0) {
      ViewThatFits(in: .horizontal) {
        bar(choosesLayout: true, spelledOut: true)
        bar(choosesLayout: false, spelledOut: true)
        bar(choosesLayout: false, spelledOut: false)
      }
      .frame(minWidth: 0, maxWidth: .infinity)

      HostedGitPage(page: page, client: client, url: url, failure: "Can't show the diff")
    }
    .screenBackground()
    .gitPageDrawer(drawer)
    .onChange(of: page.ready) { showLayout() }
    .onChange(of: layout) { showLayout() }
  }

  private func bar(choosesLayout: Bool, spelledOut: Bool) -> some View {
    GitPageBar(git: git) {
      if twoSided {
        DeskSegments(label: "Side", selection: $side, choices: [("unstaged", "Unstaged"), ("staged", "Staged")])
      }

      if choosesLayout {
        DeskSegments(
          label: "Diff layout", selection: $layout, choices: [DiffLayout.unified, .split].map { ($0, $0.label) })
      }
    } actions: {
      if spelledOut {
        fileActions.buttonStyle(BoardButtonStyle())
      } else {
        Menu("File actions", systemImage: "ellipsis") { fileActions }
          .menuStyle(.button)
          .menuIndicator(.hidden)
          .buttonStyle(PageIconButtonStyle())
          .fixedSize()
          .hint("File actions")
      }
    }
  }

  @ViewBuilder private var fileActions: some View {
    Group {
      if !isStaged, !conflicted {
        Button("Discard", role: .destructive) { Task { await git.ask(.discard([path]), client) } }
          .accessibilityIdentifier("git-discard-file")
      }

      Button(flipTitle) { Task { await flip() } }
    }
    .disabled(git.working || (isStaged ? staged : unstaged) == nil)
  }

  private func showLayout() {
    if page.ready { page.showLayout(layout.rawValue) }
  }

  private func flip() async {
    let left = side

    await git.flip([path], staged: isStaged, client)
    await page.refresh()

    if (left == "staged" ? staged : unstaged) == nil, (left == "staged" ? unstaged : staged) != nil {
      side = left == "staged" ? "unstaged" : "staged"
    }
  }
}
