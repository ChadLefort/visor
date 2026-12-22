import SwiftUI

struct SetupCodeRow: View {
  let code: String
  var name = "setup code"
  @State private var copied = false

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(code).font(.mono(12)).foregroundStyle(Palette.text).lineLimit(4).truncationMode(.middle).textSelection(
        .enabled)

      Button(copied ? "Copied" : "Copy \(name)", systemImage: copied ? "checkmark" : "doc.on.doc") {
        Clipboard.copy(code)
        copied = true
      }
      .glassButton()
    }
    .padding(.vertical, 4)
  }
}
