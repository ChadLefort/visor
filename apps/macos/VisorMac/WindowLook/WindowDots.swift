import SwiftUI

struct WindowDots: View {
  @Environment(DrawerWidths.self) private var drawers
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    GeometryReader { room in DitherDots(shape: .loose, size: room.size) }
      .mask { Rectangle().padding(.leading, keyboard.sidebarShown ? drawers.navigationShown : 0) }
      .ignoresSafeArea()
  }
}
