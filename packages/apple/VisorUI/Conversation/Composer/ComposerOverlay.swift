import SwiftUI

struct ComposerOverlay<Card: View>: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let shown: Bool
  let dismiss: () -> Void
  @ViewBuilder let card: () -> Card

  var body: some View {
    ZStack(alignment: .bottom) {
      if shown {
        #if os(macOS)
          Color.clear
            .ignoresSafeArea()
            .contentShape(.rect)
            .onTapGesture(perform: dismiss)
            .accessibilityHidden(true)
            .coversPages()
        #else
          Palette.bg.opacity(0.55)
            .ignoresSafeArea()
            .onTapGesture(perform: dismiss)
            .accessibilityHidden(true)
            .transition(.opacity)
        #endif

        card()
          .overlaidComposer()
          .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
          .accessibilityAddTraits(.isModal)
          .accessibilityAction(.escape, dismiss)
          #if os(macOS)
            .onExitCommand(perform: dismiss)
          #endif
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
    .simultaneousGesture(
      DragGesture(minimumDistance: 20).onEnded { swipe in
        if swipe.translation.height > 40 && abs(swipe.translation.width) < swipe.translation.height { dismiss() }
      },
      isEnabled: shown
    )
    .animation(reduceMotion ? .easeInOut(duration: 0.2) : .snappy, value: shown)
  }
}
