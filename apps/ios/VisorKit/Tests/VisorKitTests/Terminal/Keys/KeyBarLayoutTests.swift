import Testing

@testable import VisorKit

@Test func aBarWithNothingSavedIsTheStandardOne() {
  #expect(KeyBarLayout(saved: "") == .standard)
  #expect(KeyBarLayout(saved: "escape,tab") == .standard)
}

@Test func pinningAKeyMovesItToTheEndOfThatSide() {
  let pinned = KeyBarLayout.standard.moving(.escape, to: .left)

  #expect(pinned.left == [.composer, .snippets, .escape])
  #expect(!pinned.middle.contains(.escape))
  #expect(KeyBarLayout(saved: pinned.saved) == pinned)
}

@Test func sortingAPartKeepsTheOthers() {
  let sorted = KeyBarLayout.standard.with([.keyboard, .pad], in: .right)

  #expect(sorted.right == [.keyboard, .pad])
  #expect(sorted.left == KeyBarLayout.standard.left)
  #expect(sorted.middle == KeyBarLayout.standard.middle)
}

@Test func aSavedBarDropsUnknownAndRepeatedKeysAndScrollsTheOnesItLacks() {
  let read = KeyBarLayout(saved: "escape,retired,escape|tab|pad")

  #expect(read.left == [.escape])
  #expect(read.right == [.pad])
  #expect(read.middle.first == .tab)
  #expect(Set(read.left + read.middle + read.right) == Set(KeyBarItem.allCases))
  #expect((read.left + read.middle + read.right).count == KeyBarItem.allCases.count)
}

@Test func aSideCanBeEmpty() {
  let bare = KeyBarLayout(saved: "||")

  #expect(bare.left.isEmpty)
  #expect(bare.right.isEmpty)
  #expect(bare.middle == KeyBarItem.allCases)
}
