import SwiftUI
import UIKit
import VisorKit

enum ComposerText {
  static let font = Font.body
  static var platformFont: PlatformFont { .preferredFont(forTextStyle: .body) }
  static let lines = 2...6
}

enum ComposerLook {
  static let outer = EdgeInsets(top: 0, leading: 12, bottom: 6, trailing: 12)
  static let stack: CGFloat = 8
  static let card = EdgeInsets(top: 8, leading: 10, bottom: 8, trailing: 10)
  static let prompt: CGFloat = 10
  static let questionRowFill = Palette.panelDark
  static let cardStack: CGFloat = 6
  static let fieldTop: CGFloat = 12
  static let control = CGSize(width: 42, height: 40)
  static let glyph: CGFloat = 19
  static let overlayBottom: CGFloat = 8
  static let menuName = Font.mono(16)
  static let mentionName = menuName
  static let mentionMark: CGFloat? = nil
  static let menuDetail = ChatFont.subheadline
  static let menuInset: CGFloat = 6
  static let commandToken = false
  static let menusInStack = true
  static let newChatPlaceAbove = false
  static let chipChevron = false

  static func chipName(_ model: ModelOption) -> String { model.shortName }
  static let send = CGSize(width: 22, height: 26)
  static let slimCard = card
  static let restsSlim = false
  static let opening = Animation.snappy
  static let clipsInTray = false
  static let clipChange = Animation.snappy
}

extension View {
  func composerControls() -> some View { self }

  func composerBar() -> some View {
    padding(.horizontal, 16)
      .padding(.vertical, 10)
      .controlGlass(in: .rect(cornerRadius: 22), interactive: false)
      .padding(.horizontal, 12)
  }

  func composerBarAction() -> some View {
    fontWeight(.semibold).glassButton(prominent: true).foregroundStyle(Palette.onAccent)
  }

  func overlaidComposer() -> some View {
    // oxlint-disable-next-line visor/comments -- measured against iOS tab bar geometry
    // The tab bar's edges, measured on an iPhone 17.
    padding(.horizontal, MascotButton.inset)
      .padding(.bottom, ComposerLook.overlayBottom)
      .composerFade()
  }

  func composerMenuChrome(_ title: String, note: String? = nil, returns: String = "pick") -> some View {
    controlGlass(in: .rect(cornerRadius: 22), interactive: false)
  }

  func composerCard() -> some View { composerSurface() }

  func composerMenuRow(chosen: Bool) -> some View {
    padding(.horizontal, 12)
      .padding(.vertical, 10)
      .background(chosen ? Palette.accentSoft : .clear, in: .rect(cornerRadius: 12))
  }

  func composerMenuName(chosen: Bool) -> some View {
    font(ComposerLook.menuName).foregroundStyle(chosen ? Palette.accent : Palette.text)
      .frame(width: 110, alignment: .leading)
  }

  func chip(open: Bool = false) -> some View {
    padding(.horizontal, 10)
      .frame(minHeight: 30)
      .fixedSize()
      .controlGlass(in: .capsule)
      .contentShape(.capsule)
  }

  func composerChipRow() -> some View { self }

  func composerField(stored: Bool) -> some View { self }

  func composerPlace(_ place: String) -> some View { self }

  func composerHandle(shown: Bool) -> some View { self }

  func composerAttach() -> some View { self }

  func composerMenus<Menus: View>(_ menus: Menus) -> some View { self }

  func clipActions(markUp: (() -> Void)? = nil, remove: @escaping () -> Void) -> some View { self }

  func modelPopover(
    isPresented: Binding<Bool>, current: ModelOption?, thinking: ThinkingLevel, fast: Bool? = nil,
    pick: @escaping (ModelOption) -> Void, pickThinking: @escaping (ThinkingLevel) -> Void,
    pickFast: @escaping (Bool) -> Void = { _ in }
  ) -> some View {
    sheet(isPresented: isPresented) {
      ModelPickerSheet(current: current, thinking: thinking, fast: fast) {
        pick($0)
      } pickThinking: {
        pickThinking($0)
      } pickFast: {
        pickFast($0)
      }
      .failureAlert()
    }
  }

  func contextPopover(isPresented: Binding<Bool>, agent: AgentStatus) -> some View {
    sheet(isPresented: isPresented) { ContextSheet(agent: agent).failureAlert() }
  }

  func chipPopover<Content: View>(
    isPresented: Binding<Bool>, @ViewBuilder content: @escaping () -> Content
  )
    -> some View
  {
    sheet(isPresented: isPresented, content: content)
  }
}

struct FullnessChip: View {
  let percent: Double?
  let color: Color
  var open = false

  var body: some View { RingChip(percent: percent, color: color) }
}

struct UsageChipLabel: View {
  let usage: ProviderUsage
  var open = false

  static func shows(_ usage: ProviderUsage) -> Bool { usage.available }

  var body: some View {
    let percent = usage.primary?.percentage

    FullnessChip(percent: percent, color: RingChip.usage(percent), open: open)
  }
}

struct ChipModelMark: View {
  let provider: String

  var body: some View { ProviderMark(provider: provider, size: 13) }
}

struct ThinkingChip: View {
  init(levels _: [ThinkingLevel], level _: ThinkingLevel, choose _: @escaping (ThinkingLevel) -> Void) {}

  static func inModelChip(_ level: ThinkingLevel) -> ThinkingLevel { level }

  var body: some View { EmptyView() }
}

struct FastChip: View {
  init(available _: Bool, fast _: Bool, toggle _: @escaping (Bool) -> Void) {}

  var body: some View { EmptyView() }
}

struct ShellModeControls: View {
  let mode: ShellComposerMode
  let toggle: () -> Void
  let exit: () -> Void

  var body: some View {
    HStack(spacing: 6) {
      Button(action: toggle) {
        ChipLabel(mode.badgeLabel, mono: true, active: true)
      }
      .accessibilityLabel(mode.badgeLabel)
      .accessibilityHint("Share the command with the agent")

      Button(action: exit) {
        ChipLabel("Exit", systemImage: "xmark")
      }
      .accessibilityLabel("Exit shell mode")
    }
  }
}
