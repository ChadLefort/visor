import SwiftUI
import VisorKit

struct ConversationView: View {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var pane
  @State private var visits = ConversationVisits()
  let key: String
  var instance: LinkMember?

  var body: some View {
    ConversationPage(visit: visits.visit(key, on: instance, in: app.queries, of: pane ?? paneStore.docked))
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI runs a view again for each new value of the environment it reads
/// Reads the pane's width in the page's place, so a pane that changes width doesn't run the whole page.
private struct ConversationDrawer<Drawer: View>: ViewModifier {
  let showsAgent: Bool
  let open: Bool
  @ViewBuilder let drawer: () -> Drawer
  @Environment(DrawerWidths.self) private var drawers
  @Environment(\.desktopLayout) private var layout
  @Environment(\.paneWidth) private var paneWidth

  func body(content: Content) -> some View {
    let fits = paneWidth.map { $0 >= drawers.details.limits.min + layout.mainRoom } ?? true

    content.slidingDetailsDrawer(isPresented: showsAgent || open && fits, covering: !fits, content: drawer)
  }
}

private struct ConversationPage: View {
  @Environment(AppModel.self) private var app
  @Bindable var visit: ConversationVisit
  @AppStorage(ConversationTab.storageKey) private var panelTab = ConversationTab.details.rawValue
  @AppStorage("conversation.drawer") private var drawerOpen = true
  @AppStorage("review.layout") private var layout = DiffLayout.split
  @FocusState private var composing: Bool
  @Environment(\.paneModel) private var paneModel
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var paneStore

  private var model: ConversationModel { visit.model }
  private var git: GitModel { visit.git }
  private var review: ReviewDiff { visit.review }
  private var showsReview: Bool { visit.showsReview }
  private var showsDiff: Bool { visit.showsDiff }

  private var links: Cached<TicketLinks>? {
    model.client.map { app.queries(for: $0)[ChatsService.links(of: model.key)] }
  }

  var body: some View {
    #if DEBUG
      let _ = HitchMeter.body("ConversationView")
    #endif
    ConversationContents(
      visit: visit, title: summary, subtitle: subtitle, links: links, layout: layout, pane: paneModel?.id,
      composing: $composing, showChanges: { open(.changes) }
    )
    .id(visit.id)
    .keepsTranscripts(covered: showsDiff)
    // oxlint-disable-next-line visor/comments -- macOS lists windows in the Window menu by title
    // The window keeps the title for its Window menu.
    .navigationTitle(title)
    .navigationSubtitle(subtitle)
    .paneTitle(PaneTitle(title: title, subtitle: subtitle))
    .toolbar(removing: .title)
    .modifier(
      ConversationDrawer(showsAgent: visit.agent != nil, open: drawerOpen && !keyboard.focusing) {
        drawer.id(visit.id)
      }
    )
    .pageTools { toolbar }
    .shownOnTop(visit.commit == nil)
    .gitDestinations(git, client: model.client)
    .opensAgents($visit.agent)
    .hostsDrawers()
    .pageBack(enabled: visit.reviewing != nil && git.opening == nil) { visit.reviewing = nil }
    .paneValue(
      \.conversationKeys,
      ConversationKeys(
        conversation: model.key, toggleDetails: { showsDrawer.wrappedValue.toggle() },
        focusComposer: showsDiff ? nil : { composing = true }, dictate: { [visit] in visit.draft.dictate() },
        toggleChecklist: { toggleChecklist() }, dismissChecklist: { [visit] in visit.dismissChecklist() },
        toggleBrowser: model.instance == nil
          ? { paneStore.toggleLinkedPane(for: model.key, kind: .browser, from: paneModel?.id) } : nil)
    )
    .paneValue(
      \.gitKeys,
      model.ticket?.checkout == nil
        ? nil : GitKeys(target: git.target, toggle: { toggleChanges() }, show: { showGit($0) })
    )
    .opensArtifactsInBrowserPane(model.key, offered: model.instance == nil)
    .environment(
      \.gitPageDrawer,
      GitPageDrawer(isPresented: $drawerOpen) { AnyView(runDrawer.environment(model)) }
    )
    .environment(model)
  }

  @ViewBuilder private var drawer: some View {
    if let agent = visit.agent {
      SubagentDrawer(agent: agent) { visit.agent = $0 }
        .id(agent.id)
        .environment(\.closeDrawer, CloseDrawer(id: agent.id) { visit.agent = nil })
    } else {
      runDrawer
    }
  }

  private var runDrawer: some View {
    RunDrawer(
      git: git, coding: model.ticket?.checkout != nil, reviewing: visit.reviewing != nil,
      review: { visit.reviewing = $0 }, external: links?.value, addRun: { visit.addRun() })
  }

  private func toggleChecklist() {
    guard !showsDiff else { return }

    if !visit.showsChecklist { composing = false }

    DeskMotion.panel { visit.showsChecklist.toggle() }
  }

  private var title: String { showsDiff ? "Changes" : summary }

  private var summary: String {
    let whole =
      model.summary(in: app) ?? "Conversation"

    return String(whole.prefix { !$0.isNewline })
  }

  private var subtitle: String {
    if showsReview { return reviewSummary }

    if visit.reviewing != nil { return summary }

    guard let ticket = model.ticket else { return model.instance?.name ?? "" }

    return [
      model.instance?.name, ticket.isLocal && !ticket.isChat ? "Local · \(ticket.kind.label)" : ticket.shownKey,
      app.project(at: ticket.repository)?.name,
    ]
    .compactMap(\.self).joined(separator: " · ")
  }

  private var reviewSummary: String {
    let files = review.patch.files
    let added = files.map(\.added).reduce(0, +)
    let removed = files.map(\.removed).reduce(0, +)
    let against = review.diff.value?.baseBranch.map { " against \($0)" } ?? ""

    return "\(summary) · \(files.count) \(files.count == 1 ? "file" : "files"), +\(added) −\(removed)\(against)"
  }

  private var pillSubtitle: String {
    guard let ticket = model.ticket else { return model.instance?.name ?? "" }

    let keyPart = ticket.isLocal && !ticket.isChat ? "Local · \(ticket.kind.label)" : ticket.shownKey
    let stagePart = ticket.isChat ? nil : ticket.stageName
    let parts = [model.instance?.name, keyPart, stagePart].compactMap(\.self)

    return parts.isEmpty && pillProject == nil ? (model.working ? "Working" : "Chat") : parts.joined(separator: " · ")
  }

  private var pillProject: Project? {
    guard let ticket = model.ticket, ticket.isChat else { return nil }

    return app.project(at: ticket.repository)
  }

  private var keys: KeyMap { keyboard.preferences.keys }

  @PageToolsBuilder private var toolbar: some PageTools {
    if showsDiff {
      PageTool(.leading) {
        HStack(spacing: Space.xs) {
          if visit.reviewing != nil {
            Button("Back to the conversation", systemImage: "chevron.backward") { visit.reviewing = nil }
              .labelStyle(.iconOnly)
              .buttonStyle(ToolbarButtonStyle(iconOnly: true))
              .hint("Back to the conversation")
          }

          PageTitleLabel(title: title, subtitle: subtitle)
        }
        .windowLightsClearance()
      }
    } else {
      PageTool(.leading) {
        ConversationTitlePill(
          title: summary, subtitle: pillSubtitle, project: pillProject, vm: model.ticket?.vm, working: model.working,
          staged: model.ticket?.kind.hasStages == true,
          todos: model.todos,
          open: visit.showsChecklist, shortcut: keys.labels("mac.checklist").first, toggle: toggleChecklist
        )
        .id(visit.id)
        .windowLightsClearance()
      }
    }

    if !showsDiff, let ticket = model.ticket, ticket.kind.hasStages {
      PageTool {
        DeskSegments(
          label: "Mode", selection: Binding(get: { ticket.mode }, set: { model.setMode($0) }),
          choices: [(WorkflowMode.manual, "Manual"), (.auto, "Auto")]
        )
        .id(visit.id)
        .help("Manual waits for you before each stage; auto carries on")
      }
    }

    if model.instance == nil, visit.reviewAwaited, model.ticket?.checkout != nil, visit.reviewing == nil {
      PageTool(.leading) {
        DeskSegments(
          label: "Show", selection: $visit.readingTranscript, choices: [(false, "Review"), (true, "Conversation")]
        )
        .id(visit.id)
        .help("The branch's diff for review, or the conversation")
      }
    }

    if showsReview {
      PageTool {
        Menu {
          Picker(
            "Compare",
            selection: Binding(
              get: { review.scope },
              set: { next in Task { await review.load(model.client, scope: next) } })
          ) {
            ForEach(DiffScope.options(including: review.scope), id: \.self) { scope in
              Text(DiffScope.labels(for: scope).full).tag(scope)
            }
          }
          .pickerStyle(.inline)

          Button("Against a commit…", systemImage: "clock.arrow.circlepath") {
            visit.pickingReviewCommit = true
          }
          .disabled(git.status.value?.head == nil)
        } label: {
          PopUpLabel(inBar: true) { Text(DiffScope.labels(for: review.scope).short) }
        }
        .boardPopUp()
        .hint("Compare with")
        .anchoredPopover(isPresented: $visit.pickingReviewCommit, arrowEdge: .bottom) {
          CommitPickerSheet(target: git.target, branch: git.status.value?.branch, client: model.client) { commit in
            Task { await review.load(model.client, scope: DiffScope.commit(commit.id)) }
          }
        }
      }

      PageTool {
        DeskSegments(
          label: "Diff layout", selection: $layout, choices: [DiffLayout.unified, .split].map { ($0, $0.label) }
        )
        .help("Show changes side by side or in one column")
      }

      PageTool {
        Button("Refresh", systemImage: "arrow.clockwise") { Task { await review.load(model.client) } }
          .buttonStyle(ToolbarButtonStyle(iconOnly: true))
          .hint("Refresh")
      }

      PageTool {
        RequestChangesButton().buttonStyle(ToolbarButtonStyle())
      }

      if model.ticket?.status == .approval {
        PageTool {
          Button("Approve") { model.approve() }
            .buttonStyle(ToolbarButtonStyle(prominent: true))
            .help("Approve the review and carry on")
        }
      }
    }

    if visit.reviewing != nil, let diff = visit.diff {
      ConversationDiffItems(
        git: git, diff: diff, client: model.client, comparing: $visit.comparing, drawerOpen: showsDrawer)
    }

    PageToolGroup {
      Button("Stop", systemImage: "stop.fill") { model.stopTurn() }
        .foregroundStyle(Palette.red)
        .keyboardShortcut(model.working ? KeyboardShortcut(".", modifiers: .command) : nil)
        .hint("Stop")
    }
    .hidden(!model.working)

    if !showsDiff { runItems }
  }

  @PageToolsBuilder private var runItems: some PageTools {
    PageToolGroup {
      RunButtons(
        model: model, pane: paneModel?.id, store: paneStore, keys: keys, drawerOpen: showsDrawer,
        toggleChanges: toggleChanges)
    }

    if model.instance == nil, let ticket = model.ticket {
      PageToolGroup {
        Menu("More", systemImage: "ellipsis") {
          MoreActions(visit: visit, ticket: ticket)
        }
        .menuIndicator(.hidden)
        .hint("More")
        .anchoredPopover(isPresented: $visit.forking, arrowEdge: .bottom) {
          PiForkSheet(ticket: ticket).environment(model)
        }
        .anchoredPopover(isPresented: $visit.linking, arrowEdge: .bottom) { ChatLinkPicker().environment(model) }
        .modifier(LeavingPrompts(ticket: ticket, prompt: $visit.prompt))
      }
    }
  }

  private var showsDrawer: Binding<Bool> {
    Binding {
      visit.agent != nil || drawerOpen
    } set: {
      visit.agent = nil
      drawerOpen = $0
    }
  }

  private func toggleChanges() {
    if visit.agent == nil, drawerOpen, panelTab == ConversationTab.changes.rawValue {
      drawerOpen = false
    } else {
      open(.changes)
    }
  }

  private func open(_ tab: ConversationTab) {
    panelTab = tab.opening(over: panelTab).rawValue
    showsDrawer.wrappedValue = true
  }

  private func showGit(_ tab: ConversationTab) {
    panelTab = tab.rawValue
    showsDrawer.wrappedValue = true
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI makes an NSMenu of a toolbar menu's items, for the overflow menu, each time they update
/// The More menu's items, a view of their own so that only their chat updates them, not every change on the page.
private struct MoreActions: View {
  let visit: ConversationVisit
  let ticket: Ticket

  var body: some View {
    if ticket.isChat {
      Button("Link a ticket or page…", systemImage: "link") { visit.linking = true }
        .help("Link a ticket, pull request, todo or event")
    }

    if ticket.repository != nil {
      Button("Fork to Pi", systemImage: "arrow.up.forward.app") { visit.forking = true }
        .help("Copy this conversation into the Pi CLI")
    }

    ConversationActionItems(item: ticket) { visit.prompt = $0 }
  }
}

struct DiffReview: Hashable, Identifiable {
  var scope: String?

  var id: String { scope ?? "" }
}

// oxlint-disable-next-line visor/comments -- SwiftUI replaces \.dismiss whenever a navigationDestination updates
/// The chat's prompts, which leave the page once the chat is removed. SwiftUI replaces `\.dismiss` each time a page is
/// pushed or its destination updates, so `ConversationView` reading it would rebuild the drawer it hands to its Git
/// pages, update their destination and never finish laying out.
private struct LeavingPrompts: ViewModifier {
  @Environment(\.dismiss) private var dismiss
  let ticket: Ticket
  @Binding var prompt: ConversationPrompt?

  func body(content: Content) -> some View {
    content.conversationPrompts(ticket, prompt: $prompt, removed: { dismiss() })
  }
}

private struct RunButtons: View {
  let model: ConversationModel
  let pane: PaneID?
  let store: PaneStore
  let keys: KeyMap
  @Binding var drawerOpen: Bool
  let toggleChanges: () -> Void

  private var coding: Bool { model.ticket?.checkout != nil }

  var body: some View {
    if coding { changes }

    panes

    details
  }

  private var changes: some View {
    Button {
      toggleChanges()
    } label: {
      Label {
        Text("Changes")
      } icon: {
        Image.gitBranch
      }
    }
    .shortcut(coding ? "app.diff" : nil, in: keys)
    .hint("Changes", action: "app.diff")
  }

  @ViewBuilder private var panes: some View {
    if model.instance == nil {
      let browser = store.linkedPane(for: model.key, kind: .browser)
      let browserLabel = browser.map { store.isLinkedPaneFocused($0) ? "Close browser" : "Focus browser" } ?? "Browser"

      Button(browserLabel, systemImage: "globe") {
        store.toggleLinkedPane(for: model.key, kind: .browser, from: pane)
      }
      .shortcut("app.browser", in: keys)
      .hint(browserLabel, action: "app.browser")

      let device = store.linkedPane(for: model.key, kind: .device)
      let deviceLabel = device.map { store.isLinkedPaneFocused($0) ? "Close device" : "Focus device" } ?? "Open device"

      Button(deviceLabel, systemImage: "iphone") {
        store.toggleLinkedPane(for: model.key, kind: .device, from: pane)
      }
      .hint(deviceLabel)
    }
  }

  private var details: some View {
    Toggle("Details", systemImage: "sidebar.right", isOn: $drawerOpen)
      .hint(drawerOpen ? "Hide details" : "Show details", action: "app.details")
  }
}
