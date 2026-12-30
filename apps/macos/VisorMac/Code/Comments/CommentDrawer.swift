import SwiftUI
import VisorKit

private struct CommentList: View {
  let editor: EditorBridge

  var body: some View {
    DrawerPage("Comments") {
      EmptyView()
    } content: {
      ScrollView {
        VStack(alignment: .leading, spacing: Space.lg) { threads }
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, DrawerLook.side)
          .padding(.vertical, Space.lg)
      }
      .scrollBounceBehavior(.basedOnSize)
      .scrollEdgeFades()
    } footer: {
      EmptyView()
    }
    .environment(\.closeDrawer, CloseDrawer(id: "Comments") { editor.listing = false })
  }

  @ViewBuilder private var threads: some View {
    if editor.threads.isEmpty {
      ContentUnavailableView(
        "No comments", systemImage: "text.bubble",
        description: Text("Select lines and choose Comment to leave one.")
      )
      .padding(.top, Space.xxl)
    } else {
      RowGroup(inset: Space.rowX + Space.groupInset) {
        ForEach(editor.threads) { row($0) }
      }
      .padding(.top, -Space.headingGap)
    }
  }

  private func row(_ thread: CodeThread) -> some View {
    Button {
      show(thread)
    } label: {
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(thread.label).font(.mono(.tag)).foregroundStyle(Palette.dim)
        Text(thread.text).font(.desk(.body)).foregroundStyle(Palette.text).lineLimit(2)
        Text(thread.summary).font(.desk(.caption))
          .foregroundStyle(thread.isResolved ? Palette.green : Palette.dim)
      }
    }
    .buttonStyle(ListRowStyle())
    .help("Show the lines")
    .itemActions {
      Button("Show the lines", systemImage: "text.line.first.and.arrowtriangle.forward") { show(thread) }
      Divider()
      Button("Copy text", systemImage: "doc.on.doc") { Clipboard.copy(thread.text) }
    }
  }

  private func show(_ thread: CodeThread) {
    Task { await editor.reveal(thread) }
    editor.listing = false
  }
}

extension View {
  func commentSheets(_ editor: EditorBridge) -> some View { modifier(CommentDrawer(editor: editor)) }
}

private struct CommentDrawer: ViewModifier {
  @Environment(DrawerWidths.self) private var drawers
  let editor: EditorBridge

  func body(content: Content) -> some View {
    HStack(spacing: 0) {
      content

      if editor.listing {
        CommentList(editor: editor)
          .frame(width: drawers.details.opening)
          .padding([.trailing, .bottom], Space.sm)
          .onExitCommand { editor.listing = false }
          .transition(DeskMotion.sheet(from: .trailing))
      }
    }
    .animation(DeskMotion.fade, value: editor.listing)
  }
}
