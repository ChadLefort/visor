import SwiftUI
import VisorKit

enum PageColumn {
  static var width: CGFloat { max(DesktopLayout.shared.pageWidth, Space.pageMaxWidth) }

  static func margin(in pane: CGFloat) -> CGFloat { max(Space.pageMargin, (pane - width) / 2) }
}

extension View {
  func pageColumn() -> some View {
    frame(maxWidth: PageColumn.width, alignment: .leading)
      .padding(.horizontal, Space.pageMargin)
      .padding(.top, Space.pageTop)
      .padding(.bottom, Space.pageBottom)
      .frame(maxWidth: .infinity)
  }

  func listPage() -> some View {
    modifier(ListPageStyle())
  }

  func pageListRow(chosen: Bool = false) -> some View {
    listRowSurface()
      .rowHighlight(chosen: chosen)
      .listRowInsets(EdgeInsets(top: 1, leading: 0, bottom: 1, trailing: 0))
      .listRowBackground(Color.clear)
      .listRowSeparator(.hidden)
  }

  func pageListHeading() -> some View {
    heading().padding(.horizontal, Space.rowX).padding(.top, Space.groupGap - Space.headingGap)
      .padding(.bottom, Space.headingGap)
  }
}

private struct ListPageStyle: ViewModifier {
  @State private var width: CGFloat = 0

  // oxlint-disable-next-line visor/comments -- contentMargins is ignored by an inset List on macOS
  // contentMargins(.horizontal) has no effect on an inset List on macOS; a safe area padding moves the rows in and
  // leaves the scroller at the edge.
  func body(content: Content) -> some View {
    content
      .listStyle(.inset)
      .scrollContentBackground(.hidden)
      .safeAreaPadding(.horizontal, PageColumn.margin(in: width))
      .contentMargins(.top, Space.pageTop, for: .scrollContent)
      .contentMargins(.bottom, Space.pageBottom, for: .scrollContent)
      .environment(\.defaultMinListRowHeight, Space.rowHeight)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        width = $0
      }
  }
}

struct ListPage<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 0) { content }.pageColumn()
    }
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
            Rectangle().fill(CardLook.hairline).frame(height: 1).padding(.leading, inset - Space.groupInset)
              .padding(.trailing, Space.rowX)
          }

          row
        }
      }
    }
    .padding(Space.groupInset)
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

  func rowHighlight(chosen: Bool = false, pressed: Bool = false, radius: CGFloat = Space.rowRadius) -> some View {
    modifier(RowHighlight(chosen: chosen, pressed: pressed, radius: radius))
  }
}

private struct RowHighlight: ViewModifier {
  let chosen: Bool
  let pressed: Bool
  let radius: CGFloat
  @State private var hovering = false

  func body(content: Content) -> some View {
    let fill = chosen ? Palette.accentSoft : Palette.text.opacity(pressed ? 0.1 : hovering ? 0.06 : 0)

    content
      .contentShape(.rect(cornerRadius: radius))
      .background { RoundedRectangle(cornerRadius: radius).fill(fill).animation(DeskMotion.hover, value: fill) }
      .onHover { hovering = $0 }
  }
}

struct HoverRowStyle: ButtonStyle {
  var radius: CGFloat = Space.xs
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
  var width: CGFloat = 240
  var height = ToolbarButtonStyle.height

  var body: some View {
    HStack(spacing: Space.xs) {
      Image(systemName: "magnifyingglass").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
      TextField(prompt, text: $text).textFieldStyle(.plain).font(.system(size: 13.5))

      if !text.isEmpty {
        Button("Clear", systemImage: "xmark.circle.fill") { text = "" }
          .labelStyle(.iconOnly).buttonStyle(.plain).foregroundStyle(Palette.dim)
      }
    }
    .frame(width: width)
    .searchGlass(height: height)
    .padding(.horizontal, ToolbarButtonStyle.itemGap)
  }
}

extension View {
  func searchGlass(height: CGFloat = 36) -> some View {
    padding(.horizontal, 14).frame(height: height).controlGlass(in: .capsule)
  }

  func sidebarField() -> some View {
    let shape = RoundedRectangle(cornerRadius: Space.xs, style: .continuous)

    return padding(.horizontal, Space.sm)
      .frame(height: 40)
      .controlGlass(in: shape)
      .overlay { shape.strokeBorder(Palette.border) }
  }
}

struct DeskHeader<About: View, Controls: View>: View {
  let title: String
  var titleLines = 1
  @ViewBuilder let about: About
  @ViewBuilder let controls: Controls

  var body: some View {
    HStack(spacing: Space.sm) {
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
          .lineLimit(titleLines).truncationMode(.tail).textSelection(.enabled)
          .accessibilityAddTraits(.isHeader)

        about.font(.system(size: 12)).foregroundStyle(Palette.muted).lineLimit(1)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      controls
    }
    .padding(.horizontal, Space.xl)
    .padding(.top, Space.lg)
    .padding(.bottom, Space.md)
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

struct DeskAside<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.sectionGap) { content }
        .padding(Space.xl)
    }
    .containerRelativeFrame(.horizontal) { width, _ in DeskColumns.aside(in: width) }
    .frame(maxHeight: .infinity)
    .windowSurface(Palette.named("sidebar"), in: .rect)
    .overlay(alignment: .leading) { Rectangle().fill(Palette.borderSubtle).frame(width: 1) }
  }
}

struct DeskSegments<Value: Hashable>: View {
  let label: String
  @Binding var selection: Value
  let choices: [(value: Value, title: String)]
  @Namespace private var thumb
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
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
  func deskRow() -> some View {
    font(.system(size: 13))
      .padding(.vertical, Space.rowY)
      .frame(maxWidth: .infinity, alignment: .leading)
      .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
  }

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

extension View {
  func desktopPageWidth() -> some View {
    frame(maxWidth: DesktopLayout.shared.pageWidth + Space.pageMargin * 2).frame(maxWidth: .infinity)
  }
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
