import SwiftUI
import VisorKit

struct GitHistoryList: View {
  @Environment(AppModel.self) private var app
  let git: GitModel
  let client: VisorClient?
  private var queries: QueryStore? { client.map { app.queries(for: $0) } }
  var compare: ((GitGraphRow) -> Void)?
  let query: String
  let open: (GitGraphRow) -> Void
  @State private var gateID = UUID()
  @State private var atEnd = false

  var body: some View {
    ScrollViewReader { reader in
      commits.onChange(of: git.match) {
        if let match = git.match { withAnimation { reader.scrollTo(match.id, anchor: .center) } }
      }
    }
    .listScreen()
    .pinnedBar(.top, inset: false) {
      if git.filters.isNarrowed {
        GitFilterChips(git: git, client: client).padding(.horizontal, 16).padding(.vertical, 6)
      }
    }
    .onChange(of: query) { if query.isEmpty { Task { await git.search("", queries) } } }
    .onDisappear { DrawerSlideGate.remove(gateID) }
    .overlay {
      if git.history.isEmpty {
        if let problem = git.historyProblem {
          ContentUnavailableView(
            "Can't read the history", systemImage: "exclamationmark.triangle", description: Text(problem))
        } else if git.historyEnded {
          ContentUnavailableView("No commits yet", systemImage: "point.3.connected.trianglepath.dotted")
        } else {
          LoadingRing()
        }
      }
    }
    .task(id: git.filters) { await git.watchHistory(queries) }
    .ringRefreshable { await git.reloadHistory(queries) }
  }

  #if os(macOS)
    private var commits: some View {
      ScrollView {
        VStack(spacing: 0) {
          if let status = git.status.value {
            GitBranchRow(git: git, status: status, client: client)
              .padding(.vertical, Space.xs)

            if !git.history.isEmpty { SidebarDivider() }
          }

          if !git.history.isEmpty {
            LazyVStack(spacing: 0) {
              ForEach(git.history) { row in
                commit(row)
                  .padding(.horizontal, Space.xs)
                  .background(background(row))
                  .rowHighlight()
                  .overlay(alignment: .top) {
                    if row != git.history.first {
                      Color.clear.cardHairline()
                        .padding(.horizontal, Space.xs)
                        .padding(.leading, GitHistoryRow.textInset(lanes: git.lanes))
                    }
                  }
              }
            }
            .padding(.top, Space.xs)
          }
        }
      }
      .scrollEdgeFades()
    }
  #else
    private var commits: some View {
      List {
        if let status = git.status.value {
          GitBranchRow(git: git, status: status, client: client).listRowBackground(Palette.panel)
        }

        Section {
          ForEach(git.history) { row in
            commit(row)
              .listRowInsets(EdgeInsets(top: 0, leading: 12, bottom: 0, trailing: 16))
              .listRowBackground(background(row))
          }
        }
      }
    }
  #endif

  private func commit(_ row: GitGraphRow) -> some View {
    Button {
      open(row)
    } label: {
      GitHistoryRow(row: row, lanes: git.lanes, overflow: git.overflow)
    }
    .buttonStyle(.plain)
    .rowActions { GitFocusItems(git: git, row: row, client: client, compare: compare) }
    .onAppear {
      if row == git.history.last {
        atEnd = true

        if DrawerSlideGate.isSliding {
          DrawerSlideGate.whenSettled(gateID) {
            if atEnd { Task { await git.readHistory(queries) } }
          }
        } else {
          Task { await git.readHistory(queries) }
        }
      }
    }
    .onDisappear { if row == git.history.last { atEnd = false } }
    .accessibilityIdentifier("commit:\(row.short)")
  }

  private func background(_ row: GitGraphRow) -> Color {
    if git.match?.id == row.id { return Palette.yellow.opacity(0.22) }

    if git.found?.matches.contains(where: { $0.id == row.id }) == true { return Palette.yellow.opacity(0.1) }

    #if os(macOS)
      return .clear
    #else
      return Palette.panel
    #endif
  }
}

struct GitFocusItems: View {
  @Environment(AppModel.self) private var app
  let git: GitModel
  let row: GitGraphRow
  let client: VisorClient?
  private var queries: QueryStore? { client.map { app.queries(for: $0) } }
  var compare: ((GitGraphRow) -> Void)?

  var body: some View {
    if let compare {
      Button("Compare with working tree", systemImage: "arrow.left.arrow.right") { compare(row) }
    }

    ForEach(row.pills.filter { $0.kind == .branch || $0.kind == .remote }, id: \.name) { pill in
      let focused = git.filters.focus.contains(pill.name)

      Button(focused ? "Unfocus \(pill.name)" : "Focus \(pill.name)", systemImage: "scope") {
        Task { await git.toggle(focus: pill.name, queries) }
      }
    }

    Button("Copy commit ID", systemImage: "doc.on.doc") { Clipboard.copy(row.id) }
  }
}

struct GitHistoryRow: View {
  let row: GitGraphRow
  let lanes: Int
  let overflow: Int?

  private static let gap: CGFloat = 10

  static func textInset(lanes: Int) -> CGFloat { GitGraphGutter.width(lanes: lanes) + gap }

  var body: some View {
    HStack(spacing: Self.gap) {
      GitGraphGutter(row: row, lanes: lanes, overflow: overflow)
        .opacity(row.dim ? 0.45 : 1)

      VStack(alignment: .leading, spacing: 4) {
        Text(row.subject).font(HistoryRowFont.subject).foregroundStyle(Palette.text).lineLimit(1)

        #if os(macOS)
          ViewThatFits(in: .horizontal) {
            chips(2)
            chips(1)
          }
        #else
          chips(2)
        #endif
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

  private func chips(_ shown: Int) -> some View {
    HStack(spacing: 6) {
      ForEach(pills.prefix(shown), id: \.self) { GitPillView(pill: $0) }
      if pills.count > shown {
        Text("+\(pills.count - shown)").font(.mono(10)).foregroundStyle(Palette.dim)
      }
      GitAuthorAvatar(author: row.author, size: 16)
      Text(byline).font(HistoryRowFont.byline).foregroundStyle(Palette.muted).lineLimit(1).layoutPriority(1)
    }
  }

  private var pills: [GitPill] {
    let order: [GitPill.Kind] = [.head, .branch, .tag, .remote]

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
    case .head: Palette.accent
    case .tag: Palette.yellow
    case .remote: Palette.dim
    case .branch, .unknown: Palette.muted
    }
  }
}

struct GitGraphGutter: View {
  let row: GitGraphRow
  let lanes: Int
  let overflow: Int?
  private static let lane: CGFloat = 14

  static func width(lanes: Int) -> CGFloat { CGFloat(max(lanes, 1)) * lane }

  var body: some View {
    Canvas { context, size in
      let middle = size.height / 2
      let x = { (column: Int) in CGFloat(column) * Self.lane + Self.lane / 2 }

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
        #if os(macOS)
          context.fill(Path(ellipseIn: node), with: .color(WindowLayer.sidebar))
        #else
          context.fill(Path(ellipseIn: node), with: .color(Palette.panel))
        #endif
        context.stroke(Path(ellipseIn: node), with: .color(color), lineWidth: 2)
      } else {
        context.fill(Path(ellipseIn: node), with: .color(color))
      }

      if row.pills.contains(where: { $0.kind == .head }) {
        context.stroke(Path(ellipseIn: node.insetBy(dx: -3, dy: -3)), with: .color(color), lineWidth: 1.5)
      }

      if row.hidden > 0, let overflow {
        context.draw(
          Text("+\(row.hidden)").font(.mono(8, weight: .bold)).foregroundStyle(Palette.dim),
          at: CGPoint(x: x(overflow), y: size.height - 6))
      }
    }
    .frame(width: Self.width(lanes: lanes))
    .frame(maxHeight: .infinity)
    .accessibilityHidden(true)
  }
}

@MainActor
enum DrawerSlideGate {
  private static var activeCount = 0
  private static var onSettled: [UUID: () -> Void] = [:]

  static var isSliding: Bool { activeCount > 0 }

  static func begin() { activeCount += 1 }

  static func end() {
    activeCount = max(activeCount - 1, 0)

    guard activeCount == 0 else { return }

    let pending = Array(onSettled.values)

    onSettled.removeAll()

    for notify in pending { notify() }
  }

  static func whenSettled(_ id: UUID, perform: @escaping () -> Void) {
    onSettled[id] = perform
  }

  static func remove(_ id: UUID) {
    onSettled[id] = nil
  }
}

// oxlint-disable-next-line visor/comments -- macOS text styles run about 4 pt smaller than iOS ones
/// The web's history row: 14 px subjects and 12 px bylines; the phone keeps its text styles.
private enum HistoryRowFont {
  #if os(macOS)
    static let subject = Font.system(size: 14)
    static let byline = Font.system(size: 12)
  #else
    static let subject = Font.subheadline
    static let byline = Font.caption
  #endif
}
