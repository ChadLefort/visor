import SwiftUI
import VisorKit

/// Sign-in until there's a server, then the tabs and everything pushed from them.
struct RootView: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    @Bindable var app = app

    Group {
      if app.signedOut {
        SignInView()
      } else if app.connecting {
        // Where the launch screen draws the mark, so it carries on into the scan.
        SentinelLoading(caption: "Connecting to \(app.server?.origin.host() ?? "Visor")", size: 120)
          .ignoresSafeArea()
      } else {
        AppStack()
      }
    }
    .screenBackground()
    #if DEBUG
      // The runs' StandBy layout, which the simulator can't show itself, for the tours.
      .overlay {
        if DemoMode.standBy, let name = DemoMode.activity {
          // On its side, scaled up from the Lock Screen's size to an iPhone 17's, as StandBy shows it;
          // the app itself stays upright.
          StandByActivity(state: LiveActivities.sample(name))
          .frame(width: 437, height: 201)
          .scaleEffect(2)
          .rotationEffect(.degrees(90))
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(.black)
          .ignoresSafeArea()
        }
      }
    #endif
    .preferredColorScheme(ThemeStore.shared.theme.light ? .light : .dark)
    .onOpenURL { app.open($0) }
    .failureAlert()
  }
}

/// The tab bar, with Home first, the owner's three picks and Sentinel's button beside them, and the
/// slide-out under it all with the rest of the places, as the desktop app keeps its places in a
/// sidebar. A swipe from the left edge of a tab's first screen pulls it out; on a pushed screen that
/// swipe stays the system's Back.
struct AppStack: View {
  @Environment(AppModel.self) private var app
  // Letting go animates the finger's offset back with the open or close, so it doesn't jump first.
  @GestureState(resetTransaction: Transaction(animation: .snappy)) private var drag: CGFloat = 0

  var body: some View {
    @Bindable var app = app

    GeometryReader { geometry in
      let width = min(geometry.size.width * 0.82, 330)
      let shown = max(0, min(width, (app.sidebarOpen ? width : 0) + drag))

      let corner = 32 * min(1, shown / 60)

      ZStack(alignment: .leading) {
        Sidebar()
          .padding(.top, Self.windowInsets.top)
          .padding(.bottom, Self.windowInsets.bottom)
          .frame(width: width)
          .offset(x: (shown - width) * 0.25)
          // Shut, it's out of reach: neither taps nor VoiceOver land on it under the tabs.
          .allowsHitTesting(shown > 0)
          .accessibilityHidden(shown == 0)

        // The tabs' shadow, drawn by a plain shape behind them: a shadow on the tabs themselves would
        // render all of them, glass included, off screen on every frame of the slide.
        RoundedRectangle(cornerRadius: corner)
          .fill(Palette.bg)
          .shadow(color: .black.opacity(0.35 * min(1, shown / 60)), radius: 20)
          .offset(x: shown)
          .ignoresSafeArea()

        AppTabs()
          // The screens' own colour behind their bars and composers, not the slide-out's from under them.
          .background(Palette.bg.ignoresSafeArea())
          .overlay {
            Color.black.opacity(0.3 * shown / width)
              .ignoresSafeArea()
              .allowsHitTesting(shown > 0)
              .onTapGesture { slide(open: false) }
              .gesture(pull(width: width))
          }
          // The edge the slide-out is pulled from, a strip of its own so a tab's own sideways drags,
          // like Jira's columns, stay its own.
          .overlay(alignment: .leading) {
            Color.clear
              .frame(width: 14)
              .contentShape(.rect)
              .gesture(pull(width: width))
              .ignoresSafeArea()
              .allowsHitTesting(app.path.isEmpty && shown == 0)
          }
          .clipShape(.rect(cornerRadius: corner))
          .offset(x: shown)
      }
    }
    // The tabs are clipped for the slide-out, so all of this reaches under the status bar and the home
    // indicator, or those strips would show the slide-out's colour; the slide-out keeps clear of them
    // by the window's own insets.
    .ignoresSafeArea()
    // Outside what ignores the safe area, so it stays above the keyboard.
    .overlay { NewChatComposer() }
    .background(Palette.panelDark.ignoresSafeArea())
    .fullScreenCover(
      isPresented: Binding {
        app.sentinel != nil
      } set: {
        if !$0 { app.closeSentinel() }
      }
    ) {
      SentinelView()
    }
    .sheet(isPresented: $app.paletteOpen) { CommandPalette() }
    // A link that asked for the palette at launch, before the tabs were on screen, opens it now.
    .task {
      guard app.paletteOpen else { return }

      app.paletteOpen = false
      try? await Task.sleep(for: .milliseconds(400))
      app.paletteOpen = true
    }
    // ⌘K on a keyboard opens the palette from anywhere, as on the desktop.
    .background {
      Button("Open the palette") { app.paletteOpen = true }
        .keyboardShortcut("k", modifiers: .command)
        .hidden()
    }
  }

  private static var windowInsets: UIEdgeInsets {
    UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.safeAreaInsets ?? .zero
  }

  private func pull(width: CGFloat) -> some Gesture {
    // Measured on the screen, not the tabs, which move under the finger as it drags.
    DragGesture(minimumDistance: 12, coordinateSpace: .global)
      .updating($drag) { value, state, _ in
        guard app.sidebarOpen || value.startLocation.x < 36 else { return }

        state = value.translation.width
      }
      .onEnded { value in
        guard app.sidebarOpen || value.startLocation.x < 36 else { return }

        let travelled = value.predictedEndTranslation.width

        slide(open: app.sidebarOpen ? travelled > -width / 3 : travelled > width / 3)
      }
  }

  private func slide(open: Bool) {
    withAnimation(.snappy) { app.sidebarOpen = open }
  }
}

/// The tab bar's tabs, each with its own stack, and Sentinel's button in the search tab's round slot.
private struct AppTabs: View {
  @Environment(AppModel.self) private var app
  // Set for a moment when Sentinel's slot is picked without its button, as VoiceOver or a keyboard
  // can, so the bar picks the tab shown again after.
  @State private var sentinelPicked = false

  private enum Slot: Hashable {
    case place(Place)
    case sentinel
  }

  var body: some View {
    TabView(selection: selection) {
      ForEach(app.tabs) { place in
        Tab(value: Slot.place(place)) {
          NavigationStack(path: stack(place)) {
            Group {
              if place == .home { HomeView() } else { RouteScreen(route: place.path[0]) }
            }
            .routes()
          }
        } label: {
          Label {
            Text(place.title)
          } icon: {
            if let mark = place.mark, let image = UIImage.tabMark(mark) {
              Image(uiImage: image)
            } else {
              Image(systemName: place.symbol).environment(\.symbolVariants, .none)
            }
          }
        }
        .accessibilityIdentifier("tab-\(place.rawValue)")
      }

      Tab(value: Slot.sentinel, role: .prominent) {
        Color.clear
      } label: {
        Label {
          Text("Sentinel")
        } icon: {
          Image(uiImage: UIImage.sentinelTab)
        }
        // Sentinel's button over it is the one VoiceOver reads.
        .accessibilityHidden(true)
      }
    }
    .tint(Palette.accent)
    .overlay(alignment: .bottomTrailing) {
      if !barHidden {
        SentinelButton()
          .padding([.trailing, .bottom], SentinelButton.inset)
          .ignoresSafeArea()
          .transition(.opacity)
      }
    }
    .animation(.snappy, value: barHidden)
  }

  // The screens that hide the tab bar for bars of their own hide Sentinel's button with it.
  private var barHidden: Bool {
    switch app.path.last {
    case .conversation, .reply, .linked, .terminal, .rexTerminal, .editor: true
    default: false
    }
  }

  private var selection: Binding<Slot> {
    Binding {
      sentinelPicked ? .sentinel : .place(app.shownTab)
    } set: { slot in
      switch slot {
      case .place(let place): app.tab = place
      case .sentinel:
        sentinelPicked = true
        if app.compose == nil { app.compose = NewChatRequest() }
        Task { sentinelPicked = false }
      }
    }
  }

  private func stack(_ place: Place) -> Binding<[Route]> {
    Binding {
      app.paths[place] ?? []
    } set: {
      app.paths[place] = $0
    }
  }
}

extension UIImage {
  /// Sentinel's mark in its own colours, at a tab icon's size.
  /// Drawn once for each theme, since its eye glows in the theme's accent.
  @MainActor static var sentinelTab: UIImage {
    let theme = ThemeStore.shared.theme.id

    if let drawn = sentinelTabs[theme] { return drawn }

    let renderer = ImageRenderer(content: SentinelMark(halo: 0).frame(width: 36, height: 36))

    renderer.scale = 3

    let drawn = (renderer.uiImage ?? UIImage()).withRenderingMode(.alwaysOriginal)

    sentinelTabs[theme] = drawn

    return drawn
  }

  @MainActor private static var sentinelTabs: [String: UIImage] = [:]

  /// A brand's mark at a tab icon's size, drawn in the tab bar's colours.
  static func tabMark(_ name: String) -> UIImage? {
    guard let mark = UIImage(named: name) else { return nil }

    let side: CGFloat = 24
    let fitted = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in
      let scale = min(side / mark.size.width, side / mark.size.height) * 0.85
      let size = CGSize(width: mark.size.width * scale, height: mark.size.height * scale)

      mark.draw(in: CGRect(origin: CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2), size: size))
    }

    return fitted.withRenderingMode(.alwaysTemplate)
  }
}

/// The slide-out: the Visor switcher, what needs the owner and what runs, the places that aren't tabs,
/// pinned conversations, and Settings with the owner at its foot.
struct Sidebar: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack(spacing: 12) {
        SentinelMark().frame(width: 34)
        Wordmark(size: 22)
      }
      .padding(.horizontal, 20)
      .padding(.top, 2)

      VStack(spacing: 8) {
        VisorSwitcher()
        counts
      }
      .padding(.horizontal, 14)

      // The list's first row sits right under the divider.
      VStack(spacing: 0) {
        Rectangle()
          .fill(Palette.borderSubtle)
          .frame(height: 1)
          .padding(.horizontal, 20)
          .accessibilityHidden(true)

        // The places in the web rail's order, then Pinned's heading as a row: a plain list's headers stick
        // to the top, and the scroll edge's blur would smear the rows under it.
        List {
          ForEach(slideOut) { place($0) }

          if !pinned.isEmpty {
            Text("Pinned")
              .font(.footnote.weight(.semibold))
              .foregroundStyle(Palette.dim)
              .padding(.top, 12)
              .listRowSeparator(.hidden, edges: .top)
              .listRowBackground(Color.clear)
              .accessibilityAddTraits(.isHeader)

            ForEach(pinned) { item in conversation(item) }
          }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .scrollEdgeEffectHidden(true, for: .top)
        .environment(\.defaultMinListRowHeight, 44)
      }

      Button {
        go([.settings])
      } label: {
        HStack(spacing: 12) {
          AccountAvatar(owner: app.owner, size: 34)

          VStack(alignment: .leading, spacing: 1) {
            Text(app.owner?.name ?? "Account").lineLimit(1)
            Text("Settings").font(.caption).foregroundStyle(Palette.dim)
          }

          Spacer()
          Image(systemName: "gearshape").foregroundStyle(Palette.dim)
        }
        .foregroundStyle(Palette.text)
        .padding(.horizontal, 20)
        .padding(.vertical, 14)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
    }
    .background(Palette.panelDark)
  }

  private var counts: some View {
    HStack(spacing: 8) {
      count(app.needRows.count, "need you", symbol: Place.needs.symbol, tint: Palette.yellow, opens: .needsYou)
      count(
        app.dashboard?.running.count ?? 0, "running", symbol: "waveform.path.ecg", tint: Palette.accent, opens: .work)
    }
  }

  /// A count with its glyph in front, as the desktop's header shows them.
  private func count(_ number: Int, _ label: String, symbol: String, tint: Color, opens route: Route) -> some View {
    Button {
      go([route])
    } label: {
      (Text(Image(systemName: symbol)).foregroundStyle(tint)
        + Text(" \(number)").foregroundStyle(tint).fontWeight(.semibold)
        + Text(" \(label)").foregroundStyle(Palette.text))
        .font(.subheadline)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 10)
        .padding(.vertical, 11)
        .background(tint.opacity(0.14), in: .rect(cornerRadius: 14))
    }
    .buttonStyle(.plain)
  }

  private var slideOut: [Place] {
    PlaceStore.shared.slideOut(
      app.dashboard?.sidebar, gh: app.githubInstalled == true, jira: app.dashboard?.jira?.panel == true)
  }

  // In the order they were pinned, as the web's sidebar keeps them.
  private var pinned: [Ticket] {
    (app.dashboard?.pins ?? []).compactMap { pin in pin.key.flatMap { app.dashboard?.conversation($0) } }
  }

  private func conversation(_ item: Ticket) -> some View {
    Button {
      go([.conversation(item.key)])
    } label: {
      ConversationRow(item: item)
    }
    .slideOutRow()
    .listRowBackground(Color.clear)
    .conversationMenu(item)
  }

  /// What a place counts, from what the app already has, with the colour it means.
  private func detail(_ place: Place) -> (text: String, color: Color)? {
    switch place {
    case .needs: app.needRows.isEmpty ? nil : ("\(app.needRows.count)", Palette.yellow)
    case .work: app.dashboard?.running.isEmpty == false ? ("\(app.dashboard?.running.count ?? 0)", Palette.accent) : nil
    case .todos:
      (app.dashboard?.todos?.filter { !$0.done }.count).flatMap { $0 > 0 ? ("\($0)", Palette.dim) : nil }
    case .calendar: app.homeSources.today.flatMap { $0.isEmpty ? nil : ("\($0.count) today", Palette.dim) }
    case .servers:
      app.homeSources.servers.flatMap { overview in
        let down = overview.systems.filter { $0.status == .down }.count

        return overview.systems.isEmpty ? nil : down == 0 ? ("all up", Palette.green) : ("\(down) down", Palette.red)
      }
    default: nil
    }
  }

  private func place(_ item: Place) -> some View {
    let open = app.path.first.flatMap(Place.init(root:)) == item

    return Button {
      go(item.path)
    } label: {
      HStack(spacing: 12) {
        TintedIcon(symbol: item.symbol, tint: item.tint, mark: item.mark)
        Text(item.title).foregroundStyle(Palette.text)
        Spacer()
        if let detail = detail(item) {
          Text(detail.text).font(.caption.weight(.semibold).monospacedDigit()).foregroundStyle(detail.color)
        }
      }
    }
    .slideOutRow()
    .listRowBackground(open ? Palette.panel : Color.clear)
    .accessibilityAddTraits(open ? .isSelected : [])
    .accessibilityIdentifier("place-\(item.rawValue)")
  }

  private func go(_ path: [Route]) {
    app.show(path)
  }
}

extension View {
  /// A slide-out row whose separator runs the width of the divider over the list.
  fileprivate func slideOutRow() -> some View {
    alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
      .alignmentGuide(.listRowSeparatorTrailing) { $0.width }
      .listRowInsets(EdgeInsets(top: 10, leading: 20, bottom: 10, trailing: 20))
  }
}

/// The Visor the app shows, with the others in its group to switch to, as the web's switcher.
private struct VisorSwitcher: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    if let link = app.link, !link.others.isEmpty, let shown = shown(link) {
      Menu {
        ForEach(link.members) { member in
          if member.url == shown.url {
            Label(member.name, systemImage: "checkmark")
          } else {
            Button {
              Task { await app.switchTo(member) }
            } label: {
              Text(member.name)
              Text(status(app.group.now(on: member)))
            }
            .accessibilityIdentifier("linked-instance")
          }
        }
      } label: {
        HStack(spacing: 10) {
          InstanceBadge(instance: shown, size: 30)

          VStack(alignment: .leading, spacing: 1) {
            Text(shown.name).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)
            Text(app.viewing == nil ? "This Visor · \(link.others.count) linked" : "Linked Visor")
              .font(.caption).foregroundStyle(Palette.muted)
          }

          Spacer(minLength: 0)

          Image(systemName: "chevron.down").font(.caption.weight(.bold)).foregroundStyle(Palette.muted)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(Palette.panel, in: .rect(cornerRadius: 16))
      }
      .accessibilityIdentifier("visor-switcher")
    }
  }

  private func shown(_ link: LinkView) -> LinkMember? {
    app.viewing ?? link.members.first { $0.url == link.selfURL }
  }

  private func status(_ now: LinkedNow?) -> String {
    guard let now else { return "Checking" }

    if let error = now.error { return error }

    let working = now.items.filter { $0.status == .running }.count
    let waiting = now.items.filter { ActivityStatus($0).needsOwner }.count

    return (["Online"] + [working > 0 ? "\(working) working" : nil, waiting > 0 ? "\(waiting) need you" : nil])
      .compactMap { $0 }.joined(separator: " · ")
  }
}

/// The owner's profile photo, or their initials until there's one, as a rounded square like the
/// web's account badge.
struct AccountAvatar: View {
  @Environment(AppModel.self) private var app
  let owner: Owner?
  var size: CGFloat = 44

  var body: some View {
    Group {
      if let photo = app.ownerPhoto {
        Image(uiImage: photo).resizable().scaledToFill()
      } else {
        Text(owner?.initials ?? "?")
          .font(.mono(size * 0.38, weight: .semibold))
          .foregroundStyle(Palette.onAccent)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(Palette.purple)
      }
    }
    .frame(width: size, height: size)
    .clipShape(.rect(cornerRadius: size * 0.24))
    .overlay(RoundedRectangle(cornerRadius: size * 0.24).stroke(Palette.borderSubtle))
    .accessibilityHidden(true)
  }
}

/// What went wrong with something the owner did. A sheet carries its own, since an alert from the
/// screen under a sheet can't show over it.
private struct FailureAlert: ViewModifier {
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    content.alert("Something went wrong", isPresented: .constant(app.failure != nil)) {
      Button("OK") { app.failure = nil }
    } message: {
      Text(app.failure ?? "")
    }
  }
}

extension View {
  func failureAlert() -> some View { modifier(FailureAlert()) }

  /// Where each pushed route goes.
  func routes() -> some View {
    navigationDestination(for: Route.self) { RouteScreen(route: $0) }
  }
}

/// The screen a route shows.
struct RouteScreen: View {
  let route: Route

  var body: some View {
    switch route {
    case .conversation(let key): ConversationView(key: key)
    case .reply(let key): ConversationView(key: key, replying: true)
    case .linked(let key, let instance): ConversationView(key: key, instance: instance)
    case .needsYou: NeedsYouView()
    case .archived: ArchivedView()
    case .chats: ChatsView()
    case .todos: TodosView()
    case .calendar: CalendarView()
    case .code: CodeView()
    case .work: WorkView()
    case .folder(let folder): FolderView(folder: folder)
    case .file(let folder, let path): FileView(folder: folder, path: path)
    case .jira: JiraView()
    case .jiraIssue(let key): JiraIssueView(key: key)
    case .github: GithubView()
    case .pull(let repository, let number): PullView(repository: repository, number: number)
    case .pullFiles(let repository, let number): PullFilesView(repository: repository, number: number)
    case .run(let repository, let id): RunView(repository: repository, id: id)
    case .settings: SettingsView()
    case .customizeHome: CustomizeHomeView()
    case .servers: ServersView()
    case .server(let id, let name): ServerDetailView(id: id, name: name)
    case .editor(let folder, let path): EditorScreen(folder: folder, path: path)
    case .navigationSettings: NavigationSettingsView()
    case .terminal(let id): TerminalScreen.shell(id)
    case .terminals: TerminalsView()
    case .rexTerminal(let session, let block): TerminalScreen(source: .rex(session: session, block: block))
    }
  }
}
