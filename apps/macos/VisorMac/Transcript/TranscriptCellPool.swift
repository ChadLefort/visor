import AppKit
import SwiftUI

protocol TranscriptCellManaging: AnyObject {
  func hasActive(_ id: String) -> Bool
  func view(for id: String) -> NSView?
  func bind(
    id: String, kind: String, ownerWidth: CGFloat?, onResize: @escaping (String, CGFloat) -> Void,
    in parent: NSViewController, document: NSView
  )
  func outdate(_ id: String)
  func measure(id: String, width: CGFloat) -> CGFloat?
  func frameAll(keepingSize: Set<String>, _ place: (String) -> CGRect?)
  func recycle(_ id: String)
  func recycleOutside(keeping: (String) -> Bool, focused: NSView?)
  func forgetContent()
  var built: [String] { get }
  func release(_ id: String)
  func releaseParked() -> Bool
  func removeAll()
}

struct TranscriptCellRoot<Cell: View>: View {
  let id: String
  var ownerWidth: CGFloat?
  let content: Cell?
  let seen: WindowVisibility
  let onResize: (String, CGFloat) -> Void

  var body: some View {
    content
      .id(id)
      .environment(\.ownerMessageWidth, ownerWidth)
      .environment(\.windowVisibility, seen)
      .frame(maxWidth: .infinity, alignment: .leading)
      .fixedSize(horizontal: false, vertical: true)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.height
      } action: { height in
        onResize(id, height)
      }
      .frame(minHeight: 0, alignment: .top)
  }
}

final class TranscriptCellPool<Cell: View>: TranscriptCellManaging {
  private final class CellHost {
    let kind: String
    let host: NSHostingController<TranscriptCellRoot<Cell>>
    var isParked = false
    var isOutdated = false

    init(kind: String, rootView: TranscriptCellRoot<Cell>) {
      self.kind = kind
      host = NSHostingController(rootView: rootView)
      host.sizingOptions = []
      host.safeAreaRegions = []
      host.view.clipsToBounds = true
      host.view.translatesAutoresizingMaskIntoConstraints = true
    }
  }

  private let maxPerKind = 12
  private let maxParkedTotal = 40
  private let nonPoolable: Set<String> = ["earlier", "typing", "thinking-live", "activity", "proposal", "sites"]

  var render: (String) -> Cell?
  private let seen: WindowVisibility
  private var active: [String: CellHost] = [:]
  private var parked: [String: [CellHost]] = [:]
  private var parkedCount = 0

  init(seen: WindowVisibility, render: @escaping (String) -> Cell?) {
    self.seen = seen
    self.render = render
  }

  func hasActive(_ id: String) -> Bool { active[id] != nil }

  func view(for id: String) -> NSView? { active[id]?.host.view }

  func bind(
    id: String, kind: String, ownerWidth: CGFloat?, onResize: @escaping (String, CGFloat) -> Void,
    in parent: NSViewController, document: NSView
  ) {
    let existing = active[id]

    if let existing, !existing.isOutdated {
      if existing.host.rootView.ownerWidth != ownerWidth { existing.host.rootView.ownerWidth = ownerWidth }

      return
    }

    let root = TranscriptCellRoot(
      id: id, ownerWidth: ownerWidth, content: render(id), seen: seen,
      onResize: { [weak self] rowID, height in
        guard let self, let cell = self.active[rowID], !cell.isParked else { return }

        onResize(rowID, height)
      })

    if let existing {
      existing.isOutdated = false
      existing.host.rootView = root

      return
    }

    if !nonPoolable.contains(kind), var bucket = parked[kind], let reused = bucket.popLast() {
      parked[kind] = bucket
      parkedCount -= 1
      reused.isParked = false
      reused.isOutdated = false
      reused.host.rootView = root
      reused.host.view.isHidden = false
      active[id] = reused

      return
    }

    let created = CellHost(kind: kind, rootView: root)

    parent.addChild(created.host)
    document.addSubview(created.host.view)
    active[id] = created
  }

  func outdate(_ id: String) { active[id]?.isOutdated = true }

  func measure(id: String, width: CGFloat) -> CGFloat? {
    guard let cell = active[id] else { return nil }

    return cell.host.sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
  }

  func frameAll(keepingSize: Set<String>, _ place: (String) -> CGRect?) {
    for (id, cell) in active {
      guard var rect = place(id) else { continue }

      if keepingSize.contains(id) { rect.size = cell.host.view.frame.size }

      if cell.host.view.frame != rect { cell.host.view.frame = rect }
    }
  }

  func recycle(_ id: String) {
    guard let cell = active.removeValue(forKey: id) else { return }

    if !nonPoolable.contains(cell.kind), (parked[cell.kind]?.count ?? 0) < maxPerKind,
      parkedCount < maxParkedTotal
    {
      cell.isParked = true
      cell.host.view.isHidden = true
      cell.host.rootView = TranscriptCellRoot(
        id: id, ownerWidth: nil, content: nil, seen: seen, onResize: { _, _ in })
      parked[cell.kind, default: []].append(cell)
      parkedCount += 1

      return
    }

    drop(cell)
  }

  func forgetContent() { render = { _ in nil } }

  var built: [String] { Array(active.keys) }

  func release(_ id: String) {
    if let cell = active.removeValue(forKey: id) { drop(cell) }
  }

  func releaseParked() -> Bool {
    guard let kind = parked.first(where: { !$0.value.isEmpty })?.key, let cell = parked[kind]?.popLast() else {
      return false
    }

    parkedCount -= 1
    drop(cell)

    return true
  }

  private func drop(_ cell: CellHost) {
    cell.host.view.removeFromSuperview()
    cell.host.removeFromParent()
  }

  func recycleOutside(keeping: (String) -> Bool, focused: NSView?) {
    var dropping: [String] = []

    for (id, cell) in active where !keeping(id) {
      if let focused, focused.isDescendant(of: cell.host.view) { continue }

      dropping.append(id)
    }

    for id in dropping { recycle(id) }
  }

  func removeAll() {
    for cell in Array(active.values) + parked.values.flatMap(\.self) { drop(cell) }

    active.removeAll()
    parked.removeAll()
    parkedCount = 0
  }
}
