import SwiftUI
import VisorKit

extension EnvironmentValues {
  @Entry var paneModel: PaneModel?
  @Entry var paneFocused = true
  @Entry var paneDepth = 0
}

extension View {
  func paneTitle(_ title: PaneTitle) -> some View { modifier(PaneTitled(title: title)) }

  func paneValue<Value: PaneValue>(_ path: WritableKeyPath<PaneValues, Value?>, _ value: Value?) -> some View {
    modifier(PaneValued(path: path, value: value))
  }

  // oxlint-disable-next-line visor/comments -- NSToolbar folds what it has no room for into its overflow menu, so a page narrower than `room` has its tools in a row over it
  func pageTools(room: CGFloat = 0, @PageToolsBuilder _ tools: () -> some PageTools) -> some View {
    modifier(PageToolbar(room: room, tools: tools()))
  }

  func pageToolsGhost(room: CGFloat = 0) -> some View {
    pageTools(room: room) { PageTool { Color.clear.frame(width: 1).accessibilityHidden(true) } }
  }
}

// oxlint-disable-next-line visor/comments -- a pane's hosting view shares no focused values with the window's scene, so the page hands them to its pane again whenever `stamp` changes
protocol PaneValue {
  associatedtype Stamp: Equatable

  var stamp: Stamp { get }
}

extension ConversationKeys: PaneValue {
  var stamp: Reach { reach }
}

extension GitKeys: PaneValue {
  var stamp: GitTarget { target }
}

extension PageHistory: PaneValue {
  nonisolated struct Stamp: Equatable {
    let canGoBack: Bool
    let canGoForward: Bool
    let web: ObjectIdentifier?
  }

  var stamp: Stamp {
    Stamp(canGoBack: canGoBack, canGoForward: canGoForward, web: web.map { ObjectIdentifier($0) })
  }
}

private struct PaneValued<Value: PaneValue>: ViewModifier {
  let path: WritableKeyPath<PaneValues, Value?>
  let value: Value?
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var pane
  @Environment(\.placeBehind) private var behind
  @State private var page = UUID()

  func body(content: Content) -> some View {
    let model = pane ?? paneStore.docked

    content
      .onChange(of: value?.stamp, initial: true) { give(model) }
      .onChange(of: ObjectIdentifier(model)) { give(model) }
      .onChange(of: behind) { give(model) }
      .onDisappear { model.retract(path, by: page) }
  }

  private func give(_ model: PaneModel) {
    if let value, !behind { model.publish(value, to: path, by: page) } else { model.retract(path, by: page) }
  }
}

enum PageToolEdge {
  case leading, trailing
}

// oxlint-disable-next-line visor/comments -- SwiftUI ToolbarContent only draws in a window's toolbar, so a page's controls are said once and also drawn as views in a pane's own bar
@MainActor
protocol PageTools {
  associatedtype Bar: View
  associatedtype Items: ToolbarContent

  var isEmpty: Bool { get }
  @ViewBuilder func bar(_ edge: PageToolEdge) -> Bar
  @ToolbarContentBuilder var items: Items { get }
}

extension PageTools {
  var isEmpty: Bool { false }
}

struct PageTool<Content: View>: PageTools {
  let edge: PageToolEdge
  let content: Content

  init(_ edge: PageToolEdge = .trailing, @ViewBuilder content: () -> Content) {
    self.edge = edge
    self.content = content()
  }

  func bar(_ edge: PageToolEdge) -> some View {
    if edge == self.edge { content.vimControls(.pageTools) }
  }

  var items: some ToolbarContent {
    ToolbarItem(placement: edge == .leading ? .navigation : .primaryAction) {
      content
        .vimControls(.pageTools)
        .environment(\.toolbarItemSpaced, true)
        .padding(.horizontal, ToolbarButtonStyle.itemGap)
        .underPaneMap()
    }
    .sharedBackgroundVisibility(.hidden)
  }
}

struct PageToolToggle: ToggleStyle {
  func makeBody(configuration: Configuration) -> some View {
    Button {
      configuration.isOn.toggle()
    } label: {
      configuration.label.foregroundStyle(configuration.isOn ? Palette.accent : Palette.text)
    }
    .accessibilityAddTraits(configuration.isOn ? .isSelected : [])
  }
}

// oxlint-disable-next-line visor/comments -- AppKit's own capsule around a toolbar item group is always Liquid Glass, so this draws one that follows the window's look
struct PageToolGroup<Content: View>: PageTools {
  let content: Content

  init(@ViewBuilder content: () -> Content) { self.content = content() }

  func bar(_ edge: PageToolEdge) -> some View {
    if edge == .trailing {
      HStack(spacing: 0) { content }
        .accessibilityElement(children: .contain)
        .vimControls(.pageTools)
        .labelStyle(.iconOnly)
        .toggleStyle(PageToolToggle())
        .menuStyle(.button)
        .font(.desk(.body))
        .foregroundStyle(Palette.text)
        .barCapsule()
        .padding(.horizontal, ToolbarButtonStyle.itemGap)
    }
  }

  var items: some ToolbarContent {
    ToolbarItem(placement: .primaryAction) { bar(.trailing).underPaneMap() }
      .sharedBackgroundVisibility(.hidden)
  }
}

struct PageGap: PageTools {
  var isEmpty: Bool { true }

  func bar(_ edge: PageToolEdge) -> some View { EmptyView() }

  var items: some ToolbarContent { ToolbarSpacer(.flexible) }
}

struct PageToolPair<First: PageTools, Second: PageTools>: PageTools {
  let first: First
  let second: Second

  var isEmpty: Bool { first.isEmpty && second.isEmpty }

  func bar(_ edge: PageToolEdge) -> some View {
    first.bar(edge)
    second.bar(edge)
  }

  var items: some ToolbarContent {
    first.items
    second.items
  }
}

struct PageToolIf<Wrapped: PageTools>: PageTools {
  let wrapped: Wrapped?

  var isEmpty: Bool { wrapped?.isEmpty ?? true }

  func bar(_ edge: PageToolEdge) -> some View {
    if let wrapped { wrapped.bar(edge) }
  }

  var items: some ToolbarContent {
    if let wrapped { wrapped.items }
  }
}

extension PageTools {
  // oxlint-disable-next-line visor/comments -- AppKit builds a toolbar item's view anew each time it's added, so tools that come and go stay there hidden; the page's own bar leaves them out
  func hidden(_ hidden: Bool) -> PageToolHidden<Self> { PageToolHidden(wrapped: self, hidden: hidden) }
}

struct PageToolHidden<Wrapped: PageTools>: PageTools {
  let wrapped: Wrapped
  let hidden: Bool

  var isEmpty: Bool { hidden || wrapped.isEmpty }

  func bar(_ edge: PageToolEdge) -> some View {
    if !hidden { wrapped.bar(edge) }
  }

  var items: some ToolbarContent { wrapped.items.hidden(hidden) }
}

enum PageToolEither<First: PageTools, Second: PageTools>: PageTools {
  case first(First)
  case second(Second)

  var isEmpty: Bool {
    switch self {
    case .first(let tools): tools.isEmpty
    case .second(let tools): tools.isEmpty
    }
  }

  func bar(_ edge: PageToolEdge) -> some View {
    switch self {
    case .first(let tools): tools.bar(edge)
    case .second(let tools): tools.bar(edge)
    }
  }

  var items: some ToolbarContent {
    switch self {
    case .first(let tools): tools.items
    case .second(let tools): tools.items
    }
  }
}

@MainActor
@resultBuilder
enum PageToolsBuilder {
  static func buildPartialBlock<Tools: PageTools>(first: Tools) -> Tools { first }

  static func buildPartialBlock<First: PageTools, Second: PageTools>(
    accumulated: First, next: Second
  ) -> PageToolPair<First, Second> {
    PageToolPair(first: accumulated, second: next)
  }

  static func buildOptional<Tools: PageTools>(_ tools: Tools?) -> PageToolIf<Tools> { PageToolIf(wrapped: tools) }

  static func buildEither<First: PageTools, Second: PageTools>(first: First) -> PageToolEither<First, Second> {
    .first(first)
  }

  static func buildEither<First: PageTools, Second: PageTools>(second: Second) -> PageToolEither<First, Second> {
    .second(second)
  }
}

private struct PageToolbar<Tools: PageTools>: ViewModifier {
  let room: CGFloat
  let tools: Tools
  @State private var tight = false
  @Environment(\.launchFrames) private var frames
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var pane
  @Environment(\.placeBehind) private var behind

  @ViewBuilder
  func body(content: Content) -> some View {
    if let pane {
      row(over: content, shown: !keyboard.focusing || !paneStore.leads(pane.id))
    } else if room > 0 {
      row(over: content, shown: tight)
        .onGeometryChange(for: Bool.self) { [room] in
          $0.size.width > 0 && $0.size.width < room
        } action: {
          tight = $0
        }
        .toolbar { if !tight, !behind, frames.opened(.toolbar) { tools.items } }
    } else {
      content.toolbar { if !behind, frames.opened(.toolbar) { tools.items } }
    }
  }

  private func row(over content: Content, shown: Bool) -> some View {
    VStack(spacing: 0) {
      if shown, !tools.isEmpty { PageBar(leading: tools.bar(.leading), trailing: tools.bar(.trailing)) }

      content.frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}

private struct PageBar<Leading: View, Trailing: View>: View {
  let leading: Leading
  let trailing: Trailing
  @State private var barWidth: CGFloat = 0
  @State private var scrolls = false

  var body: some View {
    let limit = barWidth

    ScrollView(.horizontal) {
      row
        .frame(minWidth: limit)
        .onGeometryChange(for: Bool.self) {
          limit > 0 && $0.size.width > limit + 0.5
        } action: { _, next in
          scrolls = next
        }
    }
    .scrollIndicators(.hidden)
    .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
    .scrollDisabled(!scrolls)
    .scrollEdgeFades(.horizontal)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: { _, next in
      barWidth = next
    }
    .scrollClipDisabled()
    .frame(height: Self.height)
    .padding(.top, Space.sm)
  }

  private static var height: CGFloat { ControlHeight.regular + Space.xs }

  private var row: some View {
    HStack(spacing: Space.xs) {
      leading

      Spacer(minLength: Space.sm)

      trailing
    }
    .environment(\.toolbarItemSpaced, true)
    .padding(.horizontal, Space.lg)
    .frame(height: Self.height)
  }
}

private struct PaneTitled: ViewModifier {
  let title: PaneTitle
  @Environment(\.paneModel) private var pane
  @Environment(\.paneDepth) private var depth
  @State private var page = UUID()

  func body(content: Content) -> some View {
    content
      .onChange(of: title, initial: true) { pane?.publish(title, at: depth, by: page) }
      .onDisappear { pane?.retract(at: depth, by: page) }
  }
}
