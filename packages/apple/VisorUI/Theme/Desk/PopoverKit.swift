#if os(macOS)
  import AppKit
  import SwiftUI
  import VisorKit

  enum PopoverWidth {
    static let short: CGFloat = 300
    static let rich: CGFloat = 400
    // oxlint-disable-next-line visor/comments -- the system popover corner radius on macOS
    /// The system popover's corner.
    static let radius: CGFloat = 18
  }

  enum PopoverSurface {
    static var fill: Color { ThemeStore.shared.theme.light ? Palette.panel : Palette.panelLight }

    static var edge: some View {
      RoundedRectangle(cornerRadius: PopoverWidth.radius)
        .strokeBorder(
          LinearGradient(
            colors: [Palette.text.opacity(0.2), Palette.text.opacity(0.12)], startPoint: .top,
            endPoint: UnitPoint(x: 0.5, y: 0.12))
        )
        .allowsHitTesting(false)
    }
  }

  struct PopoverPanel<Content: View>: View {
    var width = PopoverWidth.short
    var maxHeight: CGFloat = 560
    @ViewBuilder let content: Content

    var body: some View {
      // oxlint-disable-next-line visor/comments -- SwiftUI ScrollView ideal height is its content height
      // A scroll view's ideal height is its content's, so the panel hugs short content and scrolls long content.
      ScrollView {
        VStack(alignment: .leading, spacing: 0) { content }.padding(.bottom, Space.xxs)
      }
      .scrollBounceBehavior(.basedOnSize)
      .scrollEdgeFades()
      .frame(width: width)
      .frame(maxHeight: maxHeight)
      .fixedSize(horizontal: false, vertical: true)
      // oxlint-disable-next-line visor/comments -- NSPopover clips content and draws its own edge
      // The system popover clips its content to its own 18 pt glass shape and draws the edge, arrow and shadow; an edge
      // of ours would sit inside the system's as a second line.
      .popoverSurface()
      .vimArea(.popover, dims: false)
    }
  }

  struct PopoverSearchField: View {
    let prompt: String
    @Binding var text: String
    var width = PopoverWidth.rich
    @Environment(\.vimKeys) private var vim
    @FocusState private var typing: Bool

    var body: some View {
      let vimMode = vim?.mode(typing: typing)

      HStack(spacing: Space.sm) {
        Image(systemName: "magnifyingglass").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
        TextField(prompt, text: $text).fieldText().focused($typing)

        if !text.isEmpty {
          Button("Clear", systemImage: "xmark.circle.fill") { text = "" }
            .labelStyle(.iconOnly).buttonStyle(.plain).foregroundStyle(Palette.dim)
            .hint("Clear search")
        }
      }
      .searchGlass()
      .vimFieldRing(mode: vimMode, in: Capsule())
      .vimTextField(TextVimRegistration(kind: .field, multiline: false, styled: true))
      .padding([.horizontal, .top], Space.xs)
      .padding(.bottom, Space.xxs)
      .frame(width: width)
      .popoverSurface()
      .task { typing = true }
    }
  }

  struct PopoverHeading<Trailing: View>: View {
    let title: String
    var note: String?
    @ViewBuilder let trailing: Trailing

    init(_ title: String, note: String? = nil, @ViewBuilder trailing: () -> Trailing) {
      self.title = title
      self.note = note
      self.trailing = trailing()
    }

    var body: some View {
      HStack(spacing: Space.xs) {
        Text(title).sectionLabel()
        Spacer(minLength: 0)
        if let note { Text(note).font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1) }
        trailing
      }
      .padding(.horizontal, Space.md)
      .padding(.top, Space.sm)
      .padding(.bottom, 6)
    }
  }

  extension PopoverHeading where Trailing == EmptyView {
    init(_ title: String, note: String? = nil) {
      self.init(title, note: note) { EmptyView() }
    }
  }
  struct PopoverRow<Lead: View, Trailing: View>: View {
    let title: String
    var detail: String?
    var selected = false
    var highlighted = false
    let action: () -> Void
    @ViewBuilder let lead: Lead
    @ViewBuilder let trailing: Trailing
    @Environment(\.vimKeys) private var vim

    init(
      _ title: String, detail: String? = nil, selected: Bool = false, highlighted: Bool = false,
      action: @escaping () -> Void, @ViewBuilder lead: () -> Lead, @ViewBuilder trailing: () -> Trailing
    ) {
      self.title = title
      self.detail = detail
      self.selected = selected
      self.highlighted = highlighted
      self.action = action
      self.lead = lead()
      self.trailing = trailing()
    }

    var body: some View {
      Button(action: action) {
        HStack(spacing: Space.sm) {
          lead.frame(width: 20)

          VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.system(size: 14)).foregroundStyle(Palette.text)
            if let detail { Text(detail).font(.system(size: 12)).foregroundStyle(Palette.dim) }
          }
          .lineLimit(1)
          .frame(maxWidth: .infinity, alignment: .leading)

          trailing

          if selected {
            Image(systemName: "checkmark").font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.accent)
          }
        }
        .padding(.horizontal, Space.md)
        .frame(minHeight: detail == nil ? 40 : 50)
        .rowHighlight(chosen: selected || highlighted, focused: highlighted && vim?.showsRing == true)
      }
      .buttonStyle(.plain)
      .accessibilityAddTraits(selected ? .isSelected : [])
    }
  }

  extension PopoverRow where Lead == EmptyView, Trailing == EmptyView {
    init(
      _ title: String, detail: String? = nil, selected: Bool = false, highlighted: Bool = false,
      action: @escaping () -> Void
    ) {
      self.init(title, detail: detail, selected: selected, highlighted: highlighted, action: action) {
        EmptyView()
      } trailing: {
        EmptyView()
      }
    }
  }

  extension PopoverRow where Trailing == EmptyView {
    init(
      _ title: String, detail: String? = nil, selected: Bool = false, highlighted: Bool = false,
      action: @escaping () -> Void, @ViewBuilder lead: () -> Lead
    ) {
      self.init(title, detail: detail, selected: selected, highlighted: highlighted, action: action, lead: lead) {
        EmptyView()
      }
    }
  }

  struct PopoverSeparator: View {
    var body: some View {
      Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)
    }
  }

  struct PopoverNote: View {
    let text: String

    init(_ text: String) { self.text = text }

    var body: some View {
      Text(text)
        .font(.system(size: 12))
        .foregroundStyle(Palette.dim)
        .lineSpacing(3)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Space.md)
        .padding(.top, Space.xs)
        .padding(.bottom, Space.sm)
    }
  }

  struct PopoverMeter: View {
    let label: String
    let value: String
    let fraction: Double
    var tint = Palette.accent
    var reset: String?

    var body: some View {
      VStack(alignment: .leading, spacing: 0) {
        HStack(alignment: .firstTextBaseline) {
          Text(label).font(.system(size: 14)).foregroundStyle(Palette.text)
          Spacer(minLength: Space.xs)
          Text(value).font(.mono(13, weight: .semibold)).foregroundStyle(tint)
        }

        SegmentedBar(fraction: fraction, tint: tint).padding(.top, Space.xs)

        if let reset {
          Label(reset, systemImage: "arrow.clockwise")
            .font(.system(size: 12))
            .foregroundStyle(Palette.dim)
            .labelStyle(PopoverResetLabel())
            .padding(.top, 6)
        }
      }
      .padding(.horizontal, Space.md)
      .padding(.top, Space.xs)
      .padding(.bottom, 10)
      .accessibilityElement(children: .combine)
    }
  }

  private struct PopoverResetLabel: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
      HStack(spacing: 6) {
        configuration.icon.font(.system(size: 10))
        configuration.title
      }
    }
  }

  extension View {
    func popoverKeys<ID: Hashable>(
      _ ids: [ID], highlighted: Binding<ID?>, vim: Bool? = nil, across: Bool = false, close: (() -> Void)? = nil,
      choose: @escaping (ID) -> Void
    ) -> some View {
      modifier(
        PopoverKeys(
          ids: ids, highlighted: highlighted, vimOverride: vim, across: across, close: close, choose: choose))
    }
  }

  private struct PopoverKeys<ID: Hashable>: ViewModifier {
    let ids: [ID]
    @Binding var highlighted: ID?
    let vimOverride: Bool?
    let across: Bool
    let close: (() -> Void)?
    let choose: (ID) -> Void
    @Environment(\.vimKeys) private var vim
    @FocusState private var focused: Bool

    private var moves: Bool { vimOverride ?? (vim?.on == true) }

    func body(content: Content) -> some View {
      content
        .focusable()
        .focusEffectDisabled()
        .focused($focused)
        .onAppear {
          focused = true

          if moves, highlighted == nil { highlighted = ids.first }
        }
        .onKeyPress(.downArrow) { step(1) }
        .onKeyPress(.upArrow) { step(-1) }
        .onKeyPress(.rightArrow) { across ? step(1) : .ignored }
        .onKeyPress(.leftArrow) { across ? step(-1) : .ignored }
        .onKeyPress(.return) {
          guard let target = highlighted ?? (moves ? ids.first : nil) else { return .ignored }

          choose(target)

          return .handled
        }
        .onKeyPress(.escape) {
          guard let close else { return .ignored }

          close()

          return .handled
        }
        .onKeyPress(phases: .down) { handle($0) }
    }

    private func handle(_ press: KeyPress) -> KeyPress.Result {
      if across, press.key == .tab || press.characters == "\u{19}" {
        return cycle(press.modifiers.contains(.shift) ? -1 : 1)
      }

      if press.modifiers == .control {
        switch press.characters.lowercased() {
        case "n", "j": return step(1)
        case "p", "k": return step(-1)
        case "d": return moves ? step(5) : .ignored
        case "u": return moves ? step(-5) : .ignored
        case "c":
          guard let close else { return .ignored }

          close()

          return .handled
        default: return .ignored
        }
      }

      guard moves, press.modifiers.subtracting(.shift).isEmpty else { return .ignored }

      switch press.characters {
      case "j": return step(1)
      case "k": return step(-1)
      case "l": return across ? step(1) : .ignored
      case "h": return across ? step(-1) : .ignored
      case "g":
        guard let first = ids.first else { return .ignored }

        vim?.moved()
        highlighted = first

        return .handled
      case "G":
        guard let last = ids.last else { return .ignored }

        vim?.moved()
        highlighted = last

        return .handled
      default: return .ignored
      }
    }

    private func cycle(_ by: Int) -> KeyPress.Result {
      guard let at = highlighted.flatMap(ids.firstIndex(of:)) else { return step(by) }

      highlighted = ids[(at + by + ids.count) % ids.count]

      return .handled
    }

    private func step(_ by: Int) -> KeyPress.Result {
      guard !ids.isEmpty else { return .ignored }

      vim?.moved()
      let at = highlighted.flatMap(ids.firstIndex(of:)) ?? (by > 0 ? -1 : ids.count)

      highlighted = ids[min(max(at + by, 0), ids.count - 1)]

      return .handled
    }
  }

  extension View {
    /// The app's popover: a click on its anchor while it shows closes it, like a toggle.
    func anchoredPopover<Content: View>(
      isPresented: Binding<Bool>, attachmentAnchor: PopoverAttachmentAnchor = .rect(.bounds), arrowEdge: Edge? = nil,
      @ViewBuilder content: @escaping () -> Content
    ) -> some View {
      modifier(
        AnchoredPopover(
          isPresented: isPresented, attachmentAnchor: attachmentAnchor, arrowEdge: arrowEdge, popover: content))
    }

    func anchoredPopover<Item: Identifiable, Content: View>(
      item: Binding<Item?>, arrowEdge: Edge? = nil, @ViewBuilder content: @escaping (Item) -> Content
    ) -> some View {
      anchoredPopover(
        isPresented: Binding(get: { item.wrappedValue != nil }, set: { if !$0 { item.wrappedValue = nil } }),
        arrowEdge: arrowEdge
      ) {
        if let value = item.wrappedValue { content(value) }
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- NSPopover closes on a click's mouse-down, or on its mouse-up while a text field in it has focus, and the anchor's action runs on that same mouse-up
  /// The click that closed the popover can't also open it again, so the popover stays shut until that click is over.
  private struct AnchoredPopover<Popover: View>: ViewModifier {
    @Binding var isPresented: Bool
    let attachmentAnchor: PopoverAttachmentAnchor
    let arrowEdge: Edge?
    @ViewBuilder let popover: () -> Popover
    @State private var closing = false

    func body(content: Content) -> some View {
      content.popover(
        isPresented: Binding(get: { isPresented && !closing }, set: { if !$0 { close() } }),
        attachmentAnchor: attachmentAnchor, arrowEdge: arrowEdge
      ) {
        popover().onKeyPress(.escape) {
          isPresented = false

          return .handled
        }
      }
    }

    private func close() {
      isPresented = false
      closing = PopoverClick.closesPopover {
        closing = false

        if isPresented { isPresented = false }
      }
    }
  }

  enum PopoverClick {
    private(set) static var closedPopover = false
    private static var pressedAt: TimeInterval?
    private static var endings: [() -> Void] = []
    private static var monitor: Any?

    // oxlint-disable-next-line visor/comments -- NSApp.currentEvent is the closing click only while NSPopover closes, and the trackpad's next event by the time SwiftUI runs onChange
    /// Call as the popover closes. False when a key or the app closed it. Otherwise `ended` runs once the click is over.
    fileprivate static func closesPopover(ended: @escaping () -> Void) -> Bool {
      guard let event = NSApp.currentEvent,
        [.leftMouseDown, .leftMouseUp, .rightMouseDown, .otherMouseDown].contains(event.type)
      else { return false }

      watch()
      closedPopover = true
      pressedAt = event.timestamp
      endings.append(ended)

      if event.type != .leftMouseDown { Task { end() } }

      return true
    }

    private static func watch() {
      guard monitor == nil else { return }

      monitor = NSEvent.addLocalMonitorForEvents(
        matching: [.leftMouseDown, .leftMouseUp, .rightMouseDown, .otherMouseDown, .keyDown]
      ) { event in
        if event.type == .leftMouseUp {
          Task { end() }
        } else if event.timestamp != pressedAt {
          end()
          closedPopover = false
        }

        return event
      }
      // oxlint-disable-next-line visor/comments -- NSMenu tracks the mouse itself, so the mouse-up never reaches the monitor
      NotificationCenter.default.addObserver(
        forName: NSMenu.didBeginTrackingNotification, object: nil, queue: nil
      ) { _ in
        MainActor.assumeIsolated { end() }
      }
    }

    private static func end() {
      let ended = endings

      endings = []
      for ending in ended { ending() }
    }
  }
#endif
