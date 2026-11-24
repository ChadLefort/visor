import SwiftUI

/// The launch screen's picture drawn again as the app's first frame, then waking into the app: the
/// eye grows a little and fades as the page shows through. iOS draws the launch screen itself from a
/// still image, so this is where its motion can start.
struct LaunchHandoff: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var shown = true
  @State private var woke = false

  var body: some View {
    if shown && !reduceMotion {
      ZStack {
        Color("LaunchBackground").opacity(woke ? 0 : 1)
        Image("LaunchMark").scaleEffect(woke ? 1.35 : 1).opacity(woke ? 0 : 1)
      }
      .ignoresSafeArea()
      .allowsHitTesting(false)
      .accessibilityHidden(true)
      .task {
        withAnimation(.easeOut(duration: 0.4)) {
          woke = true
        } completion: {
          shown = false
        }
      }
    }
  }
}
