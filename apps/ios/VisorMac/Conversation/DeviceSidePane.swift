import SwiftUI
import VisorKit

@Observable
final class DevicePanes {
  static let shared = DevicePanes()

  private static let openKey = AccountDefaults.key("conversation.devicePanes")
  let width = SidePaneWidth(
    key: AccountDefaults.key("conversation.devicePaneWidth"), opening: SidePaneWidths.shared.deviceWidth)

  private var open: Set<String>

  private init() {
    open = Set(UserDefaults.standard.stringArray(forKey: Self.openKey) ?? [])
  }

  func shows(_ conversation: String) -> Bool { open.contains(conversation) }

  func set(_ conversation: String, _ shown: Bool) {
    if shown { open.insert(conversation) } else { open.remove(conversation) }

    UserDefaults.standard.set(open.sorted(), forKey: Self.openKey)
  }
}

extension View {
  func devicePane(shown: Bool, close: @escaping () -> Void) -> some View {
    sidePane(DevicePanes.shared.width, shown: shown, label: "Device pane width") { DevicePane(close: close) }
  }
}
