import Testing

@testable import VisorKit

struct RexOrderTests {
  @Test func sortsSavedFirstAndKeepsTheRestInTheirOrder() {
    let sorted = RexOrder.sorted(["shown", "cake", "glados", "m1"], by: ["glados", "gone", "shown"]) { $0 }

    #expect(sorted == ["glados", "shown", "cake", "m1"])
  }

  @Test func dropTakesTheTargetsPlaceFromEitherSide() {
    #expect(RexOrder.drop(["a", "b", "c"], "a", onto: "c") == ["b", "c", "a"])
    #expect(RexOrder.drop(["a", "b", "c"], "c", onto: "a") == ["c", "a", "b"])
    #expect(RexOrder.drop(["a", "b", "c"], "a", onto: "b") == ["b", "a", "c"])
  }

  @Test func dropRefusesItselfAndStrangers() {
    #expect(RexOrder.drop(["a", "b"], "a", onto: "a") == nil)
    #expect(RexOrder.drop(["a", "b"], "a", onto: "z") == nil)
    #expect(RexOrder.drop(["a", "b"], "z", onto: "a") == nil)
  }

  @Test func stepPassesTheNextShownAndLeavesHiddenOnesInPlace() {
    let order = ["a", "hidden", "b", "c"]
    let shown = ["a", "b", "c"]

    #expect(RexOrder.step(order, "a", by: 1, among: shown) == ["hidden", "b", "a", "c"])
    #expect(RexOrder.step(order, "b", by: -1, among: shown) == ["b", "a", "hidden", "c"])
    #expect(RexOrder.step(order, "a", by: -1, among: shown) == nil)
    #expect(RexOrder.step(order, "c", by: 1, among: shown) == nil)
  }

  @Test func beforeNamesTheNextOrNoneAtTheEnd() {
    #expect(RexOrder.before("a", in: ["b", "a", "c"]) == "c")
    #expect(RexOrder.before("a", in: ["b", "c", "a"]) == nil)
  }
}
