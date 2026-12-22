import SwiftUI
import VisorKit

extension View {
  func savesDraft(_ key: String, text: String, images: [ImageAttachment], quote: String?) -> some View {
    onChange(of: text) { _, next in
      DraftStore.shared.set(next, for: key)
    }
    .onChange(of: images) { _, next in
      DraftStore.shared.setImages(next, for: key)
    }
    .onChange(of: quote) { _, next in
      DraftStore.shared.setQuote(next, for: key)
    }
  }
}
