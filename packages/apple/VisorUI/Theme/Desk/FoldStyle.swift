#if os(macOS)
  import SwiftUI

  extension View {
    // oxlint-disable-next-line visor/comments -- goes on each group: set above a sidebar's list, it also brings back the arrow `collapsible(false)` hides on its sections
    func foldsFromLabel() -> some View { disclosureGroupStyle(FoldStyle()) }
  }

  private struct FoldStyle: DisclosureGroupStyle {
    func makeBody(configuration: Configuration) -> some View {
      VStack(alignment: .leading, spacing: Space.xs) {
        Button {
          DeskMotion.panel { configuration.isExpanded.toggle() }
        } label: {
          HStack(spacing: Space.xs) {
            FoldChevron(open: configuration.isExpanded).frame(width: 14)
            configuration.label
          }
          .frame(minHeight: 24)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityValue(configuration.isExpanded ? "Expanded" : "Collapsed")

        if configuration.isExpanded {
          VStack(alignment: .leading, spacing: Space.xs) { configuration.content }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
      }
    }
  }
#endif
