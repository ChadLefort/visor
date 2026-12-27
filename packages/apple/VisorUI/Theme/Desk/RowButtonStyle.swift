#if os(macOS)
  import SwiftUI

  // oxlint-disable-next-line visor/comments -- a List cell holding a Button in one of SwiftUI's own styles, or in any ButtonStyle, takes twice as long to build
  /// `.plain` for a button inside a `List` row. `.plain` itself, like every `ButtonStyle`, doubles the time a row takes
  /// to scroll in.
  struct RowButtonStyle: PrimitiveButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
      RowButton(configuration: configuration) { label, pressed in label.opacity(pressed ? 0.6 : 1) }
    }
  }

  struct RowButton<Face: View>: View {
    let configuration: PrimitiveButtonStyleConfiguration
    @ViewBuilder let face: (PrimitiveButtonStyleConfiguration.Label, Bool) -> Face
    @Environment(\.isEnabled) private var enabled
    @State private var pressed = false

    var body: some View {
      face(configuration.label, pressed)
        .opacity(enabled ? 1 : 0.5)
        .contentShape(.rect)
        ._onButtonGesture {
          pressed = $0
        } perform: {
          configuration.trigger()
        }
    }
  }
#endif
