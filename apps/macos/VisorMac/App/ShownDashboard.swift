import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI redraws readers of an observed value even behind another page, so a page behind holds the dashboard it showed last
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
