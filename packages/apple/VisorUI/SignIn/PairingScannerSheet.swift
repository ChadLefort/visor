import SwiftUI
import VisorKit

#if os(macOS)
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
#else
  import Vision
  import VisionKit

  struct PairingScanner: UIViewControllerRepresentable {
    let found: (PairingLink) -> Void

    func makeUIViewController(context: Context) -> DataScannerViewController {
      let scanner = DataScannerViewController(
        recognizedDataTypes: [.barcode(symbologies: [.qr])], qualityLevel: .balanced, isHighlightingEnabled: true)

      scanner.delegate = context.coordinator
      try? scanner.startScanning()

      return scanner
    }

    func updateUIViewController(_ controller: DataScannerViewController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(found: found) }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
      let found: (PairingLink) -> Void
      private var done = false

      init(found: @escaping (PairingLink) -> Void) {
        self.found = found
      }

      func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem])
      {
        for item in items {
          guard
            !done, case .barcode(let code) = item, let text = code.payloadStringValue, let url = URL(string: text),
            let link = PairingLink(url)
          else { continue }

          done = true
          scanner.stopScanning()
          found(link)
        }
      }
    }
  }

  struct PairingScannerSheet: View {
    static let title = "Scan the code from Add a phone"
    static let symbol = "qrcode.viewfinder"
    static let hint = "scan its code"

    @Environment(\.dismiss) private var dismiss
    let found: (PairingLink) -> Void

    var body: some View {
      NavigationStack {
        Group {
          if DataScannerViewController.isSupported && DataScannerViewController.isAvailable {
            PairingScanner { link in
              found(link)
              dismiss()
            }
            .ignoresSafeArea()
          } else {
            ContentUnavailableView(
              "No camera", systemImage: "camera", description: Text("Open the Add a phone link on this iPhone instead.")
            )
          }
        }
        .navigationTitle("Scan the code from Visor")
        .navigationBarTitleDisplayMode(.inline)
        .barItems { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
      }
    }
  }
#endif
