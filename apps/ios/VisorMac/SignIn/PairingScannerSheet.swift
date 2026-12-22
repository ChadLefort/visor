import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- a Mac has no camera scanner for the pairing code
/// A Mac can't scan the code, so it takes the pairing link itself.
struct PairingScannerSheet: View {
  static let title = "Paste a link from Add a phone"
  static let symbol = "link"
  static let hint = "paste its pairing link"

  @Environment(\.dismiss) private var dismiss
  let found: (PairingLink) -> Void
  @State private var text = ""

  private var link: PairingLink? {
    URL(string: text.trimmingCharacters(in: .whitespacesAndNewlines)).flatMap(PairingLink.init)
  }

  var body: some View {
    DeskSheet("Pair with a Visor") {
      VStack(alignment: .leading, spacing: Space.xs) {
        SheetField(label: "Pairing link") {
          TextField("Pairing link", text: $text, prompt: Text("visor://pair?…"))
            .boardField(mono: true)
            .onSubmit(pair)
        }

        SheetNote(
          "Copy it from Add a phone on that Visor's setup page.",
          problem: text.isEmpty || link != nil ? nil : "That isn't a Visor pairing link.")
      }
    } actions: {
      Button("Cancel", role: .cancel) { dismiss() }
      Button("Pair", action: pair)
        .keyboardShortcut(.defaultAction)
        .buttonStyle(BoardButtonStyle(prominent: true))
        .disabled(link == nil)
    }
  }

  private func pair() {
    guard let link else { return }

    found(link)
    dismiss()
  }
}
