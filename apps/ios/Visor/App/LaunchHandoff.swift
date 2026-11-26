import SwiftUI
import VisorKit

/// The launch screen's picture drawn again as the app's first frame, then playing Sentinel's intro as
/// the installed web app and the desktop window do: its eye flickers on, looks around once, and the
/// intro fades into the app. iOS draws the launch screen itself from a still image, so this is where
/// its motion can start. A tap skips it.
struct LaunchHandoff: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var shown = true
  @State private var lit = true
  @State private var eye = 0
  @State private var fading = false

  var body: some View {
    if shown && !reduceMotion {
      ZStack {
        Color("LaunchBackground")
        // The launch image's size, so the mark doesn't jump as this takes over from it.
        SentinelMark(look: CGPoint(x: eye, y: 0), lit: lit).frame(width: 120)
      }
      .opacity(fading ? 0 : 1)
      .ignoresSafeArea()
      .contentShape(.rect)
      .onTapGesture { shown = false }
      .accessibilityHidden(true)
      .task { await play() }
    }
  }

  // Each step waits from the one before rather than from launch: the main thread is busy for a moment
  // as the app starts, and steps already due would all land in one frame.
  private func play() async {
    var last = 0

    do {
      for step in SentinelIntro.steps {
        try await Task.sleep(for: .milliseconds(step.ms - last))
        last = step.ms
        lit = step.lit
        eye = step.eye
      }

      try await Task.sleep(for: SentinelIntro.length - .milliseconds(last))
    } catch {
      return
    }

    withAnimation(.easeOut(duration: SentinelIntro.fade)) {
      fading = true
    } completion: {
      shown = false
    }
  }
}
