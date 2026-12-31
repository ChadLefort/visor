import AppKit
import SwiftUI
import VisorKit

nonisolated struct BarRoom: Equatable {
  let wide: Bool
  let slots: Int

  init(width: Double, adding: Bool) {
    wide = width >= 560

    let taken = (wide ? 396.0 : 208) + (adding ? (wide ? 140 : 60) : 0)

    slots = max(0, Int((width - taken) / 52))
  }

  init(paneWidth width: Double, adding: Bool) {
    wide = width >= 620
    slots = max(0, Int((width - (wide ? 420 : 340) - (adding ? 44 : 0)) / 42))
  }
}

struct BrowserBar: View {
  let session: BrowserSession
  let tab: BrowserTab
  let room: BarRoom
  var pane: PaneID?
  @Environment(PaneStore.self) private var paneStore
  @State private var signingOut = false
  @State private var adding = ExtensionRequest()
  @State private var customizing = false

  var body: some View {
    ZStack {
      if tab.address == nil {
        let title = Text("New tab").font(.desk(.body, weight: .medium)).lineLimit(1).allowsHitTesting(false)

        HStack(spacing: Space.xs) {
          navigation

          if pane != nil || room.wide {
            Spacer(minLength: 0)
          } else {
            ViewThatFits(in: .horizontal) {
              title
              Color.clear.frame(height: 1)
            }
            .frame(maxWidth: .infinity)
          }

          customize
          menus(for: extensions)
        }
        .overlay {
          if pane == nil, room.wide { title }
        }
      } else if pane != nil || room.wide {
        HStack(spacing: Space.xs) {
          navigation
          BrowserAddress(session: session, tab: tab)
          tools
        }
      } else {
        VStack(spacing: Space.xs) {
          HStack(spacing: Space.xs) {
            navigation
            Spacer(minLength: 0)
            tools
          }

          BrowserAddress(session: session, tab: tab)
        }
      }
    }
    .labelStyle(.iconOnly)
    .font(.desk(.row))
    .foregroundStyle(Palette.text)
    .asksToAdd(adding)
    .confirmationDialog("Sign out of this browser?", isPresented: $signingOut) {
      Button("Sign out", role: .destructive) {
        CEFRuntime.shared.clearStorage(context: tab.context?.pointer)
        tab.media.memory.answers = MediaAnswers()
        BrowserTabRegistry.shared.reload(sharing: tab.context)
      }
    } message: {
      Text("Every site in this browser signs out and has to ask again for the microphone and camera. Its pages reload.")
    }
  }

  private var navigation: some View {
    HStack(spacing: 0) {
      Button("Back", systemImage: "chevron.backward") { tab.back() }
        .disabled(!tab.canGoBack)
        .hint("Back")

      if pane == nil || room.wide || tab.canGoForward {
        Button("Forward", systemImage: "chevron.forward") { tab.forward() }
          .disabled(!tab.canGoForward)
          .hint("Forward")
      }

      Button("Reload", systemImage: "arrow.clockwise") { tab.reload() }
        .disabled(tab.address == nil)
        .hint("Reload", keys: "⌘R")
    }
    .barCapsule()
  }

  private var customize: some View {
    let button = Button("Customize", systemImage: "slider.horizontal.3") {
      DeskMotion.panel { tab.start.customizing.toggle() }
    }

    return Group {
      if pane == nil, room.wide {
        button.labelStyle(.titleAndIcon).buttonStyle(BoardButtonStyle())
      } else {
        button.labelStyle(.iconOnly).barCapsule().hint("Customize")
      }
    }
    .accessibilityAddTraits(tab.start.customizing ? .isSelected : [])
  }

  private var tools: some View {
    let (shown, rest) = BrowserBarChoices.shared.choices.fit(
      BrowserBarItem.all(in: session, on: tab), slots: room.slots)

    return HStack(spacing: Space.xs) {
      AddExtensionButton(tab: tab, wide: room.wide && pane == nil, request: adding)

      ForEach(shown) { item in
        button(item).itemActions {
          Button(item.isExtension ? "Move to the extensions menu" : "Hide from the toolbar", systemImage: "eye.slash") {
            DeskMotion.panel { BrowserBarChoices.shared.choices.turn(item.id, on: false) }
          }
          customizeBar
        }
      }

      menus(for: rest)
    }
  }

  @ViewBuilder
  private func button(_ item: BrowserBarItem) -> some View {
    switch item {
    case .picker:
      if let picker = session.picker {
        let picking = picker.mode == .element

        HStack(spacing: 0) {
          pick(picker)
            .foregroundStyle(picking ? Palette.onAccent : Palette.text)
            .background { if picking { Capsule().fill(Palette.accent).padding(1) } }
            .hint(picking ? "Stop picking" : "Pick an element")
            .accessibilityAddTraits(picking ? .isSelected : [])

          capture(picker).hint("Capture the page")
        }
        .barCapsule()
      }
    case .blocker:
      if let sites = UBlock.shared.sites { BrowserBlockerButton(tab: tab, sites: sites).barCapsule() }
    case .added(let item):
      ExtensionButton(item: item, session: session).barCapsule()
    case .tools:
      developerTools
        .foregroundStyle(inspecting ? Palette.accent : Palette.text)
        .barCapsule()
        .hint("Developer tools", keys: "F12")
        .accessibilityAddTraits(inspecting ? .isSelected : [])
    }
  }

  @ViewBuilder
  private func menus(for rest: [BrowserBarItem]) -> some View {
    let extensions = rest.compactMap(\.addedExtension)

    if !extensions.isEmpty {
      ExtensionsMenu(session: session, items: extensions) { customizeBar }.barCapsule()
    }

    more(holding: rest.filter { !$0.isExtension })
      .barCapsule()
      .anchoredPopover(isPresented: $customizing, arrowEdge: .bottom) { BrowserBarCustomize() }
  }

  private var customizeBar: some View {
    Button("Customize toolbar…", systemImage: "slider.horizontal.3") { customizing = true }
  }

  private var extensions: [BrowserBarItem] { BrowserBarItem.all(in: session, on: tab).filter(\.isExtension) }

  private var inspecting: Bool { paneStore.toolsPane(of: session) != nil }

  private func pick(_ picker: BrowserPicker) -> some View {
    Button(picker.mode == .element ? "Stop picking" : "Pick an element", systemImage: "cursorarrow.rays") {
      picker.toggleElements(in: tab)
    }
    .disabled(tab.address == nil || picker.mode == .view)
  }

  private func capture(_ picker: BrowserPicker) -> some View {
    Button("Capture the page", systemImage: "camera") { picker.capturePage(in: tab) }
      .disabled(tab.address == nil || picker.mode != nil)
  }

  private var developerTools: some View {
    Button(
      inspecting ? "Hide developer tools" : "Show developer tools", systemImage: "wrench.and.screwdriver"
    ) {
      paneStore.toggleTools(of: session)
    }
    .disabled(tab.address == nil && !inspecting)
  }

  private func more(holding rest: [BrowserBarItem]) -> some View {
    Menu("More", systemImage: "ellipsis") {
      if pane != nil {
        Button("New tab", systemImage: "plus") { session.newTab() }

        Divider()
      }

      if tab.address != nil, !rest.isEmpty {
        ForEach(rest) { hidden($0) }

        Divider()
      }

      if let address = tab.address {
        if let page = tab.page { FavoriteAction(page: page) }
        Button("Open in your browser", systemImage: "safari") { NSWorkspace.shared.open(address) }
        Button("Copy address", systemImage: "link") { Clipboard.copy(address.absoluteString) }

        SiteMediaMenu(tab: tab)

        Divider()
      }

      customizeBar
      Button("Sign out of this browser…", systemImage: "rectangle.portrait.and.arrow.right") { signingOut = true }

      if let pane { paneItems(pane) }
    }
    .menuStyle(.button)
    .menuIndicator(.hidden)
    .fixedSize()
    .hint("More")
  }

  @ViewBuilder
  private func paneItems(_ pane: PaneID) -> some View {
    if let conversation = paneStore.models[pane]?.linkedConversation {
      Divider()

      Button("Go to its chat", systemImage: "bubble.left") {
        paneStore.focusConversation(conversation, from: pane)
      }
    }

    if !paneStore.floats(pane) {
      Divider()

      PaneMenu(pane: pane)
    }
  }

  @ViewBuilder
  private func hidden(_ item: BrowserBarItem) -> some View {
    switch item {
    case .picker:
      if let picker = session.picker {
        pick(picker)
        capture(picker)
      }
    case .blocker:
      if let sites = UBlock.shared.sites { BrowserBlockerButton(tab: tab, sites: sites) }
    case .tools: developerTools
    case .added: EmptyView()
    }
  }
}

extension View {
  func barCapsule(width: CGFloat = 40) -> some View {
    buttonStyle(BarButtonStyle(width: width)).padding(BarButtonStyle.inset).controlGlass(in: .capsule)
  }
}

struct BarButtonStyle: ButtonStyle {
  static let inset: CGFloat = 2
  let width: CGFloat
  @State private var hovered = false
  @Environment(\.isEnabled) private var enabled
  @Environment(\.barControlHeight) private var height

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .frame(width: height < ControlHeight.regular ? 34 : width, height: height - Self.inset * 2)
      .background(Palette.text.opacity(enabled && hovered ? 0.06 : 0), in: .capsule)
      .opacity(enabled ? (configuration.isPressed ? 0.6 : 1) : 0.35)
      .contentShape(.capsule)
      .onHover { hovered = $0 }
      .animation(DeskMotion.hover, value: hovered)
  }
}
