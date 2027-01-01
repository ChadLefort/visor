import SwiftUI
import VisorKit

struct HomeComposer: View {
  var project: Project?
  var draft = ComposerDraft()
  let measured: (CGFloat) -> Void

  var body: some View {
    NewChatComposer(docked: true, project: project, draft: draft)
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
