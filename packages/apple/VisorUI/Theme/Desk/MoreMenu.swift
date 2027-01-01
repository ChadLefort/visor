#if os(macOS)
  import SwiftUI
  import VisorKit

  struct MoreMenu<Items: View>: View {
    private let title: String
    private let items: () -> Items
    @State private var menu = OpenMenu()

    init(_ title: String = "More", @ViewBuilder items: @escaping () -> Items) {
      self.title = title
      self.items = items
    }

    var body: some View {
      Button(title, systemImage: "ellipsis") { menu.isOpen.toggle() }
        .hint(title)
        .anchoredPopover(isPresented: $menu.isOpen, arrowEdge: .bottom) {
          MenuPanel(menu: menu, items: items)
        }
    }
  }

  @Observable
  final class OpenMenu {
    var isOpen = false
  }

  extension EnvironmentValues {
    @Entry var openMenu: OpenMenu?
    @Entry var menuRowKeys: String?
    @Entry var menuRowInset: CGFloat = 0
    @Entry var menuRowMark = MenuRowMark.none
  }

  enum MenuRowMark {
    case none, checked
    case unfolds(Bool)
  }

  private struct MenuPanel<Items: View>: View {
    private static var width: CGFloat { 270 }

    let menu: OpenMenu
    @ViewBuilder let items: () -> Items
    @State private var rows: [Subview.ID: MenuRowAction] = [:]
    @State private var keyed: Subview.ID?
    @Environment(\.vimKeys) private var vim

    var body: some View {
      Group(sections: items()) { sections in
        let filled = sections.filter { !$0.content.isEmpty }
        let ids = filled.flatMap { $0.content.map(\.id) }.filter { rows[$0]?.enabled == true }

        PopoverPanel(width: Self.width, maxHeight: 640) {
          VStack(alignment: .leading, spacing: 0) {
            ForEach(filled) { section in
              if section.id != filled.first?.id { DeskDivider().padding(.vertical, Space.xxs) }

              if !section.header.isEmpty {
                section.header.sectionLabel().padding(.horizontal, Space.md).padding(.vertical, 6)
              }

              ForEach(section.content) { row(showing: $0) }
            }
          }
          .padding(.top, 2)
        }
        .popoverKeys(ids, highlighted: $keyed, close: { menu.isOpen = false }) { rows[$0]?.run() }
      }
      .buttonStyle(MenuRowStyle())
      .toggleStyle(MenuToggleStyle())
      .font(.desk(.body))
      .environment(\.openMenu, menu)
    }

    private func row(showing item: Subview) -> some View {
      let chosen = keyed == item.id
      let shape = RowShape(radius: RowShape.inPopover)

      return
        item
        .frame(maxWidth: .infinity, alignment: .leading)
        .background { if chosen { shape.fill(Palette.text.opacity(0.08)) } }
        .vimFocusRing(chosen && vim?.showsRing == true, in: shape)
        .onPreferenceChange(MenuRowKey.self) { [rows = $rows, id = item.id] in rows.wrappedValue[id] = $0 }
    }
  }

  private nonisolated struct MenuRowAction: Equatable, Sendable {
    let id: UUID
    let enabled: Bool
    let run: @MainActor () -> Void

    static func == (left: Self, right: Self) -> Bool { left.id == right.id && left.enabled == right.enabled }
  }

  private nonisolated struct MenuRowKey: PreferenceKey {
    static let defaultValue: MenuRowAction? = nil

    static func reduce(value: inout MenuRowAction?, nextValue: () -> MenuRowAction?) { value = value ?? nextValue() }
  }

  private struct MenuRowStyle: PrimitiveButtonStyle {
    func makeBody(configuration: Configuration) -> some View { MenuRow(configuration: configuration) }
  }

  private struct MenuToggleStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
      Button {
        configuration.isOn.toggle()
      } label: {
        configuration.label
      }
      .environment(\.menuRowMark, configuration.isOn ? .checked : .none)
      .accessibilityAddTraits(configuration.isOn ? .isSelected : [])
    }
  }

  private struct MenuRow: View {
    let configuration: PrimitiveButtonStyleConfiguration
    @Environment(\.isEnabled) private var enabled
    @Environment(\.openMenu) private var menu
    @Environment(\.menuRowKeys) private var keys
    @Environment(\.menuRowInset) private var inset
    @Environment(\.menuRowMark) private var mark
    @State private var id = UUID()

    var body: some View {
      RowButton(configuration: configuration, before: closeFirst) { label, pressed in
        HStack(spacing: Space.sm) {
          label
            .labelStyle(MenuRowLabel(destructive: configuration.role == .destructive))
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)

          if let keys { Text(keys).font(.mono(.note)).foregroundStyle(Palette.dim) }

          trailing
        }
        .padding(.leading, Space.md + inset)
        .padding(.trailing, Space.md)
        .frame(height: 36)
        .rowHighlight(pressed: pressed)
      }
      .allowsHitTesting(enabled)
      .preference(
        key: MenuRowKey.self,
        value: MenuRowAction(id: id, enabled: enabled, run: run)
      )
      .accessibilityAction(.default, run)
    }

    private func run() {
      closeFirst()
      configuration.trigger()
    }

    private func closeFirst() {
      if case .unfolds = mark { return }

      menu?.isOpen = false
    }

    @ViewBuilder private var trailing: some View {
      switch mark {
      case .none: EmptyView()
      case .checked:
        Image(systemName: "checkmark").font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.accent)
      case .unfolds(let open):
        Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.dim)
          .rotationEffect(.degrees(open ? 90 : 0))
      }
    }
  }

  private struct MenuRowLabel: LabelStyle {
    let destructive: Bool

    func makeBody(configuration: Configuration) -> some View {
      HStack(spacing: Space.sm) {
        configuration.icon
          .font(.system(size: 14))
          .foregroundStyle(destructive ? Palette.red : Palette.muted)
          .frame(width: 20)
        configuration.title.foregroundStyle(destructive ? Palette.red : Palette.text)
      }
    }
  }
#endif
