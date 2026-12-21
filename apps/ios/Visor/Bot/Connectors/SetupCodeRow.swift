import SwiftUI

struct SetupCodeRow: View {
  let code: String
  @State private var copied = false

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(code).font(.mono(12)).foregroundStyle(Palette.text).lineLimit(4).truncationMode(.middle).textSelection(
        .enabled)

      Button(copied ? "Copied" : "Copy setup code", systemImage: copied ? "checkmark" : "doc.on.doc") {
        Clipboard.copy(code)
        copied = true
      }
      .buttonStyle(.glass)
    }
    .padding(.vertical, 4)
  }
}
