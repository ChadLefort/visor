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

struct DiffSidebarContent {
  let owner: UUID
  let files: [DiffSidebarFile]
  let folder: String?
  let current: String?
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
  @State private var publishedPane: PaneID?

  private struct Stamp: Equatable {
    let active: Bool
    let paneID: PaneID?
    let files: [DiffSidebarFile]
    let folder: String?
    let current: String?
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
      active: active, paneID: pane?.id, files: mappedFiles, folder: folder, current: current,
      viewed: viewedPaths, commentCounts: commentCounts)
  }

  func body(content: Content) -> some View {
    content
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
        owner: owner, files: next.files, folder: next.folder, current: next.current, viewed: next.viewed,
        setViewed: toggleViewed, commentCounts: next.commentCounts, onSelect: onSelect),
      for: next.paneID)
  }
}

struct ChangedFileTreePane: View {
  private static let step: CGFloat = 10

  let content: DiffSidebarContent
  var area: VimArea = .sidebar
  @Environment(VimFocus.self) private var vimFocus

  @State private var tree = FileTree(changed: [DiffSidebarFile]())
  @State private var byPath: [String: DiffSidebarFile] = [:]
  @State private var browsing = FileTree.Browsing()
  @State private var chosen: String?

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
      chosen = content.current
    }
    .onChange(of: files, initial: true) { _, _ in syncTree() }
    .onChange(of: content.current) { _, next in
      if let next, !vimFocus.holdsCursor(in: area) { chosen = next }
    }
    .onChange(of: vimFocus.focusedArea) { _, focused in
      if focused == area, chosen == nil { chosen = content.current ?? rows.first?.path }
    }
  }

  private var header: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        Text("Files").sectionLabel()

        Text("\(files.count)")
          .font(.mono(11.5))
          .foregroundStyle(Palette.dim)

        Spacer(minLength: Space.xs)

        if content.viewed != nil, !files.isEmpty {
          Text("\(viewedCount) of \(files.count) viewed")
            .font(.system(size: 11.5))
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
    ScrollViewReader { proxy in
      // oxlint-disable-next-line visor/comments -- a sidebar List's selection pops NavigationSplitView's detail stack
      // The tree keeps its cursor itself: a selection on a List in the sidebar column would send the page behind
      // it back to its place's root each time the cursor moved.
      List {
        ForEach(rows) { row in
          if row.kind == .directory {
            folderRow(row)
              .treeListRow()
              .tag(row.path)
          } else if let file = byPath[row.path] {
            fileRow(row, file: file)
              .treeListRow()
              .tag(row.path)
          }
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
      .onChange(of: content.current) { _, next in
        guard let next else { return }

        withAnimation(.snappy) { proxy.scrollTo(next, anchor: .center) }
      }
      .onKeyPress(.return) {
        guard let chosen else { return .ignored }

        activate(chosen)

        return .handled
      }
      .onKeyPress { press in
        handleTreeKey(press, rows: rows, proxy: proxy)
      }
    }
  }

  private func handleTreeKey(_ press: KeyPress, rows: [FileTree.Row], proxy: ScrollViewProxy) -> KeyPress.Result {
    guard press.modifiers.isEmpty, !rows.isEmpty else { return .ignored }

    let currentPath = chosen ?? content.current
    let index = rows.firstIndex { $0.path == currentPath }

    switch press.key {
    case KeyEquivalent("j"), .downArrow:
      let next = index.map { min($0 + 1, rows.count - 1) } ?? 0
      chosen = rows[next].path
      proxy.scrollTo(rows[next].path, anchor: .center)
      return .handled

    case KeyEquivalent("k"), .upArrow:
      let prev = index.map { max($0 - 1, 0) } ?? (rows.count - 1)
      chosen = rows[prev].path
      proxy.scrollTo(rows[prev].path, anchor: .center)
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

  private func folderRow(_ row: FileTree.Row) -> some View {
    let selected = chosen == row.path
    let focused = selected && vimFocus.showsRing(in: area)

    return Button {
      chosen = row.path
      DeskMotion.panel { browsing.toggle(row.path) }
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
          .font(.system(size: 13))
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
      .padding(.leading, CGFloat(row.depth) * Self.step + Space.xs)
      .padding(.trailing, Space.xs)
      .frame(minHeight: 28)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .rowHighlight(chosen: selected, focused: focused, radius: 8)
    .accessibilityValue(row.isOpen ? "Expanded" : "Collapsed")
  }

  private func fileRow(_ row: FileTree.Row, file: DiffSidebarFile) -> some View {
    let active = file.path == content.current
    let keyed = chosen == row.path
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
        .buttonStyle(.plain)
        .help(seen ? "Mark as not viewed" : "Mark as viewed")
        .accessibilityLabel(seen ? "Viewed" : "Not viewed")
      }

      Button {
        chosen = file.path
        content.onSelect(file.path)
      } label: {
        ViewThatFits(in: .horizontal) {
          fileRowLabel(row, file: file, active: active, seen: seen, counted: true)
          fileRowLabel(row, file: file, active: active, seen: seen, counted: false)
        }
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("diff-tree-file:\(file.path)")
      .paneLiftable(file.path, name: row.name, pages: editorPages(file))
    }
    .padding(.leading, CGFloat(row.depth) * Self.step + Space.xs + (content.setViewed == nil ? 16 : 0))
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

  private func editorPages(_ file: DiffSidebarFile) -> (() -> [Route]?)? {
    guard let folder = content.folder, file.change != "deleted" else { return nil }

    let directory = CodeDirectory(path: folder, name: (folder as NSString).lastPathComponent)

    return { Place.code.path + [.editor(directory, file.path)] }
  }

  private func fileRowLabel(
    _ row: FileTree.Row, file: DiffSidebarFile, active: Bool, seen: Bool, counted: Bool
  )
    -> some View
  {
    let comments = content.commentCounts[file.path] ?? 0

    return HStack(spacing: Space.xs) {
      FileTypeIcon(path: file.path, size: 14)

      TreeFileName(name: row.name)
        .font(.mono(12.5))
        .foregroundStyle(seen && !active ? Palette.muted : Palette.text)
        .frame(maxWidth: .infinity, alignment: .leading)

      if comments > 0 {
        HStack(spacing: 2) {
          Image(systemName: "text.bubble")
            .font(.system(size: 10))
          Text("\(comments)")
            .font(.mono(11))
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
        .font(.mono(11))
      }

      Text(FileIcon.letter(file.change))
        .font(.mono(11.5, weight: .bold))
        .foregroundStyle(FileIcon.tint(file.change))
    }
    .frame(minHeight: 28)
    .contentShape(.rect)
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
