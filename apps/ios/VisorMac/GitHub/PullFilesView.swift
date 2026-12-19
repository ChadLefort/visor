import SwiftUI

struct PullFilesView: View {
  let repository: String
  let number: Int

  var body: some View {
    PullView(repository: repository, number: number, tab: .files)
  }
}
