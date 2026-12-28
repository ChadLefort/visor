import SwiftUI
import VisorKit

struct UpdateBar: View {
  @State private var hidden = false
  let machine: GroupUpdate.Machine?

  var body: some View {
    let done = machine?.state == .updated

    Group {
      if let machine, let progress = machine.progress, !hidden {
        SegmentedBar(fraction: progress / 100, tint: machine.state == .failed ? Palette.red : Palette.accent)
          .animation(DeskMotion.enter, value: progress)
          .transition(.opacity)
      }
    }
    .task(id: done) {
      guard done else {
        hidden = false
        return
      }

      do { try await Task.sleep(for: .seconds(1)) } catch { return }

      withAnimation(DeskMotion.enter) { hidden = true }
    }
  }
}
