import SwiftUI
import VisorKit

struct HomeComposer: View {
  @Binding var height: CGFloat
  var project: Project?

  var body: some View {
    NewChatComposer(docked: true, project: project)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.height.rounded()
      } action: {
        height = $0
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
      .coordinateSpace(.named(HomeSizes.page))
  }
}
