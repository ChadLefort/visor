import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI builds everything an update adds in one main-thread pass, so a page adds its heavy parts frames later and shows at once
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
