import SwiftUI
import VisorKit

struct JiraIssueView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  let key: String
  @State private var page: JiraIssuePage
  @State private var assigning = false
  @State private var describing: String?
  @State private var draft = ""
  @State private var starting = false
  @State private var pick: RunsIn.Pick?
  @FocusState private var typing: Bool

  init(key: String) {
    self.key = key
    _page = State(initialValue: JiraIssuePage(key))
  }

  private var detail: JiraIssueDetail? { page.issue(app).value }
  private var pulls: Cached<[GithubPull]> { app.queries[GitHubService.ticketPulls(key)] }

  var body: some View {
    Group {
      if let detail {
        DetailPage(refresh: { await page.refresh(app) }) {
          JiraIssueCrumbs(key: key)
          JiraIssueHeading(issue: detail.issue, board: page.board) { actions(detail) }
        } main: {
          LazyVStack(alignment: .leading, spacing: 0) {
            description(detail)

            if !detail.subtasks.isEmpty {
              gap
              subtasks(detail)
            }

            comments(detail)
          }
          .environment(\.markdownMentions, mentions)
        } aside: {
          asideCards(detail)
        }
      } else if page.issue(app).loading {
        JiraIssueGhost(key: key)
      }
    }
    .pageTitle(key, subtitle: subtitle)
    .overlay { ResourceStatus(resource: page.issue(app), failure: "Can't read \(key)", ghosted: true) }
    .task(id: key) { await page.watch(app) }
    .task(id: key) { await app.queries[VmsService.runsIn(ticket: key)].load() }
    .task(id: key) { await pulls.watch(seen: window.seen) }
  }

  private var subtitle: String? {
    guard let detail else { return nil }

    return [page.board.board(app.queries)?.name, detail.issue.status].compactMap { $0 }.joined(separator: " · ")
  }

  @ViewBuilder
  private func actions(_ detail: JiraIssueDetail) -> some View {
    RefreshButton { await page.refresh(app) }

    JiraLink(issue: detail.issue)

    if page.canStart(detail, app) {
      RuntimePicker(key: key, pick: $pick).disabled(starting)

      Button(starting ? "Starting…" : "Start with Visor", systemImage: "sparkles") {
        Task {
          starting = true

          defer { starting = false }

          await app.startWork(on: key, in: pick)
        }
      }
      .buttonStyle(ToolbarButtonStyle(prominent: true))
      .disabled(starting)
      .accessibilityIdentifier("jira-start")
    }
  }

  private var mentions: MarkdownMentions {
    MarkdownMentions(source: .jira) { query in
      try await app.queries.fetch(JiraService.assignees(of: key, matching: query)).map {
        MarkdownMentions.Person(id: $0.accountId, name: $0.name, photo: $0.avatar, markdown: $0.mention)
      }
    }
  }

  private var gap: some View { Color.clear.frame(height: Space.md) }

  @ViewBuilder
  private func description(_ detail: JiraIssueDetail) -> some View {
    let locked = detail.descriptionEditable ? detail.descriptionLocked : nil

    if let describing {
      BoardCard(symbol: nil, title: "Description") {
        MarkdownInPlaceEditor(
          text: $draft, saved: describing, prompt: "Describe this issue, and type @ to mention someone",
          allowsEmpty: true
        ) {
          MarkdownText(text: $0, images: .jira)
        } save: {
          await describe(over: describing)
        } close: {
          self.describing = nil
        }
        .cardBlock()
      }
    } else if detail.description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      BoardCard(symbol: nil, title: "Description") {
        editDescription(detail)
      } content: {
        VStack(alignment: .leading, spacing: Space.xs) {
          if let locked { Text(locked).font(.desk(.caption)).foregroundStyle(Palette.muted) }

          Text("No description.").font(.desk(.row)).foregroundStyle(Palette.dim)
        }
        .cardBlock()
      }
    } else {
      MarkdownCard(text: detail.description, images: .jira, note: locked) {
        Text("Description").font(.desk(.row, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: Space.xs)
        editDescription(detail).cardAction()
      }
    }
  }

  @ViewBuilder
  private func editDescription(_ detail: JiraIssueDetail) -> some View {
    if detail.descriptionEditable, detail.descriptionLocked == nil {
      Button("Edit the description", systemImage: "pencil") {
        draft = detail.description
        describing = detail.description
      }
      .labelStyle(.iconOnly)
      .foregroundStyle(Palette.muted)
      .hint("Edit description")
    }
  }

  private func subtasks(_ detail: JiraIssueDetail) -> some View {
    let done = detail.subtasks.count { $0.statusCategory == "done" }

    return BoardCard(symbol: "checklist", title: "Sub-tasks", note: "\(done)/\(detail.subtasks.count)") {
      ForEach(detail.subtasks) { subtask in
        Button {
          app.path.append(.jiraIssue(subtask.key))
        } label: {
          HStack(spacing: Space.sm) {
            Text(subtask.key).font(.mono(.caption)).foregroundStyle(Palette.dim)
            Text(subtask.summary).font(.desk(.row)).foregroundStyle(Palette.text).lineLimit(1)
              .strikethrough(subtask.statusCategory == "done", color: Palette.dim)
            Spacer()
            StagePill(
              label: subtask.status, stage: page.board.stage(subtask.status, subtask.statusCategory, app.queries)
            )
            .font(.desk(.caption))
          }
          .boardCardRow()
          .contentShape(.rect)
        }
        .buttonStyle(HoverRowStyle())
      }
    }
  }

  @ViewBuilder
  private func comments(_ detail: JiraIssueDetail) -> some View {
    JiraCommentsHeading(count: detail.comments.count).padding(.top, Space.md + Space.xs)

    ForEach(detail.comments) { item in
      gap

      // oxlint-disable-next-line visor/comments -- SwiftUI applies a modifier to each row of a view that makes several
      // Each of the card's rows takes the comment's actions, so a right click anywhere on it offers them.
      MarkdownCard(text: item.body, images: .jira) {
        FeedAuthor(
          name: item.author?.name ?? "Someone", photo: item.author?.avatar, source: .jira, action: "commented",
          at: ISO8601.date(item.created))
        Button("Reply", systemImage: "arrow.turn.up.left") { reply(to: item) }
          .labelStyle(.titleAndIcon)
          .font(.desk(.caption))
          .buttonStyle(.plain)
          .foregroundStyle(Palette.accent)
      }
      .itemActions {
        Button("Reply", systemImage: "arrow.turn.up.left") { reply(to: item) }
        Button("Copy text", systemImage: "doc.on.doc") { Clipboard.copy(item.body) }
      }
    }

    composer.padding(.top, Space.md + Space.xs)
  }

  private var composer: some View {
    MarkdownComposer(
      text: $page.comment, prompt: "Comment, and type @ to mention someone", busy: page.sending || describing != nil,
      focused: $typing, title: "Add a comment", height: 270
    ) {
      MarkdownText(text: $0, images: .jira)
    } send: {
      Task { await send() }
    }
  }

  @ViewBuilder
  private func asideCards(_ detail: JiraIssueDetail) -> some View {
    BoardCard(symbol: nil, title: "Details") {
      VStack(alignment: .leading, spacing: Space.xs) {
        JiraFact("Assignee", person: true) {
          Button {
            assigning = true
          } label: {
            HStack(spacing: Space.xxs) {
              JiraPersonLabel(person: detail.issue.assignee, size: 24)
              Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold)).foregroundStyle(Palette.dim)
            }
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
          .help("Change the assignee")
          .anchoredPopover(isPresented: $assigning, arrowEdge: .bottom) {
            JiraAssigneePicker(detail: detail) {
              assigning = false
            }
          }
        }

        JiraFact("Reporter", person: true) { JiraPersonLabel(person: detail.reporter, size: 24) }

        if !detail.issue.priority.isEmpty {
          JiraFact("Priority") {
            Text(detail.issue.priority)
          }
        }

        if !detail.labels.isEmpty {
          JiraFact("Labels") {
            HStack(spacing: 6) {
              ForEach(detail.labels, id: \.self) { label in
                Text(label).font(.mono(.caption)).foregroundStyle(Palette.muted).padding(.horizontal, 11)
                  .frame(height: 26)
                  .background(Palette.text.opacity(0.07), in: .capsule)
              }
            }
          }
        }

        if let parent = detail.issue.parent {
          JiraFact("Parent") {
            Button {
              app.path.append(.jiraIssue(parent.key))
            } label: {
              Text("\(Text(parent.key).font(.mono(.body))) · \(parent.summary)").foregroundStyle(Palette.accent)
            }
            .buttonStyle(.plain)
            .pointerStyle(.link)
          }
        }

        if let created = detail.created.flatMap(ISO8601.date) { JiraFact("Created") { Text(created.ago) } }
      }
    }

    pullRequests

    LinkedWork(target: .ticket(key: key, summary: detail.issue.summary))
  }

  private var pullRequests: some View {
    BoardCard(symbol: "arrow.triangle.branch", title: "Pull requests", note: pulls.value.map { "\($0.count)" }) {
      if pulls.loading {
        BoardCardGhostRows(label: "Looking on GitHub", count: 1, wave: 4)
      } else if let found = pulls.value, !found.isEmpty {
        ForEach(found) { pull in
          Button {
            app.path.append(.pull(pull.repository, pull.number))
          } label: {
            HStack(spacing: 13) {
              BranchMark(pull: pull, size: 15)

              VStack(alignment: .leading, spacing: 3) {
                Text(pull.title).font(.desk(.row)).foregroundStyle(Palette.text)
                HStack(spacing: 0) {
                  Text("\(pull.repository)\(pull.number.issueReference) · ").foregroundStyle(Palette.dim)
                  review(pull)
                }
                .font(.desk(.caption))
              }
              .lineLimit(1)

              Spacer(minLength: 0)
            }
            .boardCardRow()
            .contentShape(.rect)
          }
          .buttonStyle(HoverRowStyle())
        }
      } else {
        Text(
          pulls.problem ?? "No pull request names \(key) yet. Start with Visor and it opens one on its branch."
        )
        .font(.desk(.body))
        .foregroundStyle(Palette.dim)
        .fixedSize(horizontal: false, vertical: true)
        .cardBlock()
      }
    }
  }

  @ViewBuilder
  private func review(_ pull: GithubPull) -> some View {
    if let badge = pull.review.badge {
      Group {
        if pull.review == .approved {
          Text("\(Image(systemName: "checkmark")) \(badge.label)")
        } else {
          Text(badge.label)
        }
      }
      .foregroundStyle(Palette.stage(badge.stage))
    } else {
      Text(pull.statusLabel).foregroundStyle(Palette.dim)
    }
  }

  private func describe(over base: String) async -> Bool {
    let saved: Void? = await app.attempt(
      "Couldn't save the description of \(key)", JiraService.describe(key, as: draft, over: base))

    return saved != nil
  }

  private func reply(to item: JiraComment) {
    page.reply(to: item)
    typing = true
  }

  private func send() async {
    guard await page.send(app) else { return }

    typing = false
  }
}

struct JiraIssueHeading<Actions: View>: View {
  let issue: JiraIssue
  let board: JiraBoardModel
  @ViewBuilder let actions: Actions

  var body: some View {
    DetailHeading(title: issue.summary) {
      JiraStatusMenu(key: issue.key, status: issue.status, board: board) {}
      Text(issue.type)
      Text(issue.key).font(.mono(.row))

      Button("Copy key", systemImage: "doc.on.doc") { Clipboard.copy(issue.key) }
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .hint("Copy ticket key")

      if let link = issue.url.flatMap(URL.init(string:)) {
        Button("Copy link", systemImage: "link") { Clipboard.copy(link) }
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .hint("Copy ticket link")
      }

      Text("updated \(issue.updatedDate.ago)")
    } actions: {
      actions
    }
  }
}

struct JiraLink: View {
  @Environment(\.openURL) private var openURL
  let issue: JiraIssue

  var body: some View {
    if let link = issue.url.flatMap(URL.init(string:)) {
      Button {
        openURL(link)
      } label: {
        Label {
          Text("Jira")
        } icon: {
          BrandMark.jira.image.resizable().renderingMode(.template).scaledToFit().frame(width: 15, height: 15)
            .foregroundStyle(Palette.blue)
        }
      }
      .buttonStyle(ToolbarButtonStyle())
    }
  }
}

struct JiraFact<Value: View>: View {
  let name: String
  let person: Bool
  let value: Value

  init(_ name: String, person: Bool = false, @ViewBuilder value: () -> Value) {
    self.name = name
    self.person = person
    self.value = value()
  }

  var body: some View {
    HStack(spacing: Space.sm) {
      Text(name).foregroundStyle(Palette.muted).frame(width: 88, alignment: .leading)
      value.foregroundStyle(Palette.text).lineLimit(1)
      Spacer(minLength: 0)
    }
    .font(.desk(.row))
    .frame(minHeight: person ? 34 : 26)
  }
}

struct JiraCommentsHeading: View {
  var count: Int?

  var body: some View {
    HStack(spacing: Space.xs) {
      Text("Comments").font(.desk(.title, weight: .bold)).foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)

      if let count { CountBubble(note: "\(count)") }
    }
  }
}

private struct JiraStatusMenu: View {
  @Environment(AppModel.self) private var app
  let key: String
  let status: String
  let board: JiraBoardModel
  let moved: () async -> Void
  @State private var open = false

  var body: some View {
    let stage = board.stage(status, nil, app.queries)

    Button {
      open.toggle()
    } label: {
      HStack(spacing: Space.xs) {
        Text(status).font(.desk(.row, weight: .semibold))
        Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold))
      }
      .foregroundStyle(Palette.stageText(stage))
      .padding(.horizontal, Space.sm)
      .frame(minHeight: 30)
      .fixedSize()
      .controlGlass(in: .capsule, tint: Palette.stageSoft(stage))
      .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .fixedSize()
    .accessibilityLabel("Status: \(status). Change status")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      JiraMoves(key: key, status: status, board: board) {
        open = false
        await moved()
      }
    }
  }
}
