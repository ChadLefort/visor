import SwiftUI
import VisorKit

struct UpdateBar: View {
  let machine: GroupUpdate.Machine?

  var body: some View {
    if let machine, let progress = machine.progress {
      SegmentedBar(fraction: progress / 100, tint: machine.state == .failed ? Palette.red : Palette.accent)
        .animation(DeskMotion.enter, value: progress)
    }
  }
}
