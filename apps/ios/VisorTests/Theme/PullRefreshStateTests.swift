import CoreGraphics
import Testing
import VisorKit

@testable import Visor

@MainActor
struct PullRefreshStateTests {
  private let rules = PullRefreshRules.shared

  @Test func armsAtThresholdAndRefreshesOnRelease() {
    var state = PullRefreshState()

    let started = state.phaseChanged(interacting: true)
    #expect(!started)

    let armedEarly = state.edgeChanged(top: 10, offset: -60, rules: rules)
    #expect(!armedEarly)
    #expect(!state.armed)
    #expect(state.pull == 50)

    let armedAtTrigger = state.edgeChanged(top: 10, offset: -(10 + rules.trigger), rules: rules)
    #expect(armedAtTrigger)
    #expect(state.armed)

    let armedAgain = state.edgeChanged(top: 10, offset: -(10 + rules.trigger + 20), rules: rules)
    #expect(!armedAgain)

    let triggered = state.phaseChanged(interacting: false)
    #expect(triggered)
    #expect(state.refreshing)
    #expect(state.ringProgress(rules: rules) == nil)

    let beganAgain = state.beginRefresh()
    #expect(!beganAgain)

    state.endRefresh()
    #expect(!state.refreshing)
  }

  @Test func pullingBackBeforeReleaseCancelsRefresh() {
    var state = PullRefreshState()

    _ = state.phaseChanged(interacting: true)
    let armed = state.edgeChanged(top: 0, offset: -rules.trigger, rules: rules)
    #expect(armed)
    #expect(state.armed)

    let rearmed = state.edgeChanged(top: 0, offset: -(rules.trigger - 10), rules: rules)
    #expect(!rearmed)
    #expect(!state.armed)

    let triggered = state.phaseChanged(interacting: false)
    #expect(!triggered)
    #expect(!state.refreshing)
  }

  @Test func nonInteractiveOverscrollDoesNotArm() {
    var state = PullRefreshState()

    let armed = state.edgeChanged(top: 0, offset: -rules.trigger, rules: rules)
    #expect(!armed)
    #expect(!state.armed)

    let triggered = state.phaseChanged(interacting: false)
    #expect(!triggered)
    #expect(!state.refreshing)
  }

  @Test func reduceMotionAndRefreshingOffsetHoldTopInset() {
    var state = PullRefreshState()

    _ = state.edgeChanged(top: 12, offset: -52, rules: rules)
    let stillAt40 = state.ringOffset(still: true, rules: rules)
    let movingAt40 = state.ringOffset(still: false, rules: rules)

    _ = state.edgeChanged(top: 12, offset: -72, rules: rules)
    #expect(state.ringOffset(still: true, rules: rules) == stillAt40)
    #expect(state.ringOffset(still: false, rules: rules) > movingAt40)

    let began = state.beginRefresh()
    #expect(began)
    _ = state.edgeChanged(top: 12 + rules.appear, offset: -(12 + rules.appear), rules: rules)
    let pinnedOffset = state.ringOffset(still: false, rules: rules)
    #expect(state.top == 12)
    #expect(state.pull == CGFloat(rules.appear))
    #expect(state.ringFit(rules: rules) == 1)

    _ = state.edgeChanged(top: 12, offset: -12, rules: rules)
    #expect(state.pull == 0)
    #expect(state.ringOffset(still: false, rules: rules) == pinnedOffset)
  }
}
