import AppKit
import SwiftUI

protocol TranscriptCellManaging: AnyObject {
  var activeCount: Int { get }
  var parkedCount: Int { get }
  func hasActive(_ id: String) -> Bool
  func view(for id: String) -> NSView?
  func bind(
    id: String, kind: String, ownerWidth: CGFloat?, columnWidth: CGFloat,
    onResize: @escaping (String, CGFloat) -> Void, in parent: NSViewController, document: NSView
  ) -> NSView
  func measure(id: String, width: CGFloat) -> CGFloat?
  func frameAll(_ place: (String) -> CGRect?)
  func recycle(_ id: String)
  func recycleOutside(keeping: (String) -> Bool, focused: NSView?)
  func removeAll()
  #if DEBUG
    var overlaps: Int { get }
  #endif
}

struct TranscriptCellRoot<Cell: View>: View {
  let id: String
  let ownerWidth: CGFloat?
  let columnWidth: CGFloat
  let content: Cell?
  let onResize: (String, CGFloat) -> Void

  var body: some View {
    content
      .id(id)
      .environment(\.ownerMessageWidth, ownerWidth)
      .environment(\.transcriptColumnWidth, columnWidth)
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
    var representedID: String
    var isParked = false

    init(kind: String, id: String, rootView: TranscriptCellRoot<Cell>) {
      self.kind = kind
      self.representedID = id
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
  private var active: [String: CellHost] = [:]
  private var parked: [String: [CellHost]] = [:]
  private(set) var parkedCount = 0

  init(render: @escaping (String) -> Cell?) {
    self.render = render
  }

  var activeCount: Int { active.count }

  func hasActive(_ id: String) -> Bool { active[id] != nil }

  func view(for id: String) -> NSView? { active[id]?.host.view }

  func bind(
    id: String, kind: String, ownerWidth: CGFloat?, columnWidth: CGFloat,
    onResize: @escaping (String, CGFloat) -> Void, in parent: NSViewController, document: NSView
  ) -> NSView {
    let root = TranscriptCellRoot(
      id: id, ownerWidth: ownerWidth, columnWidth: columnWidth, content: render(id),
      onResize: { [weak self] rowID, height in
        guard let self, let cell = self.active[rowID], !cell.isParked else { return }

        onResize(rowID, height)
      })

    if let existing = active[id] {
      existing.host.rootView = root

      return existing.host.view
    }

    if !nonPoolable.contains(kind), var bucket = parked[kind], let reused = bucket.popLast() {
      parked[kind] = bucket
      parkedCount -= 1
      reused.representedID = id
      reused.isParked = false
      reused.host.rootView = root
      reused.host.view.isHidden = false
      active[id] = reused
      #if DEBUG
        TranscriptScrollProbe.shared.bump("rowReuse")
      #endif

      return reused.host.view
    }

    let created = CellHost(kind: kind, id: id, rootView: root)

    parent.addChild(created.host)
    document.addSubview(created.host.view)
    active[id] = created
    #if DEBUG
      TranscriptScrollProbe.shared.bump("rowCreate")
    #endif

    return created.host.view
  }

  func measure(id: String, width: CGFloat) -> CGFloat? {
    guard let cell = active[id] else { return nil }

    return cell.host.sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
  }

  func frameAll(_ place: (String) -> CGRect?) {
    for (id, cell) in active {
      guard let rect = place(id) else { continue }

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
        id: id, ownerWidth: nil, columnWidth: 0, content: nil, onResize: { _, _ in })
      parked[cell.kind, default: []].append(cell)
      parkedCount += 1

      return
    }

    cell.host.view.removeFromSuperview()
    cell.host.removeFromParent()
    #if DEBUG
      TranscriptScrollProbe.shared.bump("rowDrop")
    #endif
  }

  func recycleOutside(keeping: (String) -> Bool, focused: NSView?) {
    var dropping: [String] = []

    for (id, cell) in active where !keeping(id) {
      if let focused, focused.isDescendant(of: cell.host.view) { continue }

      dropping.append(id)
    }

    for id in dropping { recycle(id) }
  }

  #if DEBUG
    var overlaps: Int {
      let frames = active.values.map(\.host.view.frame).filter { $0.height > 0 }.sorted { $0.minY < $1.minY }

      return zip(frames, frames.dropFirst()).count { $0.maxY > $1.minY + 0.5 }
    }
  #endif

  func removeAll() {
    for cell in Array(active.values) + parked.values.flatMap(\.self) {
      cell.host.view.removeFromSuperview()
      cell.host.removeFromParent()
    }

    active.removeAll()
    parked.removeAll()
    parkedCount = 0
  }
}
