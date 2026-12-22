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
  @ObservationIgnored private var settling = TypingUnits.SettledScan()
  @ObservationIgnored private var settled = Settled(text: "", length: 0, parts: [])
  @ObservationIgnored private var received = Received(text: "", from: 0, blocks: [])
  private(set) var finished = false
  // oxlint-disable-next-line visor/comments
  // SwiftUI reports a reply that starts off screen only once it comes on, so until then this is nil.
  var visible: Bool?

  init(fresh: Bool) {
    self.fresh = fresh
  }

  struct Frame {
    let shown: String
    let lit: Bool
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

  func waiting(_ text: String, ended: Bool) -> Bool {
    guard let reveal, reveal.text == text else { return true }

    return ended || !reveal.caughtUp
  }

  func finish() {
    if !finished { finished = true }
  }

  struct Settled {
    let text: String
    let length: Int
    let parts: [Part]

    /// What settled at once, which reads the same however much settles after it.
    struct Part: Equatable {
      let text: String
      let first: MarkdownBlock
      let last: MarkdownBlock

      init?(_ text: String) {
        let blocks = MarkdownBlocks.read(text)

        guard let first = blocks.first, let last = blocks.last else { return nil }

        self.text = text
        self.first = first
        self.last = last
      }
    }
  }

  private struct Received {
    let text: String
    let from: Int
    let blocks: [MarkdownBlock]
  }

  /// `shown`'s settled head, and the rest as the blocks `text` has received for it, cut to what has typed.
  /// What has arrived is laid out again only once typing reaches the end of what was, or the head moves on,
  /// so a reply arriving in many small pieces doesn't lay its text out again for each one.
  func typed(_ shown: String, of text: String) -> (head: Settled, tail: String, blocks: [TypedBlock]) {
    let parts = split(shown)
    let laidOut = received.text.utf16.count

    if received.from != parts.head.length || shown.utf16.count >= laidOut || !text.hasPrefix(received.text) {
      let rest = (text as NSString).substring(from: parts.head.length)

      received = Received(text: text, from: parts.head.length, blocks: MarkdownBlocks.read(rest))
    }

    let marked = TypingUnits.withCursor(parts.tail) ?? parts.tail

    return (parts.head, parts.tail, TypedBlocks.read(received.blocks, typed: marked))
  }

  private func split(_ shown: String) -> (head: Settled, tail: String) {
    let offset = TypingUnits.settled(shown, resuming: &settling)
    let cut = Self.index(shown, utf16Offset: offset)

    if offset != settled.length || !shown.hasPrefix(settled.text) {
      let head = String(shown[..<cut])
      let grown = offset > settled.length && head.hasPrefix(settled.text)
      let added = grown ? (head as NSString).substring(from: settled.length) : head
      let part = Settled.Part(added).map { [$0] } ?? []

      settled = Settled(text: head, length: offset, parts: grown ? settled.parts + part : part)
    }

    return (settled, String(shown[cut...]))
  }

  // The first `length` UTF-16 units, short of a letter whose second half hasn't typed yet.
  static func index(_ text: String, utf16Offset length: Int) -> String.Index {
    var end = text.utf16.index(text.startIndex, offsetBy: min(length, text.utf16.count))

    while end.samePosition(in: text.unicodeScalars) == nil { end = text.utf16.index(before: end) }

    return end
  }

  static func prefix(_ text: String, _ length: Int) -> String {
    String(text[..<index(text, utf16Offset: length)])
  }
}

extension EnvironmentValues {
  @Entry var followsLatest = true
  @Entry var typingVisible: Bool?
}

struct LiveTypingRow: View {
  @Environment(TranscriptScroll.self) private var scroll: TranscriptScroll?
  let typing: ReplyTyping
  let text: String
  var images: [ImageAttachment] = []
  var ended = false

  var body: some View {
    TypingReply(typing: typing, text: text, images: images, ended: ended)
      .environment(\.followsLatest, scroll?.atLatest ?? true)
      .environment(\.typingVisible, scroll?.typingVisible)
  }
}

struct TypingReply: View {
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.followsLatest) private var following
  @Environment(\.typingVisible) private var listVisible
  @Environment(\.windowVisibility) private var window
  let typing: ReplyTyping
  let text: String
  var images: [ImageAttachment] = []
  var ended = false

  private var away: Bool {
    if !window.visible { return true }

    if let listVisible { return !listVisible }

    return !following && typing.visible != true
  }

  var body: some View {
    if still {
      AssistantMessage(text: text, images: ended ? images : [])
    } else {
      // Finishing pauses the timeline rather than removing it: one removed from inside its own update
      // kept running its frames for as long as the conversation stayed open.
      TimelineView(
        .animation(
          minimumInterval: 1.0 / 30,
          paused: typing.finished || away || !typing.waiting(text, ended: ended))
      ) { context in
        if typing.finished || away && ended {
          AssistantMessage(text: text, images: ended ? images : [])
        } else {
          let frame = typing.frame(text, ended: ended, at: context.date)

          if frame.over {
            AssistantMessage(text: text, images: images).onAppear { typing.finish() }
          } else {
            TypedReply(text: text, shown: frame.shown, lit: frame.lit, typing: typing)
          }
        }
      }
      // oxlint-disable-next-line visor/comments
      // A threshold is a share of the view's own height, so a reply many screens tall never passes it;
      // the reply types at its end, so the end is what has to be on screen.
      .overlay(alignment: .bottom) {
        if listVisible == nil {
          Color.clear.frame(height: 1).onScrollVisibilityChange(threshold: 0.01) {
            if typing.visible != $0 { typing.visible = $0 }
          }
        }
      }
      .onChange(of: away && ended, initial: true) {
        if away && ended { typing.finish() }
      }
    }
  }
}

private struct SettledReplyPart: View, Equatable {
  let text: String

  var body: some View {
    MarkdownText(text: text, images: .local, plain: true)
  }
}

// The reply so far beside Visor's mark, as `AssistantMessage` lays it out. Its head, the blocks before
// its last blank line, stays the same as the reply grows, so each part of it is read once. The rest lays out as received and draws as typed.
private struct TypedReply: View {
  let text: String
  let shown: String
  let lit: Bool
  let typing: ReplyTyping

  var body: some View {
    let typed = typing.typed(shown, of: text)

    AssistantRow {
      VStack(alignment: .leading, spacing: 0) {
        if ProseLook.namesVisor { AssistantName(name: "Visor").padding(.bottom, 12) }

        ForEach(Array(typed.head.parts.enumerated()), id: \.offset) { index, part in
          SettledReplyPart(text: part.text).equatable()
            .padding(.top, Self.gap(after: index == 0 ? nil : typed.head.parts[index - 1].last, before: part.first))
        }

        MarkdownText(text: typed.tail, typed: TypedMarkdown(blocks: typed.blocks, lit: lit), images: .local)
          .padding(.top, Self.gap(after: typed.head.parts.last?.last, before: typed.blocks.first?.block))
      }
    }
  }

  private static func gap(after last: MarkdownBlock?, before first: MarkdownBlock?) -> CGFloat {
    guard let last, let first else { return 0 }

    return MarkdownText.gap(after: last, before: first)
  }
}

struct ThinkingRow<Avatar: View>: View {
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.windowVisibility) private var window
  let assistantName: String
  let since: Date?
  let retrying: Bool
  let avatar: Avatar
  @State private var started = Date.now
  @State private var visible = true

  init(
    assistantName: String = "Visor", since: Date? = nil, retrying: Bool = false, @ViewBuilder avatar: () -> Avatar
  ) {
    self.assistantName = assistantName
    self.since = since
    self.retrying = retrying
    self.avatar = avatar()
  }

  var body: some View {
    let label = ThinkingLabel.label(retrying: retrying)
    let shimmers = !still && !retrying

    HStack(spacing: 12) {
      avatar.frame(width: 26)

      TimelineView(.animation(minimumInterval: shimmers ? 1.0 / 30 : 1, paused: !visible || !window.visible)) {
        context in
        HStack(spacing: 8) {
          Text(assistantName).font(ChatFont.subheadline.weight(.semibold)).foregroundStyle(Palette.text)

          Text(label)
            .foregroundStyle(Palette.muted)
            .overlay(alignment: .leading) {
              if shimmers { shimmer(label, at: context.date.timeIntervalSince(started)) }
            }
            .font(ChatFont.subheadline)

          LoadingRing(size: .mini)

          if let since {
            Text(ThinkingLabel.elapsed(max(0, Int(context.date.timeIntervalSince(since)))))
              .font(ChatFont.caption)
              .foregroundStyle(Palette.dim)
              .monospacedDigit()
          }
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .onScrollVisibilityChange(threshold: 0.01) { visible = $0 }
    // Read once as what it is; the time counting up would be read out every second.
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(assistantName) \(label)")
  }

  private func shimmer(_ label: String, at seconds: Double) -> Text {
    label.enumerated().reduce(Text("")) { text, letter in
      let opacity = ThinkingLabel.shimmer(letter: letter.offset, at: seconds)

      return Text("\(text)\(Text(String(letter.element)).foregroundStyle(Palette.text.opacity(opacity)))")
    }
  }
}

extension ThinkingRow where Avatar == MascotMark {
  init(activity: ResponseActivity, assistantName: String = "Visor") {
    self.init(
      assistantName: assistantName, since: activity.since.flatMap(ISO8601.date), retrying: activity.retryAt != nil,
      avatar: { MascotMark() })
  }
}
