import SwiftUI
import VisorKit

struct GitMenu: View {
  @Bindable var git: GitModel
  let client: VisorClient?

  var body: some View {
    Menu("Git options", systemImage: "ellipsis") {
      NewPaneButton()
      GitMenuItems(git: git, client: client, naming: $git.namingBranch, deleting: $git.deletingBranch)
    }
  }
}
