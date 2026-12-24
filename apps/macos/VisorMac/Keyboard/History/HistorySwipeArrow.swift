import QuartzCore

extension HistorySwipeStageView {
  func beginArrow(direction: HistoryDirection, reduceMotion: Bool) {
    finishPendingCommitIfNeeded()
    CATransaction.begin()
    CATransaction.setDisableActions(true)

    for layer in [backdropLayer, underClipLayer, shadowLayer, topSheetLayer] { layer.isHidden = true }

    CATransaction.commit()
    mode = .arrow(ArrowState(direction: direction, reduceMotion: reduceMotion))
    showStage()
  }

  func follow(_ state: ArrowState, rawTranslation: CGFloat, armed: Bool) {
    var next = state

    next.gap = max(0, rawTranslation * state.direction.sign)
    next.armed = armed
    mode = .arrow(next)
    applyArrow(next, left: 1)
  }

  func finish(_ state: ArrowState, commit: Bool) {
    var next = state

    next.leaving = ArrowState.Leaving(started: nil, stays: commit || state.reduceMotion)
    mode = .arrow(next)
    startLink()
  }

  func leaveArrow(_ state: ArrowState, at now: CFTimeInterval) {
    guard var leaving = state.leaving else { return }

    let started = leaving.started ?? now
    let part = min(max(0, now - started) / DeskMotion.fast, 1)

    if part >= 1 { return tearDown() }

    var next = state

    leaving.started = started
    next.leaving = leaving
    mode = .arrow(next)
    applyArrow(next, left: pow(1 - part, 3))
  }

  private func applyArrow(_ state: ArrowState, left: CGFloat) {
    let stays = state.leaving?.stays == true

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    updateFallbackChevron(
      direction: state.direction, gap: stays ? state.gap : state.gap * left, armed: state.armed,
      still: state.reduceMotion)

    if stays { chevronLayer.opacity *= Float(left) }

    CATransaction.commit()
  }
}
