import CoreGraphics
import Testing

@testable import VisorKit

struct PhonePaneTypingTests {
  private let a = PaneID("a")
  private let b = PaneID("b")
  private let c = PaneID("c")
  private let d = PaneID("d")

  private let iphone = PhoneWindow(size: CGSize(width: 402, height: 874), top: 62, bottom: 34)
  private let closed = PhoneWindow(size: CGSize(width: 466, height: 678), bottom: 21, trailing: 84)
  private let open = PhoneWindow(
    size: CGSize(width: 951, height: 669), bottom: 21, trailing: 84,
    fold: PhoneFold(middle: 475.5, clearance: 20, bent: false))
  private let portrait = PhoneWindow(
    size: CGSize(width: 669, height: 951), top: 82, bottom: 21,
    fold: PhoneFold(middle: 475.5, clearance: 20, bent: true))

  private func layout(_ panes: PaneID...) -> PhonePaneLayout {
    var layout = PhonePaneLayout(pane: panes[0])

    for pane in panes.dropFirst() { layout.add(pane) }

    return layout
  }

  @Test func theBottomPaneSitsOnTheKeyboardUnderAStripOfTheOther() {
    let two = layout(a, b).frames(in: iphone)
    let typing = two.typing(in: a, above: 546, window: iphone)

    #expect(typing.panes[a]?.frame == CGRect(x: 0, y: 188, width: 402, height: 350))
    #expect(typing.panes[b]?.frame.maxY == 176)
    #expect(typing.panes[b]?.frame.size == two.panes[b]?.frame.size)
    #expect(typing.panes[b]?.visible == true && typing.gaps.isEmpty)
  }

  @Test func theTopPaneGrowsToTheKeyboardAndTheOtherWaits() {
    let two = layout(a, b).frames(in: iphone)
    let typing = two.typing(in: b, above: 546, window: iphone)

    #expect(typing.panes[b]?.frame == CGRect(x: 0, y: 0, width: 402, height: 538))
    #expect(typing.panes[a]?.frame == two.panes[a]?.frame)
    #expect(typing.panes[a]?.visible == false && typing.gaps.isEmpty)
  }

  @Test func theStripGivesWayToTheTypedPane() {
    let two = layout(a, b)
    let short = two.frames(in: closed).typing(in: a, above: 374, window: closed)

    #expect(short.panes[a]?.frame.minY == 106 && short.panes[a]?.frame.height == 260)
    #expect(short.panes[b]?.frame.maxY == 94)

    let none = two.frames(in: closed).typing(in: a, above: 320, window: closed)

    #expect(none.panes[a]?.frame.minY == 0 && none.panes[a]?.frame.maxY == 312)
    #expect(none.panes[b]?.visible == false)
  }

  @Test func sideBySideOnlyTheTypedPanesHalfChanges() {
    let two = layout(a, b).frames(in: open)
    let alone = two.typing(in: b, above: 405, window: open)

    #expect(alone.panes[b]?.frame.height == 397)
    #expect(alone.panes[a] == two.panes[a] && alone.gaps == two.gaps)

    let four = layout(a, b, c, d)
    let before = four.frames(in: open)
    let below = before.typing(in: b, above: 405, window: open)

    for (pane, place) in before.panes where (place.frame.minX == 0) != (before.panes[b]?.frame.minX == 0) {
      #expect(below.panes[pane] == place)
    }

    #expect(below.panes[b]?.frame.maxY == 397)
    #expect(below.gaps.count == 2 && below.gaps.contains { $0.held })
  }

  @Test func aRowOfPanesMovesTogether() throws {
    let four = layout(a, b, c, d).frames(in: portrait)
    let last = try #require(four.panes.first { $0.value.frame.minY > 0 && $0.value.frame.minX == 0 }?.key)
    let typing = four.typing(in: last, above: 601, window: portrait)
    let below = four.panes.filter { $0.value.frame.minY > 0 }.keys

    #expect(below.count == 2 && typing.gaps.isEmpty)

    for (pane, place) in typing.panes {
      #expect(place.clear == PhonePaneFrame.Clear() && place.visible)
      #expect(below.contains(pane) ? place.frame.minY == 208 && place.frame.maxY == 593 : place.frame.maxY == 196)
    }
  }

  @Test func typingBesideTheClockKeepsThePaneUnderIt() throws {
    let four = layout(a, b, c, d).frames(in: portrait)
    let corner = try #require(four.panes.first { $0.value.frame.minY == 0 && $0.value.frame.minX > 0 }?.key)
    let typing = four.typing(in: corner, above: 601, window: portrait)

    #expect(typing.panes[corner]?.clear == PhonePaneFrame.Clear(top: 83))
    #expect(typing.panes[corner]?.frame.maxY == 593)
  }

  @Test func aPaneAloneOnTheScreenIsLeftToTheSystem() {
    var two = layout(a, b)

    two.fill(a)

    for frames in [two.frames(in: iphone), layout(a).frames(in: iphone)] {
      #expect(frames.typing(in: a, above: 546, window: iphone) == frames)
    }
  }
}
