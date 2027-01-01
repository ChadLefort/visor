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

@Test func aHeldShiftMaximizesInsteadOfSending() {
  let keys = KeyMap()
  let shifted = KeyChord(mod: true, shift: true, key: "Enter")

  #expect(keys.saves(on: KeyChord(mod: true, key: "Enter")))
  #expect(!keys.saves(on: shifted))
  #expect(!keys.sequences("edit.send").contains([shifted]))
  #expect(keys.sequences("panes.maximize") == [[shifted]])
}

@Test func savesWithTheOwnersKey() {
  let keys = KeyMap(saved: ["edit.save": ["Mod+s"]])

  #expect(keys.saves(on: KeyChord(mod: true, key: "s")))
  #expect(!keys.saves(on: KeyChord(mod: true, key: "Enter")))
}

@Test func everyKeyIconHasASymbol() {
  let looks = KeyMap.actions.flatMap { [$0.look, $0.chainLook].compactMap(\.self) }

  #expect(!looks.isEmpty)

  for look in looks { #expect(KeyLook.symbols[look.icon] != nil, "\(look.icon)") }
}
