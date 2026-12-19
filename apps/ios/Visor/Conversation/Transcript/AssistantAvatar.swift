import SwiftUI

struct AssistantAvatar: View {
  let size: CGFloat

  var body: some View {
    #if canImport(UIKit)
      StillMascot(size: size)
    #else
      TalkRowMark().frame(width: size, height: size)
    #endif
  }
}
