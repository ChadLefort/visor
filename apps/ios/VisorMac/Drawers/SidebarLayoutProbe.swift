#if DEBUG
  import AppKit

  // oxlint-disable-next-line visor/comments -- NSSplitView keeps its own column frames and autosave apart from SwiftUI
  /// The window's sidebar as AppKit laid it out, which the bench compares with what Visor asked for after a toggle.
  struct SidebarLayoutSnapshot {
    let sidebarShown: Bool
    let navigationShown: Double
    let autosaveName: String?
    let column: (width: CGFloat, collapsed: Bool, hidden: Bool)?

    func sidebarMismatch(expectedShown: Bool) -> String? {
      guard sidebarShown == expectedShown else { return "sidebarShown was \(sidebarShown), expected \(expectedShown)" }

      guard let column else { return "main split view not found" }

      if let autosaveName, autosaveName.contains(NSSplitView.sidebarAutosave) {
        return "sidebar split autosaveName stayed set (\(autosaveName))"
      }

      if column.collapsed || column.hidden {
        return "sidebar column was collapsed=\(column.collapsed) hidden=\(column.hidden)"
      }

      let expectedWidth = expectedShown ? navigationShown : Double(SidebarPanel.railColumn)

      if abs(Double(column.width) - expectedWidth) > 2 {
        return "sidebar column width was \(Int(column.width.rounded())), expected \(Int(expectedWidth.rounded()))"
      }

      return nil
    }
  }

  @MainActor
  enum SidebarLayoutProbe {
    static func capture(in window: NSWindow) -> SidebarLayoutSnapshot {
      let split = window.contentView.flatMap(mainSplit)
      let sidebar = split?.arrangedSubviews.first

      return SidebarLayoutSnapshot(
        sidebarShown: Keyboard.shared.sidebarShown,
        navigationShown: DrawerWidths.shared.navigationShown,
        autosaveName: split?.autosaveName,
        column: sidebar.map { ($0.frame.width, split?.isSubviewCollapsed($0) ?? false, $0.isHidden) }
      )
    }

    private static func mainSplit(under view: NSView) -> NSSplitView? {
      if let split = view as? NSSplitView, split.frame.height >= 400 { return split }

      return view.subviews.lazy.compactMap(mainSplit).first
    }
  }
#endif
