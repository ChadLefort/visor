import SwiftUI
import Vision
import VisionKit
import VisorKit

/// The camera, reading an "Add a phone" code from Visor's Settings.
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

    func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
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

/// The scanner in a sheet, with what to point it at.
struct PairingScannerSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    NavigationStack {
      Group {
        if DataScannerViewController.isSupported && DataScannerViewController.isAvailable {
          PairingScanner { link in
            app.pair(link)
            dismiss()
          }
          .ignoresSafeArea()
        } else {
          ContentUnavailableView(
            "No camera", systemImage: "camera", description: Text("Open the Add a phone link on this iPhone instead."))
        }
      }
      .navigationTitle("Scan the code from Visor")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
    }
  }
}
