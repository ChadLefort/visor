import SwiftUI
import VisorKit

/// What a Git screen shows: a Code folder's files, or a checkout's changes or history.
enum GitMode: CaseIterable, Hashable {
  case files, changes, history
}

/// The switch between a screen's Files, Changes and History, Changes with how many files changed.
struct GitModePicker: View {
  @Binding var mode: GitMode
  let modes: [GitMode]
  let git: GitModel

  var body: some View {
    Picker("Show", selection: $mode) {
      ForEach(modes, id: \.self) { mode in
        Text(title(mode)).tag(mode)
      }
    }
    .pickerStyle(.segmented)
    .padding(.horizontal, 16)
    .padding(.bottom, 6)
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
  /// Opens the file or commit a Git list picked, full screen.
  func gitDestinations(_ git: GitModel, client: VisorClient?) -> some View {
    navigationDestination(item: Binding(get: { git.opening }, set: { git.opening = $0 })) { opening in
      if let client {
        switch opening {
        case .file(let path, let staged):
          GitFileScreen(git: git, client: client, path: path, staged: staged).gitPrompts(git, client: client)
        case .commit(let row): GitCommitScreen(target: git.target, client: client, row: row)
        }
      }
    }
  }
}
