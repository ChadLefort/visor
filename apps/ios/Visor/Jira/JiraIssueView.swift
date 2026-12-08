import SwiftUI
import VisorKit

struct JiraIssueView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let key: String
  @State private var issue = Resource<JiraIssueDetail>()
  @State private var board = JiraBoardModel()
  @State private var moving = false
  @State private var assigning = false
  @State private var describing = false
  @State private var explaining = false
  @State private var comment = ""
  @State private var sending = false
  @State private var starting = false
  @State private var runtime = WorkspaceRuntime.host
  @FocusState private var typing: Bool

  var body: some View {
    CardList {
      if let detail {
        header(detail)
        details(detail)

        description(detail)

        if !detail.subtasks.isEmpty { subtasks(detail) }

        LinkedChats(target: .ticket(key: key, summary: detail.issue.summary))

        comments(detail)
      } else if issue.problem == nil {
        GhostCardSections(label: "Loading \(key)", rows: [1, 4, 3])
      }
    }
    .animation(.easeOut(duration: 0.25), value: detail == nil)
    .pageTitle(key, more: detail?.issue.summary)
    .navigationBarTitleDisplayMode(.inline)
    .toolbar { toolbar }
    .overlay { ResourceStatus(resource: issue, failure: "Can't read \(key)", ghosted: true) }
    .refreshable { await load() }
    .task { await load() }
    .sheet(isPresented: $moving) {
      if let detail {
        JiraMoveSheet(key: key, status: detail.issue.status, board: board) { await load() }
      }
    }
    .sheet(isPresented: $assigning) {
      if let detail {
        JiraAssigneeSheet(detail: detail) { await load() }
      }
    }
    .sheet(isPresented: $describing) {
      if let detail {
        JiraDescriptionSheet(key: key, description: detail.description) { await load() }
      }
    }
  }

  private func header(_ detail: JiraIssueDetail) -> some View {
    let issue = detail.issue

    return SwipeCard(inset: 16) {
      VStack(alignment: .leading, spacing: 10) {
        HStack(spacing: 8) {
          Text(issue.key).font(.mono(14, weight: .medium)).foregroundStyle(
            Palette.stage(board.stage(issue.status, issue.statusCategory)))
          Text(issue.type).font(.subheadline).foregroundStyle(Palette.dim)
          Spacer()
          Text("Updated \(issue.updatedDate.ago)").font(.caption).foregroundStyle(Palette.dim)
        }

        Text(issue.summary).font(.title3.weight(.semibold)).foregroundStyle(Palette.text)

        Button {
          moving = true
        } label: {
          StagePill(label: issue.status, stage: board.stage(issue.status, issue.statusCategory), chevron: true)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Status: \(issue.status). Change status")
        .accessibilityIdentifier("jira-status")
      }
      .padding(.vertical, 4)
      .cardRowSurface()

      if canStart(detail) { start.cardRowSurface() }
    }
  }

  private var start: some View {
    HStack(spacing: 10) {
      Menu {
        Picker("Workspace runtime", selection: $runtime) {
          Label("Host", systemImage: "laptopcomputer").tag(WorkspaceRuntime.host)
          Label("Dev container", systemImage: "shippingbox").tag(WorkspaceRuntime.container)
        }
      } label: {
        Label(
          runtime == .host ? "Host" : "Dev container",
          systemImage: runtime == .host ? "laptopcomputer" : "shippingbox"
        )
        .font(.subheadline)
      }
      .disabled(starting)

      Spacer()

      Button {
        Task {
          starting = true

          defer { starting = false }

          await app.startWork(on: key, runtime: runtime)
        }
      } label: {
        HStack(spacing: 6) {
          Image(systemName: "play.fill")
          Text(starting ? "Starting…" : "Start in Development")
        }
        .fontWeight(.semibold)
      }
      .buttonStyle(.glassProminent)
      .foregroundStyle(Palette.onAccent)
      .tint(Palette.accent)
      .disabled(starting)
      .accessibilityIdentifier("jira-start")
    }
  }

  @ViewBuilder
  private func description(_ detail: JiraIssueDetail) -> some View {
    HStack {
      Text("Description")
      Spacer()

      if detail.descriptionEditable {
        Button("Edit description", systemImage: "pencil") {
          if detail.descriptionLocked == nil { describing = true } else { explaining.toggle() }
        }
        .labelStyle(.iconOnly)
        .buttonStyle(.borderless)
        .foregroundStyle(Palette.accent)
        .accessibilityIdentifier("jira-description-edit")
      }
    }
    .cardTitle()

    SwipeCard(inset: 16) {
      if explaining, let locked = detail.descriptionLocked {
        VStack(alignment: .leading, spacing: 8) {
          Text(locked).foregroundStyle(Palette.muted)

          if let link = detail.issue.url.flatMap(URL.init(string:)) {
            Button {
              openURL(link)
            } label: {
              Label("Edit it in Jira", mark: .jira)
            }
            .buttonStyle(.borderless)
            .foregroundStyle(Palette.accent)
          }
        }
        .cardRowSurface()
      }

      if detail.description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        Text("No description.").foregroundStyle(Palette.dim).cardRowSurface()
      } else {
        MarkdownText(text: detail.description, images: .jira).cardRowSurface()
      }
    }
  }

  @ViewBuilder
  private func details(_ detail: JiraIssueDetail) -> some View {
    Text("Details").cardTitle()

    SwipeCard(inset: 16) {
      Button {
        assigning = true
      } label: {
        LabeledContent {
          HStack(spacing: 6) {
            person(detail.issue.assignee)
            Image(systemName: "chevron.up.chevron.down").font(.caption2).foregroundStyle(Palette.dim)
          }
        } label: {
          Text("Assignee").foregroundStyle(Palette.text)
        }
      }
      .buttonStyle(CardRowStyle())
      .accessibilityIdentifier("jira-assignee")

      LabeledContent("Reporter") { person(detail.reporter) }.cardRowSurface()

      if !detail.issue.priority.isEmpty {
        LabeledContent("Priority", value: detail.issue.priority).cardRowSurface()
      }

      if !detail.labels.isEmpty {
        LabeledContent("Labels", value: detail.labels.joined(separator: ", ")).cardRowSurface()
      }

      if let parent = detail.issue.parent {
        NavigationLink(value: Route.jiraIssue(parent.key)) {
          HStack(spacing: 8) {
            LabeledContent {
              Text(parent.key).font(.mono(14)).foregroundStyle(Palette.muted)
            } label: {
              Text("Parent").foregroundStyle(Palette.text)
            }
            RowChevron()
          }
        }
        .buttonStyle(CardRowStyle())
      }
    }
  }

  @ViewBuilder
  private func person(_ person: JiraPerson?) -> some View {
    if let person {
      HStack(spacing: 6) {
        PersonPhoto(name: person.name, photo: person.avatar, source: .jira, size: 22)
        Text(person.name).foregroundStyle(Palette.text)
      }
    } else {
      Text("Unassigned").foregroundStyle(Palette.dim)
    }
  }

  @ViewBuilder
  private func subtasks(_ detail: JiraIssueDetail) -> some View {
    Text("Subtasks").cardTitle()

    SwipeCard(inset: 16) {
      ForEach(detail.subtasks) { subtask in
        NavigationLink(value: Route.jiraIssue(subtask.key)) {
          HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
              HStack {
                Text(subtask.key).font(.mono(13)).foregroundStyle(Palette.dim)
                Spacer()
                StagePill(label: subtask.status, stage: board.stage(subtask.status, subtask.statusCategory))
              }
              Text(subtask.summary).foregroundStyle(Palette.text).lineLimit(2)
            }
            RowChevron()
          }
        }
        .buttonStyle(CardRowStyle())
      }
    }
  }

  @ViewBuilder
  private func comments(_ detail: JiraIssueDetail) -> some View {
    Text("Comments \(detail.comments.count)").cardTitle()

    SwipeCard(inset: 16) {
      ForEach(detail.comments) { item in
        VStack(alignment: .leading, spacing: 8) {
          HStack(spacing: 8) {
            PersonPhoto(name: item.author?.name ?? "?", photo: item.author?.avatar, source: .jira, size: 24)
            Text(item.author?.name ?? "Someone").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
            Spacer()
            Text(ISO8601.date(item.created)?.ago ?? "").font(.caption).foregroundStyle(Palette.dim)
          }

          MarkdownText(text: item.body, images: .jira)
        }
        .padding(.vertical, 4)
        .cardRowSurface()
        .iconSwipeActions(edge: .leading) {
          Button("Reply", systemImage: "arrowshape.turn.up.left") { reply(to: item) }.swipe(.other)
        }
      }

      HStack(alignment: .bottom, spacing: 8) {
        TextField("Comment, in Markdown", text: $comment, axis: .vertical)
          .lineLimit(1...8)
          .padding(.vertical, 7)
          .focused($typing)

        Button {
          Task { await send() }
        } label: {
          Image(systemName: "arrow.up")
        }
        .accessibilityLabel("Send")
        .buttonStyle(.glassProminent)
        .foregroundStyle(Palette.onAccent)
        .buttonBorderShape(.circle)
        .tint(Palette.accent)
        .disabled(sending || comment.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      }
      .cardRowSurface()
    }
  }

  // Jira's API has no threads, so a reply quotes the comment and mentions its author, as the web's.
  private func reply(to item: JiraComment) {
    let quote = item.body.trimmingCharacters(in: .whitespacesAndNewlines).split(
      separator: "\n", omittingEmptySubsequences: false
    )
    .prefix(6).map { "> \($0)".trimmingCharacters(in: .whitespaces) }.joined(separator: "\n")
    let mention = item.author.map { "[@\($0.name)](mention:\($0.accountId)) " } ?? ""

    comment = "\(quote)\n\n\(mention)"
    typing = true
  }

  @ToolbarContentBuilder
  private var toolbar: some ToolbarContent {
    ToolbarItemGroup(placement: .topBarTrailing) {
      let link = detail?.issue.url.flatMap(URL.init(string:))

      if let link {
        Button {
          openURL(link)
        } label: {
          Label("Open in Jira", mark: .jira)
        }
      }

      Menu {
        if let link {
          ShareLink(item: link)
          Button("Copy link", systemImage: "link") { UIPasteboard.general.url = link }
        }

        Button("Copy key", systemImage: "doc.on.doc") { UIPasteboard.general.string = key }
      } label: {
        Label("More", systemImage: "ellipsis")
      }
    }
  }

  private var detail: JiraIssueDetail? { issue.value }

  private func canStart(_ detail: JiraIssueDetail) -> Bool {
    guard let defaultBoard = board.boards?.defaultBoard else { return false }

    let admitted =
      app.dashboard?.tickets.contains { $0.key == key } == true
      || app.dashboard?.chats?.contains { $0.key == key } == true

    return defaultBoard.isStartable(detail, admitted: admitted)
  }

  private func load() async {
    async let detailRead: Void = issue.load(app.client) { try await $0.jiraIssue(key) }

    if board.boards == nil { await board.loadBoards(app.client) }

    await detailRead
  }

  private func send() async {
    sending = true

    defer { sending = false }

    let sent: Void? = await app.attempt("Couldn't comment on \(key)") {
      try await $0.comment(on: key, comment)
    }

    guard sent != nil else { return }

    comment = ""
    typing = false
    await load()
  }
}

extension AppModel {
  func startWork(on key: String, runtime: WorkspaceRuntime) async {
    if let ticket = await attempt("Couldn't start \(key)", { try await $0.startWork(on: key, runtime: runtime) }) {
      show([.conversation(ticket)])
    }
  }
}

struct JiraAssigneeSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let detail: JiraIssueDetail
  let onAssigned: () async -> Void
  @State private var query = ""
  @State private var search = Resource<[JiraPerson]>()
  @State private var saving = false

  private var key: String { detail.issue.key }
  private var people: [JiraPerson]? { search.value }

  var body: some View {
    NavigationStack {
      List {
        if query.isEmpty {
          Section {
            if detail.issue.assignee?.accountId != detail.viewer {
              Button("Assign to me", systemImage: "person.crop.circle.badge.checkmark") {
                Task { await assign(detail.viewer) }
              }
            }

            if detail.issue.assignee != nil {
              Button("Unassign", systemImage: "person.crop.circle.badge.minus") { Task { await assign(nil) } }
            }
          }
          .listRowBackground(Palette.panel)
        }

        Section {
          ForEach((people ?? []).filter { $0.accountId != detail.issue.assignee?.accountId }) { person in
            Button {
              Task { await assign(person.accountId) }
            } label: {
              HStack(spacing: 10) {
                PersonPhoto(name: person.name, photo: person.avatar, source: .jira, size: 28)
                Text(person.name).foregroundStyle(Palette.text)
              }
            }
          }
        }
        .listRowBackground(Palette.panel)
      }
      .disabled(saving)
      .scrollContentBackground(.hidden)
      .navigationTitle("Assign \(key)")
      .navigationBarTitleDisplayMode(.inline)
      .searchBar { SearchField("Search people", text: $query) }
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
      .overlay {
        if people?.isEmpty == true, !query.isEmpty {
          ContentUnavailableView.search(text: query)
        } else {
          ResourceStatus(resource: search, failure: "Can't search people")
        }
      }
      .task(id: query) {
        await search.load(after: query.isEmpty ? .zero : LinkSearch.pause, app.client) {
          try await $0.assignees(of: key, matching: query)
        }
      }
    }
    .presentationDetents([.medium, .large])
    .failureAlert()
  }

  private func assign(_ account: String?) async {
    saving = true

    defer { saving = false }

    let assigned: Void? = await app.attempt("Couldn't assign \(key)") {
      try await $0.assign(key, to: account)
    }

    guard assigned != nil else { return }

    await onAssigned()
    dismiss()
  }
}
