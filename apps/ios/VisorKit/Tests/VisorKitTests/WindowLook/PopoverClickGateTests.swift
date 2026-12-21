import Testing

@testable import VisorKit

@Suite("PopoverClickGate")
struct PopoverClickGateTests {
  @Test("a click that closed the popover doesn't open it again")
  func cancelsSameClickReopen() {
    var gate = PopoverClickGate()

    let closing = gate.shouldCancelReopen(shown: false, press: 2)
    let reopening = gate.shouldCancelReopen(shown: true, press: 2)

    #expect(!closing)
    #expect(reopening)
  }

  @Test("the next click opens it, after a plain close and after a cancelled reopen")
  func allowsLaterClickReopen() {
    var gate = PopoverClickGate()

    _ = gate.shouldCancelReopen(shown: false, press: 2)
    _ = gate.shouldCancelReopen(shown: true, press: 2)
    _ = gate.shouldCancelReopen(shown: false, press: 2)
    let reopening = gate.shouldCancelReopen(shown: true, press: 3)

    #expect(!reopening)
  }

  @Test("a key opens it after a click closed it")
  func allowsKeyReopen() {
    var gate = PopoverClickGate()

    _ = gate.shouldCancelReopen(shown: false, press: 2)
    let reopening = gate.shouldCancelReopen(shown: true, press: nil)

    #expect(!reopening)
  }

  @Test("a click opens it after a key closed it")
  func allowsClickAfterKeyClose() {
    var gate = PopoverClickGate()

    _ = gate.shouldCancelReopen(shown: false, press: nil)
    let reopening = gate.shouldCancelReopen(shown: true, press: 1)

    #expect(!reopening)
  }
}
