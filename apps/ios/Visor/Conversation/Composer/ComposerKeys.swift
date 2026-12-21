import SwiftUI

enum MenuKeys {
  static let highlights = false
  static let allowsMentions = true
}

struct ComposerVimBadge: View {
  let focused: Bool

  var body: some View { EmptyView() }
}

extension View {
  func menuKeys(
    focused: Bool, count: Int, chosen: Binding<Int>, pick: @escaping (Int) -> Void, close: @escaping () -> Void
  ) -> some View {
    self
  }

  func composerKeys(
    focused: Bool, shell: Bool = false, canSend: Bool, send: @escaping () -> Void, leave: @escaping () -> Void = {},
    removeLastClip: @escaping () -> Bool = { false }, onExitShell: (() -> Void)? = nil,
    onStopShell: (() -> Void)? = nil, onStash: (() -> Void)? = nil
  ) -> some View {
    self
  }
}
