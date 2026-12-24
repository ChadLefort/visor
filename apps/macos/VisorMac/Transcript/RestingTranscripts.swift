import AppKit
import VisorKit

final class KeptTranscript {
  let scroll: TranscriptScroll
  let controller: TranscriptController
  let parts: AnyObject
  private(set) weak var deck: TranscriptDeck?
  private let seen: WindowVisibility

  init(
    scroll: TranscriptScroll, controller: TranscriptController, parts: AnyObject, seen: WindowVisibility,
    deck: TranscriptDeck
  ) {
    self.scroll = scroll
    self.controller = controller
    self.parts = parts
    self.seen = seen
    self.deck = deck
  }

  var id: ObjectIdentifier { ObjectIdentifier(scroll) }

  func show(seen visible: Bool) {
    see(visible)
    controller.wake()
  }

  func rest() {
    see(false)
    controller.rest()
  }

  func leave() {
    controller.cleanup()
    controller.view.removeFromSuperview()
    controller.removeFromParent()
  }

  private func see(_ visible: Bool) {
    if seen.visible != visible { seen.visible = visible }
  }
}

/// The transcripts of every page that are built but out of view, and those on their way out.
final class RestingTranscripts {
  static let shared = RestingTranscripts()

  private var keep = TranscriptKeep<ObjectIdentifier>()
  private var resting: [ObjectIdentifier: KeptTranscript] = [:]
  private var leaving: [KeptTranscript] = []
  private var draining = false

  private init() { LowMemory.clears { [weak self] in self?.dropAll { _ in true } } }

  /// The transcript the deck kept for a chat, also when it was about to go. One another page kept goes, so a chat's
  /// rows aren't drawn twice.
  func take(_ scroll: TranscriptScroll, for deck: TranscriptDeck) -> KeptTranscript? {
    let id = ObjectIdentifier(scroll)

    keep.wake(id)

    if let kept = resting.removeValue(forKey: id) {
      if kept.deck === deck { return kept }

      dismiss(kept)
    }

    return leaving.firstIndex { $0.id == id && $0.deck === deck }.map { leaving.remove(at: $0) }
  }

  // oxlint-disable-next-line visor/comments -- opening a chat always goes to its latest message
  /// A chat opens at its latest message, so one left further up has none of the rows it needs next.
  func rest(_ transcript: KeptTranscript) {
    transcript.rest()

    guard transcript.controller.following else {
      dismiss(transcript)

      return
    }

    resting[transcript.id] = transcript

    for id in keep.rest(transcript.id) {
      if let gone = resting.removeValue(forKey: id) { dismiss(gone) }
    }
  }

  func dropAll(of deck: TranscriptDeck) { dropAll { $0.deck === deck } }

  func dismiss(_ transcript: KeptTranscript) {
    leaving.append(transcript)

    guard !draining else { return }

    draining = true
    afterCommit { [weak self] in self?.drain() }
  }

  private func dropAll(where goes: (KeptTranscript) -> Bool) {
    for (id, transcript) in resting where goes(transcript) {
      keep.wake(id)
      resting.removeValue(forKey: id)
      dismiss(transcript)
    }
  }

  private func drain() {
    let started = CACurrentMediaTime()

    while CACurrentMediaTime() - started < TranscriptController.slice {
      guard let next = leaving.first else {
        draining = false

        return
      }

      if !next.controller.releaseRow() {
        next.leave()
        leaving.removeFirst()
      }
    }

    DispatchQueue.main.async { [weak self] in self?.drain() }
  }
}
