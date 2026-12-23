import AppKit
import QuartzCore
import VisorKit

struct PaneCanvasTurn {
  let id = UUID()
  let leaving: [PaneContainerView]
  var rule: PaneTurn
}

extension PaneCanvasView {
  var opening: Bool { turn?.rule.shown == false }

  var tabOnScreen: String? { opening ? nil : workspace?.id }

  func turnsAtOnce(to next: PaneWorkspace) -> Bool {
    !seen || bounds.isEmpty || (!opening && next.panes.contains(where: shows))
  }

  func leaves(_ host: PaneContainerView) -> Bool { turn?.leaving.contains(host) == true }

  func takeShown(of workspace: PaneWorkspace) -> [PaneContainerView] {
    if let turn, opening {
      self.turn = nil
      finish()

      return turn.leaving
    }

    finish()

    return workspace.panes.compactMap { hosts[$0] }.filter { $0.superview === self && !$0.isHidden }
  }

  // oxlint-disable-next-line visor/comments -- Chromium blanks a page the moment its view leaves the window, ahead of this app's next frame
  /// The panes of the tab that opens are laid out and drawn unseen while the tab before stays in the window. A tab
  /// with a pane that is on screen already is shown at once.
  func turn(to next: PaneWorkspace, leaving: [PaneContainerView], carries: Bool) {
    let turn = PaneCanvasTurn(leaving: leaving, rule: PaneTurn(shown: carries))
    let panes = next.panes.compactMap { hosts[$0] }

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    self.turn = turn
    place(next)

    for host in panes { host.layoutSubtreeIfNeeded() }

    if carries { fadeLeaving() }

    CATransaction.commit()

    if !carries {
      for page in panes.flatMap(BrowserTabHost.pages) {
        self.turn?.rule.expectPage()

        Task { [weak self] in
          await page.draws?()

          if self?.turn?.id == turn.id { self?.turn?.rule.pageDrew() }
        }
      }
    }

    link = displayLink(target: self, selector: #selector(turnTick))
    link?.add(to: .main, forMode: .common)
  }

  @objc private func turnTick(_ displayLink: CADisplayLink) {
    switch turn?.rule.step(at: displayLink.timestamp) {
    case .shows:
      // oxlint-disable-next-line visor/comments -- an explicit CATransaction goes out before SwiftUI has drawn, and the tab bar has to change in the same frame
      if let workspace { place(workspace) }

      fadeLeaving()
      store.followBar()
    case .ends: finish()
    case .waits, nil: break
    }
  }

  // oxlint-disable-next-line visor/comments -- AppKit ends a gesture whose view leaves the window
  /// A pane dragged onto another tab stays in the window unseen until it is let go, so its drag goes on.
  func endTurn() {
    guard let turn else { return }

    self.turn = nil

    let dragged = PaneDrag.shared.item?.pane

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    if let workspace { place(workspace) }

    for host in turn.leaving {
      if host.pane == dragged, hosts[host.pane] === host { host.alphaValue = 0 } else { remove(host) }
    }

    CATransaction.commit()
  }

  private func fadeLeaving() {
    for host in turn?.leaving ?? [] { host.layer?.opacity = 0 }
  }
}
