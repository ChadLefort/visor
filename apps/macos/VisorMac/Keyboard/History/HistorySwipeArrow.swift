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

  func updateArrow(rawTranslation: CGFloat, armed: Bool) {
    guard case .arrow(var state) = mode else { return }

    state.gap = max(0, rawTranslation * state.direction.sign)
    state.armed = armed
    mode = .arrow(state)
    applyArrow(state, left: 1)
  }

  func finishArrow(commit: Bool) {
    guard case .arrow(var state) = mode else { return }

    state.leaving = ArrowState.Leaving(started: nil, stays: commit || state.reduceMotion)
    mode = .arrow(state)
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
