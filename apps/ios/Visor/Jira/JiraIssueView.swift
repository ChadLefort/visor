import SwiftUI
import VisorKit

/// A Jira issue on its own page, as the web's: its status, which moves through the workflow, Start
/// when it's assigned and ready, its people, description, sub-tasks and comments, with a comment of
/// the owner's at the foot.
struct JiraIssueView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let key: String
  @State private var issue = Resource<JiraIssueDetail>()
  @State private var board: JiraBoard?
  @State private var moving = false
  @State private var assigning = false
  @State private var comment = ""
  @State private var sending = false
  @State private var starting = false
  @State private var runtime = WorkspaceRuntime.host
  @AppStorage(AppPreferences.jiraBoard) private var chosenBoard = 0
  @FocusState private var typing: Bool

  var body: some View {
    List {
      if let detail {
        header(detail)
        details(detail)

        Section("Description") {
          if detail.description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            Text("No description.").foregroundStyle(Palette.dim)
          } else {
            MarkdownText(text: detail.description, images: .jira)
          }
        }
        .listRowBackground(Palette.panel)

        if !detail.subtasks.isEmpty { subtasks(detail) }

        LinkedChats(target: .ticket(key: key, summary: detail.issue.summary))

        comments(detail)
      }
    }
    .listScreen()
    .navigationTitle(detail.map { "\(key) \($0.issue.summary)" } ?? key)
    .navigationBarTitleDisplayMode(.inline)
    .toolbar { toolbar }
    .overlay { ResourceStatus(resource: issue, failure: "Can't read \(key)") }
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
  }

  private func stage(_ status: String, _ category: String?) -> String {
    board?.stage(status: status, category: category) ?? "new"
  }

  private func header(_ detail: JiraIssueDetail) -> some View {
    let issue = detail.issue

    return Section {
      VStack(alignment: .leading, spacing: 10) {
        HStack(spacing: 8) {
          Text(issue.key).font(.mono(14, weight: .medium)).foregroundStyle(
            Palette.stage(stage(issue.status, issue.statusCategory)))
          Text(issue.type).font(.subheadline).foregroundStyle(Palette.dim)
          Spacer()
          Text("Updated \(issue.updatedDate.ago)").font(.caption).foregroundStyle(Palette.dim)
        }

        Text(issue.summary).font(.title3.weight(.semibold)).foregroundStyle(Palette.text)

        Button {
          moving = true
        } label: {
          StagePill(label: issue.status, stage: stage(issue.status, issue.statusCategory), chevron: true)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Status: \(issue.status). Change status")
        .accessibilityIdentifier("jira-status")
      }
      .padding(.vertical, 4)

      if app.dashboard?.jira?.candidates?.contains(where: { $0.key == key }) == true { start }
    }
    .listRowBackground(Palette.panel)
  }

  // Starting runs the staged workflow; only unstarted tickets assigned to the owner in a building
  // lane can start, which the dashboard lists as candidates.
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

          if let ticket = await startWork() { app.show([.conversation(ticket)]) }
        }
      } label: {
        Label(starting ? "Starting…" : "Start in Development", systemImage: "play.fill")
      }
      .buttonStyle(.glassProminent)
      .tint(Palette.accent)
      .disabled(starting)
      .accessibilityIdentifier("jira-start")
    }
  }

  private func details(_ detail: JiraIssueDetail) -> some View {
    Section("Details") {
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
      .accessibilityIdentifier("jira-assignee")

      LabeledContent("Reporter") { person(detail.reporter) }

      if !detail.issue.priority.isEmpty { LabeledContent("Priority", value: detail.issue.priority) }

      if !detail.labels.isEmpty { LabeledContent("Labels", value: detail.labels.joined(separator: ", ")) }

      if let parent = detail.issue.parent {
        NavigationLink(value: Route.jiraIssue(parent.key)) {
          LabeledContent("Parent") { Text(parent.key).font(.mono(14)) }
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  @ViewBuilder
  private func person(_ person: JiraPerson?) -> some View {
    if let person {
      HStack(spacing: 6) {
        PersonPhoto(name: person.name, photo: person.avatar, source: "jira", size: 22)
        Text(person.name).foregroundStyle(Palette.text)
      }
    } else {
      Text("Unassigned").foregroundStyle(Palette.dim)
    }
  }

  private func subtasks(_ detail: JiraIssueDetail) -> some View {
    Section("Subtasks") {
      ForEach(detail.subtasks) { subtask in
        NavigationLink(value: Route.jiraIssue(subtask.key)) {
          VStack(alignment: .leading, spacing: 4) {
            HStack {
              Text(subtask.key).font(.mono(13)).foregroundStyle(Palette.dim)
              Spacer()
              StagePill(label: subtask.status, stage: stage(subtask.status, subtask.statusCategory))
            }
            Text(subtask.summary).foregroundStyle(Palette.text).lineLimit(2)
          }
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func comments(_ detail: JiraIssueDetail) -> some View {
    Section {
      ForEach(detail.comments) { item in
        VStack(alignment: .leading, spacing: 8) {
          HStack(spacing: 8) {
            PersonPhoto(name: item.author?.name ?? "?", photo: item.author?.avatar, source: "jira", size: 24)
            Text(item.author?.name ?? "Someone").font(.subheadline.weight(.semibold))
            Spacer()
            Text(ISO8601.date(item.created)?.ago ?? "").font(.caption).foregroundStyle(Palette.dim)
          }

          MarkdownText(text: item.body, images: .jira)
        }
        .padding(.vertical, 4)
        .swipeActions(edge: .leading) {
          Button("Reply", systemImage: "arrowshape.turn.up.left") { reply(to: item) }.tint(Palette.blue)
        }
      }

      HStack(alignment: .bottom, spacing: 8) {
        TextField("Comment, in Markdown", text: $comment, axis: .vertical)
          .lineLimit(1...8)
          .focused($typing)

        Button("Send", systemImage: "arrow.up") { Task { await send() } }
          .labelStyle(.iconOnly)
          .buttonStyle(.glassProminent)
          .buttonBorderShape(.circle)
          .tint(Palette.accent)
          .disabled(sending || comment.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      }
    } header: {
      Text("Comments \(detail.comments.count)")
    }
    .listRowBackground(Palette.panel)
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

      // Handed to the system, so the Jira app takes it when it's installed.
      if let link { Button("Open in Jira", systemImage: "arrow.up.forward.app") { openURL(link) } }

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

  private func load() async {
    await issue.load(app.client) { try await $0.get("/api/jira/issues/\(key)", as: JiraIssueDetail.self) }

    // The stage colours come from the board's lanes; without them the issue shows in the default ones.
    if board == nil, let client = app.client {
      board = (try? await client.get("/api/settings", as: JiraBoards.self))?.board(chosen: chosenBoard)
    }
  }

  /// Starts Visor's staged workflow on the ticket, as the web's Start does, and answers the ticket's
  /// key to open.
  private func startWork() async -> String? {
    nonisolated struct Started: Decodable { let key: String }

    let started = await app.attempt("Couldn't start \(key)") {
      try await $0.post("/api/jira/\(key)/start", ["workspaceRuntime": runtime.rawValue], as: Started.self)
    }

    return started?.key
  }

  private func send() async {
    sending = true

    defer { sending = false }

    let sent: Void? = await app.attempt("Couldn't comment on \(key)") {
      try await $0.send("/api/jira/issues/\(key)/comments", ["body": comment])
    }

    guard sent != nil else { return }

    comment = ""
    typing = false
    await load()
  }
}

/// Who an issue can be assigned to, searched as typed, with Assign to me and Unassign first.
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
                PersonPhoto(name: person.name, photo: person.avatar, source: "jira", size: 28)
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
      .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search people")
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
      .overlay {
        if people?.isEmpty == true, !query.isEmpty {
          ContentUnavailableView.search(text: query)
        } else {
          ResourceStatus(resource: search, failure: "Can't search people")
        }
      }
      .task(id: query) {
        if !query.isEmpty { try? await Task.sleep(for: .milliseconds(250)) }

        guard !Task.isCancelled else { return }

        let path = VisorClient.path("/api/jira/issues/\(VisorClient.escape(key))/users", ["q": query])

        await search.load(app.client) { try await $0.get(path, as: [JiraPerson].self) }
      }
    }
    .presentationDetents([.medium, .large])
    .failureAlert()
  }

  private func assign(_ account: String?) async {
    saving = true

    defer { saving = false }

    let assigned: Void? = await app.attempt("Couldn't assign \(key)") {
      try await $0.send("/api/jira/issues/\(key)/assignee", ["accountId": account.map(JSONValue.string) ?? .null])
    }

    guard assigned != nil else { return }

    await onAssigned()
    dismiss()
  }
}
