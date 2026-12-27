import CoreGraphics
import Testing

@testable import VisorKit

struct PhonePaneLayoutTests {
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
    fold: PhoneFold(middle: 475.5, clearance: 20, bent: false))

  private func layout(_ panes: PaneID...) -> PhonePaneLayout {
    var layout = PhonePaneLayout(pane: panes[0])

    for pane in panes.dropFirst() { layout.add(pane) }

    return layout
  }

  @Test func onePaneHasTheWholeWindowEverywhere() {
    for window in [iphone, closed, open, portrait] {
      let frames = layout(a).frames(in: window)

      #expect(frames.panes == [a: PhonePaneFrame(frame: CGRect(origin: .zero, size: window.size), visible: true)])
      #expect(frames.gaps.isEmpty)
    }
  }

  @Test func anIPhoneHoldsTwoAndAnOpenDuoFour() {
    #expect([iphone, closed, open, portrait].map(\.most) == [2, 2, 4, 4])
    #expect(layout(a).canAdd(most: 2))
    #expect(!layout(a, b).canAdd(most: 2))
    #expect(layout(a, b, c).canAdd(most: 4))
    #expect(!layout(a, b, c, d).canAdd(most: 4))
  }

  @Test func aNewPaneTakesTheTopAndTheFocus() {
    let two = layout(a, b)
    let frames = two.frames(in: iphone)

    #expect(two.panes == [b, a])
    #expect(two.focused == b)
    #expect(frames.panes[b]?.frame == CGRect(x: 0, y: 0, width: 402, height: 431))
    #expect(frames.panes[a]?.frame == CGRect(x: 0, y: 443, width: 402, height: 431))
    #expect(frames.gaps.map(\.divider.frame) == [CGRect(x: 0, y: 431, width: 402, height: 12)])
  }

  @Test func aNewPaneOpensOnTheHalfItIsLetGoOver() throws {
    let top = try #require(layout(a).dropping(b, at: CGPoint(x: 200, y: 80), in: iphone))
    let bottom = try #require(layout(a).dropping(b, at: CGPoint(x: 200, y: 700), in: iphone))
    let right = try #require(layout(a).dropping(b, at: CGPoint(x: 700, y: 80), in: open))

    #expect(top.panes == [b, a] && bottom.panes == [a, b] && right.panes == [a, b])
    #expect(bottom.focused == b)
    #expect(layout(a).dropping(b, at: CGPoint(x: 201, y: 437), in: iphone) == nil)
  }

  @Test func aPaneLetGoOverAnotherTakesItsPlace() throws {
    let two = layout(a, b)
    let moved = try #require(two.dropping(b, at: CGPoint(x: 200, y: 700), in: iphone))

    #expect(moved.panes == [a, b])
    #expect(moved.focused == b)
    #expect(two.dropping(b, at: CGPoint(x: 200, y: 80), in: iphone) == nil)
    #expect(two.dropping(b, at: CGPoint(x: 200, y: 437), in: iphone) == nil)
  }

  @Test func aPaneTakenOrThrownOffASideCloses() {
    let two = layout(a, b)
    let middle = CGPoint(x: 200, y: 80)
    let closed = two.dropping(b, at: CGPoint(x: 395, y: 80), in: iphone)
    let thrown = two.dropping(b, at: middle, heading: CGPoint(x: -120, y: 100), in: iphone)

    #expect(closed?.panes == [a] && thrown?.panes == [a])
    #expect(two.dropping(b, at: middle, heading: CGPoint(x: 330, y: 80), in: iphone) == nil)
    #expect(two.dropping(b, at: middle, heading: CGPoint(x: 480, y: 500), in: iphone) == nil)
    #expect(layout(a).dropping(b, at: CGPoint(x: 395, y: 80), in: iphone) == nil)
  }

  @Test func panesStopShortOfTheSideColumn() {
    #expect(open.column == CGRect(x: 870, y: 0, width: 81, height: 669))
    #expect(open.area == CGRect(x: 0, y: 0, width: 858, height: 669))
    #expect(iphone.column == nil && portrait.column == nil)

    let left = PhoneWindow(size: CGSize(width: 951, height: 669), leading: 84)

    #expect(left.column == CGRect(x: 0, y: 0, width: 81, height: 669))
    #expect(left.area == CGRect(x: 93, y: 0, width: 858, height: 669))
  }

  @Test func theFirstGapSitsOnTheFoldWhateverItsShare() throws {
    for window in [open, portrait] {
      var two = layout(a, b)

      two.resize(try #require(two.frames(in: iphone).gaps.first), to: 0.3)

      let gap = try #require(two.frames(in: window).gaps.first)

      #expect(gap.held && gap.stops.isEmpty)
      #expect(abs(gap.divider.middle - 475.5) <= 0.5)
      #expect(gap.divider.axis == (window.isWide ? .row : .column))
    }
  }

  @Test func theThirdAndFourthPanesMakeAtMostTwoByTwo() {
    var three = layout(a, b)

    three.focus(a)
    three.add(c)

    #expect(three.panes == [b, c, a])

    three.focus(c)
    three.add(d)

    #expect(three.panes == [d, b, c, a])

    let frames = three.frames(in: open).panes

    #expect(frames[d]?.frame.minX == 0 && frames[d]?.frame.minY == 0)
    #expect(frames[b]?.frame.minX == 0 && frames[b]?.frame.maxY == 669)
    #expect(frames[c]?.frame.minY == 0 && frames[c]?.frame.maxX == 858)
    #expect(frames[a]?.frame.maxX == 858 && frames[a]?.frame.maxY == 669)
    #expect(frames.values.allSatisfy { $0.frame.width >= 320 && $0.frame.height >= 200 })
  }

  @Test func turningTheDuoKeepsEachPaneInItsPlace() {
    let four = layout(a, b, c, d)
    let sideways = four.frames(in: open)
    let upright = four.frames(in: portrait)

    #expect(sideways.gaps.map(\.id) == upright.gaps.map(\.id))

    for pane in four.panes {
      let wide = sideways.panes[pane]?.frame ?? .zero
      let tall = upright.panes[pane]?.frame ?? .zero

      #expect((wide.minX == 0) == (tall.minY == 0) && (wide.minY == 0) == (tall.minX == 0))
    }
  }

  @Test func aClosedDuoShowsTheTwoUsedLastAndKeepsTheRest() {
    var four = layout(a, b, c, d)

    four.focus(a)
    four.focus(b)

    #expect(Set(four.shown(most: 2)) == [a, b])
    #expect(Set(four.waiting(most: 2)) == [c, d])

    let frames = four.frames(in: closed)

    #expect(frames.panes.count == 4 && frames.gaps.count == 1)
    #expect(frames.panes[c]?.visible == false && frames.panes[a]?.visible == true)
    #expect(four.waiting(most: 4).isEmpty)

    four.bringUpWaiting(most: 2)

    #expect(Set(four.shown(most: 2)) == [c, d])

    four.bringUpWaiting(most: 2)

    #expect(Set(four.shown(most: 2)) == [a, b])
    #expect(four.focused == b)
  }

  @Test func oneWaitingPaneReplacesTheOneUsedLongestAgo() {
    var three = layout(a, b, c)

    three.focus(a)
    three.bringUpWaiting(most: 2)

    #expect(Set(three.shown(most: 2)) == [a, b])
  }

  @Test func closingGoesBackToThePaneUsedBeforeAndNeverTheLast() {
    var two = layout(a, b)

    two.fill(b)

    let closed = two.close(b)
    let last = two.close(a)

    #expect(closed && !last)
    #expect(two.focused == a && two.filled == nil)
  }

  @Test func closingTheCoveredPanesLeavesTheFilledOne() {
    var two = layout(a, b)
    var four = layout(a, b, c, d)

    #expect(two.covered.isEmpty)

    two.fill(a)
    four.fill(b)
    two.closeCovered()
    four.closeCovered()

    #expect(two.panes == [a] && two.filled == nil && two.focused == a)
    #expect(four.panes == [b] && four.filled == nil && four.focused == b)
  }

  @Test func closingAHalfTurnsTheOtherIntoTheWholeLayout() {
    var four = layout(a, b, c)

    four.focus(b)

    #expect(four.panes == [c, b, a])

    let closed = four.close(a)

    #expect(closed)

    let frames = four.frames(in: iphone).panes

    #expect(frames[c]?.frame.width == 402 && frames[b]?.frame.width == 402)
    #expect(PhonePaneLayout(four.workspace) == four)
  }

  @Test func fillingHidesTheOthersWithoutResizingThem() {
    var two = layout(a, b)
    let before = two.frames(in: iphone)

    two.fill(a)

    let filled = two.frames(in: iphone)

    #expect(filled.panes[a] == PhonePaneFrame(frame: CGRect(x: 0, y: 0, width: 402, height: 874), visible: true))
    #expect(filled.panes[b]?.frame == before.panes[b]?.frame)
    #expect(filled.panes[b]?.visible == false && filled.gaps.isEmpty)

    two.focus(b)

    #expect(two.filled == b)

    two.showAll()

    #expect(two.frames(in: iphone) == before)
  }

  @Test func swappingKeepsEachPanesSizeAndTheFocus() throws {
    var two = layout(a, b)

    two.resize(try #require(two.frames(in: iphone).gaps.first), to: 1.0 / 3)

    let before = two.frames(in: iphone).panes

    two.swap(try #require(two.frames(in: iphone).gaps.first))

    let after = two.frames(in: iphone).panes

    #expect(two.panes == [a, b] && two.focused == b)
    #expect(abs((after[a]?.frame.height ?? 0) - (before[a]?.frame.height ?? 0)) <= 1)
  }

  @Test func swappingTwoOfFourOnAClosedDuoSwapsJustThose() throws {
    var four = layout(a, b, c, d)

    four.focus(a)

    let shown = four.shown(most: 2)

    four.swap(try #require(four.frames(in: closed).gaps.first))

    #expect(four.shown(most: 2) == shown.reversed())
    #expect(four.focused == a)
    #expect(Set(four.panes) == [a, b, c, d])
  }

  @Test func aDragSettlesAtAStopOrFills() throws {
    let two = layout(a, b)
    let gap = try #require(two.frames(in: iphone).gaps.first)

    #expect(gap.stops.count == 3)
    #expect(gap.release(at: 0.45) == .stop(0.5))
    #expect(gap.release(at: 0.3) == .stop(1.0 / 3))
    #expect(gap.release(at: 0.2) == .fill(a))
    #expect(gap.release(at: 0.8) == .fill(b))
    #expect(gap.share(at: 437) == 0.5)

    let held = try #require(two.frames(in: open).gaps.first)

    #expect(held.release(at: 0.4) == .back)
    #expect(held.release(at: 0.1) == .fill(a))
  }

  @Test func gapsInsideAHalfStopOnlyWherePanesFit() throws {
    let four = layout(a, b, c, d)
    let sideways = four.frames(in: open).gaps
    let stops = sideways.filter { !$0.held }.map(\.stops)
    let upright = four.frames(in: portrait).gaps.filter { !$0.held }.map(\.stops)
    let thirds: [Double] = [1.0 / 3, 0.5, 2.0 / 3]

    #expect(stops == [thirds, thirds])
    #expect(upright == [[0.5], [0.5]])

    let held = sideways.first { $0.held }
    let middle = try #require(held)

    #expect(middle.before == nil && middle.after == nil)
    #expect(middle.release(at: 0.05) == .back)
  }

  @Test func onlyABentFoldClearsWhatIsBesideIt() {
    let four = layout(a, b, c, d)
    var bent = open

    bent.fold?.bent = true

    let flat = four.frames(in: open)
    let folded = four.frames(in: bent)

    #expect(flat.panes.values.allSatisfy { $0.clear == PhonePaneFrame.Clear() })

    for (pane, frame) in folded.panes {
      let left = frame.frame.minX == 0

      #expect(frame.frame == flat.panes[pane]?.frame)
      #expect(frame.clear == PhonePaneFrame.Clear(leading: left ? 0 : 14, trailing: left ? 14 : 0))
    }
  }

  @Test func onlyThePaneBesideTheClockStartsUnderIt() throws {
    let upright = layout(a, b, c, d).frames(in: portrait).panes.values
    let corner = try #require(upright.first { $0.frame.minY == 0 && $0.frame.maxX == portrait.size.width })

    #expect(corner.clear == PhonePaneFrame.Clear(top: 83))
    #expect(upright.filter { $0.clear == PhonePaneFrame.Clear() }.count == 3)

    for window in [iphone, portrait] {
      #expect(layout(a, b).frames(in: window).panes.values.allSatisfy { $0.clear == PhonePaneFrame.Clear() })
    }
  }

  @Test func aStoredLayoutThatIsNotHalvesIsRefused() {
    let four = layout(a, b, c, d)
    let row = PaneNode.split(axis: .row, children: [.leaf(a), .leaf(b)], shares: [0.5, 0.5])
    let three = PaneNode.split(axis: .column, children: [.leaf(a), .leaf(b), .leaf(c)], shares: [0.3, 0.3, 0.4])

    #expect(PaneWorkspace(root: row, focused: a).flatMap(PhonePaneLayout.init) == nil)
    #expect(PaneWorkspace(root: three, focused: a).flatMap(PhonePaneLayout.init) == nil)
    #expect(PhonePaneLayout(four.workspace) == four)
  }
}
