import Testing

@testable import VisorKit

@Suite("PopoverClickGate")
struct PopoverClickGateTests {
  @Test("cancels reopen when the same click's mouse-down dismissed the popover")
  func cancelsSameClickReopen() {
    var gate = PopoverClickGate()
    let onDown = gate.shouldCancelReopen(
      shown: false, event: .leftMouseDown, eventNumber: 42, timestamp: 10.0, doubleClickInterval: 0.5)
    let onUp = gate.shouldCancelReopen(
      shown: true, event: .leftMouseUp, eventNumber: 42, timestamp: 10.08, doubleClickInterval: 0.5)

    #expect(!onDown)
    #expect(onUp)
  }

  @Test("allows a later click with a new event number to reopen the popover")
  func allowsLaterClickReopen() {
    var gate = PopoverClickGate()
    let onDown = gate.shouldCancelReopen(
      shown: false, event: .leftMouseDown, eventNumber: 42, timestamp: 10.0, doubleClickInterval: 0.5)
    let onUp = gate.shouldCancelReopen(
      shown: true, event: .leftMouseUp, eventNumber: 43, timestamp: 10.1, doubleClickInterval: 0.5)

    #expect(!onDown)
    #expect(!onUp)
  }

  @Test("clears pending close after cancelling so the next click opens the popover")
  func clearsAfterCancelling() {
    var gate = PopoverClickGate()

    _ = gate.shouldCancelReopen(
      shown: false, event: .leftMouseDown, eventNumber: 7, timestamp: 1.0, doubleClickInterval: 0.5)
    let firstUp = gate.shouldCancelReopen(
      shown: true, event: .leftMouseUp, eventNumber: 7, timestamp: 1.05, doubleClickInterval: 0.5)
    let secondUp = gate.shouldCancelReopen(
      shown: true, event: .leftMouseUp, eventNumber: 7, timestamp: 1.06, doubleClickInterval: 0.5)

    #expect(firstUp)
    #expect(!secondUp)
  }

  @Test("uses the double-click window only when both events carry zero eventNumber")
  func handlesSyntheticZeroEventNumber() {
    var gate = PopoverClickGate()

    _ = gate.shouldCancelReopen(
      shown: false, event: .leftMouseDown, eventNumber: 0, timestamp: 5.0, doubleClickInterval: 0.5)
    let withinWindow = gate.shouldCancelReopen(
      shown: true, event: .leftMouseUp, eventNumber: 0, timestamp: 5.2, doubleClickInterval: 0.5)

    _ = gate.shouldCancelReopen(
      shown: false, event: .leftMouseDown, eventNumber: 0, timestamp: 5.0, doubleClickInterval: 0.5)
    let pastWindow = gate.shouldCancelReopen(
      shown: true, event: .leftMouseUp, eventNumber: 0, timestamp: 5.6, doubleClickInterval: 0.5)

    #expect(withinWindow)
    #expect(!pastWindow)
  }

  @Test("does not cancel reopen after a non-mouse dismissal or non-mouse open")
  func ignoresNonMouseEvents() {
    var gate = PopoverClickGate()

    _ = gate.shouldCancelReopen(
      shown: false, event: .other, eventNumber: 0, timestamp: 1.0, doubleClickInterval: 0.5)
    let afterOtherClose = gate.shouldCancelReopen(
      shown: true, event: .leftMouseUp, eventNumber: 0, timestamp: 1.05, doubleClickInterval: 0.5)

    _ = gate.shouldCancelReopen(
      shown: false, event: .leftMouseDown, eventNumber: 12, timestamp: 2.0, doubleClickInterval: 0.5)
    let onOtherOpen = gate.shouldCancelReopen(
      shown: true, event: .other, eventNumber: 12, timestamp: 2.05, doubleClickInterval: 0.5)

    #expect(!afterOtherClose)
    #expect(!onOtherOpen)
  }
}
