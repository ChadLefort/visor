import SwiftUI
import VisorKit

struct PeekCard: View {
  nonisolated static let width: CGFloat = 396
  let subject: SidebarPeek.Subject

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      content

      if SidebarPeek.shared.held { PeekKeys() }
    }
    .padding(Space.md)
    .frame(width: Self.width, alignment: .leading)
    .glassPanel(radius: Space.cardRadius)
    .contentShape(.rect(cornerRadius: Space.cardRadius))
    .onHover { SidebarPeek.shared.hoverCard($0) }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Quick peek")
  }

  @ViewBuilder private var content: some View {
    switch subject {
    case .project(let project, let chats): ProjectPeek(project: project, chats: chats)
    case .row(let row):
      switch row.target {
      case .conversation(let ticket): ChatPeek(row: row, seen: ticket)
      case .need(let need, let ticket?): ChatPeek(row: row, seen: ticket, need: need)
      case .need(let need, nil): NeedPeek(row: row, need: need)
      case .pull(let pull): PullPeek(row: row, repository: pull.repository, number: pull.number)
      case .issue(let issue, _): TicketPeek(row: row, key: issue.key)
      case .assigned(let candidate): TicketPeek(row: row, key: candidate.key)
      case .run(let run): PeekHeading(row: row, provider: run.provider, facts: [row.detail])
      default: PeekHeading(row: row, facts: [row.detail])
      }
    }
  }
}

struct PeekHeading: View {
  let row: SidebarRow
  var project: Project?
  var provider: String?
  var model: String?
  let facts: [String]

  var body: some View {
    HStack(alignment: .top, spacing: Space.xs) {
      SidebarRowMark(row: row)

      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(row.title).font(.desk(.body, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(3)
          .accessibilityAddTraits(.isHeader)

        HStack(spacing: 6) {
          if let project { ProjectIcon(project: project, size: 13) }

          Text(([project?.name] + facts).compactMap(\.self).filter { !$0.isEmpty }.joined(separator: " · "))
            .lineLimit(2)

          if let provider {
            Spacer(minLength: Space.xs)

            HStack(spacing: 5) {
              ProviderMark(provider: provider, size: 13)
              if let model { Text(model).lineLimit(1) }
            }
            .fixedSize()
          }
        }
        .font(.desk(.note))
        .foregroundStyle(Palette.muted)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

struct PeekText: View {
  let text: String
  var lines = 6

  private var shown: String {
    text.split(separator: "\n").filter { !$0.hasPrefix("```") }.map { line in
      if let heading = line.wholeMatch(of: #/\s*#{1,6}\s+(.+)/#) { return "**\(heading.1)**" }

      return String(line.replacing(#/^\s*[-*]\s+/#, with: "• "))
    }
    .joined(separator: "\n")
  }

  var body: some View {
    Text(InlineMarkdown.read(shown)).font(.desk(.body)).lineSpacing(2).foregroundStyle(Palette.muted).lineLimit(lines)
      .frame(maxWidth: .infinity, alignment: .leading)
  }
}

private struct PeekKeys: View {
  var body: some View {
    HStack(spacing: Space.sm) {
      key("↩", "Open")
      key("esc", "Close")
    }
    .font(.desk(.note))
    .foregroundStyle(Palette.dim)
  }

  private func key(_ key: String, _ does: String) -> some View {
    HStack(spacing: Space.xxs) {
      Text(key).font(.mono(.note)).foregroundStyle(Palette.accent)
      Text(does)
    }
  }
}

private struct NeedPeek: View {
  @Environment(AppModel.self) private var app
  let row: SidebarRow
  let need: NeedRow

  var body: some View {
    if case .pull(let repository, let number)? = need.link, need.instance == nil {
      PullPeek(row: row, repository: repository, number: number)
    } else {
      PeekHeading(row: row, facts: [need.ref, need.instance.map { "on \($0.name)" }].compactMap(\.self))
      PeekText(text: need.detail)

      if let action = need.primary {
        Button(action.label) {
          app.act(action, on: need)
          SidebarPeek.shared.close()
        }
        .buttonStyle(BoardButtonStyle(prominent: true))
      }
    }
  }
}

private struct PullPeek: View {
  private static let shown = 5
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let row: SidebarRow
  let repository: String
  let number: Int

  var body: some View {
    let read = app.queries[GitHubService.pull(repository, number)]

    VStack(alignment: .leading, spacing: Space.sm) {
      PeekHeading(row: row, facts: [repository, "#\(number)", read.value?.pull.statusLabel].compactMap(\.self))

      if let detail = read.value {
        checks(detail.checks.sorted { $0.state.order < $1.state.order })

        HStack(spacing: Space.xs) {
          if let url = URL(string: detail.pull.url) {
            Button("Open on GitHub") { openURL(url) }.buttonStyle(BoardButtonStyle())
          }

          Spacer(minLength: 0)

          HStack(spacing: Space.xxs) {
            Text("+\(detail.pull.additions)").foregroundStyle(Palette.green)
            Text("−\(detail.pull.deletions)").foregroundStyle(Palette.red)
          }
          .font(.mono(.note))
        }
      } else {
        PeekWait(problem: read.problem)
      }
    }
    .task(id: row.id) { await read.load() }
  }

  @ViewBuilder
  private func checks(_ all: [GithubCheck]) -> some View {
    if !all.isEmpty {
      VStack(alignment: .leading, spacing: 6) {
        ForEach(all.prefix(Self.shown)) { check in
          HStack(spacing: Space.xs) {
            CheckGlyph(state: check.state, size: 13)
            Text(check.name).lineLimit(1)
          }
        }

        if all.count > Self.shown { Text("\(all.count - Self.shown) more checks").foregroundStyle(Palette.dim) }
      }
      .font(.desk(.note))
      .foregroundStyle(Palette.muted)
    }
  }
}

private struct TicketPeek: View {
  @Environment(AppModel.self) private var app
  let row: SidebarRow
  let key: String

  var body: some View {
    let read = app.queries[JiraService.issue(key)]

    VStack(alignment: .leading, spacing: Space.sm) {
      PeekHeading(row: row, facts: [key, read.value?.issue.status].compactMap(\.self))

      if let detail = read.value {
        if !detail.description.isEmpty { PeekText(text: detail.description) }
      } else {
        PeekWait(problem: read.problem)
      }

      if case .assigned(let candidate) = row.target {
        Button("Start") {
          SidebarPeek.shared.close()
          Task { await app.startWork(on: candidate.key, in: nil) }
        }
        .buttonStyle(BoardButtonStyle(prominent: true))
      }
    }
    .task(id: key) { await read.load() }
  }
}

private struct ProjectPeek: View {
  private static let shown = 8
  @Environment(AppModel.self) private var app
  let project: Project
  let chats: [Ticket]

  var body: some View {
    HStack(spacing: Space.xs) {
      ProjectIcon(project: project, size: 16)
      Text(project.name).font(.desk(.body, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)
      Spacer(minLength: 0)
      HeaderButton(title: "New chat in \(project.name)", symbol: "plus", size: ControlHeight.regular) {
        SidebarPeek.shared.close()
        app.newChat(NewChatRequest(directory: project))
      }
    }

    if chats.isEmpty {
      PeekText(text: "Nothing in here yet.")
    } else {
      PeekRows(rows: chats.prefix(Self.shown).map { SidebarRow($0) })

      if chats.count > Self.shown {
        Text("\(chats.count - Self.shown) more").font(.desk(.note)).foregroundStyle(Palette.dim)
      }
    }
  }
}

struct PeekRows: View {
  @Environment(AppModel.self) private var app
  let rows: [SidebarRow]

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(rows) { row in
        Button {
          SidebarPeek.shared.close()
          row.open(app)
        } label: {
          HStack(spacing: Space.xs) {
            SidebarRowMark(row: row)
            Text(row.title).font(.desk(.body)).foregroundStyle(Palette.text).lineLimit(1)
            Spacer(minLength: Space.xs)
            if let key = row.key { Text(key).font(.mono(.note)).foregroundStyle(Palette.dim).fixedSize() }
            if let provider = row.provider { ProviderMark(provider: provider, size: 12) }
          }
          .padding(.horizontal, Space.xs)
          .frame(height: 30)
          .contentShape(.rect)
        }
        .buttonStyle(HoverRowStyle(radius: Space.xs))
        .disabled(row.target.page == nil)
      }
    }
    .padding(.horizontal, -Space.xs)
  }
}

struct PeekWait: View {
  let problem: String?

  var body: some View {
    if let problem { PeekText(text: problem, lines: 2) } else { GhostLines(index: 0).ghost(0, label: "Loading") }
  }
}
