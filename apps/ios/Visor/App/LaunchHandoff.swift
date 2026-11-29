import SwiftUI
import VisorKit

/// iOS draws the launch screen itself from a still image, so this redraws it as the first frame and
/// plays the mascot intro from there.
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
        MascotMark(look: CGPoint(x: eye, y: 0), lit: lit).frame(width: 120)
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
      for step in MascotIntro.steps {
        try await Task.sleep(for: .milliseconds(step.ms - last))
        last = step.ms
        lit = step.lit
        eye = step.eye
      }

      try await Task.sleep(for: MascotIntro.length - .milliseconds(last))
    } catch {
      return
    }

    withAnimation(.easeOut(duration: MascotIntro.fade)) {
      fading = true
    } completion: {
      shown = false
    }
  }
}
