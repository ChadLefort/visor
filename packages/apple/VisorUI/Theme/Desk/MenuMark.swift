#if os(macOS)
  import AppKit
  import SwiftUI

  struct MenuMark: View {
    let image: NSImage
    var size: CGFloat = 16

    var body: some View { Image(nsImage: sized) }

    // oxlint-disable-next-line visor/comments -- an AppKit menu draws an image at the image's own size
    private var sized: NSImage {
      let copy = image.copy() as? NSImage ?? image

      copy.size = NSSize(width: size, height: size)

      return copy
    }
  }
#endif
