import SwiftUI
import VisorKit

enum PageColumn {
  static var width: CGFloat { DesktopLayout.shared.page }

  static let narrow: CGFloat = 560

  static func side(in pane: CGFloat) -> CGFloat { pane > 0 && pane < narrow ? Space.md : Space.pageMargin }

  static func margin(in pane: CGFloat, width: CGFloat = Self.width, side: CGFloat? = nil) -> CGFloat {
    max(side ?? Self.side(in: pane), (pane - width) / 2)
  }
}

struct PageColumnSpec: Equatable {
  var width: CGFloat
  var side: CGFloat?
}

extension EnvironmentValues {
  @Entry var pageColumnSpec = PageColumnSpec(width: PageColumn.width, side: nil)
  @Entry var pageListInset: CGFloat = 0
}

extension View {
  func pageColumn(
    width: CGFloat = PageColumn.width, side: CGFloat? = nil,
    top: CGFloat = Space.pageTop, bottom: CGFloat = Space.pageBottom
  ) -> some View {
    frame(maxWidth: width, alignment: .leading)
      .modifier(PageSides(fixed: side))
      .padding(.top, top)
      .padding(.bottom, bottom)
      .frame(maxWidth: .infinity)
  }

  func pageColumnWidth(_ width: CGFloat = PageColumn.width, side: CGFloat? = nil) -> some View {
    frame(maxWidth: width, alignment: .leading)
      .modifier(PageSides(fixed: side))
      .frame(maxWidth: .infinity)
  }

  func pageListColumn(width: CGFloat = PageColumn.width, side: CGFloat? = nil) -> some View {
    modifier(PageListColumn(width: width, side: side))
  }

  func pageListRowInset() -> some View {
    modifier(PageListRowInset())
  }

  func listPage() -> some View {
    modifier(ListPageStyle())
  }

  func pageSides() -> some View {
    modifier(PageSides())
  }

}

private struct PageSides: ViewModifier {
  var fixed: CGFloat?
  @Environment(\.paneWidth) private var pane

  func body(content: Content) -> some View {
    content.padding(.horizontal, fixed ?? PageColumn.side(in: pane ?? .infinity))
  }
}

private struct PageListColumn: ViewModifier {
  let width: CGFloat
  let side: CGFloat?
  @State private var pane: CGFloat = 0

  func body(content: Content) -> some View {
    content
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .environment(\.pageListInset, PageColumn.margin(in: pane, width: width, side: side))
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        pane = $0
      }
  }
}

private struct PageListRowInset: ViewModifier {
  @Environment(\.pageListInset) private var inset

  func body(content: Content) -> some View {
    content.padding(.horizontal, inset)
  }
}

private struct ListPageStyle: ViewModifier {
  func body(content: Content) -> some View {
    content
      .listStyle(.inset)
      .scrollContentBackground(.hidden)
      .pageListColumn()
      .contentMargins(.top, Space.pageTop, for: .scrollContent)
      .contentMargins(.bottom, Space.pageBottom, for: .scrollContent)
      .environment(\.defaultMinListRowHeight, Space.rowHeight)
      .scrollEdgeFades()
      .listSelectionHidden()
  }
}

struct ListPage<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 0) { content }.pageColumn()
    }
    .scrollEdgeFades()
  }
}

enum HeadingLevel {
  case group
  case section

  var size: CGFloat { self == .group ? 12 : 13 }
}

extension View {
  func heading(_ level: HeadingLevel = .group) -> some View {
    font(.system(size: level.size, weight: .semibold))
      .foregroundStyle(Palette.muted)
      .accessibilityAddTraits(.isHeader)
  }

  func sectionLabel() -> some View {
    font(.system(size: 12, weight: .semibold))
      .textCase(.uppercase)
      .tracking(0.6)
      .foregroundStyle(Palette.dim)
      .accessibilityAddTraits(.isHeader)
  }

  func listHeader() -> some View {
    padding(.horizontal, Space.xs).padding(.top, Space.groupGap)
  }

  func listTitle() -> some View {
    heading().listHeader()
  }
}

struct RowGroup<Content: View>: View {
  let inset: CGFloat
  @ViewBuilder let content: Content

  var body: some View {
    VStack(spacing: 0) {
      Group(subviews: content) { rows in
        ForEach(rows) { row in
          if row.id != rows.first?.id {
            Rectangle().fill(CardLook.hairline).frame(height: 1).padding(.leading, inset)
              .padding(.trailing, Space.rowX)
          }

          row
        }
      }
    }
    .boardCard()
    .padding(.top, Space.headingGap)
  }
}

struct ListRowStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.listRowSurface().rowHighlight(pressed: configuration.isPressed)
  }
}

extension View {
  func listRowSurface() -> some View {
    frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, Space.rowX)
      .padding(.vertical, Space.rowY)
      .frame(minHeight: Space.rowHeight)
      .contentShape(.rect)
  }
}

struct HoverRowStyle: ButtonStyle {
  var radius: CGFloat = 0
  var chosen = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label.rowHighlight(chosen: chosen, pressed: configuration.isPressed, radius: radius)
  }
}

struct DeskGroupButtonStyle: ButtonStyle {
  var prominent = false
  var tint = Palette.accent
  @Environment(\.isEnabled) private var enabled

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 13, weight: prominent ? .semibold : .regular))
      .foregroundStyle(prominent ? Palette.onAccent : Palette.text)
      .padding(.horizontal, Space.md)
      .frame(height: 32)
      .background(background(configuration), in: .capsule)
      .contentShape(.capsule)
      .opacity(enabled ? 1 : 0.5)
  }

  private func background(_ configuration: Configuration) -> Color {
    if prominent { return configuration.isPressed ? tint.opacity(0.8) : tint }

    return configuration.isPressed ? Palette.text.opacity(0.14) : .clear
  }
}

struct DeskSearchField: View {
  let prompt: String
  @Binding var text: String
  var width: CGFloat? = 240
  var height = ToolbarButtonStyle.height
  var registration = TextVimRegistration(kind: .field, multiline: false, styled: true)
  var focusRequest: Binding<Bool>?
  @Environment(\.toolbarItemSpaced) private var spaced
  @FocusState private var focused: Bool

  var body: some View {
    let vimMode: PromptMode? = focused && Keyboard.shared.preferences.vim ? TextVim.shared.mode : nil

    HStack(spacing: Space.sm) {
      Image(systemName: "magnifyingglass").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
      TextField(prompt, text: $text).fieldText().focused($focused)

      if let vimMode { VimModeBadge(mode: vimMode, pending: TextVim.shared.pending) }

      if !text.isEmpty {
        Button("Clear", systemImage: "xmark.circle.fill") { text = "" }
          .labelStyle(.iconOnly).buttonStyle(.plain).foregroundStyle(Palette.dim)
          .hint("Clear search")
      }
    }
    .frame(width: width)
    .searchGlass(height: height)
    .vimFieldRing(mode: vimMode, in: Capsule())
    .vimTextField(registration)
    .padding(.horizontal, spaced ? 0 : ToolbarButtonStyle.itemGap)
    .onChange(of: focusRequest?.wrappedValue == true, initial: true) { _, asked in
      guard asked else { return }

      focused = true
      focusRequest?.wrappedValue = false
    }
  }
}

extension View {
  func searchGlass(height: CGFloat = ToolbarButtonStyle.height) -> some View {
    padding(.horizontal, 14).frame(height: height).controlGlass(in: .capsule)
  }
}

struct DeskSection<Content: View, Accessory: View>: View {
  let title: String
  @ViewBuilder let accessory: Accessory
  @ViewBuilder let content: Content

  init(_ title: String, @ViewBuilder accessory: () -> Accessory, @ViewBuilder content: () -> Content) {
    self.title = title
    self.accessory = accessory()
    self.content = content()
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.headingGap) {
      HStack(spacing: Space.xs) {
        Text(title).heading(.section)
        Spacer(minLength: 0)
        accessory.font(.system(size: 12)).buttonStyle(.borderless).foregroundStyle(Palette.accent)
      }

      content
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

extension DeskSection where Accessory == EmptyView {
  init(_ title: String, @ViewBuilder content: () -> Content) {
    self.init(title, accessory: { EmptyView() }, content: content)
  }
}

enum DeskColumns {
  static let aside: CGFloat = 340
  static let wideAside: CGFloat = 440

  static func aside(in width: CGFloat) -> CGFloat { min(max(width / 4, aside), wideAside) }
  static let main: CGFloat = 560

  static func fit(_ pane: CGFloat) -> Bool { pane >= aside + main }
}

struct DeskSegments<Value: Hashable>: View {
  let label: String
  @Binding var selection: Value
  let choices: [(value: Value, title: String)]
  var tabs = false
  @Namespace private var thumb
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    keyed(segments)
  }

  @ViewBuilder
  private func keyed(_ row: some View) -> some View {
    if tabs { row.vimTabs(step: step) } else { row }
  }

  private func step(_ by: Int) {
    guard let at = choices.firstIndex(where: { $0.value == selection }) else { return }

    let next = choices[(at + by + choices.count) % choices.count].value

    withAnimation(still ? nil : DeskMotion.enter) { selection = next }
  }

  private var segments: some View {
    HStack(spacing: 0) {
      ForEach(choices, id: \.value) { choice in
        let chosen = choice.value == selection

        Button {
          withAnimation(still ? nil : DeskMotion.enter) { selection = choice.value }
        } label: {
          Text(choice.title)
            .font(.system(size: 13, weight: chosen ? .medium : .regular))
            .foregroundStyle(chosen ? Palette.text : Palette.muted)
            .padding(.horizontal, Space.md)
            .frame(height: 30)
            .background {
              if chosen { Capsule().fill(Palette.text.opacity(0.14)).matchedGeometryEffect(id: "thumb", in: thumb) }
            }
            .contentShape(.capsule)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(chosen ? .isSelected : [])
      }
    }
    .padding(3)
    .controlGlass(in: .capsule)
    .fixedSize()
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label)
  }
}

extension View {
  func deskPanel(_ fill: Color = Palette.panel, radius: CGFloat = Space.groupRadius) -> some View {
    windowSurface(fill, in: .rect(cornerRadius: radius))
      .overlay { RoundedRectangle(cornerRadius: radius).strokeBorder(Palette.borderSubtle) }
  }
}

enum DesktopPage {
  static let top = Space.sm + Space.xl
  static let bottom = Space.xxl
  static let gap = Space.lg

  static func margin(in pane: CGFloat, width: CGFloat) -> CGFloat { max(Space.lg, (pane - width) / 2) }
}

struct CountBubble: View {
  let note: String

  var body: some View {
    Text(note).font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1)
      .padding(.horizontal, 7)
      .frame(minWidth: 20, minHeight: 20)
      .background(Palette.text.opacity(0.07), in: .capsule)
  }
}
