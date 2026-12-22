import SwiftUI
import VisorKit

#if os(macOS)
  import AppKit
#endif

struct TerminalChatTranscript: View {
  let model: TerminalChatModel
  let assistantName: String
  let onAsk: (String) -> Void
  let onSendNow: () async -> Void
  let onOpenTerminal: () -> Void
  let onPickSession: () -> Void
  let onTap: () -> Void

  @State private var place = TerminalChatPlace()
  @State private var userScrolling = false

  private let latest = "terminal-chat-latest"
  private static let gap: CGFloat = 18
  private static let bottom: CGFloat = 12

  private var tailSignature: String {
    let lastId = model.items.last?.id ?? ""
    let thinking = model.snapshot?.showsThinking ?? false

    return "\(model.items.count):\(lastId):\(thinking):\(model.snapshot?.waiting.count ?? 0)"
  }

  var body: some View {
    ScrollViewReader { proxy in
      scroller
        .onChange(of: tailSignature) { _, _ in
          if place.atLatest && !userScrolling && !model.loadingEarlier {
            proxy.scrollTo(latest, anchor: .bottom)
          }
        }
        .overlay(alignment: .bottom) {
          Group {
            if !place.atLatest {
              LatestButton { withAnimation(.snappy) { proxy.scrollTo(latest, anchor: .bottom) } }
                .buttonStyle(.plain)
                .frame(maxWidth: .infinity, alignment: .trailing)
                .chatColumn()
                .padding(.bottom, 12)
            }
          }
          .animation(.snappy, value: place.atLatest)
        }
    }
  }

  private var scroller: some View {
    ScrollView {
      // Eager VStack avoids SwiftUI's LazyVStack blank-viewport bug when images, keyboards, or
      // attachment trays resize the safe area while new messages arrive, and keeps scrollTo exact.
      VStack(alignment: .leading, spacing: Self.gap) {
        content

        Color.clear.frame(height: 1).id(latest)
      }
      .chatColumn()
      .padding(.top, model.snapshot?.subagents.isEmpty == false ? 52 : 12)
      .padding(.bottom, Self.bottom)
      .background { EarlierPageKeeper(pages: model.earlierPages) }
      // A page lands still, even when its snapshot also changes something the chat animates.
      .transaction(value: model.earlierPages) { $0.animation = nil }
    }
    .id(model.snapshot == nil)
    .defaultScrollAnchor(.bottom, for: .initialOffset)
    .defaultScrollAnchor(.bottom, for: .alignment)
    .defaultScrollAnchor(place.atLatest ? .bottom : .top, for: .sizeChanges)
    .scrollDismissesKeyboard(.immediately)
    .scrollEdgeFades()
    .overlay {
      if model.connecting {
        TranscriptGhost(gap: Self.gap, named: false).chatColumn().padding(.bottom, Self.bottom + Self.gap + 1)
      }
    }
    .simultaneousGesture(TapGesture().onEnded { onTap() })
    .onScrollPhaseChange { _, phase in
      if phase == .interacting {
        userScrolling = true
      } else if phase == .idle {
        userScrolling = false
      }
    }
    .onScrollGeometryChange(for: TerminalChatPlace.self) { geometry in
      TerminalChatPlace(geometry, ahead: TerminalChatLimits.server.loadAheadScreens)
    } action: { _, next in
      place = next

      if next.nearStart { model.loadEarlier() }
    }
    .overlay(alignment: .topTrailing) {
      if let snapshot = model.snapshot, !snapshot.subagents.isEmpty {
        TerminalAgentSwitcher(agents: snapshot.subagents, shownId: snapshot.agentId, onSelect: model.selectAgent)
          .padding(.trailing, 12)
          .padding(.top, 8)
          .opacity(userScrolling ? 0 : 1)
          .animation(.easeOut(duration: 0.18), value: userScrolling)
      }
    }
    .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: model.status.trouble) { model.reconnect() } }
    .keepsTranscriptRows()
  }

  @ViewBuilder
  private var content: some View {
    if let error = model.error, model.snapshot == nil {
      ContentUnavailableView {
        Label("Chat view unavailable", systemImage: "exclamationmark.triangle")
      } description: {
        Text(error)
      } actions: {
        #if os(macOS)
          Button("Try again") { model.reconnect() }.buttonStyle(BoardButtonStyle(prominent: true))
        #else
          Button("Try again") { model.reconnect() }.glassButton(prominent: true)
        #endif
      }
      .padding(.top, 40)
    } else if let snapshot = model.snapshot {
      if model.canLoadEarlier || model.loadingEarlier {
        // As tall loading or not, so the rows under it stay put as a page starts and stops loading.
        Color.clear
          .frame(height: 20)
          .overlay {
            if model.loadingEarlier {
              MascotDashes(color: Palette.muted).accessibilityLabel("Loading earlier messages")
            }
          }
      }

      if model.items.isEmpty {
        TerminalChatEmpty(
          snapshot: snapshot, onOpenTerminal: onOpenTerminal, onPickSession: onPickSession)
      } else {
        let latestArtifacts = snapshot.latestArtifacts

        ForEach(model.items) { item in
          TerminalChatRow(
            item: item, assistantName: assistantName, mark: snapshot.mark,
            artifacts: item.claudeArtifacts(latest: latestArtifacts), onAsk: onAsk
          )
          .equatable()
          .id(item.id)
        }
      }

      if snapshot.showsThinking {
        ThinkingRow(assistantName: assistantName) {
          TerminalAgentMark(mark: snapshot.mark, size: 18)
        }
      }

      TerminalChatWaiting(snapshot: snapshot, onSendNow: onSendNow)
    }
  }
}

/// Where the reader is, as far as the chat acts on it. Kept to what decides something, so scrolling
/// changes it only at those edges rather than on every frame.
private struct TerminalChatPlace: Equatable {
  private(set) var atLatest = true
  private(set) var nearStart = false
  private var contentHeight: CGFloat = 0

  init() {}

  init(_ geometry: ScrollGeometry, ahead screens: Int) {
    let visible = geometry.visibleRect

    contentHeight = geometry.contentSize.height
    atLatest = contentHeight <= visible.height + 24 || contentHeight - visible.maxY <= 80
    nearStart = visible.minY <= visible.height * CGFloat(screens)
  }
}

private struct TerminalChatRow: View, Equatable {
  let item: TimelineItem
  let assistantName: String
  let mark: String
  let artifacts: [ClaudeArtifact]
  let onAsk: (String) -> Void

  // The ask action always drafts into the same composer, so it never makes two rows differ.
  static func == (lhs: Self, rhs: Self) -> Bool {
    lhs.item == rhs.item && lhs.assistantName == rhs.assistantName && lhs.mark == rhs.mark
      && lhs.artifacts == rhs.artifacts
  }

  var body: some View {
    switch item {
    case .batch(_, let calls):
      ToolBatchView(calls: calls, onAsk: onAsk)
    case .tool(let call):
      if !artifacts.isEmpty {
        VStack(alignment: .leading, spacing: 8) {
          StandaloneTool(call: call, onAsk: onAsk)
          artifactCards
        }
      } else {
        StandaloneTool(call: call, onAsk: onAsk)
      }
    case .message(let message):
      switch message.role {
      case .user:
        if let shell = message.shell {
          ShellMessage(shell: shell)
        } else if message.isReport {
          NoteMessage(message: message, sender: assistantName)
        } else {
          UserBubble(message: message)
        }
      case .assistant:
        if let thinking = message.thinking {
          ThinkingTrace(id: item.id, text: thinking)
        } else if !message.text.isEmpty || !(message.images ?? []).isEmpty {
          AssistantMessage(
            text: message.text, images: message.images ?? [], assistantName: assistantName, showsName: false
          ) {
            TerminalAgentMark(mark: mark, size: 18)
          }
        }
      case .system:
        NoteMessage(message: message, sender: assistantName)
      case .tool:
        if !artifacts.isEmpty {
          artifactCards
        } else if message.isToolCall {
          ToolBatchView(calls: [ToolCall(message: message, live: nil, result: nil)], onAsk: onAsk)
        }
      }
    }
  }

  @ViewBuilder
  private var artifactCards: some View {
    ForEach(artifacts) { artifact in
      ClaudeArtifactCard(artifact: artifact).underAssistant()
    }
  }
}

extension View {
  fileprivate func chatColumn() -> some View {
    #if os(macOS)
      readingColumn()
    #else
      padding(.horizontal, 16)
    #endif
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI can't hold the reader's place while content is added above it
/// Moves the scroll view down by the height a page of earlier messages adds, as the system takes the new
/// content size, so the reader stays on what they were reading. SwiftUI can't: a scroll request lands
/// a frame after the page is drawn, is dropped mid-drag and ends a fling, and a size-change anchor
/// holds only an edge of the content.
#if os(macOS)
  private struct EarlierPageKeeper: NSViewRepresentable {
    let pages: Int

    func makeNSView(context: Context) -> Keeper { Keeper(pages: pages) }

    func updateNSView(_ keeper: Keeper, context: Context) { keeper.landed(pages) }

    final class Keeper: NSView {
      private var pages: Int
      private var keeping = false
      private var watch: NSKeyValueObservation?

      init(pages: Int) {
        self.pages = pages
        super.init(frame: .zero)
      }

      @available(*, unavailable)
      required init?(coder: NSCoder) { nil }

      override func hitTest(_ point: NSPoint) -> NSView? { nil }

      func landed(_ count: Int) {
        guard count != pages else { return }

        pages = count
        keeping = true
      }

      override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()

        watch = enclosingScrollView?.documentView?.observe(\.frame, options: [.old, .new]) { [weak self] _, change in
          guard let old = change.oldValue?.height, let new = change.newValue?.height else { return }

          MainActor.assumeIsolated { self?.keep(from: old, to: new) }
        }
      }

      private func keep(from old: CGFloat, to new: CGFloat) {
        guard keeping, new != old, let scroll = enclosingScrollView else { return }

        keeping = false

        let clip = scroll.contentView
        let end = old + scroll.contentInsets.bottom - clip.bounds.height

        guard clip.bounds.origin.y < end - 1 else { return }

        clip.scroll(to: NSPoint(x: clip.bounds.origin.x, y: clip.bounds.origin.y + new - old))
        scroll.reflectScrolledClipView(clip)
      }
    }
  }
#else
  private struct EarlierPageKeeper: UIViewRepresentable {
    let pages: Int

    func makeUIView(context: Context) -> Keeper { Keeper(pages: pages) }

    func updateUIView(_ keeper: Keeper, context: Context) { keeper.landed(pages) }

    final class Keeper: UIView {
      private var pages: Int
      private var keeping = false
      private var watch: NSKeyValueObservation?

      init(pages: Int) {
        self.pages = pages
        super.init(frame: .zero)
        isUserInteractionEnabled = false
      }

      @available(*, unavailable)
      required init?(coder: NSCoder) { nil }

      func landed(_ count: Int) {
        guard count != pages else { return }

        pages = count
        keeping = true
      }

      override func didMoveToWindow() {
        super.didMoveToWindow()

        let enclosing = sequence(first: self as UIView, next: \.superview).lazy.compactMap { $0 as? UIScrollView }.first

        watch = enclosing?.observe(\.contentSize, options: [.old, .new]) { [weak self] scroll, change in
          guard let old = change.oldValue?.height, let new = change.newValue?.height else { return }

          MainActor.assumeIsolated { self?.keep(scroll, from: old, to: new) }
        }
      }

      private func keep(_ scroll: UIScrollView, from old: CGFloat, to new: CGFloat) {
        guard keeping, new != old else { return }

        keeping = false

        let end = old + scroll.adjustedContentInset.bottom - scroll.bounds.height

        guard scroll.contentOffset.y < end - 1 else { return }

        scroll.contentOffset.y += new - old
      }
    }
  }
#endif
