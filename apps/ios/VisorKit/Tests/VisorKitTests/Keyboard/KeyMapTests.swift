import Testing

@testable import VisorKit

@Test func readsEveryDefaultKeyAsTheWebWritesItOnAMac() {
  #expect(!KeyMap.actions.isEmpty)

  for action in KeyMap.actions {
    #expect(KeyMap().labels(action.id) == action.macLabels, "\(action.id)")
  }
}

@Test func takesTheOwnersKeysOverTheDefaults() {
  let keys = KeyMap(saved: ["app.palette": ["Mod+Shift+p", "Space x"]])

  #expect(keys.labels("app.palette") == ["⇧⌘P", "Space x"])
  #expect(keys.labels("app.sidebar") == ["⌘E"])
}

@Test func leavesAnUnreadableBindingAtItsDefault() {
  let keys = KeyMap(saved: ["app.palette": ["Mod+Shift+P"], "app.sidebar": ["Hyper+e"]])

  #expect(keys.labels("app.palette") == ["⌘P"])
  #expect(keys.labels("app.sidebar") == ["⌘E"])
}
