import SwiftUI

extension EnvironmentValues {
  @Entry var paneModel: PaneModel?
  @Entry var paneFocused = true
  @Entry var paneDepth = 0
  @Entry var paneWidth: Double?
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
  var stamp: Bool { true }
}

extension PageHistory: PaneValue {
  var stamp: [Bool] { [canGoBack, canGoForward] }
}

private struct PaneValued<Value: PaneValue>: ViewModifier {
  let path: WritableKeyPath<PaneValues, Value?>
  let value: Value?
  @Environment(\.paneModel) private var pane
  @State private var page = UUID()

  func body(content: Content) -> some View {
    let model = pane ?? PaneStore.shared.docked

    content
      .onChange(of: value?.stamp, initial: true) { give(model) }
      .onChange(of: ObjectIdentifier(model)) { give(model) }
      .onDisappear { model.retract(path, by: page) }
  }

  private func give(_ model: PaneModel) {
    if let value { model.publish(value, to: path, by: page) } else { model.retract(path, by: page) }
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

  @ViewBuilder func bar(_ edge: PageToolEdge) -> Bar
  @ToolbarContentBuilder var items: Items { get }
}

struct PageTool<Content: View>: PageTools {
  let edge: PageToolEdge
  let content: Content

  init(_ edge: PageToolEdge = .trailing, @ViewBuilder content: () -> Content) {
    self.edge = edge
    self.content = content()
  }

  func bar(_ edge: PageToolEdge) -> some View {
    if edge == self.edge { content }
  }

  var items: some ToolbarContent {
    ToolbarItem(placement: edge == .leading ? .navigation : .primaryAction) { content }
      .sharedBackgroundVisibility(.hidden)
  }
}

// oxlint-disable-next-line visor/comments -- AppKit draws a toolbar item group as one glass capsule of plain buttons
/// Controls the window's toolbar draws itself, as one glass capsule of icon buttons, which the page's bar draws
/// the same way.
struct PageToolGroup<Content: View>: PageTools {
  let content: Content

  init(@ViewBuilder content: () -> Content) { self.content = content() }

  func bar(_ edge: PageToolEdge) -> some View {
    if edge == .trailing {
      HStack(spacing: Space.md) { content }
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .toggleStyle(.button)
        .menuStyle(.button)
        .font(.system(size: 15))
        .foregroundStyle(Palette.text)
        .padding(.horizontal, Space.md)
        .frame(height: ToolbarButtonStyle.height)
        .controlGlass(in: .capsule)
        .padding(.horizontal, ToolbarButtonStyle.itemGap)
    }
  }

  var items: some ToolbarContent { ToolbarItemGroup(placement: .primaryAction) { content } }
}

struct PageGap: PageTools {
  var flexible = false
  var placement = ToolbarItemPlacement.automatic

  func bar(_ edge: PageToolEdge) -> some View { EmptyView() }

  var items: some ToolbarContent { ToolbarSpacer(flexible ? .flexible : .fixed, placement: placement) }
}

struct PageToolPair<First: PageTools, Second: PageTools>: PageTools {
  let first: First
  let second: Second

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

  func bar(_ edge: PageToolEdge) -> some View {
    if let wrapped { wrapped.bar(edge) }
  }

  var items: some ToolbarContent {
    if let wrapped { wrapped.items }
  }
}

enum PageToolEither<First: PageTools, Second: PageTools>: PageTools {
  case first(First)
  case second(Second)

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
  static func buildBlock() -> PageToolIf<PageGap> { PageToolIf(wrapped: nil) }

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
  @Environment(\.paneModel) private var pane

  @ViewBuilder
  func body(content: Content) -> some View {
    if pane == nil {
      content.toolbar { tools.items }
    } else {
      VStack(spacing: 0) {
        PageBar(leading: tools.bar(.leading), trailing: tools.bar(.trailing))

        content.frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
  }
}

private struct PageBar<Leading: View, Trailing: View>: View {
  let leading: Leading
  let trailing: Trailing

  var body: some View {
    ViewThatFits(in: .horizontal) {
      row

      ScrollView(.horizontal) { row }.scrollIndicators(.hidden)
    }
    .frame(height: Self.height)
    .overlay(alignment: .bottom) { Palette.text.opacity(0.06).frame(height: 1) }
  }

  // oxlint-disable-next-line visor/comments -- the kit's toolbar controls are 40 pt tall and have no smaller size
  /// The kit's controls are the toolbar's own 40 pt ones, which this bar is sized around.
  private static var height: CGFloat { ToolbarButtonStyle.height + Space.xs }

  private var row: some View {
    HStack(spacing: Space.xs) {
      leading

      Spacer(minLength: Space.xs)

      trailing
    }
    .padding(.leading, 14 - ToolbarButtonStyle.itemGap)
    .padding(.trailing, 8 - ToolbarButtonStyle.itemGap)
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
