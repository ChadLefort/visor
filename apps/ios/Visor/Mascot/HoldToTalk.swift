import SwiftUI

extension View {
  func holdToTalk(touching: Binding<Bool>, tapped: @escaping () -> Void) -> some View {
    modifier(HoldToTalk(touching: touching, tapped: tapped))
  }
}

private struct HoldToTalk: ViewModifier {
  @Environment(AppModel.self) private var app
  @Binding var touching: Bool
  let tapped: () -> Void
  // oxlint-disable-next-line visor/comments -- SwiftUI skips onEnded for a cancelled touch and resets GestureState
  // Down while a finger is, and reset when the system cancels the touch, which skips `onEnded`.
  @GestureState private var pressed = false
  @State private var waiting: Task<Void, Never>?

  private static let holdAfter = Duration.milliseconds(350)

  func body(content: Content) -> some View {
    content
      .gesture(
        DragGesture(minimumDistance: 0)
          .updating($pressed) { _, state, _ in state = true }
          .onChanged { _ in press() }
          .onEnded { _ in lift() }
      )
      .onChange(of: pressed) { _, down in
        guard !down else { return }

        // oxlint-disable-next-line visor/comments -- SwiftUI runs onEnded before this task
        // After `onEnded` has had its turn, so only a cancelled touch is still down here.
        Task { if touching { cancel() } }
      }
  }

  private func press() {
    guard !touching else { return }

    touching = true
    waiting = Task {
      try? await Task.sleep(for: Self.holdAfter)

      guard !Task.isCancelled else { return }

      app.holdMascot()
    }
  }

  private func lift() {
    touching = false
    waiting?.cancel()

    if app.mascot?.listening == .whileHeld {
      app.letGoOfMascot()
    } else {
      tapped()
    }
  }

  private func cancel() {
    touching = false
    waiting?.cancel()
    app.letGoOfMascot()
  }
}
