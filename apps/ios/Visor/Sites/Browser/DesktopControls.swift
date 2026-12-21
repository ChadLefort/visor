import SwiftUI

struct DesktopControls: View {
  let desktop: DesktopZoom

  var body: some View {
    if desktop.zoomedIn {
      HStack(alignment: .bottom) {
        Button("Fit", systemImage: "arrow.down.right.and.arrow.up.left") { desktop.fit() }
          .buttonStyle(.glass)

        Spacer()

        DesktopNavigator(desktop: desktop)
      }
      .padding(12)
      .frame(maxHeight: .infinity, alignment: .bottom)
    }
  }
}

private struct DesktopNavigator: View {
  let desktop: DesktopZoom

  var body: some View {
    let width = DesktopZoom.previewWidth
    let size = CGSize(width: width, height: width * desktop.screen.height / desktop.screen.width)
    let shown = desktop.shown

    ZStack(alignment: .topLeading) {
      if let preview = desktop.preview {
        Image(uiImage: preview).resizable()
      } else {
        Palette.panelDark
      }

      RoundedRectangle(cornerRadius: 3)
        .fill(Palette.accentSoft)
        .strokeBorder(Palette.accent, lineWidth: 2)
        .frame(width: shown.width * size.width, height: shown.height * size.height)
        .offset(x: shown.minX * size.width, y: shown.minY * size.height)
    }
    .frame(width: size.width, height: size.height)
    .clipShape(.rect(cornerRadius: 6))
    .overlay { RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.border) }
    .contentShape(.rect)
    .gesture(
      DragGesture(minimumDistance: 0).onChanged {
        desktop.look(at: CGPoint(x: $0.location.x / size.width, y: $0.location.y / size.height))
      }
    )
    // oxlint-disable-next-line visor/comments -- VoiceOver reaches the same places through Fit and pinch
    // Fit and pinching reach the same places for anyone who can't see the map.
    .accessibilityHidden(true)
  }
}
