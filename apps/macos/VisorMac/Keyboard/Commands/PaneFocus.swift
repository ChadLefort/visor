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
    responderView(window.firstResponder).flatMap { holds($0, in: .rail, of: window) } ?? false
  }

  static func inSidebar(in window: NSWindow) -> Bool {
    guard let responder = responderView(window.firstResponder) else { return false }

    if let held = holds(responder, in: .sidebar, of: window) { return held }

    if holds(responder, in: .rail, of: window) == true { return false }

    guard let sidebar = columns(in: window).first(where: { kind($0) == .sidebar }) else { return false }

    return responder.isDescendant(of: sidebar.viewController.view)
  }

  static func inInspector(_ responder: NSResponder?, in window: NSWindow) -> Bool {
    guard let responder = responderView(responder) else { return false }

    if let held = holds(responder, in: .inspector, of: window) { return held }

    guard let inspector = columns(in: window).first(where: { kind($0) == .inspector }) else { return false }

    return responder.isDescendant(of: inspector.viewController.view)
  }

  static func focusPaneBody(_ pane: PaneID, in given: NSWindow? = nil) {
    guard let window = Self.window(given), let room = room(of: .pane(pane), in: window) else { return }

    guard window.firstResponder is PanePageView else { return }

    if let reader = readingView(in: room.view, inside: room.frame) {
      window.makeFirstResponder(reader)
    } else if let steps = arrowSteps(in: room.view, inside: room.frame) {
      steps.takeKeys()
    } else if let body = tableView(in: room.view, inside: room.frame)
      ?? scrollingPage(in: room.view, inside: room.frame)
    {
      window.makeFirstResponder(body)
    }
  }

  // oxlint-disable-next-line visor/comments -- AppKit gives the keys to the window or a hosting view when no view inside asks for them
  /// Hands keys nothing on the page holds, or a chat a diff covers, to the text it shows. A diff a web page draws is
  /// only scrolled, since WebKit would give that page every key before the app.
  static func readUnclaimed(_ motion: VimMotion, count: Int, in window: NSWindow?) -> Bool {
    guard let window, unclaimed(window.firstResponder, in: window),
      let area = VimFocus.shared.area(of: window.firstResponder, in: window),
      let room = room(of: area, in: window) ?? page(as: area, in: window),
      let reader = readingView(in: room.view, inside: room.frame) ?? scrollingPage(in: room.view, inside: room.frame)
    else { return false }

    if let page = reader as? DiffWebView { return page.read(motion, count: count) }

    window.makeFirstResponder(reader)

    return false
  }

  private static func unclaimed(_ holder: NSResponder?, in window: NSWindow) -> Bool {
    if let reader = holder as? NSView, reader is any VimReadingTarget {
      return !isShown(reader.scrollAround ?? reader)
    }

    if let page = holder?.pageScroll { return !isShown(page) }

    return holder === window || holder is PanePageView
  }

  private static func page(as area: VimArea, in window: NSWindow) -> (view: NSView, frame: CGRect)? {
    guard area == .content,
      let view = columns(in: window).first(where: { kind($0) == .content })?.viewController.view
    else { return nil }

    return (view, view.convert(view.bounds, to: nil))
  }

  static func focusVisibleTable(in given: NSWindow? = nil) -> Bool {
    guard let window = Self.window(given) else { return false }

    if window.firstResponder is any KeyedRows { return false }

    let area: VimArea =
      VimFocus.shared.focusedArea
      ?? (PaneStore.shared.chrome ? .pane(PaneStore.shared.shown.focused) : .content)

    guard let room = room(of: area, in: window), let table = tableView(in: room.view, inside: room.frame) else {
      return false
    }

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
      inRail(in: window)
      ? .rail
      : inSidebar(in: window) ? .sidebar : inInspector(window.firstResponder, in: window) ? .inspector : .content
    let at = order.firstIndex(of: current) ?? order.firstIndex(of: .content) ?? 0
    let next = at + by

    if order.indices.contains(next) { focus(order[next], in: window) }
  }

  private static func focusRail(in window: NSWindow) {
    if let room = room(of: .rail, in: window), let target = keyView(in: room.view, inside: room.frame) {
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
    if let room = room(of: .sidebar, in: window) {
      if let table = tableView(in: room.view, inside: room.frame) {
        VimFocus.shared.land(on: .sidebar, in: window)
        window.makeFirstResponder(table)
        selectFirstRow(in: table)
        return
      }

      if let target = keyView(in: room.view, inside: room.frame) {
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

    if let room = room(of: .content, in: window) ?? page(as: .content, in: window) {
      if let editor = codeEditor(in: room.view, inside: room.frame) {
        VimFocus.shared.land(on: .content, in: window)
        window.makeFirstResponder(editor)
        return
      }

      if let reader = readingView(in: room.view, inside: room.frame) {
        VimFocus.shared.land(on: .content, in: window)
        window.makeFirstResponder(reader)
        return
      }

      if let steps = arrowSteps(in: room.view, inside: room.frame) {
        VimFocus.shared.land(on: .content, in: window)
        steps.takeKeys()
        return
      }

      if let table = tableView(in: room.view, inside: room.frame) {
        VimFocus.shared.land(on: .content, in: window)
        window.makeFirstResponder(table)
        selectFirstRow(in: table)
        return
      }

      if let target = scrollingPage(in: room.view, inside: room.frame) ?? keyView(in: room.view, inside: room.frame) {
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
    if let room = room(of: .inspector, in: window), let target = keyView(in: room.view, inside: room.frame) {
      prepareIfText(target)
      window.makeFirstResponder(target)
      VimFocus.shared.land(on: .inspector, in: window)
      return
    }

    guard let item = columns(in: window).first(where: { kind($0) == .inspector }) else { return }

    give(item, area: .inspector, in: window)
  }

  static func inspectorMove(_ side: PaneSide, in window: NSWindow) -> (() -> Void)? {
    guard side == .up || side == .down, let room = room(of: .inspector, in: window),
      let holder = responderView(window.firstResponder)
    else { return nil }

    let stops = stops(in: room.view, inside: room.frame)
    let next =
      if let at = stops.firstIndex(where: holder.isDescendant(of:)) {
        side == .down ? at + 1 : at - 1
      } else {
        side == .down ? 0 : stops.count - 1
      }

    guard stops.indices.contains(next) else { return nil }

    return {
      TextVim.shared.landNormal(in: window) { window.makeFirstResponder(stops[next]) }
      VimFocus.shared.land(on: .inspector, in: window)

      if let table = stops[next] as? any KeyedRows { selectFirstRow(in: table) }
    }
  }

  private static func stops(in view: NSView, inside rect: CGRect) -> [NSView] {
    func found(in view: NSView) -> [NSView] {
      let surface = (view as? NSScrollView).flatMap { $0.hasVerticalScroller ? $0 : nil }
      let field = (view as? NSTextField)?.isEditable == true || (view as? NSTextView)?.isEditable == true

      guard surface != nil || field else { return children(of: view).flatMap(found) }

      return contains(view, in: rect) ? [surface?.documentView ?? view] : []
    }

    return found(in: view).sorted { top(of: $0) > top(of: $1) }
  }

  private static func top(of view: NSView) -> CGFloat {
    let shown = view.enclosingScrollView ?? view

    return shown.convert(shown.bounds, to: nil).maxY
  }

  // oxlint-disable-next-line visor/comments -- the workspace keeps places it left built, faded and deaf to clicks
  /// Whether a click reaches the view. The workspace keeps a place it left built behind the shown one, so a list or
  /// an editor counts only then.
  static func isShown(_ view: NSView) -> Bool {
    let target = view is any KeyedRows ? view.scrollAround ?? view : view
    let frame = target.convert(target.bounds, to: nil)
    let hit = view.window?.contentView?.superview?.hitTest(CGPoint(x: frame.midX, y: frame.midY))

    return hit?.isDescendant(of: target) == true
  }

  private static func codeEditor(in view: NSView, inside rect: CGRect) -> CodeEditorWebView? {
    if let editor = view as? CodeEditorWebView { return contains(editor, in: rect) && isShown(editor) ? editor : nil }

    return children(of: view).lazy.compactMap { codeEditor(in: $0, inside: rect) }.first
  }

  private static func arrowSteps(in view: NSView, inside rect: CGRect) -> ArrowStepsView? {
    if let steps = view as? ArrowStepsView { return contains(steps, in: rect) ? steps : nil }

    return children(of: view).lazy.compactMap { arrowSteps(in: $0, inside: rect) }.first
  }

  private static func scrollingPage(in view: NSView, inside rect: CGRect) -> NSView? {
    if let page = view as? any PageScrolling {
      return contains(page, in: rect) && isShown(page) ? page.documentView : nil
    }

    for child in children(of: view) {
      if let found = scrollingPage(in: child, inside: rect) { return found }
    }

    return nil
  }

  private static func room(of area: VimArea, in window: NSWindow) -> (view: NSView, frame: CGRect)? {
    guard let anchor = VimFocus.shared.anchorView(for: area, in: window),
      let view = anchor.windowPart ?? window.contentView
    else { return nil }

    return (view, anchor.convert(anchor.bounds, to: nil))
  }

  private static func holds(_ view: NSView, in area: VimArea, of window: NSWindow) -> Bool? {
    guard let anchor = VimFocus.shared.anchorView(for: area, in: window) else { return nil }

    return view.windowPart === anchor.windowPart && contains(view, in: anchor.convert(anchor.bounds, to: nil))
  }

  private static func children(of view: NSView) -> [NSView] {
    view.subviews.filter { !$0.isHidden && !($0 is any WindowPart) }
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
    let readers = readingViews(in: view, inside: rect)

    return readers.first { isShown($0.scrollAround ?? $0) } ?? readers.first
  }

  private static func readingViews(in view: NSView, inside rect: CGRect) -> [NSView] {
    if view is any VimReadingTarget {
      let shown = !view.isHiddenOrHasHiddenAncestor && contains(view.scrollAround ?? view, in: rect)

      return shown ? [view] : []
    }

    return children(of: view).flatMap { readingViews(in: $0, inside: rect) }
  }

  private static func contains(_ view: NSView, in rect: CGRect) -> Bool {
    let target = drawn(view)
    let frame = target.convert(target.bounds, to: nil)

    guard !frame.isEmpty else { return false }

    return rect.insetBy(dx: -4, dy: -4).contains(CGPoint(x: frame.midX, y: frame.midY))
  }

  private static func drawn(_ view: NSView) -> NSView { (view as? NSTableView)?.enclosingScrollView ?? view }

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

  private static func tableView(in view: NSView, inside rect: CGRect? = nil) -> (any KeyedRows)? {
    if let table = view as? any KeyedRows, !table.isHiddenOrHasHiddenAncestor, table.acceptsFirstResponder {
      if let rect {
        if contains(table, in: rect), isShown(table) { return table }
      } else {
        return table
      }
    }

    for child in children(of: view) {
      if let found = tableView(in: child, inside: rect) { return found }
    }

    return nil
  }

  private static func keyView(in view: NSView, inside rect: CGRect) -> NSView? {
    if view.canBecomeKeyView, view.acceptsFirstResponder, !view.isHiddenOrHasHiddenAncestor, contains(view, in: rect) {
      return view
    }

    for child in children(of: view) {
      if let found = keyView(in: child, inside: rect) { return found }
    }

    return nil
  }

  private static func selectFirstRow(in table: any KeyedRows) {
    guard table.selectedRow < 0, table.numberOfRows > 0 else { return }

    let system = table as? NSTableView

    let outline = table as? NSOutlineView

    for row in 0..<table.numberOfRows {
      if let outline, let item = outline.item(atRow: row) {
        if outline.delegate?.outlineView?(outline, isGroupItem: item) == true { continue }

        if outline.delegate?.outlineView?(outline, shouldSelectItem: item) == false { continue }
      } else if let system, system.delegate?.tableView?(system, shouldSelectRow: row) == false {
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
