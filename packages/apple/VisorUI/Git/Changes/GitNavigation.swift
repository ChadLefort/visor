import SwiftUI
import VisorKit

enum GitMode: CaseIterable, Hashable {
  case files, changes, history
}

struct GitModePicker: View {
  @Binding var mode: GitMode
  let git: GitModel

  var body: some View {
    Picker("Show", selection: $mode) {
      ForEach(GitMode.allCases, id: \.self) { mode in
        Text(title(mode)).tag(mode)
      }
    }
    .segmentedTabs(mode)
    .accessibilityIdentifier("git-mode")
  }

  private func title(_ mode: GitMode) -> String {
    switch mode {
    case .files: "Files"
    case .history: "History"
    case .changes:
      git.status.value.map { "Changes \($0.staged.count + $0.unstaged.count)" } ?? "Changes"
    }
  }
}

extension View {
  func gitDestinations(_ git: GitModel, client: VisorClient?) -> some View {
    modifier(GitDestinations(git: git, client: client))
  }
}

private struct GitDestinations: ViewModifier {
  let git: GitModel
  let client: VisorClient?
  #if os(macOS)
    // oxlint-disable-next-line visor/comments -- a pushed page takes the navigation stack's environment, not its opener's
    /// A pushed page takes the navigation stack's environment, so the opener's drawer is handed over here.
    @Environment(\.gitPageDrawer) private var drawer
  #endif

  func body(content: Content) -> some View {
    content.navigationDestination(item: Binding(get: { git.opening }, set: { git.opening = $0 })) { opening in
      if let client {
        Group {
          switch opening {
          case .file(let path, let staged):
            GitFileScreen(git: git, client: client, path: path, staged: staged).id(opening)
          case .commit(let row): GitCommitScreen(git: git, client: client, commit: row.ref)
          }
        }
        .gitPrompts(git, client: client)
        .pushedPage()
        #if os(macOS)
          .environment(\.gitPageDrawer, drawer)
          .hostsDrawers()
          .pageBack { git.opening = nil }
        #endif
      }
    }
  }
}
