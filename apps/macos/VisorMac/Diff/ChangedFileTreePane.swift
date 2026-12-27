import Observation
import SwiftUI
import VisorKit

struct DiffSidebarFile: ChangedFile, Equatable {
  let path: String
  let from: String?
  let change: String
  let counts: (added: Int, removed: Int)?

  var id: String { path }

  init(_ file: some ChangedFile) {
    path = file.path
    from = file.from
    change = file.change
    counts = file.counts
  }

  static func == (lhs: Self, rhs: Self) -> Bool {
    lhs.path == rhs.path && lhs.from == rhs.from && lhs.change == rhs.change
      && lhs.counts?.added == rhs.counts?.added && lhs.counts?.removed == rhs.counts?.removed
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI walks every row of a List whose body runs again
/// The file being read, apart from the files so a scroll through the diff redraws the rows it marks and not the list.
@Observable
final class DiffSidebarMark {
  fileprivate(set) var current: String?
}

struct DiffSidebarContent {
  let owner: UUID
  let files: [DiffSidebarFile]
  let folder: String?
  let mark: DiffSidebarMark
  let viewed: Set<String>?
  let setViewed: ((String, Bool) -> Void)?
  let commentCounts: [String: Int]
  let onSelect: (String) -> Void
}

@MainActor
@Observable
final class DiffSidebarStore {
  static let shared = DiffSidebarStore()

  private var stacks: [PaneID?: [DiffSidebarContent]] = [:]

  private init() {}

  var current: DiffSidebarContent? {
    let key: PaneID? = PaneStore.shared.chrome ? PaneStore.shared.docked.id : nil

    return stacks[key]?.last
  }

  func publish(_ content: DiffSidebarContent, for pane: PaneID?) {
    var stack = stacks[pane] ?? []

    if let index = stack.firstIndex(where: { $0.owner == content.owner }) {
      stack[index] = content
    } else {
      stack.append(content)
    }

    stacks[pane] = stack
  }

  func retract(_ owner: UUID, for pane: PaneID?) {
    guard var stack = stacks[pane] else { return }

    stack.removeAll { $0.owner == owner }
    stacks[pane] = stack.isEmpty ? nil : stack
  }
}

extension ConversationModel {
  var folder: String? { instance == nil ? ticket?.workspace ?? ticket?.checkout : nil }
}

extension View {
  func diffSidebar<File: ChangedFile>(
    files: [File],
    folder: String? = nil,
    current: String?,
    isViewed: ((File) -> Bool)? = nil,
    setViewed: ((File, Bool) -> Void)? = nil,
    commentCounts: [String: Int] = [:],
    onSelect: @escaping (String) -> Void
  ) -> some View {
    modifier(
      DiffSidebarModifier(
        files: files, folder: folder, current: current, isViewed: isViewed, setViewed: setViewed,
        commentCounts: commentCounts, onSelect: onSelect))
  }
}

private struct DiffSidebarModifier<File: ChangedFile>: ViewModifier {
  let files: [File]
  let folder: String?
  let current: String?
  let isViewed: ((File) -> Bool)?
  let setViewed: ((File, Bool) -> Void)?
  let commentCounts: [String: Int]
  let onSelect: (String) -> Void

  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var pane
  @Environment(\.vimCovered) private var covered
  @Environment(\.placeBehind) private var behind
  @State private var owner = UUID()
  @State private var mark = DiffSidebarMark()
  @State private var publishedPane: PaneID?

  private struct Stamp: Equatable {
    let active: Bool
    let paneID: PaneID?
    let files: [DiffSidebarFile]
    let folder: String?
    let viewed: Set<String>?
    let commentCounts: [String: Int]
  }

  private var active: Bool {
    !covered && !behind && !files.isEmpty && paneStore.ownsSidebar(pane)
  }

  private var mappedFiles: [DiffSidebarFile] {
    files.map(DiffSidebarFile.init)
  }

  private var viewedPaths: Set<String>? {
    guard let isViewed else { return nil }

    return Set(files.filter(isViewed).map(\.path))
  }

  private var stamp: Stamp {
    Stamp(
      active: active, paneID: pane?.id, files: mappedFiles, folder: folder, viewed: viewedPaths,
      commentCounts: commentCounts)
  }

  func body(content: Content) -> some View {
    content
      .onChange(of: current, initial: true) { _, next in mark.current = next }
      .onChange(of: stamp, initial: true) { _, next in sync(next) }
      .onDisappear { DiffSidebarStore.shared.retract(owner, for: publishedPane) }
  }

  private func sync(_ next: Stamp) {
    if publishedPane != next.paneID {
      DiffSidebarStore.shared.retract(owner, for: publishedPane)
      publishedPane = next.paneID
    }

    guard next.active else {
      DiffSidebarStore.shared.retract(owner, for: next.paneID)
      return
    }

    let toggleViewed: ((String, Bool) -> Void)? = setViewed.map { apply in
      let lookup = Dictionary(files.map { ($0.path, $0) }, uniquingKeysWith: { first, _ in first })
      return { path, on in
        if let file = lookup[path] { apply(file, on) }
      }
    }

    DiffSidebarStore.shared.publish(
      DiffSidebarContent(
        owner: owner, files: next.files, folder: next.folder, mark: mark, viewed: next.viewed,
        setViewed: toggleViewed, commentCounts: next.commentCounts, onSelect: onSelect),
      for: next.paneID)
  }
}

@Observable
private final class TreeCursor {
  var chosen: String?
  fileprivate(set) var revealed: String?

  func choose(_ path: String) {
    chosen = path
    revealed = path
  }

  func follow(_ path: String, choosing: Bool) {
    if choosing { chosen = path }

    revealed = path
  }
}

struct ChangedFileTreePane: View {
  let content: DiffSidebarContent
  var area: VimArea = .sidebar
  @Environment(VimFocus.self) private var vimFocus

  @State private var tree = FileTree(changed: [DiffSidebarFile]())
  @State private var byPath: [String: DiffSidebarFile] = [:]
  @State private var browsing = FileTree.Browsing()
  @State private var cursor = TreeCursor()

  private var files: [DiffSidebarFile] { content.files }

  private var viewedCount: Int {
    guard let viewed = content.viewed else { return 0 }

    return files.count { viewed.contains($0.path) }
  }

  var body: some View {
    let rows = tree.rows(browsing)

    VStack(alignment: .leading, spacing: 0) {
      header
      list(rows)
    }
    .padding(.horizontal, SidebarSectionInsets.pane)
    .onChange(of: content.owner) { _, _ in
      browsing.query = ""
      cursor.chosen = content.mark.current
    }
    .onChange(of: files, initial: true) { _, _ in syncTree() }
    .onChange(of: vimFocus.focusedArea) { _, focused in
      if focused == area, cursor.chosen == nil { cursor.chosen = content.mark.current ?? rows.first?.path }
    }
  }

  private var header: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        Text("Files").sectionLabel()

        Text("\(files.count)")
          .font(.mono(.caption))
          .foregroundStyle(Palette.dim)

        Spacer(minLength: Space.xs)

        if content.viewed != nil, !files.isEmpty {
          Text("\(viewedCount) of \(files.count) viewed")
            .font(.desk(.caption))
            .foregroundStyle(Palette.muted)
            .monospacedDigit()
            .lineLimit(1)
        }
      }

      if content.viewed != nil, !files.isEmpty {
        ProgressView(value: Double(viewedCount), total: Double(max(files.count, 1)))
          .progressViewStyle(.linear)
          .tint(Palette.accent)
          .accessibilityLabel("Viewed")
      }

      DeskSearchField(prompt: "Filter files", text: $browsing.query, width: nil)
        .environment(\.toolbarItemSpaced, true)
        .frame(minWidth: 0, maxWidth: .infinity)
    }
    .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, SidebarSectionInsets.header)
    .padding(.bottom, Space.sm)
  }

  private func list(_ rows: [FileTree.Row]) -> some View {
    // oxlint-disable-next-line visor/comments -- a sidebar List's selection pops NavigationSplitView's detail stack
    // The tree keeps its cursor itself: a selection on a List in the sidebar column would send the page behind
    // it back to its place's root each time the cursor moved.
    List {
      // oxlint-disable-next-line visor/comments -- a List walks every row again when a row isn't always a single view
      // The stack makes each row one view whatever is inside, so a row that changes doesn't have them all counted.
      ForEach(rows) { row in
        HStack(spacing: 0) {
          if row.kind == .directory {
            TreeFolderRow(row: row, cursor: cursor, area: area) { browsing.toggle(row.path) }
          } else if let file = byPath[row.path] {
            TreeFileRow(row: row, file: file, content: content, cursor: cursor, area: area)
          }
        }
        .treeListRow()
        .tag(row.path)
      }
    }
    .listStyle(.sidebar)
    .padding(.horizontal, -Space.xs)
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
    .focusSection()
    .environment(\.defaultMinListRowHeight, 30)
    .environment(\.sidebarRowSize, .small)
    .overlay {
      if rows.isEmpty, browsing.searching {
        ContentUnavailableView.search(text: browsing.query)
      }
    }
    .background { TreeFollower(rows: rows, mark: content.mark, cursor: cursor, area: area) }
    .onKeyPress(.return) {
      guard let chosen = cursor.chosen else { return .ignored }

      activate(chosen)

      return .handled
    }
    .onKeyPress { press in
      handleTreeKey(press, rows: rows)
    }
  }

  private func handleTreeKey(_ press: KeyPress, rows: [FileTree.Row]) -> KeyPress.Result {
    guard press.modifiers.isEmpty, !rows.isEmpty else { return .ignored }

    let currentPath = cursor.chosen ?? content.mark.current
    let index = rows.firstIndex { $0.path == currentPath }

    switch press.key {
    case KeyEquivalent("j"), .downArrow:
      let next = index.map { min($0 + 1, rows.count - 1) } ?? 0
      cursor.choose(rows[next].path)
      return .handled

    case KeyEquivalent("k"), .upArrow:
      let prev = index.map { max($0 - 1, 0) } ?? (rows.count - 1)
      cursor.choose(rows[prev].path)
      return .handled

    case .leftArrow, KeyEquivalent("h"):
      guard let currentPath, byPath[currentPath] == nil, browsing.open.contains(currentPath) else { return .ignored }

      DeskMotion.panel { browsing.toggle(currentPath) }
      return .handled

    case .rightArrow, KeyEquivalent("l"):
      guard let currentPath, byPath[currentPath] == nil, !browsing.open.contains(currentPath) else { return .ignored }

      DeskMotion.panel { browsing.toggle(currentPath) }
      return .handled

    default:
      return .ignored
    }
  }

  private func activate(_ path: String) {
    if byPath[path] != nil {
      content.onSelect(path)
    } else {
      DeskMotion.panel { browsing.toggle(path) }
    }
  }

  private func syncTree() {
    let next = FileTree(changed: files)

    browsing.open.formUnion(next.allDirectories.subtracting(tree.allDirectories))
    tree = next
    byPath = Dictionary(files.map { ($0.path, $0) }, uniquingKeysWith: { first, _ in first })
  }
}

private enum TreeRowLook {
  static let step: CGFloat = 10
}

private struct TreeFollower: View {
  let rows: [FileTree.Row]
  let mark: DiffSidebarMark
  let cursor: TreeCursor
  let area: VimArea
  @Environment(VimFocus.self) private var vimFocus

  var body: some View {
    TreeReveal(path: cursor.revealed, row: rows.firstIndex { $0.path == cursor.revealed })
      .onChange(of: mark.current) { _, next in
        if let next { cursor.follow(next, choosing: !vimFocus.holdsCursor(in: area)) }
      }
  }
}

// oxlint-disable-next-line visor/comments -- ScrollViewProxy.scrollTo has a List walk every row it holds
/// Scrolls the list's own table to a row that's out of sight, which costs the same however many files there are.
private struct TreeReveal: NSViewRepresentable {
  let path: String?
  let row: Int?

  func makeNSView(context: Context) -> TreeRevealView { TreeRevealView() }

  func updateNSView(_ view: TreeRevealView, context: Context) { view.reveal(path, at: row) }
}

private final class TreeRevealView: NSView {
  private var path: String?
  private weak var scroll: NSScrollView?

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  func reveal(_ path: String?, at row: Int?) {
    guard path != self.path else { return }

    self.path = path

    if scroll?.window == nil { scroll = scrollViewBehind() }

    guard let row, let scroll, let table = scroll.documentView as? NSTableView, row < table.numberOfRows else { return }

    let rect = table.rect(ofRow: row)
    let shown = scroll.documentVisibleRect

    guard !shown.insetBy(dx: 0, dy: rect.height).contains(CGPoint(x: shown.midX, y: rect.midY)) else { return }

    let lowest = max(0, table.frame.height - shown.height)

    VimScroller.move(scroll, to: min(max(rect.midY - shown.height / 2, 0), lowest))
  }
}

private struct TreeFolderRow: View {
  let row: FileTree.Row
  let cursor: TreeCursor
  let area: VimArea
  let toggle: () -> Void
  @Environment(VimFocus.self) private var vimFocus

  var body: some View {
    let selected = cursor.chosen == row.path
    let focused = selected && vimFocus.showsRing(in: area)

    return Button {
      cursor.chosen = row.path
      DeskMotion.panel { toggle() }
    } label: {
      HStack(spacing: Space.xs) {
        Image(systemName: "chevron.right")
          .font(.system(size: 10, weight: .semibold))
          .foregroundStyle(Palette.dim)
          .rotationEffect(.degrees(row.isOpen ? 90 : 0))
          .frame(width: 12)

        Image(systemName: "folder")
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)

        Text(row.name)
          .font(.desk(.body))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .truncationMode(.middle)

        Spacer(minLength: Space.xxs)

        if row.holdsChanges {
          Circle()
            .fill(Palette.yellow.opacity(0.7))
            .frame(width: 6, height: 6)
            .accessibilityLabel("Changed")
        }
      }
      .padding(.leading, CGFloat(row.depth) * TreeRowLook.step + Space.xs)
      .padding(.trailing, Space.xs)
      .frame(minHeight: 28)
      .contentShape(.rect)
    }
    .buttonStyle(RowButtonStyle())
    .rowHighlight(chosen: selected, focused: focused, radius: 8)
    .accessibilityValue(row.isOpen ? "Expanded" : "Collapsed")
  }
}

private struct TreeFileRow: View {
  let row: FileTree.Row
  let file: DiffSidebarFile
  let content: DiffSidebarContent
  let cursor: TreeCursor
  let area: VimArea
  @Environment(VimFocus.self) private var vimFocus

  var body: some View {
    let active = file.path == content.mark.current
    let keyed = cursor.chosen == row.path
    let focused = keyed && vimFocus.showsRing(in: area)
    let seen = content.viewed?.contains(file.path) ?? false

    return HStack(spacing: Space.xxs) {
      if let setViewed = content.setViewed {
        Button {
          setViewed(file.path, !seen)
        } label: {
          Image(systemName: seen ? "checkmark.circle.fill" : "circle")
            .font(.system(size: 12.5))
            .foregroundStyle(seen ? Palette.accent : Palette.dim.opacity(0.7))
            .frame(width: 18, height: 28)
            .contentShape(.rect)
        }
        .buttonStyle(RowButtonStyle())
        .help(seen ? "Mark as not viewed" : "Mark as viewed")
        .accessibilityLabel(seen ? "Viewed" : "Not viewed")
      }

      Button {
        cursor.chosen = file.path
        content.onSelect(file.path)
      } label: {
        ViewThatFits(in: .horizontal) {
          label(active: active, seen: seen, counted: true)
          label(active: active, seen: seen, counted: false)
        }
      }
      .buttonStyle(RowButtonStyle())
      .accessibilityIdentifier("diff-tree-file:\(file.path)")
      .paneLiftable(file.path, name: row.name, pages: editorPages)
    }
    .padding(.leading, CGFloat(row.depth) * TreeRowLook.step + Space.xs + (content.setViewed == nil ? 16 : 0))
    .padding(.trailing, Space.xs)
    .background(active ? Palette.text.opacity(0.1) : .clear, in: .rect(cornerRadius: 8))
    .overlay(alignment: .leading) {
      if active {
        Capsule()
          .fill(Palette.accent)
          .frame(width: 2)
          .padding(.vertical, 5)
      }
    }
    .rowHighlight(chosen: keyed && !active, focused: focused, radius: 8)
    .help(file.path)
    .itemActions {
      Button("Show in diff", systemImage: "doc.text.magnifyingglass") { content.onSelect(file.path) }

      if let setViewed = content.setViewed {
        Button(seen ? "Mark as not viewed" : "Mark as viewed", systemImage: seen ? "eye.slash" : "eye") {
          setViewed(file.path, !seen)
        }
      }

      Divider()
      Button("Copy path", systemImage: "doc.on.doc") { Clipboard.copy(file.path) }
    }
  }

  private var editorPages: (() -> [Route]?)? {
    guard let folder = content.folder, file.change != "deleted" else { return nil }

    let directory = CodeDirectory(path: folder, name: (folder as NSString).lastPathComponent)

    return { Place.code.path + [.editor(directory, file.path)] }
  }

  private func label(active: Bool, seen: Bool, counted: Bool) -> some View {
    let comments = content.commentCounts[file.path] ?? 0

    return HStack(spacing: Space.xs) {
      FileTypeIcon(path: file.path, size: 14)

      TreeFileName(name: row.name)
        .font(.mono(.caption))
        .foregroundStyle(seen && !active ? Palette.muted : Palette.text)
        .frame(maxWidth: .infinity, alignment: .leading)

      if comments > 0 {
        HStack(spacing: 2) {
          Image(systemName: "text.bubble")
            .font(.system(size: 10))
          Text("\(comments)")
            .font(.mono(.tag))
        }
        .foregroundStyle(Palette.muted)
        .accessibilityLabel("\(comments) \(comments == 1 ? "comment" : "comments")")
      }

      if counted, let counts = file.counts {
        HStack(spacing: 4) {
          if counts.added > 0 {
            Text("+\(counts.added)").foregroundStyle(Palette.green)
          }
          if counts.removed > 0 {
            Text("−\(counts.removed)").foregroundStyle(Palette.red)
          }
        }
        .font(.mono(.tag))
      }

      Text(FileIcon.letter(file.change))
        .font(.mono(.caption, weight: .bold))
        .foregroundStyle(FileIcon.tint(file.change))
    }
    .frame(minHeight: 28)
    .contentShape(.rect)
  }
}

private struct TreeFileName: View {
  let name: String

  var body: some View {
    let dot = name.lastIndex(of: ".").flatMap { $0 == name.startIndex ? nil : $0 }

    HStack(spacing: 0) {
      Text(dot.map { String(name[..<$0]) } ?? name).truncationMode(.tail)
      if let dot { Text(String(name[dot...])).fixedSize() }
    }
    .lineLimit(1)
  }
}

extension View {
  fileprivate func treeListRow() -> some View {
    listRowInsets(EdgeInsets(top: 1, leading: 0, bottom: 1, trailing: 0))
      .listRowSeparator(.hidden)
      .listRowBackground(Color.clear)
  }
}
