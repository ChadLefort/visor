import SwiftUI
import VisorKit

struct JiraIssueView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let key: String
  @State private var page: JiraIssuePage
  @State private var pulls = Resource<[GithubPull]>()
  @State private var assigning = false
  @State private var describing = false
  @State private var draft = ""
  @State private var saving = false
  @FocusState private var editing: Bool
  @State private var starting = false
  @State private var runtime = WorkspaceRuntime.host
  @FocusState private var typing: Bool

  init(key: String) {
    self.key = key
    _page = State(initialValue: JiraIssuePage(key))
  }

  private var detail: JiraIssueDetail? { page.issue.value }

  var body: some View {
    Group {
      if let detail {
        DetailPage {
          crumbs
          heading(detail)
        } main: {
          description(detail)

          if !detail.subtasks.isEmpty { subtasks(detail) }

          comments(detail)
        } aside: {
          asideCards(detail)
        }
      } else if page.issue.loading {
        DetailPage {
          crumbs
          ghostHeading
        } main: {
          ghost
        } aside: {
          BoardCard(symbol: nil, title: "Details") { BoardCardGhostRows(count: 4, wave: 6) }
        }
      }
    }
    .pageTitle(key, subtitle: subtitle)
    .overlay { ResourceStatus(resource: page.issue, failure: "Can't read \(key)", ghosted: true) }
    .task { await page.load(app) }
    .task { await pulls.load(app.client) { try await $0.ticketPulls(key) } }
  }

  private var crumbs: some View {
    PageCrumbs(root: "Jira", open: { app.show(Place.jira.path) }, current: Text(key).font(.mono(14)))
  }

  private var ghostHeading: some View {
    DetailHeading(title: GhostSamples.line(0)) { Text("To Do  Story  \(key)  updated an hour ago").lineLimit(1) }
      .ghost(0, label: "Loading \(key)")
  }

  @ViewBuilder private var ghost: some View {
    BoardCard(symbol: "text.alignleft", title: "Description") {
      VStack(alignment: .leading, spacing: Space.xs) {
        Text(GhostSamples.line(1) + " " + GhostSamples.line(3))
        Text(GhostSamples.line(4))
      }
      .font(.system(size: 15))
      .lineLimit(1)
      .ghost(1)
      .cardBlock()
    }

    BoardCard(symbol: "bubble.left.and.bubble.right", title: "Comments") { BoardCardGhostRows(count: 2, wave: 2) }
  }

  private var subtitle: String? {
    guard let detail else { return nil }

    return [page.board.board?.name, detail.issue.status].compactMap { $0 }.joined(separator: " · ")
  }

  @ViewBuilder
  private func actions(_ detail: JiraIssueDetail) -> some View {
    RefreshButton { await page.load(app) }

    if let link {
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

    if page.canStart(detail, app) {
      RuntimePicker(runtime: $runtime).disabled(starting)

      Button(starting ? "Starting…" : "Start with Visor", systemImage: "sparkles") {
        Task {
          starting = true

          defer { starting = false }

          await app.startWork(on: key, runtime: runtime)
        }
      }
      .buttonStyle(ToolbarButtonStyle(prominent: true))
      .disabled(starting)
      .accessibilityIdentifier("jira-start")
    }
  }

  private var link: URL? { detail?.issue.url.flatMap(URL.init(string:)) }

  private func heading(_ detail: JiraIssueDetail) -> some View {
    let issue = detail.issue

    return DetailHeading(title: issue.summary) {
      JiraStatusMenu(key: key, status: issue.status, board: page.board) { await page.load(app) }
      Text(issue.type)
      Text(issue.key).font(.mono(14))

      Button("Copy key", systemImage: "doc.on.doc") { Clipboard.copy(issue.key) }
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .help("Copy key")

      if let link {
        Button("Copy link", systemImage: "link") { Clipboard.copy(link) }
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .help("Copy link")
      }

      Text("updated \(issue.updatedDate.ago)")
    } actions: {
      actions(detail)
    }
  }

  private func description(_ detail: JiraIssueDetail) -> some View {
    BoardCard(symbol: nil, title: "Description") {
      if detail.descriptionEditable, detail.descriptionLocked == nil {
        Button("Edit the description", systemImage: "pencil") {
          draft = detail.description
          describing.toggle()
        }
        .labelStyle(.iconOnly)
        .foregroundStyle(Palette.muted)
        .help("Edit the description")
        .popover(isPresented: $describing, arrowEdge: .bottom) {
          PopoverPanel(width: 640, maxHeight: 640) {
            PopoverHeading("Description", note: key)

            MarkdownComposer(
              text: $draft, prompt: "Describe this issue, in Markdown", busy: saving || draft == detail.description,
              sendTitle: "Save", sendsEmpty: true, focused: $editing
            ) {
              MarkdownText(text: $0.isEmpty ? "Nothing to preview." : $0, images: .jira)
            } send: {
              Task { await describe(over: detail.description) }
            }
            .padding(Space.xs)
          }
          .onAppear { editing = true }
        }
      }
    } content: {
      VStack(alignment: .leading, spacing: Space.xs) {
        if let locked = detail.descriptionLocked, detail.descriptionEditable {
          Text(locked).font(.system(size: 12)).foregroundStyle(Palette.muted)
        }

        if detail.description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
          Text("No description.").font(.system(size: 14)).foregroundStyle(Palette.dim)
        } else {
          MarkdownText(text: detail.description, images: .jira).font(.system(size: 15)).textSelection(.enabled)
        }
      }
      .cardBlock()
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
            Text(subtask.key).font(.mono(12.5)).foregroundStyle(Palette.dim)
            Text(subtask.summary).font(.system(size: 14)).foregroundStyle(Palette.text).lineLimit(1)
              .strikethrough(subtask.statusCategory == "done", color: Palette.dim)
            Spacer()
            StagePill(label: subtask.status, stage: page.board.stage(subtask.status, subtask.statusCategory))
              .font(.system(size: 12))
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
    HStack(spacing: Space.xs) {
      Text("Comments").font(.system(size: 16, weight: .bold)).foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)
      CountBubble(note: "\(detail.comments.count)")
    }
    .padding(.top, Space.xs)

    ForEach(detail.comments) { item in
      FeedCard {
        PersonPhoto(name: item.author?.name ?? "?", photo: item.author?.avatar, source: .jira, size: 20)
        Text(item.author?.name ?? "Someone").font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)
        Text("commented").foregroundStyle(Palette.muted)
        Spacer(minLength: Space.xs)
        Text(ISO8601.date(item.created)?.ago ?? "").foregroundStyle(Palette.dim)
        Button("Reply", systemImage: "arrowshape.turn.up.left") { reply(to: item) }
          .labelStyle(.titleAndIcon)
          .buttonStyle(.plain)
          .foregroundStyle(Palette.accent)
      } content: {
        MarkdownText(text: item.body, images: .jira).font(.system(size: 15)).textSelection(.enabled).cardBlock()
      }
      .itemActions {
        Button("Reply", systemImage: "arrowshape.turn.up.left") { reply(to: item) }
        Button("Copy text", systemImage: "doc.on.doc") { Clipboard.copy(item.body) }
      }
    }

    composer.padding(.top, Space.xs)
  }

  private var composer: some View {
    MarkdownComposer(
      text: $page.comment, prompt: "Add a comment, in Markdown", busy: page.sending, focused: $typing,
      title: "Add a comment", height: 270
    ) {
      MarkdownText(text: $0.isEmpty ? "Nothing to preview." : $0, images: .jira)
    } send: {
      Task { await send() }
    }
  }

  @ViewBuilder
  private func asideCards(_ detail: JiraIssueDetail) -> some View {
    BoardCard(symbol: nil, title: "Details") {
      VStack(alignment: .leading, spacing: Space.xs) {
        fact("Assignee") {
          Button {
            assigning = true
          } label: {
            HStack(spacing: Space.xxs) {
              JiraPersonLabel(person: detail.issue.assignee)
              Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold)).foregroundStyle(Palette.dim)
            }
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
          .help("Change the assignee")
          .popover(isPresented: $assigning, arrowEdge: .bottom) {
            JiraAssigneePicker(detail: detail) {
              assigning = false
              await page.load(app)
            }
          }
        }

        fact("Reporter") { JiraPersonLabel(person: detail.reporter) }

        if !detail.issue.priority.isEmpty {
          fact("Priority") {
            Text(detail.issue.priority)
          }
        }

        if !detail.labels.isEmpty {
          fact("Labels") {
            HStack(spacing: 6) {
              ForEach(detail.labels, id: \.self) { label in
                Text(label).font(.mono(12.5)).foregroundStyle(Palette.muted).padding(.horizontal, 11)
                  .frame(height: 26)
                  .background(Palette.text.opacity(0.07), in: .capsule)
              }
            }
          }
        }

        if let parent = detail.issue.parent {
          fact("Parent") {
            Button {
              app.path.append(.jiraIssue(parent.key))
            } label: {
              Text("\(Text(parent.key).font(.mono(13))) · \(parent.summary)").foregroundStyle(Palette.accent)
            }
            .buttonStyle(.plain)
            .pointerStyle(.link)
          }
        }

        if let created = detail.created.flatMap(ISO8601.date) { fact("Created") { Text(created.ago) } }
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
                Text(pull.title).font(.system(size: 14)).foregroundStyle(Palette.text)
                HStack(spacing: 0) {
                  Text("\(pull.repository)\(pull.number.issueReference) · ").foregroundStyle(Palette.dim)
                  review(pull)
                }
                .font(.system(size: 12.5))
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
        .font(.system(size: 13))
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

  private func fact(_ name: String, @ViewBuilder value: () -> some View) -> some View {
    HStack(spacing: Space.sm) {
      Text(name).foregroundStyle(Palette.muted).frame(width: 88, alignment: .leading)
      value().foregroundStyle(Palette.text).lineLimit(1)
      Spacer(minLength: 0)
    }
    .font(.system(size: 14))
    .frame(minHeight: 31)
  }

  private func describe(over base: String) async {
    saving = true

    defer { saving = false }

    let saved: Void? = await app.attempt("Couldn't save the description of \(key)") {
      try await $0.describe(key, as: draft, over: base)
    }

    guard saved != nil else { return }

    describing = false
    await page.load(app)
  }

  private func reply(to item: JiraComment) {
    page.reply(to: item)
    typing = true
  }

  private func send() async {
    guard await page.send(app) else { return }

    typing = false
    await page.load(app)
  }
}

private struct JiraStatusMenu: View {
  let key: String
  let status: String
  let board: JiraBoardModel
  let moved: () async -> Void
  @State private var open = false

  var body: some View {
    let tint = Palette.stage(board.stage(status, nil))

    Button {
      open.toggle()
    } label: {
      HStack(spacing: 7) {
        Text(status).font(.system(size: 13, weight: .semibold))
        Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold))
      }
      .foregroundStyle(tint)
      .padding(.horizontal, Space.sm)
      .frame(minHeight: 30)
      .fixedSize()
      .controlGlass(in: .capsule, tint: tint.opacity(open ? 0.4 : 0.25))
      .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .fixedSize()
    .accessibilityLabel("Status: \(status). Change status")
    .popover(isPresented: $open, arrowEdge: .bottom) {
      JiraMoves(key: key, status: status, board: board) {
        open = false
        await moved()
      }
    }
  }
}
