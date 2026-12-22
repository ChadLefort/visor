import AppKit
import SwiftUI
import VisorKit

extension View {
  func paneWindow(_ model: PaneModel, floating: Bool) -> some View {
    modifier(InPaneWindow(model: model, floating: floating))
  }
}

private struct InPaneWindow: ViewModifier {
  let model: PaneModel
  let floating: Bool

  // oxlint-disable-next-line visor/comments -- SwiftUI toolbar item ordering for overlays, and AppKit's overflow menu
  /// SwiftUI lists an overlay's toolbar items after the content's, so Dock comes after the page's own controls.
  /// AppKit folds the last items into its overflow menu first in a narrow window, which the name and Dock stay out of.
  func body(content: Content) -> some View {
    content
      .overlay(alignment: .top) {
        if floating { Palette.text.opacity(0.06).frame(height: 1).allowsHitTesting(false) }
      }
      .background {
        if floating {
          WindowBackdrop().overlay { Color.clear.windowSurface(Palette.bg, in: Rectangle()) }.ignoresSafeArea()
        }
      }
      .toolbar {
        if floating {
          ToolbarItem(placement: .navigation) {
            PaneWindowTitle(model: model).asksBeforeEndingProgram(at: model.id)
          }
          .sharedBackgroundVisibility(.hidden)
          .visibilityPriority(.high)

          ToolbarSpacer(.flexible)
        }
      }
      .overlay {
        Color.clear
          .allowsHitTesting(false)
          .accessibilityHidden(true)
          .toolbar {
            if floating {
              ToolbarItem(placement: .primaryAction) { PaneDockButtons(pane: model.id) }
                .sharedBackgroundVisibility(.hidden)
                .visibilityPriority(.high)
            }
          }
      }
      .toolbar(removing: floating ? .title : nil)
      .toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
  }
}

private struct PaneWindowTitle: View {
  let model: PaneModel
  @Environment(AppModel.self) private var app
  @Environment(\.appearsActive) private var active

  var body: some View {
    let face = app.face(of: model)

    HStack(spacing: Space.xs) {
      if app.poppable(model) {
        Button("Back", systemImage: "chevron.left") { app.pop(model) }
          .buttonStyle(ToolbarButtonStyle(iconOnly: true))
          .hint("Back")
      }

      HStack(spacing: Space.xs) {
        if let ticket = face.ticket, ActivityStatus(ticket) == .running || ActivityStatus(ticket).needsOwner {
          StatusIcon(ticket: ticket).font(.system(size: 14)).frame(width: 16, height: 16)
        } else {
          PaneIcon(image: face.icon, size: 16).foregroundStyle(active ? Palette.accent : Palette.dim)
        }

        PageTitleLabel(title: face.crumb.map { "\(face.title) › \($0)" } ?? face.title, subtitle: face.subtitle)

        if let status = terminalStatus { RexStatusMark(status: status) }
      }
      .overlay { WindowTitleDragHandle() }

      if let terminal = model.loneTerminal { TerminalChatSwitch(terminal: terminal) }
    }
    .padding(.leading, Space.xs)
  }

  private var terminalStatus: RexStatus? {
    switch model.showing {
    case .terminal(let terminal): terminal.status
    case .rex(let rex): rex.status
    default: nil
    }
  }
}

private struct WindowTitleDragHandle: NSViewRepresentable {
  func makeNSView(context: Context) -> WindowTitleDragView { WindowTitleDragView() }

  func updateNSView(_ view: WindowTitleDragView, context: Context) {}
}

final class WindowTitleDragView: NSView {
  override func mouseDown(with event: NSEvent) {
    (window as? PaneWindow)?.beginTitleDrag(with: event)
    super.mouseDown(with: event)
  }
}

private struct PaneDockButtons: View {
  let pane: PaneID

  var body: some View {
    let windows = PaneWindows.shared

    HStack(spacing: 0) {
      button("Dock and split right", "rectangle.split.2x1", "panes.split-right") {
        windows.dock(pane, splitting: .right)
      }

      button("Dock and split down", "rectangle.split.1x2", "panes.split-down") {
        windows.dock(pane, splitting: .down)
      }

      button("Dock in the main window", "rectangle.righthalf.inset.filled", "panes.float") { windows.dock(pane) }
    }
    // oxlint-disable-next-line visor/comments -- AppKit toolbar inset at the window's edge
    // AppKit ends the toolbar 4 pt from the window's edge.
    .padding(.trailing, Space.md - ToolbarButtonStyle.itemGap)
  }

  private func button(_ label: String, _ symbol: String, _ key: String, run: @escaping () -> Void) -> some View {
    Button(label, systemImage: symbol, action: run)
      .buttonStyle(ToolbarButtonStyle(iconOnly: true))
      .hint(label, action: key)
  }
}
