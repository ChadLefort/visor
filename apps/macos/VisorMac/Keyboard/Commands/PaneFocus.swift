import AppKit
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI split view and inspector focus behaviour
/// SwiftUI keeps each column in an item of the split view behind `NavigationSplitView` and `inspector`, and gives
/// the first control in one the keys when its view takes them.
enum PaneFocus {
  enum Pane {
    case rail, sidebar, content, inspector
  }

  static func inRail(in window: NSWindow) -> Bool {
    guard let responder = responderView(window.firstResponder),
      let rail = VimFocus.shared.anchorFrame(for: .rail, in: window)
    else { return false }

    return contains(responder, in: rail)
  }

  static func inSidebar(in window: NSWindow) -> Bool {
    guard let responder = responderView(window.firstResponder) else { return false }

    if let sidebar = VimFocus.shared.anchorFrame(for: .sidebar, in: window) {
      return contains(responder, in: sidebar)
    }

    if let rail = VimFocus.shared.anchorFrame(for: .rail, in: window), contains(responder, in: rail) { return false }

    guard let sidebar = columns(in: window).first(where: { kind($0) == .sidebar }) else { return false }

    return responder.isDescendant(of: sidebar.viewController.view)
  }

  static func inInspector(in window: NSWindow) -> Bool {
    guard let responder = responderView(window.firstResponder) else { return false }

    if let inspector = VimFocus.shared.anchorFrame(for: .inspector, in: window) {
      return contains(responder, in: inspector)
    }

    guard let inspector = columns(in: window).first(where: { kind($0) == .inspector }) else { return false }

    return responder.isDescendant(of: inspector.viewController.view)
  }

  static func focusPaneBody(_ pane: PaneID, in given: NSWindow? = nil) {
    guard let window = Self.window(given), let root = window.contentView,
      let frame = VimFocus.shared.anchorFrame(for: .pane(pane), in: window)
    else { return }

    if let responder = window.firstResponder as? NSView, responder is NSTableView, contains(responder, in: frame) {
      return
    }

    if let table = tableView(in: root, inside: frame) {
      window.makeFirstResponder(table)
    } else if window.firstResponder is PanePageView, let reader = readingView(in: root, inside: frame) {
      window.makeFirstResponder(reader)
    }
  }

  static func focusVisibleTable(in given: NSWindow? = nil) -> Bool {
    guard let window = Self.window(given), let root = window.contentView else { return false }

    if window.firstResponder is NSTableView { return false }

    let area: VimArea =
      VimFocus.shared.focusedArea
      ?? (PaneStore.shared.chrome ? .pane(PaneStore.shared.shown.focused) : .content)

    guard let frame = VimFocus.shared.anchorFrame(for: area, in: window),
      let table = tableView(in: root, inside: frame)
    else { return false }

    return window.makeFirstResponder(table)
  }

  static func focus(_ pane: Pane, in given: NSWindow? = nil) {
    guard let window = Self.window(given) else { return }

    switch pane {
    case .rail: focusRail(in: window)
    case .sidebar: focusSidebar(in: window)
    case .content: focusContent(in: window)
    case .inspector: focusInspector(in: window)
    }
  }

  static func step(_ by: Int, in given: NSWindow? = nil) {
    guard let window = Self.window(given) else { return }

    var order: [Pane] = []

    if Keyboard.shared.columns != .detailOnly {
      order.append(.rail)

      if Keyboard.shared.sidebarShown { order.append(.sidebar) }
    }

    order.append(.content)

    if VimFocus.shared.anchorFrame(for: .inspector, in: window) != nil
      || columns(in: window).contains(where: { kind($0) == .inspector })
    {
      order.append(.inspector)
    }

    let current: Pane =
      inRail(in: window) ? .rail : inSidebar(in: window) ? .sidebar : inInspector(in: window) ? .inspector : .content
    let at = order.firstIndex(of: current) ?? order.firstIndex(of: .content) ?? 0
    let next = at + by

    if order.indices.contains(next) { focus(order[next], in: window) }
  }

  private static func focusRail(in window: NSWindow) {
    if let root = window.contentView, let frame = VimFocus.shared.anchorFrame(for: .rail, in: window),
      let target = keyView(in: root, inside: frame)
    {
      window.makeFirstResponder(target)
      VimFocus.shared.land(on: .rail, in: window)
      return
    }

    if let item = columns(in: window).first(where: { kind($0) == .sidebar }) {
      window.makeFirstResponder(firstKeyView(in: item.viewController.view) ?? item.viewController.view)
      VimFocus.shared.land(on: .rail, in: window)
    }
  }

  private static func focusSidebar(in window: NSWindow) {
    if let root = window.contentView, let frame = VimFocus.shared.anchorFrame(for: .sidebar, in: window) {
      if let table = tableView(in: root, inside: frame) {
        VimFocus.shared.land(on: .sidebar, in: window)
        window.makeFirstResponder(table)
        selectFirstRow(in: table)
        return
      }

      if let target = keyView(in: root, inside: frame) {
        prepareIfText(target)
        VimFocus.shared.land(on: .sidebar, in: window)
        window.makeFirstResponder(target)
        return
      }
    }

    guard let item = columns(in: window).first(where: { kind($0) == .sidebar }) else { return }

    give(item, area: .sidebar, in: window)
  }

  private static func focusContent(in window: NSWindow) {
    let store = PaneStore.shared

    if store.chrome {
      store.jump(store.shown.focused)
      return
    }

    if BrowserFocus.arrive(in: window) { return }

    if let root = window.contentView, let frame = VimFocus.shared.anchorFrame(for: .content, in: window) {
      if let editor = codeEditor(in: root, inside: frame) {
        VimFocus.shared.land(on: .content, in: window)
        window.makeFirstResponder(editor)
        return
      }

      if let table = tableView(in: root, inside: frame) {
        VimFocus.shared.land(on: .content, in: window)
        window.makeFirstResponder(table)
        selectFirstRow(in: table)
        return
      }

      if let target = keyView(in: root, inside: frame) {
        prepareIfText(target)
        VimFocus.shared.land(on: .content, in: window)
        window.makeFirstResponder(target)
        return
      }
    }

    guard let item = columns(in: window).first(where: { kind($0) == .content }) else { return }

    give(item, area: .content, in: window)
  }

  private static func focusInspector(in window: NSWindow) {
    if let root = window.contentView, let frame = VimFocus.shared.anchorFrame(for: .inspector, in: window),
      let target = keyView(in: root, inside: frame)
    {
      prepareIfText(target)
      window.makeFirstResponder(target)
      VimFocus.shared.land(on: .inspector, in: window)
      return
    }

    guard let item = columns(in: window).first(where: { kind($0) == .inspector }) else { return }

    give(item, area: .inspector, in: window)
  }

  // oxlint-disable-next-line visor/comments -- the workspace keeps places it left built, faded and deaf to clicks
  /// The Code editor's web view, which takes the keys when the content shows Code, before any of its controls. The
  /// workspace keeps a place it left built behind the shown one, so the editor counts only where a click reaches it.
  private static func codeEditor(in view: NSView, inside rect: CGRect) -> CodeEditorWebView? {
    if let editor = view as? CodeEditorWebView, contains(editor, in: rect) {
      let frame = editor.convert(editor.bounds, to: nil)
      let hit = editor.window?.contentView?.superview?.hitTest(CGPoint(x: frame.midX, y: frame.midY))

      return hit.map { $0 === editor || $0.isDescendant(of: editor) } == true ? editor : nil
    }

    return view.subviews.lazy.compactMap { codeEditor(in: $0, inside: rect) }.first
  }

  private static func window(_ given: NSWindow?) -> NSWindow? {
    given ?? PaneStore.shared.canvas?.window ?? PaneWindows.main ?? NSApp.keyWindow
  }

  private static func responderView(_ responder: NSResponder?) -> NSView? {
    if let editor = responder as? NSTextView, editor.isFieldEditor, let field = editor.delegate as? NSView {
      return field
    }

    return responder as? NSView
  }

  private static func readingView(in view: NSView, inside rect: CGRect) -> NSView? {
    if view is any VimReadingTarget, !view.isHiddenOrHasHiddenAncestor,
      contains(view.enclosingScrollView ?? view, in: rect)
    {
      return view
    }

    return view.subviews.lazy.compactMap { readingView(in: $0, inside: rect) }.first
  }

  private static func contains(_ view: NSView, in rect: CGRect) -> Bool {
    let target = (view as? NSTableView)?.enclosingScrollView ?? view
    let frame = target.convert(target.bounds, to: nil)

    guard !frame.isEmpty else { return false }

    return rect.insetBy(dx: -4, dy: -4).contains(CGPoint(x: frame.midX, y: frame.midY))
  }

  private static func prepareIfText(_ view: NSView) {
    if view is NSTextView || (view as? NSTextField)?.isEditable == true { TextVim.shared.prepareLandingNormal() }
  }

  private static func kind(_ item: NSSplitViewItem) -> Pane {
    switch item.behavior {
    case .sidebar: .sidebar
    case .inspector: .inspector
    default: .content
    }
  }

  private static func columns(in window: NSWindow) -> [NSSplitViewItem] {
    guard let root = window.contentView else { return [] }

    return controllers(in: root)
      .flatMap(\.splitViewItems)
      .filter { !$0.isCollapsed && !$0.viewController.view.isHidden && controllers(in: $0.viewController.view).isEmpty }
      .sorted { origin($0) < origin($1) }
  }

  private static func controllers(in view: NSView) -> [NSSplitViewController] {
    view.subviews.flatMap { child -> [NSSplitViewController] in
      if let split = child as? NSSplitView, let controller = split.delegate as? NSSplitViewController {
        return [controller] + controllers(in: split)
      }

      return controllers(in: child)
    }
  }

  private static func origin(_ item: NSSplitViewItem) -> CGFloat {
    item.viewController.view.convert(CGPoint.zero, to: nil).x
  }

  private static func give(_ item: NSSplitViewItem, area: VimArea, in window: NSWindow) {
    let view = item.viewController.view

    if kind(item) == .sidebar, let table = tableView(in: view) {
      VimFocus.shared.land(on: area, in: window)
      window.makeFirstResponder(table)
      selectFirstRow(in: table)
      return
    }

    let target = firstKeyView(in: view) ?? view

    prepareIfText(target)
    VimFocus.shared.land(on: area, in: window)
    window.makeFirstResponder(target)
  }

  private static func tableView(in view: NSView, inside rect: CGRect? = nil) -> NSTableView? {
    if let table = view as? NSTableView, !table.isHiddenOrHasHiddenAncestor, table.acceptsFirstResponder {
      if let rect {
        if contains(table, in: rect) { return table }
      } else {
        return table
      }
    }

    for child in view.subviews where !child.isHidden {
      if let found = tableView(in: child, inside: rect) { return found }
    }

    return nil
  }

  private static func keyView(in view: NSView, inside rect: CGRect) -> NSView? {
    if view.canBecomeKeyView, view.acceptsFirstResponder, !view.isHiddenOrHasHiddenAncestor, contains(view, in: rect) {
      return view
    }

    for child in view.subviews where !child.isHidden {
      if let found = keyView(in: child, inside: rect) { return found }
    }

    return nil
  }

  private static func selectFirstRow(in table: NSTableView) {
    guard table.selectedRow < 0, table.numberOfRows > 0 else { return }

    let outline = table as? NSOutlineView

    for row in 0..<table.numberOfRows {
      if let outline, let item = outline.item(atRow: row) {
        if outline.delegate?.outlineView?(outline, isGroupItem: item) == true { continue }

        if outline.delegate?.outlineView?(outline, shouldSelectItem: item) == false { continue }
      } else if table.delegate?.tableView?(table, shouldSelectRow: row) == false {
        continue
      }

      table.selectRowIndexes(IndexSet(integer: row), byExtendingSelection: false)
      table.scrollRowToVisible(row)
      return
    }
  }

  private static func firstKeyView(in view: NSView) -> NSView? {
    if view.canBecomeKeyView, view.acceptsFirstResponder { return view }

    for child in view.subviews where !child.isHidden {
      if let found = firstKeyView(in: child) { return found }
    }

    return nil
  }
}
