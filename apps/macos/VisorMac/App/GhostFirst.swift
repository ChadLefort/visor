import SwiftUI

struct GhostFirst<Page: View, Ghost: View>: View {
  var title: String?
  var place: Place?
  var skipped = false
  @ViewBuilder let page: () -> Page
  @ViewBuilder let ghost: () -> Ghost
  @Environment(\.launchFrames) private var launch
  @State private var built = false
  @State private var follows = false

  var body: some View {
    if built || skipped || !launch.opened(.overlays) {
      page()
        .followsGhost(follows)
        .background { if follows { AfterFrames(count: 2) { follows = false } } }
        .onAppear { built = true }
    } else {
      opening.followsGhost().background { AfterFrames(count: 1) { (built, follows) = (true, true) } }
    }
  }

  @ViewBuilder private var opening: some View {
    if let place {
      ghost().placeTitle(place)
    } else if let title {
      ghost().pageTitle(title)
    } else {
      ghost()
    }
  }
}
