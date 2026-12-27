#if os(macOS)
  import SwiftUI

  struct FoldChevron: View {
    let open: Bool

    var body: some View {
      Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold))
        .rotationEffect(.degrees(open ? 90 : 0))
        .accessibilityHidden(true)
    }
  }

  extension View {
    // oxlint-disable-next-line visor/comments -- a style above a List also draws the arrow a sidebar section hides
    /// Folds from the label as well as the arrow. Goes on each group, since a style set above a sidebar's list also
    /// brings back the arrow that `collapsible(false)` hides on its sections.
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
