import SwiftUI
import VisorKit

struct HomeComposer: View {
  @Environment(AppModel.self) private var app
  var project: Project?
  let measured: (CGFloat) -> Void

  private var composer: NewChatComposer {
    guard let project else { return NewChatComposer(docked: true) }

    return NewChatComposer(
      docked: true, project: project,
      draft: DraftStore.shared.newChat(in: project.path, on: app.client?.server.origin))
  }

  var body: some View {
    composer
      .fixedSize(horizontal: false, vertical: true)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.height.rounded()
      } action: {
        measured($0)
      }
      .padding(.horizontal, ReadingColumn.side)
      .padding(.bottom, HomeSizes.foot)
      .mounted(at: .cards)
  }
}

extension View {
  func homePage(width: CGFloat, height: CGFloat) -> some View {
    frame(width: width)
      .padding(.top, HomeSizes.top)
      .padding(.bottom, HomeSizes.bottom)
      .frame(maxWidth: .infinity, minHeight: height)
  }
}
