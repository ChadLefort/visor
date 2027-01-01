import SwiftUI
import VisorKit

struct PullStackPart {
  let stack: Int
  let position: Int
  let size: Int
}

extension PullStackPart {
  init?(_ detail: GithubPullDetail) {
    guard let stack = detail.stack, let part = stack.pulls.first(where: { $0.number == detail.pull.number }) else {
      return nil
    }

    self.init(stack: stack.number, position: part.position, size: stack.pulls.count)
  }
}

struct PullHeading<Status: View, Actions: View>: View {
  let pull: GithubPull
  let part: PullStackPart?
  @ViewBuilder let status: Status
  @ViewBuilder let actions: Actions

  var body: some View {
    DetailHeading(title: pull.title, stacksUnder: 740) {
      facts
    } actions: {
      actions
    }
  }

  @ViewBuilder private var facts: some View {
    status

    if pull.conflicts { StagePill(label: "Conflicts", stage: "stopped") }

    HStack(spacing: Space.xs) {
      Button("Copy branch", systemImage: "doc.on.doc") { Clipboard.copy(pull.branch) }
        .hint("Copy branch name")

      if let link = URL(string: pull.url) {
        Button("Copy link", systemImage: "link") { Clipboard.copy(link) }
          .hint("Copy link")
      }
    }
    .labelStyle(.iconOnly)
    .buttonStyle(HoverRowStyle(radius: 6))

    HStack(spacing: Space.xxs) {
      Text(pull.author).fontWeight(.semibold).foregroundStyle(Palette.text)
      Text("wants to merge")
    }
    .lineLimit(1)

    BranchChip(name: pull.branch)

    HStack(spacing: Space.xxs) {
      Text("into")
      BranchChip(name: pull.base)
    }
    .lineLimit(1)

    DiffStat(additions: pull.additions, deletions: pull.deletions)

    if let part {
      Label("\(part.position)/\(part.size)", systemImage: "square.3.layers.3d")
        .help("Part \(part.position) of stack \(part.stack.issueReference)")
    }

    Text("updated \(pull.updated.ago)").foregroundStyle(Palette.dim).lineLimit(1)
  }
}

struct PullActions: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  @Environment(\.toolbarNarrow) private var narrow
  let pull: GithubPull
  var detail: GithubPullDetail?
  var refresh: () async -> Void = {}
  var reviewed: () async -> Void = {}
  @State private var reviewing = false
  @State private var asking = false

  var body: some View {
    RefreshButton { await refresh() }.buttonStyle(ToolbarButtonStyle(iconOnly: true))

    Button("Ask Visor", systemImage: "bubble.left") {
      guard let detail else { return }

      Task {
        asking = true
        await app.chat(about: detail, guided: false)
        asking = false
      }
    }
    .buttonStyle(ToolbarButtonStyle(iconOnly: narrow))
    .hint("Ask Visor")
    .disabled(asking)

    if let link = URL(string: pull.url) {
      Button {
        openURL(link)
      } label: {
        Label {
          Text("GitHub")
        } icon: {
          Image("Brand-Github").renderingMode(.template)
        }
      }
      .buttonStyle(ToolbarButtonStyle(iconOnly: narrow))
      .hint("Open on GitHub")
    }

    if pull.state == .open {
      let pending = app.reviewDrafts.comments(PullReviewDrafts.key(pull.repository, pull.number)).count

      Button(pending > 0 ? "Review (\(pending))" : "Review", systemImage: "pencil.line") { reviewing.toggle() }
        .buttonStyle(ToolbarButtonStyle(prominent: true))
        .help("Submit a review")
        .anchoredPopover(isPresented: $reviewing, arrowEdge: .bottom) {
          if let detail {
            PullReviewPopover(
              repository: pull.repository, number: pull.number, head: detail.merge.head,
              ownPull: detail.viewer == pull.author
            ) {
              reviewing = false
              await reviewed()
            }
          }
        }
    }
  }
}
