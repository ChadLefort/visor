import AppKit
import SwiftUI

struct PictureViewer: View {
  @Environment(\.dismiss) private var dismiss
  let pictures: [Picture]
  @State var selection: Int
  @State private var loaded: [Int: NSImage] = [:]

  var body: some View {
    VStack(spacing: 0) {
      HStack(spacing: 14) {
        Button("Close", systemImage: "xmark") { dismiss() }
          .keyboardShortcut(.cancelAction)

        Spacer(minLength: 0)

        if pictures.count > 1 {
          Button("Previous picture", systemImage: "chevron.left") { selection -= 1 }
            .keyboardShortcut(.leftArrow, modifiers: [])
            .disabled(selection == 0)

          Text("\(selection + 1) of \(pictures.count)").font(.system(size: 13)).foregroundStyle(Palette.muted)

          Button("Next picture", systemImage: "chevron.right") { selection += 1 }
            .keyboardShortcut(.rightArrow, modifiers: [])
            .disabled(selection == pictures.count - 1)
        }

        Spacer(minLength: 0)

        if let image = loaded[selection] {
          Button("Copy", systemImage: "doc.on.doc") {
            NSPasteboard.general.clearContents()
            NSPasteboard.general.writeObjects([image])
          }
          .keyboardShortcut("c", modifiers: .command)

          ShareLink(item: Image(nsImage: image), preview: SharePreview("Picture", image: Image(nsImage: image)))
        }
      }
      .labelStyle(.iconOnly)
      .buttonStyle(.borderless)
      .foregroundStyle(Palette.text)
      .padding(.horizontal, 16)
      .frame(height: 44)

      ZoomablePicture(picture: pictures[selection]) { [selection] in loaded[selection] = $0 }
        .id(selection)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    .background(Palette.bg)
  }
}

struct ZoomingImage: NSViewRepresentable {
  let image: NSImage

  func makeNSView(context: Context) -> NSScrollView {
    let scroll = FittingScrollView()
    let view = NSImageView(image: image)

    view.imageScaling = .scaleProportionallyUpOrDown
    scroll.documentView = view
    scroll.drawsBackground = false
    scroll.hasVerticalScroller = true
    scroll.hasHorizontalScroller = true
    scroll.autohidesScrollers = true
    scroll.allowsMagnification = true
    scroll.minMagnification = 1
    scroll.maxMagnification = 5

    let twice = NSClickGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.zoom(_:)))

    twice.numberOfClicksRequired = 2
    scroll.addGestureRecognizer(twice)

    return scroll
  }

  func updateNSView(_ scroll: NSScrollView, context: Context) {}

  func makeCoordinator() -> Coordinator { Coordinator() }

  final class Coordinator: NSObject {
    @objc func zoom(_ click: NSClickGestureRecognizer) {
      guard let scroll = click.view as? NSScrollView, let picture = scroll.documentView else { return }

      if scroll.magnification > 1 {
        scroll.animator().magnification = 1
      } else {
        scroll.animator().setMagnification(3, centeredAt: click.location(in: picture))
      }
    }
  }
}

private final class FittingScrollView: NSScrollView {
  override func tile() {
    super.tile()

    if magnification == 1 { documentView?.frame = contentView.bounds }
  }
}
