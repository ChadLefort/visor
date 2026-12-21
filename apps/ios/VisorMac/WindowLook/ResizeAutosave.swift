import AppKit
import SwiftUI

extension View {
  func holdsFrameAutosaveWhileResizing() -> some View { background { ResizeAutosave() } }
}

private struct ResizeAutosave: NSViewRepresentable {
  func makeNSView(context: Context) -> AutosaveHold { AutosaveHold() }

  func updateNSView(_ view: AutosaveHold, context: Context) {}
}

extension NSSplitView {
  // oxlint-disable-next-line visor/comments -- DrawerWidths owns the sidebar split width; AppKit's autosave writes UserDefaults and can misplace the toolbar separator if restored
  /// Clears AppKit's autosave name on the sidebar NavigationSplitView so programmatic column toggles never write
  /// UserDefaults or restore stale divider positions over the titlebar.
  func dropSidebarAutosave() {
    guard let name = autosaveName, name.contains(Self.sidebarAutosave) else { return }

    autosaveName = nil
    let key = "NSSplitView Subview Frames \(name)"

    if UserDefaults.standard.object(forKey: key) != nil { UserDefaults.standard.removeObject(forKey: key) }
  }

  static let sidebarAutosave = "SidebarNavigationSplitView"
}

// oxlint-disable-next-line visor/comments -- AppKit writes an autosaved window's frame to UserDefaults on every resize step, and SwiftUI redraws every @AppStorage reader on any write
/// A live resize would write the window's frame and its split view's columns to the defaults on every frame, and each
/// write redraws every view that reads a stored setting, so they're written once, when the resize ends.
private final class AutosaveHold: NSView {
  private var observers: [NSObjectProtocol] = []
  private var held: String?
  private var heldSplits: [(view: NSSplitView, name: NSSplitView.AutosaveName)] = []

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []

    guard let window else { return }

    disableSidebarSplitAutosave()
    DispatchQueue.main.async { [weak self] in self?.disableSidebarSplitAutosave() }
    let center = NotificationCenter.default

    observers = [
      center.addObserver(forName: NSWindow.willStartLiveResizeNotification, object: window, queue: .main) {
        [weak self] _ in
        MainActor.assumeIsolated { self?.hold() }
      },
      center.addObserver(forName: NSWindow.didEndLiveResizeNotification, object: window, queue: .main) {
        [weak self] _ in
        MainActor.assumeIsolated { self?.release() }
      },
    ]
  }

  private func disableSidebarSplitAutosave() {
    guard let root = window?.contentView else { return }

    for (split, _) in Self.splits(under: root) { split.dropSidebarAutosave() }
  }

  private func hold() {
    guard let window, held == nil else { return }

    held = window.frameAutosaveName
    window.setFrameAutosaveName("")
    disableSidebarSplitAutosave()
    heldSplits = (window.contentView.map(Self.splits) ?? []).filter { !$0.name.contains(NSSplitView.sidebarAutosave) }

    for split in heldSplits { split.view.autosaveName = nil }
  }

  private static func splits(under view: NSView) -> [(view: NSSplitView, name: NSSplitView.AutosaveName)] {
    let own = (view as? NSSplitView).flatMap { split in split.autosaveName.map { [(split, $0)] } } ?? []

    return own + view.subviews.flatMap(splits)
  }

  private func restoreSplitsOnly() {
    guard held == nil else { return }

    let laid = heldSplits.map { $0.view.subviews.map(\.frame) }

    for (split, frames) in zip(heldSplits, laid) {
      split.view.autosaveName = split.name

      for (subview, frame) in zip(split.view.subviews, frames) where subview.frame != frame { subview.frame = frame }
    }

    heldSplits = []
  }

  // oxlint-disable-next-line visor/comments -- naming an autosave applies the frame stored under that name
  // Saved under the name first, so naming it again keeps the size the resize ended at; the split view's columns are
  // put back as they were if naming it restored older ones.
  private func release() {
    guard let window, let name = held else { return }

    held = nil

    if !name.isEmpty {
      window.saveFrame(usingName: name)
      window.setFrameAutosaveName(name)
    }

    restoreSplitsOnly()
  }
}
