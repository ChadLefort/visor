import SwiftUI
import VisorKit

struct CopyableCommand: View {
  let command: String
  var label = "Copy command"

  var body: some View {
    HStack(spacing: 8) {
      Text(command).font(.mono(12.5)).foregroundStyle(Palette.text).textSelection(.enabled)
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(Palette.text.opacity(0.07), in: .rect(cornerRadius: 8))

      copy.hint(label)
    }
  }

  private var copy: some View {
    let button = Button(label, systemImage: "doc.on.doc") { Clipboard.copy(command) }

    #if os(macOS)
      return button.labelStyle(QuietIconLabel()).buttonStyle(QuietButtonStyle())
    #else
      return button.labelStyle(.iconOnly).buttonStyle(.borderless).frame(minWidth: 44, minHeight: 44)
    #endif
  }
}
