import SwiftUI
import VisorKit

struct RootView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    @Bindable var app = app

    Group {
      if app.signedOut {
        SignInView()
      } else if app.connecting {
        MascotLoading(caption: "Connecting to \(app.server?.origin.host() ?? "Visor")", size: 120)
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
          StandByActivity(state: DemoMode.runs(name))
          .frame(width: 437, height: 201)
          .scaleEffect(2)
          .rotationEffect(.degrees(90))
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(.black)
          .ignoresSafeArea()
        }
      }
      .demoReplyNotice()
    #endif
    .overlay { LaunchHandoff() }
    // An overlay over everything, not a full-screen cover, which cancels the touch holding the mascot's button.
    .overlay {
      ZStack {
        if app.mascot != nil, !app.signedOut {
          MascotView().transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
        }
      }
      .animation(.snappy, value: app.mascot == nil)
    }
    .preferredColorScheme(ThemeStore.shared.theme.light ? .light : .dark)
    .onOpenURL { app.open($0) }
    .environment(\.openURL, OpenURLAction { app.openLink($0) })
    .failureAlert()
    .changingServer()
  }
}

struct AppStack: View {
  @Environment(AppModel.self) private var app
  @GestureState(resetTransaction: Transaction(animation: .snappy)) private var drag: CGFloat = 0

  var body: some View {
    @Bindable var app = app

    GeometryReader { geometry in
      let width = min(geometry.size.width * 0.82, 330)
      let shown = max(0, min(width, (app.sidebarOpen ? width : 0) + drag))

      let corner = 32 * min(1, shown / 60)
      let behind = app.paletteOpen ? 1 : min(app.palettePull, 1)

      ZStack(alignment: .leading) {
        if shown > 0 {
          Sidebar()
            .padding(.top, Self.windowInsets.top)
            .padding(.bottom, Self.windowInsets.bottom)
            .frame(width: width)
            .offset(x: (shown - width) * 0.25)
            .allowsHitTesting(shown > 0)
            .accessibilityHidden(shown == 0)
        }

        // The tabs' shadow, drawn by a plain shape behind them: a shadow on the tabs themselves would
        // render all of them, glass included, off screen on every frame of the slide.
        RoundedRectangle(cornerRadius: corner)
          .fill(Palette.bg)
          .shadow(color: .black.opacity(0.35 * min(1, shown / 60)), radius: 20)
          .offset(x: shown)
          .ignoresSafeArea()

        AppTabs()
          .background(Palette.bg.ignoresSafeArea())
          .blur(radius: 10 * behind)
          .scaleEffect(1 - 0.05 * behind)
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
    .overlay { TodoComposer() }
    .overlay { PullCommentComposer() }
    .overlay {
      ZStack {
        if app.paletteOpen {
          CommandPalette()
        } else if app.palettePull > 0 {
          PalettePullBar(pull: app.palettePull)
        }
      }
      .animation(.spring(duration: 0.5, bounce: 0.38), value: app.paletteOpen)
    }
    .overlay {
      ZStack {
        if let peek = app.panePeek { RexPanePeekView(peek: peek).transition(.opacity) }
        if let mover = app.paneMove { RexPaneMoveView(mover: mover).transition(.opacity) }
      }
      .animation(.easeOut(duration: 0.18), value: app.panePeek == nil)
      .animation(.easeOut(duration: 0.18), value: app.paneMove == nil)
    }
    .background(Palette.panelDark.ignoresSafeArea())
    .sensoryFeedback(.impact(weight: .light), trigger: app.sidebarOpen)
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

private struct AppTabs: View {
  @Environment(AppModel.self) private var app
  // Set for a moment when the mascot's slot is picked without its button, as VoiceOver or a keyboard
  // can, so the bar picks the tab shown again after.
  @State private var mascotPicked = false
  @State private var picks = 0
  @State private var composed = 0

  private enum Slot: Hashable {
    case place(Place)
    case mascot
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
            .toolbarTitleDisplayMode(.inline)
            // oxlint-disable-next-line visor/comments
            // On the root, since on the stack it overrides a directory's diff hiding the bar.
            .toolbarVisibility(barHidden(place) ? .hidden : .automatic, for: .tabBar)
          }
        } label: {
          Label {
            Text(place.title)
          } icon: {
            if let mark = place.mark {
              mark.tabIcon
            } else {
              Image(systemName: place.symbol).environment(\.symbolVariants, .none)
            }
          }
        }
        .accessibilityIdentifier("tab-\(place.rawValue)")
      }

      Tab(value: Slot.mascot, role: .prominent) {
        Color.clear
      } label: {
        Label {
          Text("Visor")
        } icon: {
          Image(uiImage: UIImage.mascotTab)
        }
        .accessibilityHidden(true)
      }
    }
    .tint(Palette.accent)
    // oxlint-disable-next-line visor/comments -- left automatic, iOS draws a hard band at the top and nothing at the tab bar
    // Left automatic, iOS draws a hard band and rule under the top bars and no fade above the tab bar.
    .scrollEdgeEffectStyle(.soft, for: .vertical)
    .sensoryFeedback(.selection, trigger: picks)
    .sensoryFeedback(.impact(weight: .light), trigger: composed)
    .background {
      TitleBarPull(
        pulling: { app.palettePull = $0 },
        pulled: { open in
          withAnimation(.spring(response: 0.38, dampingFraction: 0.78)) {
            app.paletteOpen = open
            app.palettePull = 0
          }
        },
        tab: app.shownTab)
    }
    .overlay(alignment: .bottomTrailing) {
      if !barHidden(app.shownTab) {
        MascotButton()
          .padding([.trailing, .bottom], MascotButton.inset)
          .ignoresSafeArea()
          .transition(.opacity)
      }
    }
    .animation(.snappy, value: barHidden(app.shownTab))
  }

  private func barHidden(_ place: Place) -> Bool {
    app.selecting != nil || app.paths[place]?.last?.hidesTabBar == true
  }

  private var selection: Binding<Slot> {
    Binding {
      mascotPicked ? .mascot : .place(app.shownTab)
    } set: { slot in
      switch slot {
      case .place(let place):
        if place != app.shownTab { picks += 1 }
        app.tab = place
      case .mascot:
        mascotPicked = true
        if app.compose == nil {
          app.compose = NewChatRequest()
          composed += 1
        }
        Task { mascotPicked = false }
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
  @MainActor static var mascotTab: UIImage {
    let theme = ThemeStore.shared.theme.id

    if let drawn = mascotTabs[theme] { return drawn }

    let renderer = ImageRenderer(content: MascotMark(halo: 0).frame(width: 36, height: 36))

    renderer.scale = 3

    let drawn = (renderer.uiImage ?? UIImage()).withRenderingMode(.alwaysOriginal)

    mascotTabs[theme] = drawn

    return drawn
  }

  @MainActor private static var mascotTabs: [String: UIImage] = [:]
}

struct Sidebar: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack(spacing: 12) {
        MascotMark().frame(width: 34)
        Wordmark(size: 22)

        Spacer(minLength: 8)

        Button("Go to", systemImage: "command") {
          app.sidebarOpen = false
          app.paletteOpen = true
        }
        .labelStyle(.iconOnly)
        .font(.body.weight(.semibold))
        .foregroundStyle(Palette.accent)
        .frame(width: 40, height: 40)
        .glassEffect(Palette.glass.interactive(), in: .circle)
        .accessibilityIdentifier("palette")
      }
      .padding(.horizontal, 20)
      .padding(.top, 2)

      VStack(spacing: 8) {
        VisorSwitcher()
        counts
      }
      .padding(.horizontal, 14)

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
          Image(systemName: "gearshape")
            .font(.body.weight(.semibold))
            .foregroundStyle(Palette.accent)
            .frame(width: 40, height: 40)
            .glassEffect(Palette.glass, in: .circle)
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
      count(app.live.needs.rows.count, "need you", symbol: Place.needs.symbol, tint: Palette.yellow, opens: .needsYou)
      count(
        app.dashboard?.running.count ?? 0, "running", symbol: "waveform.path.ecg", tint: Palette.accent, opens: .work)
    }
  }

  private func count(_ number: Int, _ label: String, symbol: String, tint: Color, opens route: Route) -> some View {
    Button {
      go([route])
    } label: {
      let icon = Text(Image(systemName: symbol)).foregroundStyle(tint)
      let count = Text(" \(number)").foregroundStyle(tint).fontWeight(.semibold)
      let name = Text(" \(label)").foregroundStyle(Palette.text)

      Text("\(icon)\(count)\(name)")
        .font(.subheadline)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 10)
        .padding(.vertical, 11)
        .background(tint.opacity(0.14), in: .rect(cornerRadius: 14))
    }
    .buttonStyle(.plain)
  }

  private var slideOut: [Place] {
    PlaceStore.shared.slideOut(app.dashboard?.sidebar, reachable: app.reachable)
  }

  private var pinned: [Ticket] {
    app.dashboard.map { $0.pinned(among: $0.conversations) } ?? []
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

  private func detail(_ place: Place) -> (text: String, color: Color)? {
    switch place {
    case .needs: app.live.needs.rows.isEmpty ? nil : ("\(app.live.needs.rows.count)", Palette.yellow)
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
        RowIcon(symbol: item.symbol, mark: item.mark)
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
  fileprivate func slideOutRow() -> some View {
    alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
      .alignmentGuide(.listRowSeparatorTrailing) { $0.width }
      .listRowInsets(EdgeInsets(top: 10, leading: 20, bottom: 10, trailing: 20))
  }
}

private struct VisorSwitcher: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    if let link = app.group.link, let shown = app.shownInstance {
      Menu {
        ForEach(link.members) { member in
          if member.url == shown.url {
            Label(member.name, systemImage: "checkmark")
          } else {
            Button {
              Task { await app.switchTo(member) }
            } label: {
              Text(member.name)
              Text(app.group.nowRead.problem ?? status(app.group.now(on: member)))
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

  private func status(_ now: LinkedNow?) -> String {
    guard let now else { return "Checking" }

    if let error = now.error { return error }

    let working = now.items.filter { $0.status == .running }.count
    let waiting = now.items.filter { ActivityStatus($0).needsOwner }.count

    return (["Online"] + [working > 0 ? "\(working) working" : nil, waiting > 0 ? "\(waiting) need you" : nil])
      .compactMap { $0 }.joined(separator: " · ")
  }
}

struct AccountAvatar: View {
  @Environment(AppModel.self) private var app
  let owner: Owner?
  var size: CGFloat = 44

  var body: some View {
    Group {
      if let photo = app.ownerPhoto {
        Image(uiImage: photo).resizable().scaledToFill()
      } else {
        Text(owner.map { Initials.of($0.name) } ?? "?")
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

  func routes() -> some View {
    navigationDestination(for: Route.self) {
      RouteScreen(route: $0).toolbarTitleDisplayMode(.inline)
    }
  }
}

struct RouteScreen: View {
  let route: Route

  var body: some View {
    switch route {
    case .conversation(let key): ConversationView(key: key)
    case .linked(let key, let instance): ConversationView(key: key, instance: instance)
    case .needsYou: NeedsYouView()
    case .archived: ArchivedView()
    case .chats: ChatsView()
    case .todos: TodosView()
    case .calendar: CalendarView()
    case .code: CodeView()
    case .work: WorkView()
    case .directory(let directory): DirectoryView(directory: directory)
    case .file(let directory, let path): FileView(directory: directory, path: path)
    case .jira: JiraView()
    case .jiraIssue(let key): JiraIssueView(key: key)
    case .github: GithubView()
    case .pull(let repository, let number): PullView(repository: repository, number: number)
    case .pullFiles(let repository, let number): PullFilesView(repository: repository, number: number)
    case .run(let repository, let id): RunView(repository: repository, id: id)
    case .settings: SettingsView()
    case .servers: ServersView()
    case .server(let id, let name): ServerDetailView(id: id, name: name)
    case .sites: SitesView()
    case .site(let site, let layout): SiteScreen(site: site, layout: layout)
    case .newPage: SiteScreen(site: nil, layout: nil)
    case .editor(let directory, let path): EditorScreen(directory: directory, path: path)
    case .terminal(let id, let member): TerminalScreen.shell(id, on: member)
    case .terminals: TerminalsView()
    case .rexTerminal(let session, let block, let member):
      // oxlint-disable-next-line visor/comments
      // A pane picked on another Visor takes the terminal's place in the path, which keeps the view without this.
      TerminalScreen(source: .rex(session: session, block: block, on: member)).id(route)
    }
  }
}
