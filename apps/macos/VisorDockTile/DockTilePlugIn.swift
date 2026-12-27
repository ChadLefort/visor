import AppKit

// oxlint-disable-next-line visor/comments -- https://developer.apple.com/documentation/appkit/nsdocktileplugin
/// The Dock loads this from the app to draw its icon while it isn't running.
@objc(VisorDockTilePlugIn)
final class DockTilePlugIn: NSObject, NSDockTilePlugIn {
  private let icon = SavedDockIcon(app: DockTilePlugIn.app ?? "")
  private var tile: NSDockTile?

  func setDockTile(_ tile: NSDockTile?) {
    let center = DistributedNotificationCenter.default()

    self.tile = tile
    center.removeObserver(self)

    guard tile != nil else { return }

    center.addObserver(self, selector: #selector(show), name: icon.changed, object: nil)
    show()
  }

  private static var app: String? {
    let contents = Bundle(for: DockTilePlugIn.self).bundleURL.deletingLastPathComponent().deletingLastPathComponent()

    return Bundle(url: contents.deletingLastPathComponent())?.bundleIdentifier
  }

  @objc private func show() {
    tile?.contentView = icon.picture.flatMap(NSImage.init(data:)).map(NSImageView.init(image:))
    tile?.display()
  }
}
