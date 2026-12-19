import SwiftUI
import VisorKit

struct NewChatProjectChip: View {
  @Binding var directory: Project?
  let projects: [Project]
  let link: () -> Void

  var body: some View {
    if let chosen = directory {
      Button {
        directory = nil
      } label: {
        ChipLabel(chosen.name, systemImage: "xmark", active: true)
      }
      .accessibilityLabel("Remove directory \(chosen.name)")
    }
  }
}
