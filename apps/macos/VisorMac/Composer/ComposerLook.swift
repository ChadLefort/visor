import AppKit
import SwiftUI
import VisorKit

enum ComposerText {
  static let size: CGFloat = 16
  static let font = Font.system(size: size)
  static var platformFont: PlatformFont { .systemFont(ofSize: size) }
  static let lines = 1...8
}

enum ComposerLook {
  static let outer = EdgeInsets()
  static let stack = Space.sm
  static let radius: CGFloat = 26
  static let card = EdgeInsets(top: 18, leading: Space.lg - 6, bottom: 14, trailing: Space.lg - 6)
  static let prompt = Space.sm
  static let questionRowFill = Color.clear
  static let cardStack: CGFloat = 14
  static let fieldTop = Space.xxs
  static let control = CGSize(width: 34, height: 34)
  static let barAction: CGFloat = 40
  static let glyph: CGFloat = 16
  static let menuName = Font.mono(14)
  static let mentionName = Font.system(size: 14, weight: .medium)
  static let mentionMark: CGFloat? = 22
  static let menuDetail = Font.system(size: 14)
  static let menuInset: CGFloat = 0
  static let commandToken = true
  static let menusInStack = false
  static let newChatPlaceAbove = true
  static let chipChevron = true

  static func chipName(_ model: ModelOption) -> String { model.name }
  static let send = CGSize(width: 30, height: 30)
  static let slimCard = EdgeInsets(top: Space.xs, leading: card.leading, bottom: Space.xs, trailing: Space.xs)
  static let slimField: EdgeInsets = {
    let spare = (control.height - NSLayoutManager().defaultLineHeight(for: ComposerText.platformFont)) / 2

    return EdgeInsets(top: spare, leading: 0, bottom: spare, trailing: 0)
  }()
  static let restsSlim = true
  static var opening: Animation { DeskMotion.panel() }
  static let clipsInTray = true
  static var clipChange: Animation { DeskMotion.enter }
}

extension View {
  // oxlint-disable-next-line visor/comments -- macOS's default button and field styles draw a bezel and box
  /// A Mac's default styles would box and bezel the composer's own fields and choices.
  func composerControls() -> some View {
    buttonStyle(.borderless).textFieldStyle(.plain)
  }

  func composerBar(alert: Bool = false) -> some View {
    let shape = RoundedRectangle(cornerRadius: ComposerLook.radius, style: .continuous)

    return padding(.vertical, alert ? Space.sm : Space.xs)
      .padding(.horizontal, Space.md)
      .background(Palette.red.opacity(alert ? 0.06 : 0), in: shape)
      .paperGlass(Palette.panel, in: shape)
      .overlay { if alert { shape.strokeBorder(Palette.red.opacity(0.35)) } }
  }

  func composerBarAction() -> some View {
    buttonStyle(BoardButtonStyle(prominent: true, height: ComposerLook.barAction))
  }

  func composerCard() -> some View {
    paperGlass(Palette.panel, in: RoundedRectangle(cornerRadius: ComposerLook.radius, style: .continuous))
      .coordinateSpace(.named(ComposerChipLift.space))
  }

  func composerMenuRow(chosen: Bool) -> some View {
    modifier(ComposerMenuRow(chosen: chosen))
  }

  func composerMenuName(chosen: Bool) -> some View {
    modifier(ComposerMenuName())
  }

  func chip(open: Bool = false) -> some View { boardChip(open: open) }

  func composerChipRow() -> some View { modifier(ComposerChipLift()) }

  func composerAttach() -> some View { padding(.trailing, Space.xxs) }

  func composerMenus<Menus: View>(_ menus: Menus) -> some View {
    let gap = Space.sm

    return overlay(alignment: .topLeading) {
      menus.fixedSize(horizontal: false, vertical: true).alignmentGuide(.top) { $0[.bottom] + gap }
    }
  }

  func clipActions(markUp: (() -> Void)? = nil, remove: @escaping () -> Void) -> some View {
    itemActions {
      if let markUp { Button("Mark up…", systemImage: "pencil.tip.crop.circle", action: markUp) }
      Button("Remove", systemImage: "xmark", role: .destructive, action: remove)
    }
  }

  func overlaidComposer() -> some View {
    composerControls().shadow(color: .black.opacity(0.28), radius: 22, y: 10).composerColumn()
  }

  func composerColumn() -> some View { readingColumn().padding(.bottom, Space.xl) }
}

extension EnvironmentValues {
  @Entry var composerPlace = "conversation"
}

enum ComposerRoom {
  static let compact: CGFloat = 22
  static let tall: CGFloat = 260
  static let most: CGFloat = 560

  static func key(_ place: String) -> String { "composer.height.\(place)" }
}

extension View {
  func composerMenuChrome(_ title: String, note: String? = nil, returns: String = "pick") -> some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: Space.xs) {
        Text(title).sectionLabel()
        Spacer(minLength: 0)
        if let note { Text(note).font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1) }
      }
      .padding(.horizontal, Space.sm)
      .padding(.top, 6)
      .padding(.bottom, Space.xs)

      self

      HStack(spacing: 18) {
        Text("↑ ↓ move")
        Text("Return \(returns)")
        Text("Tab complete")
        Text("Esc close")
      }
      .font(.system(size: 12))
      .foregroundStyle(Palette.dim)
      .padding(.horizontal, Space.sm)
      .padding(.top, 10)
      .padding(.bottom, Space.xxs)
      .frame(maxWidth: .infinity, alignment: .leading)
      .overlay(alignment: .top) { Rectangle().fill(Palette.text.opacity(0.07)).frame(height: 1) }
      .padding(.top, Space.xxs)
    }
    .padding(Space.xxs)
    .background(PopoverSurface.fill, in: RoundedRectangle(cornerRadius: PopoverWidth.radius))
    .overlay { PopoverSurface.edge }
    .modifier(ComposerMenuNameColumn())
  }

  func composerPlace(_ place: String) -> some View { environment(\.composerPlace, place) }

  func holdsComposer(_ shown: Bool) -> some View { modifier(HoldsComposer(shown: shown)) }

  func composerField(stored: Bool) -> some View { modifier(ComposerFieldRoom(stored: stored)) }

  func composerHandle(shown: Bool) -> some View { overlay(alignment: .top) { if shown { ComposerGrabber() } } }

  func chipPopover<Content: View>(
    isPresented: Binding<Bool>, @ViewBuilder content: @escaping () -> Content
  )
    -> some View
  {
    modifier(ChipPopover(isPresented: isPresented, popover: content))
  }
}

private struct MenuNameWidth: PreferenceKey {
  static let defaultValue: CGFloat = 0

  static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

extension EnvironmentValues {
  @Entry fileprivate var composerMenuNameColumn: CGFloat = 110
}

private struct ComposerMenuRow: ViewModifier {
  let chosen: Bool
  @Environment(Keyboard.self) private var keyboard

  func body(content: Content) -> some View {
    content
      .padding(.horizontal, Space.sm)
      .frame(minHeight: 36)
      .rowHighlight(chosen: chosen, focused: chosen && keyboard.preferences.vim)
  }
}

private struct ComposerMenuName: ViewModifier {
  @Environment(\.composerMenuNameColumn) private var column

  func body(content: Content) -> some View {
    content.font(ComposerLook.menuName).foregroundStyle(Palette.accent).lineLimit(1).fixedSize()
      .background { GeometryReader { Color.clear.preference(key: MenuNameWidth.self, value: $0.size.width) } }
      .frame(width: column, alignment: .leading)
  }
}

private struct ComposerMenuNameColumn: ViewModifier {
  @State private var column: CGFloat = 110

  func body(content: Content) -> some View {
    content
      .environment(\.composerMenuNameColumn, column)
      .onPreferenceChange(MenuNameWidth.self) { [column = $column] widest in column.wrappedValue = max(110, widest) }
  }
}

extension EnvironmentValues {
  @Entry var composerChipLift: CGFloat = 0
}

struct ComposerChipLift: ViewModifier {
  static let space = "composerCard"
  @State private var lift: CGFloat = 0

  func body(content: Content) -> some View {
    let space = Self.space

    return
      content
      .onGeometryChange(for: CGFloat.self) {
        $0.frame(in: .named(space)).minY
      } action: {
        lift = $0
      }
      .environment(\.composerChipLift, lift)
  }
}

private struct ChipPopover<Popover: View>: ViewModifier {
  @Binding var isPresented: Bool
  let popover: () -> Popover
  @Environment(\.composerChipLift) private var lift
  @State private var width: CGFloat = 0

  func body(content: Content) -> some View {
    content
      .holdsComposer(isPresented)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        width = $0
      }
      .anchoredPopover(
        isPresented: $isPresented,
        attachmentAnchor: .rect(.rect(CGRect(x: width / 2, y: -lift - Space.xs, width: 1, height: 1))),
        arrowEdge: .top
      ) {
        popover().composerControls()
      }
  }
}

// oxlint-disable-next-line visor/comments -- a macOS popover takes key focus from the window's text field
/// A popover takes focus from the composer's field, so the composer stays open while one of its popovers shows.
private struct HoldsComposer: ViewModifier {
  let shown: Bool
  @Environment(\.composerHold) private var hold

  func body(content: Content) -> some View {
    content.onChange(of: shown) { _, shown in
      // A popover closed by a click elsewhere leaves the focus where that click put it.
      if shown { hold.take() } else { hold.release(!PopoverClick.closedPopover) }
    }
    .onDisappear { if shown { hold.release(false) } }
  }
}

private struct ComposerFieldRoom: ViewModifier {
  let stored: Bool
  @Environment(\.composerPlace) private var place

  func body(content: Content) -> some View {
    StoredRoom(place: place) { height in content.frame(minHeight: stored ? height : 0, alignment: .topLeading) }
  }
}

struct StoredComposerRoom<Content: View>: View {
  @Environment(\.composerPlace) private var place
  let content: (CGFloat) -> Content

  init(@ViewBuilder content: @escaping (CGFloat) -> Content) {
    self.content = content
  }

  var body: some View { StoredRoom(place: place, content: content) }
}

private struct StoredRoom<Content: View>: View {
  @AppStorage private var height: Double
  let content: (CGFloat) -> Content

  init(place: String, @ViewBuilder content: @escaping (CGFloat) -> Content) {
    _height = AppStorage(wrappedValue: 0, ComposerRoom.key(place))
    self.content = content
  }

  var body: some View { content(height) }
}

private struct ComposerGrabber: View {
  @Environment(\.composerPlace) private var place

  var body: some View { Grabber(height: AppStorage(wrappedValue: 0, ComposerRoom.key(place))) }
}

private struct Grabber: View {
  @AppStorage private var height: Double
  @State private var start: Double?
  @State private var hovering = false

  init(height: AppStorage<Double>) { _height = height }

  var body: some View {
    Capsule()
      .fill(Palette.text.opacity(hovering || start != nil ? 0.45 : 0.22))
      .frame(width: 48, height: 5)
      .frame(width: 96, height: 16)
      .contentShape(.rect)
      .pointerStyle(.rowResize)
      .onHover { hovering = $0 }
      .gesture(
        DragGesture(minimumDistance: 1, coordinateSpace: .global)
          .onChanged { drag in
            let from = start ?? max(height, ComposerRoom.compact)

            start = from
            height = min(max(from - drag.translation.height, 0), ComposerRoom.most).rounded()
          }
          .onEnded { _ in
            if height <= ComposerRoom.compact { height = 0 }

            start = nil
          }
      )
      .onTapGesture(count: 2) {
        withAnimation(.snappy) { height = height > ComposerRoom.compact ? 0 : ComposerRoom.tall }
      }
      .animation(DeskMotion.hover, value: hovering)
      .accessibilityElement()
      .accessibilityLabel("Composer height")
      .accessibilityValue(height > ComposerRoom.compact ? "\(Int(height)) points" : "Compact")
      .accessibilityAdjustableAction { direction in
        height = min(max(height + (direction == .increment ? 40 : -40), 0), ComposerRoom.most)
      }
  }
}

struct FullnessChip: View {
  let percent: Double?
  let color: Color
  var open = false

  var body: some View { RingShare(percent: percent, color: color, track: color.opacity(0.3)).chip(open: open) }
}

struct ChipModelMark: View {
  let provider: String

  var body: some View { ProviderMark(provider: provider, size: 14) }
}

struct ThinkingChip: View {
  let levels: [ThinkingLevel]
  let level: ThinkingLevel
  let choose: (ThinkingLevel) -> Void
  @State private var open = false
  @State private var keyed: ThinkingLevel?

  static func inModelChip(_ level: ThinkingLevel) -> ThinkingLevel { .off }

  var body: some View {
    if levels.count > 1 {
      Button {
        open = true
      } label: {
        HStack(spacing: 6) {
          Image(systemName: "brain").font(ChatFont.caption)
          Text(level.rawValue).font(ChatFont.chipName)
          ChipChevron()
        }
        .foregroundStyle(level == .off ? Palette.muted : Palette.purple)
        .chip(open: open)
      }
      .accessibilityLabel("Thinking \(level.rawValue)")
      .help("How hard the model thinks before it answers")
      .chipPopover(isPresented: $open) {
        PopoverPanel {
          PopoverHeading("Thinking")

          ForEach(levels, id: \.self) { level in
            PopoverRow(
              level.rawValue.capitalized, selected: level == self.level, highlighted: level == keyed
            ) {
              pick(level)
            }
          }
        }
        .popoverKeys(levels, highlighted: $keyed, choose: pick)
        .onAppear { keyed = level }
      }
    }
  }

  private func pick(_ level: ThinkingLevel) {
    choose(level)
    open = false
  }
}

struct FastChip: View {
  let available: Bool
  let fast: Bool
  let toggle: (Bool) -> Void

  var body: some View {
    if available {
      Button {
        toggle(!fast)
      } label: {
        HStack(spacing: 5) {
          Image(systemName: fast ? "bolt.fill" : "bolt").font(ChatFont.caption)
          Text("fast").font(ChatFont.chipName)
        }
        .foregroundStyle(fast ? Palette.yellow : Palette.muted)
        .chip(open: fast)
      }
      .accessibilityLabel("Fast mode")
      .accessibilityValue(fast ? "On" : "Off")
      .accessibilityAddTraits(fast ? .isSelected : [])
      .help("Fast mode answers sooner for about twice the usage.")
    }
  }
}

struct ShellModeControls: View {
  let mode: ShellComposerMode
  let toggle: () -> Void
  let exit: () -> Void

  var body: some View {
    HStack(spacing: 6) {
      Button(action: toggle) {
        Text(mode.badgeLabel)
          .font(.mono(12, weight: .semibold))
          .foregroundStyle(Palette.purple)
          .lineLimit(1)
          .fixedSize()
          .padding(.horizontal, Space.xs)
          .frame(minHeight: 26)
          .overlay {
            RoundedRectangle(cornerRadius: Space.xs, style: .continuous)
              .strokeBorder(Palette.purple)
          }
          .contentShape(.rect)
      }
      .fixedSize()
      .buttonStyle(.plain)
      .accessibilityLabel(mode.badgeLabel)
      .accessibilityHint("Share the command with the agent")
      .help(
        mode.isShared
          ? "Command output is shared with Visor (click for private)"
          : "Command output is not shared with Visor (click to share)")

      Button(action: exit) {
        Image(systemName: "xmark")
          .font(.system(size: 12, weight: .medium))
          .foregroundStyle(Palette.muted)
          .frame(width: 26, height: 26)
          .contentShape(.rect)
      }
      .buttonStyle(HoverRowStyle(radius: 6))
      .accessibilityLabel("Exit shell mode")
      .help("Exit shell mode")
    }
  }
}
