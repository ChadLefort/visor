import SwiftUI
import VisorKit

/// The branch's history, newest first, a page at a time as it scrolls: each commit beside the graph
/// the server laid out, with its labels, author and age. A commit opens full screen.
struct GitHistoryList: View {
  let git: GitModel
  let client: VisorClient?
  /// Compares the working tree with a commit, where the screen shows comparisons.
  var compare: ((GitGraphRow) -> Void)?
  let open: (GitGraphRow) -> Void

  var body: some View {
    ScrollViewReader { reader in
      List {
        if let status = git.status.value {
          GitBranchRow(git: git, status: status, client: client).listRowBackground(Palette.panel)
        }

        Section {
          ForEach(git.history) { row in
            Button {
              open(row)
            } label: {
              GitHistoryRow(row: row, lanes: git.lanes, overflow: git.overflow)
            }
            .buttonStyle(.plain)
            .listRowInsets(EdgeInsets(top: 0, leading: 12, bottom: 0, trailing: 16))
            .listRowBackground(background(row))
            .contextMenu { GitFocusItems(git: git, row: row, client: client, compare: compare) }
            .onAppear { if row == git.history.last { Task { await git.readHistory(client) } } }
            .accessibilityIdentifier("commit:\(row.short)")
          }
        }
      }
      .onChange(of: git.match) {
        if let match = git.match { withAnimation { reader.scrollTo(match.id, anchor: .center) } }
      }
    }
    .listScreen()
    // Pinned above the list, since stepping through matches scrolls it.
    .safeAreaInset(edge: .top, spacing: 0) {
      VStack(alignment: .leading, spacing: 6) {
        GitHistorySearch(git: git, client: client)

        if git.filters.isNarrowed { GitFilterChips(git: git, client: client) }
      }
      .padding(.horizontal, 16)
      .padding(.bottom, 6)
      .background(Palette.panel)
    }
    .overlay {
      if git.history.isEmpty {
        if let problem = git.historyProblem {
          ContentUnavailableView(
            "Can't read the history", systemImage: "exclamationmark.triangle", description: Text(problem))
        } else if git.historyEnded {
          ContentUnavailableView("No commits yet", systemImage: "point.3.connected.trianglepath.dotted")
        } else {
          ProgressView()
        }
      }
    }
    .task { if git.history.isEmpty { await git.readHistory(client) } }
    .refreshable { await git.reloadHistory(client) }
  }

  // A search's matches are tinted, the current one more.
  private func background(_ row: GitGraphRow) -> Color {
    if git.match?.id == row.id { return Palette.yellow.opacity(0.22) }

    if git.found?.matches.contains(where: { $0.id == row.id }) == true { return Palette.yellow.opacity(0.1) }

    return Palette.panel
  }
}

/// A commit's menu: comparing the working tree with it where the screen offers that, Focus or Unfocus
/// for each branch it's labelled with, and copying its ID.
struct GitFocusItems: View {
  let git: GitModel
  let row: GitGraphRow
  let client: VisorClient?
  var compare: ((GitGraphRow) -> Void)?

  var body: some View {
    if let compare {
      Button("Compare with working tree", systemImage: "arrow.left.arrow.right") { compare(row) }
    }

    ForEach(row.pills.filter { $0.kind == "branch" || $0.kind == "remote" }, id: \.name) { pill in
      let focused = git.filters.focus.contains(pill.name)

      Button(focused ? "Unfocus \(pill.name)" : "Focus \(pill.name)", systemImage: "scope") {
        Task { await git.toggle(focus: pill.name, client) }
      }
    }

    Button("Copy commit ID", systemImage: "doc.on.doc") { UIPasteboard.general.string = row.id }
  }
}

/// A commit's row: its slice of the graph, its subject, labels, author and age.
struct GitHistoryRow: View {
  let row: GitGraphRow
  let lanes: Int
  let overflow: Int?

  var body: some View {
    HStack(spacing: 10) {
      GitGraphGutter(row: row, lanes: lanes, overflow: overflow)
        .opacity(row.dim ? 0.45 : 1)

      VStack(alignment: .leading, spacing: 4) {
        Text(row.subject).font(.subheadline).foregroundStyle(Palette.text).lineLimit(1)

        HStack(spacing: 6) {
          ForEach(pills.prefix(2), id: \.self) { GitPillView(pill: $0) }
          if pills.count > 2 {
            Text("+\(pills.count - 2)").font(.mono(10)).foregroundStyle(Palette.dim)
          }
          GitAuthorAvatar(author: row.author, size: 16)
          Text(byline).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
        }
      }
      .padding(.vertical, 9)
      .opacity(row.dim ? 0.45 : 1)

      Spacer(minLength: 0)
    }
    .contentShape(.rect)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      [row.subject, row.pills.map(\.name).joined(separator: ", "), byline].filter { !$0.isEmpty }.joined(
        separator: ", ")
    )
    .accessibilityAddTraits(.isButton)
  }

  /// HEAD first, then the checked-out branch, other local branches, tags and remote branches.
  private var pills: [GitPill] {
    let order = ["head", "branch", "tag", "remote"]

    return row.pills.enumerated().sorted { left, right in
      let rank = { (pill: GitPill) in
        (order.firstIndex(of: pill.kind) ?? order.count, pill.current == true ? 0 : 1)
      }

      let (one, other) = (rank(left.element), rank(right.element))

      return (one.0, one.1, left.offset) < (other.0, other.1, right.offset)
    }
    .map(\.element)
  }

  private var byline: String {
    let first = row.author.name.split(separator: " ").first.map(String.init) ?? row.author.name
    let date = ISO8601.date(row.date).map {
      $0.formatted(.relative(presentation: .named, unitsStyle: .abbreviated))
    }

    return [first, date].compactMap { $0 }.joined(separator: " · ")
  }
}

/// A label on a commit: HEAD, a branch, a remote branch or a tag.
struct GitPillView: View {
  let pill: GitPill

  var body: some View {
    // Its whole name when it fits, else cut from the middle, so a branch keeps its ticket and its end.
    ViewThatFits(in: .horizontal) {
      label
      label.frame(maxWidth: 150)
    }
  }

  private var label: some View {
    Text(pill.name)
      .font(.mono(10, weight: pill.current == true ? .bold : .regular))
      .foregroundStyle(tint)
      .lineLimit(1)
      .truncationMode(.middle)
      .padding(.horizontal, 6)
      .frame(height: 18)
      .overlay(Capsule().strokeBorder(tint.opacity(0.5)))
  }

  private var tint: Color {
    switch pill.kind {
    case "head": Palette.accent
    case "tag": Palette.yellow
    case "remote": Palette.dim
    default: Palette.muted
    }
  }
}

/// One row's slice of the graph as the server laid it out: its lines between lanes in their colours,
/// the commit's node, hollow for a merge, and "+N" where lines fold into the overflow lane.
struct GitGraphGutter: View {
  let row: GitGraphRow
  let lanes: Int
  let overflow: Int?
  private let lane: CGFloat = 14

  var body: some View {
    Canvas { context, size in
      let middle = size.height / 2
      let x = { (column: Int) in CGFloat(column) * lane + lane / 2 }

      for segment in row.segments {
        let (top, bottom): (CGFloat, CGFloat) = segment.half == .bottom ? (middle, size.height) : (0, middle)
        var path = Path()

        path.move(to: CGPoint(x: x(segment.from), y: top))
        path.addLine(to: CGPoint(x: x(segment.to), y: bottom))
        context.stroke(path, with: .color(Palette.named(segment.color)), lineWidth: 2)
      }

      let node = CGRect(x: x(row.lane) - 4.5, y: middle - 4.5, width: 9, height: 9)
      let color = Palette.named(row.color)

      if row.parents.count > 1 {
        context.fill(Path(ellipseIn: node), with: .color(Palette.panel))
        context.stroke(Path(ellipseIn: node), with: .color(color), lineWidth: 2)
      } else {
        context.fill(Path(ellipseIn: node), with: .color(color))
      }

      if row.pills.contains(where: { $0.kind == "head" }) {
        context.stroke(Path(ellipseIn: node.insetBy(dx: -3, dy: -3)), with: .color(color), lineWidth: 1.5)
      }

      if row.hidden > 0, let overflow {
        context.draw(
          Text("+\(row.hidden)").font(.mono(8, weight: .bold)).foregroundStyle(Palette.dim),
          at: CGPoint(x: x(overflow), y: size.height - 6))
      }
    }
    .frame(width: CGFloat(max(lanes, 1)) * lane)
    .frame(maxHeight: .infinity)
    .accessibilityHidden(true)
  }
}
