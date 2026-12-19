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
    VStack(alignment: .leading, spacing: 14) {
      Text("Pair with a Visor").font(.headline).foregroundStyle(Palette.text)

      Text("Paste the visor://pair link from Add a phone on that Visor's setup page.")
        .font(.subheadline).foregroundStyle(Palette.muted)

      TextField("Pairing link", text: $text, prompt: Text("visor://pair?…"))
        .boardField()
        .font(.mono(13))
        .onSubmit(pair)

      if !text.isEmpty, link == nil {
        Text("That isn't a Visor pairing link.").font(.footnote).foregroundStyle(Palette.red)
      }

      HStack {
        Spacer()
        Button("Cancel", role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
        Button("Pair", action: pair).keyboardShortcut(.defaultAction).disabled(link == nil)
      }
    }
    .padding(20)
    .frame(width: 460)
  }

  private func pair() {
    guard let link else { return }

    found(link)
    dismiss()
  }
}
