import SwiftUI
import VisorKit

struct LinkedMark: View {
  var tint = Palette.dim

  var body: some View {
    Image(systemName: "link").font(.caption.weight(.semibold)).foregroundStyle(tint)
      .accessibilityLabel("Linked to a chat")
  }
}
