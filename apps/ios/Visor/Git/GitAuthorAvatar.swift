import SwiftUI
import VisorKit

/// A commit author's picture from Visor, which fetches it from GitHub, over their monogram in the
/// colour the server gave them, until it loads or when there's none.
struct GitAuthorAvatar: View {
  let author: GitPerson
  var size: CGFloat = 16

  var body: some View {
    PersonPhoto(name: author.name, photo: author.avatar, source: .git, size: size, tone: author.tone)
  }
}
