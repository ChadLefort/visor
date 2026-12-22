import SwiftUI
import VisorKit

extension EnvironmentValues {
  @Entry var paneModel: PaneModel?
  @Entry var paneFocused = true
  @Entry var paneDepth = 0
  @Entry var paneWidth: Double?
  @Entry var placeBehind = false
}

extension View {
  func paneTitle(_ title: PaneTitle) -> some View { modifier(PaneTitled(title: title)) }

  func paneValue<Value: PaneValue>(_ path: WritableKeyPath<PaneValues, Value?>, _ value: Value?) -> some View {
    modifier(PaneValued(path: path, value: value))
  }

  func pageTools(@PageToolsBuilder _ tools: () -> some PageTools) -> some View {
    modifier(PageToolbar(tools: tools()))
  }
}

// oxlint-disable-next-line visor/comments -- a nested NSHostingView shares no focused values with the window's scene
/// What a page gives the window's menus and keys. A pane's hosting view shares no focused values with the scene,
/// so the page hands them to its pane, republished whenever `stamp` changes.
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

// oxlint-disable-next-line visor/comments -- SwiftUI ToolbarContent can only be drawn by a window's toolbar
/// A page's controls, said once and drawn two ways: as the window's toolbar items while the window is one page,
/// and as views in the page's own bar inside a pane, since toolbar content can't be drawn anywhere but a toolbar.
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

  var isEmpty: Bool { false }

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

// oxlint-disable-next-line visor/comments -- AppKit draws a toolbar item group as one glass capsule of plain buttons
private struct PageToolToggle: ToggleStyle {
  func makeBody(configuration: Configuration) -> some View {
    Button {
      configuration.isOn.toggle()
    } label: {
      configuration.label.foregroundStyle(configuration.isOn ? Palette.accent : Palette.text)
    }
    .accessibilityAddTraits(configuration.isOn ? .isSelected : [])
  }
}

/// Controls the window's toolbar draws itself, as one glass capsule of icon buttons, which the page's bar draws
/// the same way.
struct PageToolGroup<Content: View>: PageTools {
  let content: Content

  var isEmpty: Bool { false }

  init(@ViewBuilder content: () -> Content) { self.content = content() }

  func bar(_ edge: PageToolEdge) -> some View {
    if edge == .trailing {
      HStack(spacing: Space.md) { content }
        .vimControls(.pageTools)
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .toggleStyle(PageToolToggle())
        .menuStyle(.button)
        .font(.system(size: 15))
        .foregroundStyle(Palette.text)
        .padding(.horizontal, Space.md)
        .frame(height: ToolbarButtonStyle.height)
        .controlGlass(in: .capsule)
        .padding(.horizontal, ToolbarButtonStyle.itemGap)
    }
  }

  var items: some ToolbarContent {
    ToolbarItemGroup(placement: .primaryAction) { content.vimControls(.pageTools).underPaneMap() }
  }
}

struct PageGap: PageTools {
  var flexible = false
  var placement = ToolbarItemPlacement.automatic

  var isEmpty: Bool { true }

  func bar(_ edge: PageToolEdge) -> some View { EmptyView() }

  var items: some ToolbarContent { ToolbarSpacer(flexible ? .flexible : .fixed, placement: placement) }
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
  // oxlint-disable-next-line visor/comments -- AppKit builds a toolbar item's view anew each time the item is added
  /// Keeps the tools' toolbar items while they're hidden, for tools that come and go with the page's state, since
  /// AppKit builds an added toolbar item's view anew. The page's own bar leaves hidden tools out.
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
  let tools: Tools
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var pane
  @Environment(\.placeBehind) private var behind

  @ViewBuilder
  func body(content: Content) -> some View {
    if pane == nil {
      content.toolbar { if !behind { tools.items } }
    } else if tools.isEmpty {
      content
    } else {
      VStack(spacing: 0) {
        if !keyboard.focusing || pane.map({ !paneStore.leads($0.id) }) == true {
          PageBar(leading: tools.bar(.leading), trailing: tools.bar(.trailing))
        }

        content.frame(maxWidth: .infinity, maxHeight: .infinity)
      }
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
      row(trailing: scrolls ? Space.lg : 8 - ToolbarButtonStyle.itemGap)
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
    .overlay(alignment: .bottom) { Palette.text.opacity(0.06).frame(height: 1) }
  }

  // oxlint-disable-next-line visor/comments -- the kit's toolbar controls are 40 pt tall and have no smaller size
  /// The kit's controls are the toolbar's own 40 pt ones, which this bar is sized around.
  private static var height: CGFloat { ToolbarButtonStyle.height + Space.xs }

  private func row(trailing edge: CGFloat) -> some View {
    HStack(spacing: Space.xs) {
      leading

      Spacer(minLength: Space.xs)

      trailing
    }
    .padding(.leading, 14 - ToolbarButtonStyle.itemGap)
    .padding(.trailing, edge)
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
