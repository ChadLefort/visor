import PDFKit
import QuickLook
import SwiftUI
import UIKit

struct PDFFileView: UIViewRepresentable {
  let url: URL

  func makeUIView(context: Context) -> PDFView {
    let view = PDFView()

    view.autoScales = true
    view.backgroundColor = UIColor(Palette.bg)
    view.document = PDFDocument(url: url)

    return view
  }

  func updateUIView(_ view: PDFView, context: Context) {}
}

struct QuickLookFile: UIViewControllerRepresentable {
  let url: URL

  func makeUIViewController(context: Context) -> QLPreviewController {
    let controller = QLPreviewController()

    controller.dataSource = context.coordinator

    return controller
  }

  func updateUIViewController(_ controller: QLPreviewController, context: Context) {}

  func makeCoordinator() -> Coordinator { Coordinator(url: url) }

  final class Coordinator: NSObject, QLPreviewControllerDataSource {
    let url: URL

    init(url: URL) { self.url = url }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> any QLPreviewItem {
      url as NSURL
    }
  }
}
