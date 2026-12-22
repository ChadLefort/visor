import SwiftUI
import VisorKit

struct GitAuthorAvatar: View {
  let author: GitPerson
  var size: CGFloat = 16

  var body: some View {
    PersonPhoto(name: author.name, photo: author.avatar, source: .git, size: size, tone: author.tone)
  }
}
