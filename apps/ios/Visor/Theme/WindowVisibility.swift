import Observation
import SwiftUI

@Observable
final class WindowVisibility {
  var visible = true

  static let always = WindowVisibility()

  func seen() async {
    for await visible in Observations({ self.visible }) where visible { return }
  }
}

extension EnvironmentValues {
  // oxlint-disable-next-line visor/comments -- only the Mac's main window reports whether it can be seen
  /// Views outside the Mac's main window, as on the phone, always count as seen.
  @Entry var windowVisibility = WindowVisibility.always
}
