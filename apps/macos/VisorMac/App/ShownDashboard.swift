import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI redraws every reader of an observed value, also one behind another at zero opacity
/// The dashboard for a place's page. A page kept behind another holds the one it showed last, so a chat starting or
/// ending redraws only the page on screen, and it draws the newest as it comes back.
@propertyWrapper
struct ShownDashboard: DynamicProperty {
  private final class Held { var dashboard: Dashboard? }

  @Environment(AppModel.self) private var app
  @Environment(\.placeBehind) private var behind
  @State private var held = Held()

  // swiftlint:disable:next unused_declaration - read only as a property wrapper, which the analyzer misses
  var wrappedValue: Dashboard? {
    if !behind || held.dashboard == nil { held.dashboard = app.dashboard }

    return held.dashboard
  }
}
