import SwiftUI
import VisorKit

struct ConversationHeader<FocusTitle: View>: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(Keyboard.self) private var keyboard
  let external: TicketLinks?
  @ViewBuilder let focusTitle: () -> FocusTitle

  var body: some View {
    row.task(id: model.ticket?.updatedAt) { await planned?.load() }
  }

  private var planned: Cached<LinkedPlanning>? {
    guard let ticket = model.ticket, ticket.isChat, let client = model.client else { return nil }

    return app.queries(for: client)[ChatsService.planning(ticket.key)]
  }

  private var hasPlanning: Bool { planned?.value.map { !$0.todos.isEmpty || !$0.events.isEmpty } ?? false }

  private func hasLinks(_ ticket: Ticket) -> Bool {
    (model.instance == nil && ticket.vmFolder != nil) || !ticket.pulls.isEmpty || !ticket.chatTickets.isEmpty
      || hasPlanning || model.starting != nil
      || (!ticket.isChat && (external?.jira.available != nil || ticket.source == "jira"))
  }

  @ViewBuilder private var row: some View {
    let linked = model.ticket.flatMap { hasLinks($0) ? $0 : nil }
    let staged = model.ticket.flatMap { $0.kind.hasStages ? $0 : nil }

    if linked != nil || staged != nil || keyboard.focusing {
      VStack(alignment: .leading, spacing: 0) {
        HStack(spacing: Space.xs) {
          if keyboard.focusing {
            focusTitle().frame(maxWidth: .infinity, minHeight: HeaderLinks.height, alignment: .leading)
          }

          connectedTab.layoutPriority(1)

          if let linked { HeaderLinks(ticket: linked, external: external, planning: planned?.value) }
        }

        if let staged {
          StageBar(ticket: staged).padding(.top, linked != nil || keyboard.focusing ? Space.sm : 0)
        }
      }
      .readingColumn()
      .padding(.top, Space.sm)
      .padding(.bottom, Space.sm)
    } else if model.ticket != nil {
      connectedTab.readingColumn()
    }
  }

  @ViewBuilder private var connectedTab: some View {
    if model.instance == nil { ConnectedTabBadge(conversation: model.key) }
  }
}

nonisolated private enum ChipFit: Equatable, Sendable {
  case full
  case short
  case dots
  case plain
}

private struct HeaderLinks: View {
  static let height: CGFloat = 30

  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.openURL) private var openURL
  let ticket: Ticket
  let external: TicketLinks?
  let planning: LinkedPlanning?
  @State private var board = JiraBoardModel()
  @State private var checking = false
  @State private var linking = false

  // oxlint-disable-next-line visor/comments -- a stack asks for its content's least width, where a ViewThatFits fits no choice and builds them all; an overlay asks the real width
  var body: some View {
    row
      .animation(Motion.handover, value: ticket.vmFolder)
      .buttonStyle(.plain)
      .task(id: "\(ticket.key) \(jiraKeys) \(ticket.pulls.map(\.url)) \(ticket.updatedAt)") { await load() }
  }

  @ViewBuilder private var row: some View {
    if keyboard.focusing {
      ViewThatFits(in: .horizontal) {
        chips(.plain)
        ScrollView(.horizontal) { chips(.plain) }.scrollIndicators(.hidden).scrollEdgeFades(.horizontal)
      }
      .frame(height: Self.height)
    } else {
      Color.clear
        .frame(height: Self.height)
        .overlay(alignment: .trailing) {
          ViewThatFits(in: .horizontal) {
            chips(.full)
            chips(.short)
            chips(.dots)
            ScrollView(.horizontal) { chips(.dots) }.scrollIndicators(.hidden).scrollEdgeFades(.horizontal)
          }
        }
    }
  }

  private func chips(_ fit: ChipFit) -> some View {
    HStack(spacing: Space.xs) {
      if model.instance == nil, let vmFolder = ticket.vmFolder {
        VmChip(folder: vmFolder, compact: fit != .full).transition(.opacity)
      }

      ForEach(jiraKeys, id: \.self) { key in jiraChip(key, fit: fit) }

      if ticket.pulls.count > 1 {
        pullsMenu
      } else if let pull = ticket.pulls.first {
        pullChip(pull, fit: fit)
      }

      if let shown, let detail = pullDetail(shown.url), let repository = PullRequestURL.parts(shown.url) {
        checksChip(detail, repository: "\(repository.owner)/\(repository.name)")
      }

      if ticket.isChat {
        ForEach(planning?.todos ?? [], id: \.id) { todo in
          planningChip("checklist", todo.title, fit: fit) { app.path.append(.todos) }
        }

        ForEach(planning?.events ?? [], id: \.id) { event in
          planningChip("calendar", event.title, fit: fit) { app.path.append(.calendar) }
        }

        if fit != .plain { linkButton }
      }
    }
    .fixedSize()
  }

  private var linkButton: some View {
    Button {
      linking = true
    } label: {
      Label("Link", systemImage: "plus").labelStyle(HeaderChipLabelStyle())
    }
    .headerChip(open: linking)
    .disabled(model.opener != nil)
    .help("Link a ticket, pull request, todo or event")
    .anchoredPopover(isPresented: $linking, arrowEdge: .bottom) { ChatLinkPicker().environment(model) }
  }

  private func cell<Value>(_ query: Query<Value>) -> Cached<Value>? {
    model.client.map { app.queries(for: $0)[query] }
  }

  private func pullQuery(_ url: String) -> Query<GithubPullDetail>? {
    PullRequestURL.parts(url).map { GitHubService.pull("\($0.owner)/\($0.name)", $0.number) }
  }

  private func issue(_ key: String) -> JiraIssueDetail? { cell(JiraService.issue(key))?.value }
  private func pullDetail(_ url: String) -> GithubPullDetail? { pullQuery(url).flatMap { cell($0)?.value } }

  private func load() async {
    let issues = jiraKeys.compactMap { cell(JiraService.issue($0)) }
    let pulls = ticket.pulls.compactMap { pull in pullQuery(pull.url).flatMap { cell($0) } }

    await withTaskGroup(of: Void.self) { group in
      for issue in issues { group.addTask { await issue.load() } }
      for pull in pulls { group.addTask { await pull.load() } }
    }
  }

  private var pages: TicketPages { TicketPages(ticket: ticket, external: external, inApp: model.instance == nil) }

  private var jiraKeys: [String] {
    if ticket.isChat { return ticket.chatTickets.map(\.key) }

    return external?.jira.available != nil || ticket.source == "jira" ? [ticket.key] : []
  }

  private var shown: PullRequest? { ticket.pullRequest ?? ticket.pulls.last }

  private func jiraURL(_ key: String) -> URL? {
    ticket.isChat ? external?.linkedJira?[key]?.available : external?.jira.available
  }

  private func jiraChip(_ key: String, fit: ChipFit) -> some View {
    let issue = issue(key)?.issue

    return Button {
      if model.instance == nil { app.path.append(.jiraIssue(key)) } else if let url = jiraURL(key) { openURL(url) }
    } label: {
      HeaderChipLabel(
        mark: .jira, title: key,
        status: issue.map { ($0.status, board.stage($0.status, $0.statusCategory, app.queries)) }, fit: fit)
    }
    .help(issue.map { "Open \(key) · \($0.status)" } ?? "Open \(key)")
    .itemActions {
      if let url = jiraURL(key) {
        Button("Open in Jira", systemImage: "safari") { openURL(url) }
        Button("Copy link", systemImage: "link") { Clipboard.copy(url) }
      }

      Button("Copy key", systemImage: "doc.on.doc") { Clipboard.copy(key) }
    }
  }

  private func pullChip(_ pull: PullRequest, fit: ChipFit) -> some View {
    let detail = pullDetail(pull.url)?.pull

    return Button {
      open(pull)
    } label: {
      HeaderChipLabel(
        mark: .github, title: fit == .dots || fit == .plain ? pull.number.issueReference : Self.label(pull),
        status: detail.map { ($0.statusLabel, $0.stage) }, fit: fit)
    }
    .help(detail.map { "Open the pull request · \($0.statusLabel)" } ?? "Open the pull request")
    .itemActions { pullActions(pull) }
  }

  private var pullsMenu: some View {
    Menu {
      ForEach(ticket.pulls, id: \.url) { pull in
        Button(Self.label(pull)) { open(pull) }
      }
    } label: {
      HeaderChipLabel(mark: .github, title: "\(ticket.pulls.count) pull requests", status: nil, fit: .full)
    }
    .menuStyle(.button)
    .menuIndicator(.hidden)
    .fixedSize()
  }

  @ViewBuilder
  private func pullActions(_ pull: PullRequest) -> some View {
    if let page = pages.pull(pull.url) { Button("Open", systemImage: "arrow.right") { app.path.append(page) } }

    if let url = URL(string: pull.url) {
      Button("Open in browser", systemImage: "safari") { openURL(url) }
      Button("Copy link", systemImage: "link") { Clipboard.copy(url) }
    }
  }

  private func checksChip(_ detail: GithubPullDetail, repository: String) -> some View {
    Button {
      checking = true
    } label: {
      HStack(spacing: 6) {
        CheckGlyph(state: detail.pull.checks, size: 14)
        Text("Checks").foregroundStyle(Palette.text)
      }
      .font(.desk(.caption))
      .padding(.horizontal, 10)
    }
    .headerChip(open: checking)
    .help("The pull request's checks")
    .anchoredPopover(isPresented: $checking, arrowEdge: .bottom) {
      PullChecksView(repository: repository, checks: detail.checks) {
        guard let shown, let parts = PullRequestURL.parts(shown.url) else { return }

        await cell(GitHubService.pull(repository, parts.number))?.refresh()
      }
      .frame(width: 960, height: 600)
    }
  }

  private func planningChip(
    _ symbol: String, _ title: String, fit: ChipFit, open: @escaping () -> Void
  )
    -> some View
  {
    Button(action: open) {
      HStack(spacing: 6) {
        Image(systemName: symbol).foregroundStyle(Palette.muted)

        if fit != .dots { Text(title).foregroundStyle(Palette.text).frame(maxWidth: 150, alignment: .leading) }
      }
      .font(.desk(.caption))
      .lineLimit(1)
      .padding(.horizontal, 10)
    }
    .headerChip()
    .hint(title, shown: fit == .dots)
  }

  private func open(_ pull: PullRequest) {
    if let page = pages.pull(pull.url) {
      app.path.append(page)
    } else if let url = URL(string: pull.url) {
      openURL(url)
    }
  }

  private static func label(_ pull: PullRequest) -> String {
    PullRequestURL.parts(pull.url).map { "\($0.name)#\(pull.number)" } ?? pull.number.issueReference
  }
}

private struct HeaderChipLabel: View {
  let mark: BrandMark
  let title: String
  let status: (label: String, stage: String)?
  let fit: ChipFit

  var body: some View {
    HStack(spacing: 0) {
      HStack(spacing: 6) {
        mark.image.resizable().scaledToFit().frame(width: 14, height: 14).foregroundStyle(Palette.muted)
        Text(title).foregroundStyle(Palette.text)
      }
      .padding(.horizontal, 10)

      if let status, fit == .plain {
        Circle().fill(Palette.stage(status.stage)).frame(width: 7, height: 7).padding(.trailing, 10)
      } else if let status {
        Rectangle().fill(Palette.text.opacity(0.1)).frame(width: 1)

        HStack(spacing: 6) {
          Circle().fill(Palette.stage(status.stage)).frame(width: 7, height: 7)

          if fit == .full {
            Text(status.label).foregroundStyle(Palette.stage(status.stage).mix(with: Palette.text, by: 0.3))
          }
        }
        .padding(.horizontal, fit == .full ? 10 : 9)
        .frame(maxHeight: .infinity)
        .background(Palette.text.opacity(0.05))
      }
    }
    .font(.desk(.caption))
    .lineLimit(1)
    .headerChip()
  }
}

private struct HeaderChipLabelStyle: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 6) {
      configuration.icon.foregroundStyle(Palette.muted)
      configuration.title.foregroundStyle(Palette.text)
    }
    .font(.system(size: 12))
    .padding(.horizontal, 10)
  }
}

extension View {
  func headerChip(open: Bool = false) -> some View { modifier(HeaderChip(open: open)) }
}

private struct HeaderChip: ViewModifier {
  let open: Bool
  @Environment(Keyboard.self) private var keyboard
  @State private var hovering = false

  func body(content: Content) -> some View {
    let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)
    let sized = content.frame(height: HeaderLinks.height).clipShape(shape)

    Group {
      if keyboard.focusing {
        sized.background(Palette.text.opacity(hovering || open ? 0.08 : 0), in: shape).onHover { hovering = $0 }
      } else {
        sized.controlGlass(in: shape, tint: open ? Palette.accent.opacity(0.3) : nil)
      }
    }
    .contentShape(shape)
    .fixedSize()
  }
}
