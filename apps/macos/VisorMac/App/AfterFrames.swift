import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI builds everything an update adds within one main-thread pass
/// Acts once it has been on screen for some frames. A page puts its heavy parts behind these, a frame or more apart,
/// so the click that opens it shows the page at once.
struct AfterFrames: View {
  let count: Int
  let action: () -> Void
  @State private var shown = 0

  var body: some View {
    Color.clear
      .afterFirstFrame { if shown + 1 < count { shown += 1 } else { action() } }
      .id(shown)
  }
}
