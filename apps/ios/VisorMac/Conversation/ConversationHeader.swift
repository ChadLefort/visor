import SwiftUI
import VisorKit

struct ConversationHeader: View {
  @Environment(ConversationModel.self) private var model
  let title: String
  let external: TicketLinks?

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(alignment: .center, spacing: Space.md) {
        HStack(alignment: .firstTextBaseline, spacing: Space.md) {
          Text(title)
            .font(.system(size: 24, weight: .medium))
            .tracking(-0.4)
            .foregroundStyle(Palette.text)
            .lineLimit(1)
            .truncationMode(.tail)
            .help(title)
            .accessibilityAddTraits(.isHeader)

          if let key { Text(key).font(.mono(13)).foregroundStyle(Palette.muted).lineLimit(1).fixedSize() }
        }
        .frame(minWidth: 160, maxWidth: .infinity, minHeight: 34, alignment: .leading)

        if let ticket = model.ticket { HeaderLinks(ticket: ticket, external: external).layoutPriority(1) }
      }

      if let ticket = model.ticket, ticket.kind.hasStages { StageBar(ticket: ticket) }
    }
    .readingColumn()
    .padding(.top, Space.md)
    .padding(.bottom, Space.sm)
    .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
  }

  private var key: String? {
    let local = model.ticket.flatMap { $0.isLocal && !$0.isChat ? "Local · \($0.kind.label)" : nil }
    let parts = [model.instance?.name, local].compactMap(\.self)

    return parts.isEmpty ? nil : parts.joined(separator: " · ")
  }
}

private enum ChipFit: CaseIterable {
  case full
  case short
  case dots
}

private struct HeaderLinks: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.openURL) private var openURL
  let ticket: Ticket
  let external: TicketLinks?
  @State private var issues: [String: JiraIssueDetail] = [:]
  @State private var pulls: [String: GithubPullDetail] = [:]
  @State private var board = JiraBoardModel()
  @State private var planning: LinkedPlanning?
  @State private var checking = false
  @State private var linking = false

  var body: some View {
    ViewThatFits(in: .horizontal) {
      ForEach(ChipFit.allCases, id: \.self) { fit in chips(fit) }
    }
    .buttonStyle(.plain)
    .task(id: ticket.key) { await board.loadBoards(model.client) }
    .task(id: ticket.key) { if ticket.isChat { planning = try? await model.client?.planning(ticket.key) } }
    .task(id: "\(jiraKeys) \(ticket.updatedAt)") {
      for key in jiraKeys { issues[key] = try? await model.client?.jiraIssue(key) }
    }
    .task(id: "\(ticket.pulls.map(\.url)) \(ticket.updatedAt)") {
      for pull in ticket.pulls {
        guard let parts = PullRequestURL.parts(pull.url) else { continue }

        pulls[pull.url] = try? await model.client?.pull("\(parts.owner)/\(parts.name)", parts.number)
      }
    }
  }

  private func chips(_ fit: ChipFit) -> some View {
    HStack(spacing: Space.xs) {
      ForEach(jiraKeys, id: \.self) { key in jiraChip(key, fit: fit) }

      if ticket.pulls.count > 1 {
        pullsMenu
      } else if let pull = ticket.pulls.first {
        pullChip(pull, fit: fit)
      }

      if let shown, let detail = pulls[shown.url], let repository = PullRequestURL.parts(shown.url) {
        checksChip(detail, repository: "\(repository.owner)/\(repository.name)")
      }

      if ticket.isChat {
        ForEach(planning?.todos ?? [], id: \.id) { todo in
          planningChip("checklist", todo.title, fit: fit) { app.path.append(.todos) }
        }

        ForEach(planning?.events ?? [], id: \.id) { event in
          planningChip("calendar", event.title, fit: fit) { app.path.append(.calendar) }
        }

        Button {
          linking = true
        } label: {
          Label("Link", systemImage: "plus").labelStyle(HeaderChipLabelStyle())
        }
        .headerChip(open: linking)
        .help("Link a ticket, pull request, todo or event")
        .popover(isPresented: $linking, arrowEdge: .bottom) { ChatLinkPicker().environment(model) }
        #if DEBUG
          .showsForCapture("header-link") { linking = true }
        #endif
      }
    }
    .fixedSize()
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
    let issue = issues[key]?.issue

    return Button {
      if model.instance == nil { app.path.append(.jiraIssue(key)) } else if let url = jiraURL(key) { openURL(url) }
    } label: {
      HeaderChipLabel(
        mark: .jira, title: key,
        status: issue.map { ($0.status, board.stage($0.status, $0.statusCategory)) }, fit: fit)
    }
    .help(issue.map { "Open \(key) · \($0.status)" } ?? "Open \(key)")
    .itemActions {
      if let url = jiraURL(key) {
        Button("Open in Jira", systemImage: "safari") { openURL(url) }
        Button("Copy Link", systemImage: "link") { Clipboard.copy(url) }
      }

      Button("Copy Key", systemImage: "doc.on.doc") { Clipboard.copy(key) }
    }
  }

  private func pullChip(_ pull: PullRequest, fit: ChipFit) -> some View {
    let detail = pulls[pull.url]?.pull

    return Button {
      open(pull)
    } label: {
      HeaderChipLabel(
        mark: .github, title: fit == .full ? Self.label(pull) : pull.number.issueReference,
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
      Button("Open in Browser", systemImage: "safari") { openURL(url) }
      Button("Copy Link", systemImage: "link") { Clipboard.copy(url) }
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
      .font(.system(size: 12))
      .padding(.horizontal, 10)
    }
    .headerChip(open: checking)
    .help("The pull request's checks")
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- -VisorShow is passed by the VisorUITests screenshot walk
      // `-VisorShow checks` opens the checks once the chip shows, so they can be captured.
      .task { if DemoMode.panel == "checks" { checking = true } }
    #endif
    .popover(isPresented: $checking, arrowEdge: .bottom) {
      PullChecksView(repository: repository, checks: detail.checks) {
        guard let shown, let parts = PullRequestURL.parts(shown.url) else { return }

        pulls[shown.url] = try? await model.client?.pull(repository, parts.number)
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
      .font(.system(size: 12))
      .lineLimit(1)
      .padding(.horizontal, 10)
    }
    .headerChip()
    .help(title)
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

      if let status {
        Rectangle().fill(Palette.text.opacity(0.1)).frame(width: 1)

        HStack(spacing: 6) {
          Circle().fill(Palette.stage(status.stage)).frame(width: 7, height: 7)

          if fit != .dots {
            Text(status.label).foregroundStyle(Palette.stage(status.stage).mix(with: Palette.text, by: 0.3))
          }
        }
        .padding(.horizontal, fit == .dots ? 9 : 10)
        .frame(maxHeight: .infinity)
        .background(Palette.text.opacity(0.05))
      }
    }
    .font(.system(size: 12))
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
  fileprivate func headerChip(open: Bool = false) -> some View {
    let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)

    return frame(height: 30)
      .clipShape(shape)
      .controlGlass(in: shape, tint: open ? Palette.accent.opacity(0.3) : nil)
      .contentShape(shape)
      .fixedSize()
  }
}
