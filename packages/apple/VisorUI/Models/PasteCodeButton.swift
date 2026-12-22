import SwiftUI

struct PasteCodeButton: View {
  @Binding var value: String

  var body: some View {
    #if canImport(UIKit)
      Button("Paste", systemImage: "doc.on.clipboard") { value = Clipboard.text ?? value }
        .buttonStyle(.borderless)
    #endif
  }
}
