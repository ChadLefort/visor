import AppKit
import SwiftUI
import VisorKit

struct BrowserPaneView: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  let model: BrowserPaneModel
  var pane: PaneID?
  var showsTabs = true
  @Environment(\.paneFocused) private var focused
  @Environment(\.vimCovered) private var covered
  @State private var room = BarRoom(width: 800, picker: false, adding: false)

  private var session: BrowserSession { model.session }

  var body: some View {
    VStack(spacing: 0) {
      if let conversation = model.conversation, let pane {
        LinkedConversationBanner(conversation: conversation, pane: pane, kind: "browser")
      }

      if let client = app.client {
        let reach = BrowserReach(client: client, linkedHosts: app.group.hosts)

        if showsTabs { BrowserTabStrip(session: session, reach: reach).vimControls(.browserBar) }

        if let tab = session.shown {
          BrowserBar(session: session, tab: tab, room: room)
            .vimControls(.browserBar)
            .padding(.top, showsTabs ? 0 : Space.xs)

          if let status = status(tab) { statusLine(status) }

          BrowserPage(tab: tab)
            .id(tab.id)
            .task(id: tab.browserReady && keyboard.preferences.vim) {
              if tab.browserReady { await tab.followKeys(keyboard.preferences.vim) }
            }
            .overlay(alignment: .top) { loading(tab) }
            .clipShape(PaneLook.shape)
            .overlay { PaneLook.shape.strokeBorder(Palette.borderSubtle) }
            .padding(.top, Space.xs)
            .padding([.horizontal, .bottom], Space.floatInset)
        }
      }
    }
    .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .clipped()
    .background {
      if session.tabs.count > 1 { Color.clear.vimTabs(step: step) }
    }
    .onGeometryChange(for: BarRoom.self) {
      [picker = session.picker != nil, adding = session.shown.flatMap { AddExtensionButton.offers(on: $0) } != nil] in
      BarRoom(width: $0.size.width, picker: picker, adding: adding)
    } action: {
      room = $0
    }
    .onChange(of: focused && !covered, initial: true) { _, inUse in
      if inUse { ExtensionWindows.shared.use(session) }
    }
    .task(id: app.client?.server.origin) {
      guard let client = app.client else { return }

      model.start(BrowserReach(client: client, linkedHosts: app.group.hosts))
    }
    .paneValue(
      \.pageHistory,
      session.shown.map { tab in
        PageHistory(
          canGoBack: tab.canGoBack, canGoForward: tab.canGoForward, back: tab.back,
          forward: tab.forward, web: tab.hosts.page)
      }
    )
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Browser")
  }

  private func step(_ by: Int) {
    let tabs = session.tabs

    guard let shown = session.shown, let at = tabs.firstIndex(where: { $0.id == shown.id }) else { return }

    let window = shown.hosts.page.window
    let held = BrowserFocus.keys(window?.firstResponder) === shown.keys

    session.select(tabs[(at + by + tabs.count) % tabs.count].id)

    if held { DispatchQueue.main.async { BrowserFocus.follow(session.shown?.hosts, in: window) } }
  }

  private func status(_ tab: BrowserTab) -> String? {
    if session.picker?.mode == .element { return BrowserPicker.hint }

    return session.picker?.problem ?? tab.notice
  }

  private func statusLine(_ text: String) -> some View {
    Text(text)
      .font(.system(size: 12.5))
      .foregroundStyle(Palette.text)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, Space.md)
      .padding(.vertical, Space.xs)
      .background(Palette.accentSoft, in: .rect(cornerRadius: Space.xs))
      .overlay { RoundedRectangle(cornerRadius: Space.xs).strokeBorder(Palette.borderSubtle) }
      .padding(.horizontal, Space.floatInset)
      .padding(.top, Space.xs)
      .accessibilityAddTraits(.updatesFrequently)
  }

  @ViewBuilder
  private func loading(_ tab: BrowserTab) -> some View {
    if tab.loading, tab.address != nil {
      GeometryReader { space in
        Capsule().fill(Palette.accent).frame(width: space.size.width * max(0.08, tab.progress), height: 2)
      }
      .frame(height: 2)
      .transition(.opacity)
      .allowsHitTesting(false)
    }
  }
}

private struct BrowserPage: View {
  let tab: BrowserTab

  var body: some View {
    ZStack {
      if tab.address == nil {
        BrowserStartPage(tab: tab)
      } else {
        BrowserTabView(hosts: tab.hosts)
          .overlay {
            if let problem = tab.problem {
              ContentUnavailableView {
                Label(problem.title, systemImage: "globe")
              } description: {
                Text(problem.line)
              } actions: {
                HStack(spacing: Space.sm) {
                  if problem == .hung {
                    Button("Wait") { tab.waitForPage() }
                  }

                  Button(problem.action) { tab.reload() }
                }
                .buttonStyle(BoardButtonStyle())
              }
              .frame(maxWidth: .infinity, maxHeight: .infinity)
              .background(Palette.bg)
            }
          }
      }
    }
    .task(id: "\(tab.address?.absoluteString ?? "") \(tab.loading) \(tab.iconURL ?? "")") {
      guard let address = tab.address, !tab.loading else { return }

      BrowserHistory.remember(address, title: tab.title, icon: tab.iconURL)
    }
  }
}

private struct BrowserTabStrip: View {
  let session: BrowserSession
  let reach: BrowserReach

  var body: some View {
    HStack(spacing: Space.xxs) {
      ScrollView(.horizontal) {
        HStack(spacing: Space.xxs) {
          ForEach(session.tabs) { tab in
            BrowserTabButton(tab: tab, chosen: tab.id == session.shown?.id) {
              session.select(tab.id)
            } close: {
              DeskMotion.panel { session.close(tab.id) }
            }
          }
        }
        .padding(.vertical, 2)
      }
      .scrollIndicators(.hidden)
      .scrollEdgeFades(.horizontal)

      Button("New tab", systemImage: "plus") { DeskMotion.panel { session.add(reach, url: nil) } }
        .labelStyle(.iconOnly)
        .buttonStyle(BarButtonStyle())
        .controlGlass(in: .circle)
        .hint("New tab")
        .keyboardShortcut("t", modifiers: [.command, .option])
    }
    .padding(.horizontal, Space.floatInset)
    .padding(.top, Space.xs)
    .padding(.bottom, Space.xs)
  }
}

private struct BrowserTabButton: View {
  let tab: BrowserTab
  let chosen: Bool
  let select: () -> Void
  let close: () -> Void
  @State private var hovering = false

  var body: some View {
    HStack(spacing: Space.xxs) {
      Button(action: select) {
        HStack(spacing: 6) {
          BrowserFavicon(image: tab.favicon).opacity(chosen ? 1 : 0.75)

          Text(tab.label)
            .font(.system(size: 12, weight: chosen ? .medium : .regular))
            .foregroundStyle(chosen || hovering ? Palette.text : Palette.muted)
            .lineLimit(1)
            .truncationMode(.tail)
        }
        .frame(minWidth: 56, maxWidth: 164, alignment: .leading)
        .contentShape(.capsule)
      }
      .buttonStyle(.plain)
      .accessibilityAddTraits(chosen ? .isSelected : [])
      .help(tab.address?.absoluteString ?? tab.label)

      Button("Close \(tab.label)", systemImage: "xmark", action: close)
        .labelStyle(.iconOnly)
        .font(.system(size: 9, weight: .bold))
        .foregroundStyle(Palette.dim)
        .frame(width: 18, height: 18)
        .contentShape(.circle)
        .buttonStyle(.plain)
        .opacity(chosen || hovering ? 1 : 0)
        .hint("Close tab")
    }
    .padding(.leading, Space.sm)
    .padding(.trailing, 6)
    .frame(height: 30)
    .background {
      if !chosen, hovering { Capsule().fill(Palette.text.opacity(0.06)) }
    }
    .controlGlass(in: .capsule, tint: chosen ? nil : .clear)
    .opacity(chosen ? 1 : 0.9)
    .onHover { hovering = $0 }
    .itemActions {
      Button("Close tab", systemImage: "xmark", action: close)

      if let address = tab.address {
        if let page = tab.page { FavoriteAction(page: page) }
        Button("Copy address", systemImage: "link") { Clipboard.copy(address.absoluteString) }
      }
    }
  }
}

struct BrowserFavicon: View {
  let image: NSImage?
  var size: CGFloat = 14

  var body: some View {
    if let image {
      Image(nsImage: image).resizable().interpolation(.high).scaledToFit()
        .frame(width: size, height: size)
        .clipShape(.rect(cornerRadius: 2))
    } else {
      Image(systemName: "globe").font(.system(size: size - 2)).foregroundStyle(Palette.dim).frame(
        width: size, height: size)
    }
  }
}

private nonisolated struct BarRoom: Equatable {
  let wide: Bool
  let holdsTools: Bool
  let buttons: Int

  init(width: Double, picker: Bool, adding: Bool) {
    wide = width >= 560

    let taken = (wide ? 500.0 : 312) + (picker ? 92 : 0) + (adding ? (wide ? 140 : 60) : 0)

    holdsTools = width >= taken
    buttons = max(0, Int((width - taken) / 52))
  }
}

private struct BrowserBar: View {
  let session: BrowserSession
  let tab: BrowserTab
  let room: BarRoom
  @Environment(PaneStore.self) private var paneStore
  @State private var signingOut = false
  @State private var adding = ExtensionRequest()

  var body: some View {
    ZStack {
      if tab.address == nil {
        let title = Text("New tab").font(.system(size: 13, weight: .medium)).lineLimit(1)

        HStack(spacing: Space.xs) {
          navigation

          if room.wide {
            Spacer(minLength: 0)
          } else {
            ViewThatFits(in: .horizontal) {
              title
              Color.clear.frame(height: 1)
            }
            .frame(maxWidth: .infinity)
          }

          customize
          more
        }
        .overlay {
          if room.wide { title.allowsHitTesting(false) }
        }
      } else if room.wide {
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
    .font(.system(size: 14))
    .foregroundStyle(Palette.text)
    .padding(.horizontal, Space.floatInset)
    .padding(.bottom, Space.xs)
    .overlay(alignment: .bottom) {
      Rectangle()
        .fill(Palette.borderSubtle)
        .frame(height: 1)
        .padding(.horizontal, Space.floatInset)
    }
    .asksToAdd(adding)
    .confirmationDialog("Sign out of this browser?", isPresented: $signingOut) {
      Button("Sign out", role: .destructive) {
        CEFRuntime.shared.clearStorage()
        tab.reload()
      }
    } message: {
      Text("Every site in this browser signs out, and its pages reload.")
    }
  }

  private var navigation: some View {
    HStack(spacing: 0) {
      Button("Back", systemImage: "chevron.backward") { tab.back() }
        .disabled(!tab.canGoBack)
        .hint("Back")
      Button("Forward", systemImage: "chevron.forward") { tab.forward() }
        .disabled(!tab.canGoForward)
        .hint("Forward")
      Button("Reload", systemImage: "arrow.clockwise") { tab.reload() }
        .disabled(tab.address == nil)
        .hint("Reload", keys: "⌘R")
    }
    .buttonStyle(BarButtonStyle())
    .padding(2)
    .controlGlass(in: .capsule)
  }

  private var customize: some View {
    let button = Button("Customize", systemImage: "slider.horizontal.3") {
      DeskMotion.panel { tab.start.customizing.toggle() }
    }

    return Group {
      if room.wide {
        button.labelStyle(.titleAndIcon).buttonStyle(BoardButtonStyle(height: 34))
      } else {
        button.labelStyle(.iconOnly).buttonStyle(BarButtonStyle()).padding(2).controlGlass(in: .capsule)
          .hint("Customize")
      }
    }
    .accessibilityAddTraits(tab.start.customizing ? .isSelected : [])
  }

  private var tools: some View {
    HStack(spacing: Space.xs) {
      if room.holdsTools, let picker = session.picker {
        let picking = picker.mode == .element

        HStack(spacing: 0) {
          pick(picker)
            .foregroundStyle(picking ? Palette.onAccent : Palette.text)
            .background { if picking { Capsule().fill(Palette.accent).padding(1) } }
            .hint(picking ? "Stop picking" : "Pick an element")
            .accessibilityAddTraits(picking ? .isSelected : [])

          capture(picker).hint("Capture the page")
        }
        .buttonStyle(BarButtonStyle())
        .padding(2)
        .controlGlass(in: .capsule)
      }

      AddExtensionButton(tab: tab, wide: room.wide, request: adding)

      if let sites = UBlock.shared.sites, ExtensionBridge.shared.sees(StoreExtension.ublock, tab) {
        BrowserBlockerButton(tab: tab, sites: sites)
      }

      ExtensionButtons(session: session, items: Array(extensions.prefix(room.buttons)))

      if room.holdsTools {
        developerTools
          .foregroundStyle(inspecting ? Palette.accent : Palette.text)
          .buttonStyle(BarButtonStyle())
          .padding(2)
          .controlGlass(in: .capsule)
          .hint("Developer tools", keys: "F12")
          .accessibilityAddTraits(inspecting ? .isSelected : [])
      }

      more
    }
  }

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

  private var extensions: [InstalledExtension] { ExtensionBridge.shared.buttons(in: tab) }

  private var more: some View {
    let others = extensions.dropFirst(tab.address == nil ? 0 : room.buttons)

    return Menu("More", systemImage: "ellipsis") {
      if !others.isEmpty {
        ExtensionMenuItems(session: session, items: Array(others))

        Divider()
      }

      if tab.address != nil, !room.holdsTools {
        if let picker = session.picker {
          pick(picker)
          capture(picker)
        }

        developerTools

        Divider()
      }

      if let address = tab.address {
        if let page = tab.page { FavoriteAction(page: page) }
        Button("Open in your browser", systemImage: "safari") { NSWorkspace.shared.open(address) }
        Button("Copy address", systemImage: "link") { Clipboard.copy(address.absoluteString) }

        Divider()
      }

      Button("Sign out of this browser…", systemImage: "rectangle.portrait.and.arrow.right") { signingOut = true }
    }
    .menuStyle(.button)
    .menuIndicator(.hidden)
    .fixedSize()
    .buttonStyle(BarButtonStyle())
    .padding(2)
    .background { ExtensionAnchor(button: ExtensionButtons.more, session: session) }
    .controlGlass(in: .capsule)
    .hint("More")
  }
}

struct BarButtonStyle: ButtonStyle {
  @Environment(\.isEnabled) private var enabled

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .frame(width: 40, height: 34)
      .opacity(enabled ? (configuration.isPressed ? 0.6 : 1) : 0.35)
      .contentShape(.capsule)
  }
}
