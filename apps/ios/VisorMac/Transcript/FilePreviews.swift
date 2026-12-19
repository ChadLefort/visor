import PDFKit
import QuickLookUI
import SwiftUI

struct PDFFileView: NSViewRepresentable {
  let url: URL

  func makeNSView(context: Context) -> PDFView {
    let view = PDFView()

    view.autoScales = true
    view.backgroundColor = NSColor(Palette.bg)
    view.document = PDFDocument(url: url)

    return view
  }

  func updateNSView(_ view: PDFView, context: Context) {}
}

struct QuickLookFile: NSViewRepresentable {
  let url: URL

  func makeNSView(context: Context) -> QLPreviewView {
    let view: QLPreviewView = QLPreviewView(frame: .zero, style: .normal)

    view.previewItem = url as NSURL

    return view
  }

  func updateNSView(_ view: QLPreviewView, context: Context) {}

  static func dismantleNSView(_ view: QLPreviewView, coordinator: ()) { view.close() }
}
