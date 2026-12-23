import SwiftUI

struct WindowDots: View {
  @Environment(AppModel.self) private var app
  @Environment(DrawerWidths.self) private var drawers
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    LooseDots()
      .mask { Rectangle().padding(.leading, sidebar).ignoresSafeArea() }
  }

  private var sidebar: CGFloat { keyboard.sidebarShown && !app.loadingWorkspace ? drawers.navigationShown : 0 }
}
