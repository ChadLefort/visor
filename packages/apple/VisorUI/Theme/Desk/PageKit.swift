#if os(macOS)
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
    @Entry var paneWidth: Double?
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

    var step: DeskText { self == .group ? .caption : .body }
  }

  extension View {
    func heading(_ level: HeadingLevel = .group) -> some View {
      font(.desk(level.step, weight: .semibold))
        .foregroundStyle(Palette.muted)
        .accessibilityAddTraits(.isHeader)
    }

    func sectionLabel() -> some View {
      font(.desk(.caption, weight: .semibold))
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

  struct ListRowStyle: PrimitiveButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
      RowButton(configuration: configuration) { label, pressed in
        label.listRowSurface().rowHighlight(pressed: pressed)
      }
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
        .font(.desk(.body, weight: prominent ? .semibold : .regular))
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
    var registration = TextVimRegistration(kind: .field, multiline: false, styled: true)
    var focusRequest: Binding<Bool>?
    var identifier = "search"
    @Environment(\.vimKeys) private var vim
    @Environment(\.toolbarItemSpaced) private var spaced
    @Environment(\.toolbarNarrow) private var narrow
    @FocusState private var focused: Bool

    var body: some View {
      let vimMode = vim?.mode(typing: focused)

      HStack(spacing: Space.sm) {
        Image(systemName: "magnifyingglass").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
        TextField(prompt, text: $text).fieldText().focused($focused)
          .accessibilityAddTraits(.isSearchField)
          .accessibilityIdentifier(identifier)

        if !text.isEmpty {
          Button("Clear", systemImage: "xmark.circle.fill") { text = "" }
            .labelStyle(.iconOnly).buttonStyle(.plain).foregroundStyle(Palette.dim)
            .hint("Clear search")
        }
      }
      .frame(width: spaced && narrow ? width.map { min($0, 150) } : width)
      .searchGlass()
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
    func searchGlass() -> some View {
      padding(.horizontal, 14).frame(height: ControlHeight.regular).controlGlass(in: .capsule)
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
          accessory.font(.desk(.caption)).buttonStyle(.borderless).foregroundStyle(Palette.accent)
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

  nonisolated enum DeskColumns {
    static let main: CGFloat = 560
  }

  struct DeskSegments<Value: Hashable>: View {
    let label: String
    @Binding var selection: Value
    let choices: [(value: Value, title: String)]
    var tabs = false
    var alert: Value?
    var count: (Value) -> Int? = { _ in nil }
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
            HStack(spacing: Space.xs) {
              Text(choice.title)
                .font(.desk(.body, weight: chosen ? .medium : .regular))
                .foregroundStyle(chosen ? Palette.text : Palette.muted)

              if let count = count(choice.value) { CountBubble(note: "\(count)") }

              if choice.value == alert {
                Image(systemName: "exclamationmark.circle").font(.system(size: 13)).foregroundStyle(Palette.red)
                  .accessibilityLabel("Needs you")
              }
            }
            .padding(.horizontal, Space.md)
            .frame(height: ControlHeight.regular - Space.xxs * 2)
            .background {
              if chosen { Capsule().fill(Palette.text.opacity(0.14)).matchedGeometryEffect(id: "thumb", in: thumb) }
            }
            .contentShape(.capsule)
          }
          .buttonStyle(.plain)
          .accessibilityAddTraits(chosen ? .isSelected : [])
        }
      }
      .padding(Space.xxs)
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

  nonisolated enum DesktopPage {
    static let top = Space.sm + Space.xl
    static let bottom = Space.xxl
    static let gap = Space.lg
  }

  struct CountBubble: View {
    let note: String

    var body: some View {
      Text(note).font(.desk(.caption)).foregroundStyle(Palette.dim).lineLimit(1)
        .padding(.horizontal, 7)
        .frame(minWidth: 20, minHeight: 20)
        .background(Palette.text.opacity(0.07), in: .capsule)
    }
  }
#endif
