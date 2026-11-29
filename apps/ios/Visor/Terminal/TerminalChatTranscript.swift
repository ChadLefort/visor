import SwiftUI
import VisorKit

/// The chat's messages, apart from the composer so typing a draft never lays them out again.
struct TerminalChatTranscript: View {
  let model: TerminalChatModel
  let program: String?
  let assistantName: String
  let onAsk: (String) -> Void
  let onOpenTerminal: () -> Void
  let onPickSession: () -> Void
  let onTap: () -> Void

  @State private var place = TerminalChatPlace()
  @State private var userScrolling = false

  private let latest = "terminal-chat-latest"

  private var tailSignature: String {
    let lastId = model.items.last?.id ?? ""
    let working = model.snapshot?.status == .working && !hasRunningTool

    return "\(model.items.count):\(lastId):\(working)"
  }

  var body: some View {
    ScrollViewReader { proxy in
      scroller
        .onChange(of: tailSignature) { _, _ in
          if place.atLatest && !userScrolling && !model.loadingEarlier {
            proxy.scrollTo(latest, anchor: .bottom)
          }
        }
        .overlay(alignment: .bottomTrailing) {
          Group {
            if !place.atLatest {
              Button {
                withAnimation(.snappy) { proxy.scrollTo(latest, anchor: .bottom) }
              } label: {
                Image(systemName: "arrow.down")
                  .font(.system(size: 17, weight: .medium))
                  .frame(width: 44, height: 44)
              }
              .foregroundStyle(Palette.text)
              .glassEffect(Palette.glass.interactive(), in: .circle)
              .padding(.trailing, 16)
              .padding(.bottom, 12)
              .accessibilityLabel("Jump to latest")
              .transition(.scale.combined(with: .opacity))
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
      VStack(alignment: .leading, spacing: 18) {
        content

        Color.clear.frame(height: 1).id(latest)
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 12)
      .background { EarlierPageKeeper(pages: model.earlierPages) }
      // A page lands still, even when its snapshot also changes something the chat animates.
      .transaction(value: model.earlierPages) { $0.animation = nil }
    }
    .id(model.snapshot == nil)
    .defaultScrollAnchor(.bottom, for: .initialOffset)
    .defaultScrollAnchor(.bottom, for: .alignment)
    // Pinned to the end only while following it, so output arriving doesn't move a reader further up.
    .defaultScrollAnchor(place.atLatest ? .bottom : .top, for: .sizeChanges)
    .scrollDismissesKeyboard(.immediately)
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
    .pinnedBar(.top, inset: false) {
      VStack(spacing: 6) {
        if let snapshot = model.snapshot, !snapshot.subagents.isEmpty {
          TerminalAgentSwitcher(agents: snapshot.subagents, shownId: snapshot.agentId, onSelect: model.selectAgent)
            .frame(maxWidth: .infinity, alignment: .trailing)
            .padding(.horizontal, 12)
            .padding(.top, 4)
        }

        ConnectionBanner(trouble: model.status.trouble) { model.reconnect() }
      }
    }
  }

  @ViewBuilder
  private var content: some View {
    if model.connecting {
      TranscriptGhost()
    } else if let error = model.error, model.snapshot == nil {
      ContentUnavailableView {
        Label("Chat view unavailable", systemImage: "exclamationmark.triangle")
      } description: {
        Text(error)
      } actions: {
        Button("Try again") { model.reconnect() }.buttonStyle(.glassProminent)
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
          snapshot: snapshot, program: program, onOpenTerminal: onOpenTerminal, onPickSession: onPickSession)
      } else {
        let working = snapshot.status == .working
        let lastId = model.items.last?.id

        ForEach(model.items) { item in
          TerminalChatRow(
            item: item, assistantName: assistantName, program: program,
            working: working && item.id == lastId, onAsk: onAsk
          )
          .equatable()
          .id(item.id)
        }
      }

      if snapshot.status == .working && !hasRunningTool {
        ThinkingRow(assistantName: assistantName, detail: snapshot.thinking) {
          RexProgramMark(program: program, size: 18)
        }
      }
    }
  }

  private var hasRunningTool: Bool {
    if !(model.snapshot?.tools.isEmpty ?? true) { return true }

    return model.items.contains { item in
      switch item {
      case .batch(_, let calls): calls.contains(where: \.running)
      case .tool(let call): call.running
      case .message: false
      }
    }
  }
}

/// Where the reader is, as far as the chat acts on it. Kept to what decides something, so scrolling
/// changes it only at those edges rather than on every frame.
private struct TerminalChatPlace: Equatable {
  private(set) var atLatest = true
  /// Within a few screens of the start, so the page before it lands before the reader gets there.
  private(set) var nearStart = false
  /// A page landing changes it, so one that leaves the reader still near the start asks for the next.
  private var contentHeight: CGFloat = 0

  init() {}

  init(_ geometry: ScrollGeometry, ahead screens: Int) {
    let visible = geometry.visibleRect

    contentHeight = geometry.contentSize.height
    atLatest = contentHeight <= visible.height + 24 || contentHeight - visible.maxY <= 80
    nearStart = visible.minY <= visible.height * CGFloat(screens)
  }
}

/// One entry of the transcript. Equatable, so a snapshot that leaves an entry as it was never draws it again.
private struct TerminalChatRow: View, Equatable {
  let item: TimelineItem
  let assistantName: String
  let program: String?
  /// The last batch while the agent works, which stays open.
  let working: Bool
  let onAsk: (String) -> Void

  // The ask action always drafts into the same composer, so it never makes two rows differ.
  static func == (lhs: Self, rhs: Self) -> Bool {
    lhs.item == rhs.item && lhs.assistantName == rhs.assistantName && lhs.program == rhs.program
      && lhs.working == rhs.working
  }

  var body: some View {
    switch item {
    case .batch(_, let calls):
      ToolBatchView(calls: calls, working: working, onAsk: onAsk)
    case .tool(let call):
      StandaloneTool(call: call, onAsk: onAsk)
    case .message(let message):
      switch message.role {
      case .user:
        if let shell = message.shell {
          ShellMessage(shell: shell)
        } else if message.isReport {
          NoteMessage(message: message)
        } else {
          UserBubble(message: message)
        }
      case .assistant:
        if let thinking = message.thinking {
          ThinkingTrace(text: thinking)
        } else if !message.text.isEmpty || !(message.images ?? []).isEmpty {
          AssistantMessage(text: message.text, images: message.images ?? [], assistantName: assistantName) {
            RexProgramMark(program: program, size: 18)
          }
        }
      case .system:
        NoteMessage(message: message)
      case .tool:
        if message.isToolCall {
          ToolBatchView(calls: [ToolCall(message: message, live: nil, result: nil)], working: false, onAsk: onAsk)
        }
      }
    }
  }
}

/// Moves the scroll view down by the height a page of earlier messages adds, as UIKit takes the new
/// content size, so the reader stays on what they were reading. SwiftUI can't: a scroll request lands
/// a frame after the page is drawn, is dropped mid-drag and ends a fling, and a size-change anchor
/// holds only an edge of the content.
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

      // At the very end, the scroll view's own anchor keeps the reader there.
      let end = old + scroll.adjustedContentInset.bottom - scroll.bounds.height

      guard scroll.contentOffset.y < end - 1 else { return }

      scroll.contentOffset.y += new - old
    }
  }
}
