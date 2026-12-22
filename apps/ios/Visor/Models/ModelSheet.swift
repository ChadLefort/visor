import SwiftUI
import VisorKit

struct ModelSheet<Content: View>: View {
  @Environment(\.dismiss) private var dismiss
  let title: String
  let content: Content

  init(title: String = "Model", @ViewBuilder content: () -> Content) {
    self.title = title
    self.content = content()
  }

  var body: some View {
    NavigationStack {
      ListPage { content }
        .navigationTitle(title)
        .toggleStyle(.switch)
        .inlineBarTitle()
        .barItems { ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } } }
    }
    .drawer()
  }
}
