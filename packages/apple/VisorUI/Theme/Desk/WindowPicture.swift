#if os(macOS) && DEBUG
  import AppKit

  // oxlint-disable-next-line visor/comments -- a window capture leaves out what is behind the window
  /// The picture `-VisorBackdrop <png path>` names, in place of the desktop behind the window, so a capture of the
  /// window alone shows its glass over something. It keeps to the middle of the window whichever panel shows it.
  final class WindowPicture: NSView {
    private static let picture = UserDefaults.standard.string(forKey: "VisorBackdrop").flatMap(
      NSImage.init(byReferencingFile:))
    private static let scale = 3.0

    private let shown = CALayer()

    static func cover(_ view: NSView) {
      guard let picture, picture.isValid else { return }

      let cover = WindowPicture(frame: view.bounds)

      cover.autoresizingMask = [.width, .height]
      cover.wantsLayer = true
      cover.layer?.masksToBounds = true
      cover.shown.contents = picture.cgImage(forProposedRect: nil, context: nil, hints: nil)
      cover.shown.magnificationFilter = .nearest
      cover.layer?.addSublayer(cover.shown)
      view.addSubview(cover)
    }

    override func layout() {
      super.layout()

      guard let picture = Self.picture?.representations.first, let content = window?.contentView else { return }

      let size = CGSize(width: Double(picture.pixelsWide) * Self.scale, height: Double(picture.pixelsHigh) * Self.scale)
      let middle = convert(CGPoint(x: content.bounds.midX, y: content.bounds.midY), from: content)

      CATransaction.begin()
      CATransaction.setDisableActions(true)
      shown.frame = CGRect(
        x: (middle.x - size.width / 2).rounded(), y: (middle.y - size.height / 2).rounded(), width: size.width,
        height: size.height)
      CATransaction.commit()
    }
  }
#endif
