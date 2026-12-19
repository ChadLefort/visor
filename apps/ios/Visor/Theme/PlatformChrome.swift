import SwiftUI

extension ToolbarItemPlacement {
  static var barClose: Self {
    #if canImport(UIKit)
      .topBarLeading
    #else
      .cancellationAction
    #endif
  }

  static var barConfirm: Self {
    #if canImport(UIKit)
      .topBarTrailing
    #else
      .confirmationAction
    #endif
  }

  static var barLeading: Self {
    #if canImport(UIKit)
      .topBarLeading
    #else
      .navigation
    #endif
  }

  static var barTrailing: Self {
    #if canImport(UIKit)
      .topBarTrailing
    #else
      .primaryAction
    #endif
  }
}

extension View {
  func inlineBarTitle() -> some View {
    #if canImport(UIKit)
      navigationBarTitleDisplayMode(.inline)
    #else
      self
    #endif
  }

  func barBackground(_ color: Color) -> some View {
    #if canImport(UIKit)
      toolbarBackground(color, for: .navigationBar)
    #else
      self
    #endif
  }

  func compactSections() -> some View {
    #if canImport(UIKit)
      listSectionSpacing(.compact)
    #else
      self
    #endif
  }

  func contextMenuShape(_ shape: some Shape) -> some View {
    #if canImport(UIKit)
      contentShape(.contextMenuPreview, shape)
    #else
      self
    #endif
  }

  func coversScreen<Cover: View>(
    isPresented: Binding<Bool>, onDismiss: (() -> Void)? = nil, @ViewBuilder content: @escaping () -> Cover
  ) -> some View {
    #if canImport(UIKit)
      fullScreenCover(isPresented: isPresented, onDismiss: onDismiss, content: content)
    #else
      sheet(isPresented: isPresented, onDismiss: onDismiss) { content().coverSize() }
    #endif
  }

  func coversScreen<Item: Identifiable, Cover: View>(
    item: Binding<Item?>, onDismiss: (() -> Void)? = nil, @ViewBuilder content: @escaping (Item) -> Cover
  ) -> some View {
    #if canImport(UIKit)
      fullScreenCover(item: item, onDismiss: onDismiss, content: content)
    #else
      sheet(item: item, onDismiss: onDismiss) { content($0).coverSize() }
    #endif
  }

  func choiceSheet<Choice: View>(
    isPresented: Binding<Bool>, anchor: PopoverAttachmentAnchor = .rect(.bounds), arrowEdge: Edge = .bottom,
    @ViewBuilder content: @escaping () -> Choice
  ) -> some View {
    #if canImport(UIKit)
      sheet(isPresented: isPresented, content: content)
    #else
      popover(isPresented: isPresented, attachmentAnchor: anchor, arrowEdge: arrowEdge, content: content)
    #endif
  }

  // oxlint-disable-next-line visor/comments -- macOS sheets size to their content, collapsing a List or Form
  /// A Mac sheet sizes itself to its content, which leaves a list or form a sliver of a window.
  func drawerSize() -> some View {
    #if canImport(UIKit)
      self
    #else
      frame(minWidth: 520, minHeight: 420)
    #endif
  }

  #if !canImport(UIKit)
    private func coverSize() -> some View {
      frame(minWidth: 720, idealWidth: 960, minHeight: 520, idealHeight: 720)
    }
  #endif
}
