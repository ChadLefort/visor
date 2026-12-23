import SwiftUI

struct WindowDots: View {
  private static let width: CGFloat = 0.42
  private static let height: CGFloat = 0.55

  var body: some View {
    GeometryReader { room in
      DitherDots(
        shape: .corner, size: CGSize(width: room.size.width * Self.width, height: room.size.height * Self.height)
      )
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
    }
    .ignoresSafeArea()
  }
}
