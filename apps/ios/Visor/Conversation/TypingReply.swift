import Observation
import SwiftUI
import VisorKit

/// One reply's typing, which the conversation keeps under the reply's live key, so it carries on
/// from the streaming text into the stored message rather than drawing it again.
@Observable
final class ReplyTyping {
  @ObservationIgnored private let fresh: Bool
  @ObservationIgnored private var reveal: Reveal?
  @ObservationIgnored private var doneAt: Double?
  @ObservationIgnored private var head: (text: String, last: MarkdownText.Block?) = ("", nil)
  /// Whether the cursor has gone and the stored message shows in the reply's place.
  private(set) var finished = false

  init(fresh: Bool) {
    self.fresh = fresh
  }

  struct Frame {
    let shown: String
    /// Whether the cursor is lit; it blinks once all of a finished reply shows.
    let lit: Bool
    /// Whether the cursor has gone, for the stored message to take the reply's place.
    let over: Bool
  }

  /// What shows at `date`, typed on from the last frame. Called as the timeline draws, so it keeps
  /// its steps out of observation.
  func frame(_ text: String, ended: Bool, at date: Date) -> Frame {
    let now = date.timeIntervalSinceReferenceDate * 1000
    var next = reveal ?? Reveal(text, shown: fresh ? 0 : text.utf16.count, ended: ended)

    if next.text != text { next = next.following(text, ended: ended) }

    next = next.step(now, ended: ended)
    reveal = next

    let shown = Self.prefix(text, next.shown)

    guard ended && next.caughtUp else { return Frame(shown: shown, lit: true, over: false) }

    let since = doneAt ?? now

    doneAt = since

    let lit = Reveal.cursorLit(after: now - since)

    return Frame(shown: shown, lit: lit ?? false, over: lit == nil)
  }

  /// Whether there's more to type, or a cursor to blink out, so the timeline keeps drawing.
  func waiting(_ text: String, ended: Bool) -> Bool {
    guard let reveal, reveal.text == text else { return true }

    return ended || !reveal.caughtUp
  }

  func finish() {
    if !finished { finished = true }
  }

  /// The gap between the settled head and the tail still typing, as one `MarkdownText` would space
  /// them, with the head's last block read again only when the head grows.
  func gap(_ headText: String, _ tail: String) -> CGFloat {
    if head.text != headText { head = (headText, MarkdownText.blocks(headText).last) }

    guard let last = head.last, let first = MarkdownText.blocks(tail).first else { return 0 }

    // One MarkdownText joins a list or quote that goes on after a blank line, so the halves sit as
    // its items or lines do.
    switch (last, first) {
    case (.list, .list): return 6
    case (.quote, .quote): return 5
    default: return MarkdownText.gap(after: last, before: first)
    }
  }

  // The first `length` UTF-16 units, short of a letter whose second half hasn't typed yet.
  static func prefix(_ text: String, _ length: Int) -> String {
    var end = text.utf16.index(text.startIndex, offsetBy: min(length, text.utf16.count))

    while end.samePosition(in: text.unicodeScalars) == nil { end = text.utf16.index(before: end) }

    return String(text[..<end])
  }
}

/// A reply typing out a letter at a time at an even pace as it arrives, as the web's
/// `LiveReplyMessage` does, with the accent block after its newest letter. Once all of it shows and
/// the cursor has blinked out, the stored message takes its place. With Reduce Motion it all shows
/// at once, with no cursor.
struct TypingReply: View {
  @Environment(\.accessibilityReduceMotion) private var still
  let typing: ReplyTyping
  let text: String
  var images: [ImageAttachment] = []
  /// Whether this is the stored message, so nothing more is coming.
  var ended = false

  var body: some View {
    if still || typing.finished {
      AssistantMessage(text: text, images: ended ? images : [])
    } else {
      TimelineView(.animation(paused: !typing.waiting(text, ended: ended))) { context in
        let frame = typing.frame(text, ended: ended, at: context.date)

        if frame.over {
          AssistantMessage(text: text, images: images).onAppear { typing.finish() }
        } else {
          TypedReply(shown: frame.shown, lit: frame.lit, typing: typing)
        }
      }
    }
  }
}

// The reply so far beside Visor's mark, as `AssistantMessage` lays it out. Its head, the blocks before
// its last blank line, stays the same as the reply grows, so only the tail is read again each frame.
private struct TypedReply: View {
  let shown: String
  let lit: Bool
  let typing: ReplyTyping

  var body: some View {
    let head = ReplyTyping.prefix(shown, TypingUnits.settled(shown))
    let tail = String(shown.unicodeScalars.dropFirst(head.unicodeScalars.count))

    HStack(alignment: .top, spacing: 12) {
      SentinelMark().frame(width: 26).padding(.top, 1)

      VStack(alignment: .leading, spacing: 0) {
        if !head.isEmpty { MarkdownText(text: head, images: .local) }

        MarkdownText(text: TypingUnits.withCursor(tail) ?? tail, cursor: lit, images: .local)
          .padding(.top, head.isEmpty ? 0 : typing.gap(head, tail))
      }
    }
  }
}

/// What shows before any of a reply does, as the web's `WorkingMessage`: Visor's mark and name, a
/// shimmer running through "thinking" (still while retrying, or with Reduce Motion), the streaming
/// dot and how long it's been.
struct ThinkingRow: View {
  @Environment(\.accessibilityReduceMotion) private var still
  let activity: ResponseActivity
  @State private var started = Date.now

  var body: some View {
    let retrying = activity.retryAt != nil
    let label = ThinkingLabel.label(retrying: retrying)
    let since = activity.since.flatMap(ISO8601.date)
    let shimmers = !still && !retrying

    HStack(alignment: .center, spacing: 12) {
      SentinelMark().frame(width: 26)

      // Once a second is enough for the time; the shimmer needs every frame.
      TimelineView(.animation(minimumInterval: shimmers ? nil : 1)) { context in
        HStack(spacing: 8) {
          Text("Visor").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)

          Text(label)
            .foregroundStyle(Palette.muted)
            .overlay(alignment: .leading) {
              if shimmers { shimmer(label, at: context.date.timeIntervalSince(started)) }
            }
            .font(.subheadline)

          Circle().fill(Palette.accent).frame(width: 4, height: 4)

          if let since {
            Text(ThinkingLabel.elapsed(max(0, Int(context.date.timeIntervalSince(since)))))
              .font(.caption)
              .foregroundStyle(Palette.dim)
              .monospacedDigit()
          }
        }
      }
    }
    // Read once as what it is; the time counting up would be read out every second.
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Visor \(label)")
  }

  // Each letter in the text colour over the muted label, coming and going a little after the one before.
  private func shimmer(_ label: String, at seconds: Double) -> Text {
    label.enumerated().reduce(Text("")) { text, letter in
      let opacity = ThinkingLabel.shimmer(letter: letter.offset, at: seconds)

      return Text("\(text)\(Text(String(letter.element)).foregroundStyle(Palette.text.opacity(opacity)))")
    }
  }
}
