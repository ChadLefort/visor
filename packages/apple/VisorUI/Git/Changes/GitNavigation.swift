import SwiftUI
import VisorKit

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
    #if os(macOS)
      let content = content.shownOnTop(git.opening == nil)
    #endif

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
        .ignoresOtherPanesKeyboard()
        #if os(macOS)
          .environment(\.gitPageDrawer, drawer)
          .hostsDrawers()
          .pageBack { git.opening = nil }
        #endif
      }
    }
  }
}
