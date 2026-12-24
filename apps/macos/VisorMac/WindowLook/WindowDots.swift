import SwiftUI

struct WindowDots: View {
  @Environment(DrawerWidths.self) private var drawers
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    GeometryReader { room in
      DitherDots(shape: .loose, size: room.size) { WindowDotsPicture.shared.image = $0 }
    }
    .mask { Rectangle().padding(.leading, keyboard.sidebarShown ? drawers.navigationShown : 0) }
    .ignoresSafeArea()
    .onDisappear { WindowDotsPicture.shared.image = nil }
  }
}

final class WindowDotsPicture {
  static let shared = WindowDotsPicture()

  fileprivate(set) var image: CGImage?

  private init() {}

  func frame(in window: NSWindow) -> CGRect {
    guard let image, let content = window.contentView else { return .zero }

    let page = content.convert(content.bounds, to: nil)
    let size = CGSize(width: CGFloat(image.width) * DotPatch.dot, height: CGFloat(image.height) * DotPatch.dot)

    return CGRect(origin: CGPoint(x: page.minX, y: page.maxY - size.height), size: size)
  }
}
