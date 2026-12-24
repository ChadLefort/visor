import SwiftUI
import VisorKit

/// iOS draws the launch screen itself from a still image, so this redraws it as the first frame and
/// plays the mascot intro from there.
struct LaunchHandoff: View {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  #if DEBUG
    @State private var shown = !DemoMode.skipsIntro
  #else
    @State private var shown = true
  #endif
  @State private var eye = MascotEye()
  @State private var fading = false

  var body: some View {
    let theme = ThemeChoice.auto.theme(light: ThemeStore.shared.systemLight)

    if shown && !reduceMotion {
      ZStack {
        Color("bg", in: theme)
        if app.dots { LooseDots().transition(.opacity) }
        StartEye(eye: eye, size: HomeEye.size)
      }
      .environment(\.ditherTheme, theme)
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
        eye.look(CGFloat(step.eye), 0)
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
