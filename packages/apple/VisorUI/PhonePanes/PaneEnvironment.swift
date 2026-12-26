import SwiftUI

struct PaneCue {
  let focused: Bool
  let change: () -> Void
}

extension EnvironmentValues {
  @Entry var paneShown = true
  @Entry var paneCue: PaneCue?
  @Entry var paneFills = false
  @Entry var paneColumn = false
}
