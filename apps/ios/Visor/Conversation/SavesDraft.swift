import SwiftUI
import VisorKit

extension View {
  func savesDraft(
    _ key: String, text: Binding<String>, images: Binding<[ImageAttachment]>, quote: String?
  ) -> some View { modifier(SavedDraft(key: key, text: text, images: images, quote: quote)) }
}

private struct SavedDraft: ViewModifier {
  let key: String
  @Binding var text: String
  @Binding var images: [ImageAttachment]
  let quote: String?
  @Environment(\.paneCue) private var paneCue

  func body(content: Content) -> some View {
    content
      .onChange(of: text) { _, next in
        DraftStore.shared.set(next, for: key)
      }
      .onChange(of: images) { _, next in
        DraftStore.shared.images[key] = next.isEmpty ? nil : next
      }
      .onChange(of: quote) { _, next in
        DraftStore.shared.quotes[key] = next
      }
      .onAppear(perform: takeSaved)
      .onChange(of: paneCue?.focused) { takeSaved() }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI keeps a page's state while another page covers it
  /// The chat may have been written to or sent in another pane since this page last had the keys.
  private func takeSaved() {
    let saved = DraftStore.shared.draft(for: key)
    let savedImages = DraftStore.shared.images[key] ?? []

    if text != saved { text = saved }
    if images != savedImages { images = savedImages }
  }
}
