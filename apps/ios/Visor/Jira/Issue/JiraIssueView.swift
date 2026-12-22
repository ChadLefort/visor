import SwiftUI
import VisorKit

struct JiraIssueView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let key: String
  @State private var page: JiraIssuePage
  @State private var moving = false
  @State private var assigning = false
  @State private var describing = false
  @State private var explaining = false
  @FocusState private var typing: Bool

  init(key: String) {
    self.key = key
    _page = State(initialValue: JiraIssuePage(key))
  }

  var body: some View {
    CardList {
      if let detail {
        header(detail)
        details(detail)

        description(detail)

        if !detail.subtasks.isEmpty { subtasks(detail) }

        LinkedChats(target: .ticket(key: key, summary: detail.issue.summary))

        comments(detail)
      } else if page.issue(app).problem == nil {
        GhostCardSections(label: "Loading \(key)", rows: [1, 4, 3])
      }
    }
    .animation(.easeOut(duration: 0.25), value: detail == nil)
    .pageTitle(key, more: detail?.issue.summary)
    .navigationBarTitleDisplayMode(.inline)
    .barItems { toolbar }
    .overlay { ResourceStatus(resource: page.issue(app), failure: "Can't read \(key)", ghosted: true) }
    .ringRefreshable { await page.refresh(app) }
    .task(id: key) { await page.watch(app) }
    .sheet(isPresented: $moving) {
      if let detail {
        JiraMoveSheet(key: key, status: detail.issue.status, board: page.board) {}
      }
    }
    .sheet(isPresented: $assigning) {
      if let detail {
        JiraAssigneeSheet(detail: detail) {}
      }
    }
    .sheet(isPresented: $describing) {
      if let detail {
        JiraDescriptionSheet(key: key, description: detail.description) {}
      }
    }
  }

  private func header(_ detail: JiraIssueDetail) -> some View {
    let issue = detail.issue

    return SwipeCard(inset: 16) {
      VStack(alignment: .leading, spacing: 10) {
        HStack(spacing: 8) {
          Text(issue.key).font(.mono(14, weight: .medium)).foregroundStyle(
            Palette.stage(page.board.stage(issue.status, issue.statusCategory, app.queries)))
          Text(issue.type).font(.subheadline).foregroundStyle(Palette.dim)
          Spacer()
          Text("Updated \(issue.updatedDate.ago)").font(.caption).foregroundStyle(Palette.dim)
        }

        Text(issue.summary).font(.title3.weight(.semibold)).foregroundStyle(Palette.text)

        Button {
          moving = true
        } label: {
          StagePill(
            label: issue.status, stage: page.board.stage(issue.status, issue.statusCategory, app.queries), chevron: true
          )
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Status: \(issue.status). Change status")
        .accessibilityIdentifier("jira-status")
      }
      .padding(.vertical, 4)
      .cardRowSurface()

      if page.canStart(detail, app) { JiraStartControls(key: key).cardRowSurface() }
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
            JiraPersonLabel(person: detail.issue.assignee)
            Image(systemName: "chevron.up.chevron.down").font(.caption2).foregroundStyle(Palette.dim)
          }
        } label: {
          Text("Assignee").foregroundStyle(Palette.text)
        }
      }
      .buttonStyle(CardRowStyle())
      .accessibilityIdentifier("jira-assignee")

      LabeledContent("Reporter") { JiraPersonLabel(person: detail.reporter) }.cardRowSurface()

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
                StagePill(
                  label: subtask.status, stage: page.board.stage(subtask.status, subtask.statusCategory, app.queries))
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
          Button("Reply", systemImage: "arrowshape.turn.up.left") {
            page.reply(to: item)
            typing = true
          }.swipe(.other)
        }
      }

      HStack(alignment: .bottom, spacing: 8) {
        TextField("Comment, in Markdown", text: $page.comment, axis: .vertical)
          .lineLimit(1...8)
          .padding(.vertical, 7)
          .focused($typing)

        Button {
          Task { await send() }
        } label: {
          Image(systemName: "arrow.up")
        }
        .accessibilityLabel("Send")
        .glassButton(prominent: true)
        .foregroundStyle(Palette.onAccent)
        .buttonBorderShape(.circle)
        .tint(Palette.accent)
        .disabled(page.sending || page.comment.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      }
      .cardRowSurface()
    }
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

  private var detail: JiraIssueDetail? { page.issue(app).value }

  private func send() async {
    guard await page.send(app) else { return }

    typing = false
  }
}
